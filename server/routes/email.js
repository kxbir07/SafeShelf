/**
 * ============================================================================
 * SafeShelf — Email Action Routes (server/routes/email.js)
 * ============================================================================
 * Endpoints:
 *   - GET  /api/email/status        — Reports whether server email delivery is configured
 *   - POST /api/email/shopping-list — Emails the authenticated user's latest shopping list
 *
 * Security:
 *   - All endpoints require a valid JWT via `auth` middleware.
 *   - Dedicated rate limiter protects against email flooding/abuse.
 *   - Never accepts raw HTML, subject, or arbitrary text bodies from clients;
 *     shopping-list contents are loaded from the authenticated user's UserData.
 * ============================================================================
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const UserData = require('../models/UserData');
const auth = require('../middleware/auth');
const {
  isValidEmailAddress,
  normalizeEmailAddress,
  isEmailConfigured,
  sendShoppingListEmail
} = require('../services/emailService');

const router = express.Router();

// Reject requests early if MongoDB is disconnected since shopping lists are stored in UserData
const requireDatabase = (req, res, next) =>
  req.app.locals.mongoReady
    ? next()
    : res.status(503).json({
        error: 'Email service cannot access your saved data because MongoDB is disconnected.'
      });

// Rate limit per authenticated user ID (falling back to IP) to prevent outbound email spam
const emailActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user && req.user.sub ? `user:${req.user.sub}` : req.ip),
  message: { error: 'Too many email requests. Please wait a few minutes before sending again.' }
});

// Protect all routes in this router with JWT authentication
router.use(auth);

// Allows the frontend to check whether Resend email delivery is enabled on the server
router.get('/status', (req, res) => {
  res.json({ configured: isEmailConfigured() });
});

// Emails the authenticated user's latest saved shopping list to their account or chosen recipient
router.post('/shopping-list', emailActionLimiter, requireDatabase, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.sub).lean();
    if (!user) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    // Default to the signed-in user's own email when no custom recipient is supplied
    const rawRecipient = req.body && req.body.recipientEmail !== undefined
      ? String(req.body.recipientEmail)
      : user.email;

    if (!isValidEmailAddress(rawRecipient)) {
      return res.status(400).json({ error: 'Please enter a valid recipient email address.' });
    }
    const targetEmail = normalizeEmailAddress(rawRecipient);

    if (!isEmailConfigured()) {
      return res.status(503).json({
        error: 'Email delivery is not configured on the server yet.'
      });
    }

    // Load the authoritative shopping list from MongoDB rather than trusting client-supplied HTML/items
    const userData = await UserData.findOne({ userId: req.user.sub }).lean();
    const fullList = userData && Array.isArray(userData.shoppingList) ? userData.shoppingList : [];

    if (fullList.length === 0) {
      return res.status(400).json({
        error: 'Your shopping list is empty. Add items before emailing.'
      });
    }

    // By default send only pending (unpurchased) items unless the user explicitly includes purchased ones
    const includePurchased = Boolean(req.body && req.body.includePurchased);
    const itemsToSend = includePurchased ? fullList : fullList.filter((item) => !item.purchased);

    if (itemsToSend.length === 0) {
      return res.status(400).json({
        error: 'No pending items on your shopping list. Enable "Include purchased items" to email completed items.'
      });
    }

    // Normalize and cap item fields before passing them into the email template builder
    const sanitizedItems = itemsToSend.slice(0, 500).map((item) => ({
      name: String(item.name || item.productName || 'Unnamed item').slice(0, 120),
      category: String(item.category || 'Other').slice(0, 60),
      quantity: String(item.quantity || '1 unit').slice(0, 50),
      reason: String(item.reason || (item.source === 'auto' ? 'low_stock' : 'manual')),
      purchased: Boolean(item.purchased)
    }));

    const result = await sendShoppingListEmail({
      to: targetEmail,
      senderName: user.name,
      items: sanitizedItems,
      includePurchased
    });

    if (!result.ok) {
      if (result.skipped) {
        return res.status(503).json({
          error: 'Email delivery is not configured on the server yet.'
        });
      }
      return res.status(502).json({
        error: 'Unable to send email right now. Please try again shortly.'
      });
    }

    return res.json({
      ok: true,
      message: `Shopping list emailed to ${targetEmail}.`,
      recipient: targetEmail,
      itemCount: sanitizedItems.length
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
