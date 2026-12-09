/**
 * ============================================================================
 * SafeShelf — Pantry Email Alert State Model (EmailAlertState.js)
 * ============================================================================
 * Tracks which low-stock, out-of-stock, expiry, and expired alerts have already
 * been emailed to each user so duplicate emails are never sent for the same event.
 * When a condition resolves (e.g. item restocked or expiry extended), its state
 * is cleared so future transitions can notify normally.
 * ============================================================================
 */

const mongoose = require('mongoose');

const EmailAlertStateSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  productKey: {
    type: String,
    required: true,
    trim: true
  },
  alertType: {
    type: String,
    enum: ['low_stock', 'out_of_stock', 'expiry_soon', 'expired'],
    required: true
  },
  eventSignature: {
    type: String,
    required: true
  },
  lastNotifiedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

EmailAlertStateSchema.index({ userId: 1, productKey: 1, alertType: 1 }, { unique: true });

module.exports = mongoose.model('EmailAlertState', EmailAlertStateSchema);
