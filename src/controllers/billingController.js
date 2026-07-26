const crypto = require('crypto');
const User = require('../models/User');
const { computeBilling, addMonths } = require('../utils/billing');

const RZP_KEY = process.env.RAZORPAY_KEY_ID || process.env.RazorPay_Live_API_Key;
const RZP_SECRET = process.env.RAZORPAY_KEY_SECRET || process.env.RazorPay_Live_API_Secret;
const RZP_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;

// GET /api/billing/status — the logged-in user's derived billing state (drives the gate + UI).
exports.getStatus = async (req, res) => {
  res.json(computeBilling(req.user && req.user.billing));
};

// POST /api/billing/pay — create a Razorpay payment link for the outstanding balance.
exports.createPaymentLink = async (req, res) => {
  try {
    const user = await User.findById(req.user._id || req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const b = computeBilling(user.billing);
    if (!b.enabled) return res.status(400).json({ message: 'Billing is not enabled for this account' });

    const amount = Math.max(b.amountDue, b.monthlyAmount); // at least one month
    if (!RZP_KEY || !RZP_SECRET) return res.status(500).json({ message: 'Razorpay is not configured' });

    const auth = Buffer.from(`${RZP_KEY}:${RZP_SECRET}`).toString('base64');
    const resp = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: amount * 100, // paise
        currency: 'INR',
        description: `ChaiBooks hosting — ${b.owedMonths || 1} month(s)`,
        notes: { userId: String(user._id) },
        notify: { email: true, sms: false },
        reminder_enable: true,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) return res.status(502).json({ message: 'Razorpay error', detail: data });

    user.billing.payLinkId = data.id;
    await user.save();
    res.json({ url: data.short_url, amount, id: data.id });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
};

// POST /api/billing/webhook/razorpay — public, HMAC-verified. Marks months paid on success.
exports.webhook = async (req, res) => {
  try {
    // Fail CLOSED if the secret isn't configured — never verify against an empty key.
    if (!RZP_WEBHOOK_SECRET) {
      console.error('razorpay webhook: RAZORPAY_WEBHOOK_SECRET not configured — rejecting');
      return res.status(500).json({ message: 'Webhook secret not configured' });
    }
    const signature = req.headers['x-razorpay-signature'];
    const raw = req.rawBody || Buffer.from(JSON.stringify(req.body));
    const expected = crypto.createHmac('sha256', RZP_WEBHOOK_SECRET).update(raw).digest('hex');
    // Constant-time compare (equal-length buffers required).
    let valid = false;
    try {
      const a = Buffer.from(signature || '', 'hex');
      const b = Buffer.from(expected, 'hex');
      valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch { valid = false; }
    if (!valid) {
      return res.status(400).json({ message: 'Invalid signature' });
    }

    if (req.body.event === 'payment_link.paid') {
      const link = req.body.payload.payment_link.entity;
      const userId = link.notes && link.notes.userId;
      const ref = link.id;
      const amountRupees = (link.amount || 0) / 100;

      const user = userId
        ? await User.findById(userId)
        : await User.findOne({ 'billing.payLinkId': ref });

      if (user && user.billing && user.billing.enabled) {
        const alreadyApplied = (user.billing.payments || []).some((p) => p.ref === ref);
        if (!alreadyApplied) {
          const monthly = user.billing.monthlyAmount || 1000;
          const months = Math.max(1, Math.round(amountRupees / monthly));
          const b = computeBilling(user.billing);
          let cursor = new Date(b.paidThrough); // start of first unpaid period
          for (let i = 0; i < months; i++) {
            const periodStart = new Date(cursor);
            const periodEnd = addMonths(periodStart, 1);
            user.billing.payments.push({
              type: 'monthly',
              amount: monthly,
              periodStart,
              periodEnd,
              paidAt: new Date(),
              ref,
              method: 'razorpay',
            });
            cursor = periodEnd;
          }
          await user.save();
        }
      }
    }

    res.json({ received: true });
  } catch (e) {
    console.error('razorpay webhook error', e);
    res.status(500).json({ message: 'webhook error' });
  }
};
