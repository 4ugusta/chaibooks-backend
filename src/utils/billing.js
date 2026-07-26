// Honest subscription billing math for ChaiBooks.
// A client pays a one-time setup fee, then a fixed monthly fee to keep the app live.
// Status is COMPUTED from payments + startDate on every request — never a stale stored flag.

function addMonths(date, n) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + n);
  return d;
}

// Whole calendar months elapsed from a -> b (not 30-day chunks).
function wholeMonths(a, b) {
  let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) m--;
  return Math.max(0, m);
}

const DAY = 24 * 60 * 60 * 1000;

// Given a user's `billing` sub-document, return the derived state.
function computeBilling(billing, now = new Date()) {
  if (!billing || !billing.enabled || !billing.startDate) {
    return { enabled: false, status: 'active', gated: false };
  }

  const monthly = billing.monthlyAmount || 1000;
  const start = new Date(billing.startDate);
  const grace = Number.isFinite(billing.graceDays) ? billing.graceDays : 0;
  const allPayments = billing.payments || [];
  const monthlyPayments = allPayments.filter((p) => p.type === 'monthly');
  const setup = allPayments.find((p) => p.type === 'setup') || null;
  const monthsPaid = monthlyPayments.length;

  // Period k = [start + (k-1) months, start + k months). Count periods begun by `now`.
  const periodsBegun = wholeMonths(start, now) + 1;
  const owedMonths = Math.max(0, periodsBegun - monthsPaid);
  const amountDue = owedMonths * monthly;

  // First unpaid period begins here — the payment due date.
  const nextDueDate = addMonths(start, monthsPaid);
  const graceUntil = new Date(nextDueDate.getTime() + grace * DAY);

  let status = 'active';
  if (owedMonths > 0) {
    status = now.getTime() > graceUntil.getTime() ? 'suspended' : 'past_due';
  }

  // Full ledger — setup + one row per monthly period from start to now, marked paid vs due.
  // Lets the client see exactly which payments are done and which invoice isn't cleared.
  const ledger = [];
  if (setup) {
    ledger.push({ kind: 'setup', label: 'Initial website (setup)', amount: setup.amount, status: 'paid', paidAt: setup.paidAt });
  }
  for (let k = 1; k <= periodsBegun; k++) {
    const periodStart = addMonths(start, k - 1);
    const periodEnd = addMonths(start, k);
    const paid = k <= monthsPaid;
    const pay = paid ? monthlyPayments[k - 1] : null;
    ledger.push({
      kind: 'monthly', month: k, label: `Month ${k}`,
      periodStart, periodEnd, amount: monthly,
      status: paid ? 'paid' : 'due',
      paidAt: pay ? pay.paidAt : null,
      ref: pay ? pay.ref : null,
    });
  }

  return {
    enabled: true,
    status,                          // 'active' | 'past_due' | 'suspended'
    gated: status === 'suspended',   // whether the app should lock
    monthlyAmount: monthly,
    startDate: start,
    setup,                           // { amount, paidAt, ref } | null
    payments: monthlyPayments,       // [{ periodStart, periodEnd, amount, paidAt, ref, method }]
    monthsPaid,
    owedMonths,
    amountDue,
    nextDueDate,
    graceDays: grace,
    graceUntil,
    paidThrough: addMonths(start, monthsPaid), // start of the first unpaid period
    ledger,
  };
}

module.exports = { computeBilling, addMonths, wholeMonths };
