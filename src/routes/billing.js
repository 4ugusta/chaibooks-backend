const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { getStatus, createPaymentLink, webhook } = require('../controllers/billingController');

// Client-facing (must stay reachable even when suspended, so they can see + clear the balance)
router.get('/status', protect, getStatus);
router.post('/pay', protect, createPaymentLink);

// Razorpay -> us. Public, but HMAC-signature-verified inside the handler.
router.post('/webhook/razorpay', webhook);

module.exports = router;
