/**
 * ============================================================================
 * SafeShelf — Password Reset Token & OTP Model (PasswordReset.js)
 * ============================================================================
 * Stores SHA-256 hashes of time-limited, single-use reset OTPs and URL tokens.
 * Plaintext OTPs and tokens are never stored in MongoDB.
 * ============================================================================
 */

const mongoose = require('mongoose');

const PasswordResetSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  email: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
    index: true
  },
  otpHash: {
    type: String,
    required: true
  },
  tokenHash: {
    type: String,
    required: true,
    index: true
  },
  attempts: {
    type: Number,
    default: 0,
    min: 0
  },
  expiresAt: {
    type: Date,
    required: true
  },
  usedAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

// Automatically purge expired reset records via MongoDB TTL index
PasswordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('PasswordReset', PasswordResetSchema);
