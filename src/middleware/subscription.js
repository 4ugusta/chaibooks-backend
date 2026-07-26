const { computeBilling } = require('../utils/billing');

// Enforce an active subscription on data routes. Runs AFTER `protect`, so req.user is set.
// When the subscription is suspended, block with 402 Payment Required — the frontend shows
// the honest "payment due" gate + pay button. /api/auth and /api/billing are intentionally
// NOT gated, so a suspended client can still log in, see their balance, and pay to restore.
exports.requireActiveSubscription = (req, res, next) => {
  const b = computeBilling(req.user && req.user.billing);
  if (b.gated) {
    return res.status(402).json({
      code: 'subscription_suspended',
      message: 'Your ChaiBooks subscription is past due. Clear the balance to restore access.',
      amountDue: b.amountDue,
      nextDueDate: b.nextDueDate,
    });
  }
  next();
};
