/**
 * Seed / update a client's ChaiBooks subscription billing.
 *
 * Run on the server (Railway) where MONGODB_URI is set:
 *   node src/scripts/seedBilling.js --list
 *   node src/scripts/seedBilling.js --email=client@example.com
 *   node src/scripts/seedBilling.js --email=client@example.com --start=2026-01-19 --months=6 --setup=10000 --monthly=1000 --grace=5
 *
 * Defaults reflect the real ChaiBooks client: live 2026-01-19, ₹10,000 setup + 6 months paid.
 * Billing is disabled by default on all users, so nothing is gated until this runs.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const { computeBilling, addMonths } = require('../utils/billing');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v === undefined ? true : v];
  })
);

const URI = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.DATABASE_URL;

async function main() {
  if (!URI) throw new Error('No MONGODB_URI in env');
  await mongoose.connect(URI);

  if (args.list || !args.email) {
    const users = await User.find().select('name email role billing.enabled');
    console.log('\nUsers:');
    users.forEach((u) =>
      console.log(`  ${u.email}  (${u.role})  billing.enabled=${u.billing ? !!u.billing.enabled : false}`)
    );
    if (!args.email) console.log('\nPass --email=<the client> to seed billing for them.');
    return;
  }

  const user = await User.findOne({ email: String(args.email).toLowerCase() });
  if (!user) throw new Error(`No user with email ${args.email}`);

  const start = new Date(args.start || '2026-01-19');
  const monthly = Number(args.monthly || 1000);
  const setup = Number(args.setup || 10000);
  const monthsPaid = Number(args.months || 6);
  const grace = args.grace !== undefined ? Number(args.grace) : 0; // 0 = no grace, lock on due date

  const payments = [{ type: 'setup', amount: setup, paidAt: start, ref: 'initial-website', method: 'manual' }];
  for (let i = 0; i < monthsPaid; i++) {
    const periodStart = addMonths(start, i);
    payments.push({
      type: 'monthly',
      amount: monthly,
      periodStart,
      periodEnd: addMonths(start, i + 1),
      paidAt: periodStart,
      ref: `seed-month-${i + 1}`,
      method: 'manual',
    });
  }

  user.billing = { enabled: true, startDate: start, monthlyAmount: monthly, graceDays: grace, payments };
  await user.save();

  const b = computeBilling(user.billing);
  console.log(`\nSeeded billing for ${user.email}:`);
  console.log(`  setup ₹${setup} + ${monthsPaid} months paid`);
  console.log(`  status=${b.status}  owed=${b.owedMonths} month(s)  amountDue=₹${b.amountDue}`);
  console.log(`  nextDueDate=${b.nextDueDate.toISOString().slice(0, 10)}  graceUntil=${b.graceUntil.toISOString().slice(0, 10)}`);
}

main()
  .catch((e) => { console.error(e.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
