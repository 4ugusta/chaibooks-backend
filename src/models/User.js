const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  password: {
    type: String,
    required: true,
    minlength: 6
  },
  role: {
    type: String,
    enum: ['admin', 'manager', 'staff'],
    default: 'staff'
  },
  businessDetails: {
    businessName: String,
    gstin: String,
    address: String,
    phone: String,
    email: String,
    logo: String,
    bankAccount: {
      accountNumber: String,
      ifscCode: { type: String, uppercase: true },
      bankName: String,
      branchName: String
    }
  },
  status: {
    type: String,
    enum: ['active', 'inactive'],
    default: 'active'
  },
  // Subscription billing. Disabled by default — only enabled for paying clients
  // via the seed script, so existing/admin accounts are never gated.
  billing: {
    enabled: { type: Boolean, default: false },
    startDate: Date,                                  // go-live / billing start
    monthlyAmount: { type: Number, default: 1000 },  // ₹ per month
    graceDays: { type: Number, default: 0 },         // days past due before lock (0 = lock on due date)
    payLinkId: String,                               // last Razorpay payment-link id (webhook match)
    payments: [{
      type: { type: String, enum: ['setup', 'monthly'], required: true },
      amount: Number,
      periodStart: Date,
      periodEnd: Date,
      paidAt: Date,
      ref: String,                                   // razorpay id / manual note
      method: { type: String, default: 'razorpay' }
    }]
  }
}, {
  timestamps: true
});

// Hash password before saving
userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();

  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Method to compare password
userSchema.methods.comparePassword = async function(candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

// Remove password from JSON output
userSchema.methods.toJSON = function() {
  const user = this.toObject();
  delete user.password;
  return user;
};

module.exports = mongoose.model('User', userSchema);
