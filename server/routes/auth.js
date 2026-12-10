/**
 * ============================================================================
 * SafeShelf V1 — Authentication & Account Routes (auth.js)
 * ============================================================================
 * Purpose:
 *   Handles user account lifecycle:
 *     1. POST /api/auth/register        — Create a new account & send welcome email
 *     2. POST /api/auth/login           — Verify password, issue JWT, send login notice
 *     3. POST /api/auth/forgot-password — Generate expiring single-use OTP & reset link
 *     4. POST /api/auth/reset-password  — Verify hashed OTP/token and reset password
 *     5. GET  /api/auth/preferences     — Get email & notification preferences
 *     6. PUT  /api/auth/preferences     — Update email & notification preferences
 *     7. PUT  /api/auth/profile         — Update account profile (name, email)
 *
 * Security:
 *   - Passwords are never saved in plain text; hashed with bcrypt (12 rounds).
 *   - Password reset OTPs & tokens are stored only as SHA-256 hashes.
 *   - Forgot-password never reveals whether an email address is registered.
 *   - Login notifications run asynchronously and never block or break login.
 * ============================================================================
 */

const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const PasswordReset = require('../models/PasswordReset');
const auth = require('../middleware/auth');
const {
  isValidEmailAddress,
  normalizeEmailAddress,
  getResendConfig,
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendLoginNotificationEmail
} = require('../services/emailService');
const { resolveApproxLocation } = require('../services/geolocationService');

const router = express.Router();

// Fallback values keep auth/reset rules predictable across routes
const RESET_EXPIRY_MINUTES = 15;
const MAX_OTP_ATTEMPTS = 5;
// Minimum wait before repeating a login email for the exact same IP + browser
const LOGIN_NOTIFY_COOLDOWN_MS = 15 * 60 * 1000;

// Guard middleware: ensure JWT_SECRET is properly configured before signing/verifying tokens
const requireJwt = (req, res, next) =>
  req.app.locals.jwtReady
    ? next()
    : res.status(503).json({
        error: 'Authentication is not configured. Set a strong JWT_SECRET and restart the server.'
      });

// Guard middleware: return 503 Service Unavailable if MongoDB is currently offline
const requireDatabase = (req, res, next) =>
  req.app.locals.mongoReady
    ? next()
    : res.status(503).json({
        error: 'Account service is unavailable because MongoDB is disconnected. Please try again shortly.'
      });

// Apply JWT and DB availability checks to every route in this router
router.use(requireJwt, requireDatabase);

// Dedicated rate limiters prevent brute-forcing OTPs or flooding reset emails
const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset requests. Please try again in 15 minutes.' }
});

const resetPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset attempts. Please try again later.' }
});

// Signs an HMAC-SHA256 JWT containing the user's MongoDB ID (`sub`), email, and role
const tokenFor = user =>
  jwt.sign(
    { sub: user._id.toString(), email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

// Normalizes stored or incoming email preferences and enforces allowed reminderDays values
function sanitizeEmailPreferences(prefs = {}) {
  const days = Number(prefs.reminderDays);
  return {
    notificationsEnabled: prefs.notificationsEnabled !== false,
    reminderDays: [3, 7, 14, 30].includes(days) ? days : 7,
    loginNotifications: prefs.loginNotifications !== false,
    lowStockAlerts: prefs.lowStockAlerts !== false,
    expiryReminders: prefs.expiryReminders !== false
  };
}

// Strips sensitive fields (such as passwordHash) before sending user data to the client
function formatUserResponse(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    emailPreferences: sanitizeEmailPreferences(user.emailPreferences)
  };
}

// One-way SHA-256 hex digest used to store OTPs, reset tokens, and client metadata safely
function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function plainObjectBody(req) {
  return req && req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
}

function hasControlChars(value) {
  return /[\u0000-\u001F\u007F]/.test(String(value || ''));
}

// Constant-time string comparison prevents timing side-channel attacks on OTP verification
function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function extractClientIp(req) {
  const raw = req.ip || (req.socket && req.socket.remoteAddress) || '';
  return String(raw).replace(/^::ffff:/, '').slice(0, 64) || 'Unavailable';
}

function extractUserAgent(req) {
  return String(req.headers['user-agent'] || 'Browser session').slice(0, 140);
}

/**
 * Atomically enforces login notification deduplication and dispatches the email
 * asynchronously without blocking or affecting the login response.
 */
function dispatchLoginNotificationAsync(user, req) {
  const prefs = sanitizeEmailPreferences(user.emailPreferences);
  if (!prefs.notificationsEnabled || !prefs.loginNotifications) {
    return;
  }

  const ipAddress = extractClientIp(req);
  const userAgent = extractUserAgent(req);
  const metaHash = sha256Hex(`${ipAddress}|${userAgent}`);
  const cutoff = new Date(Date.now() - LOGIN_NOTIFY_COOLDOWN_MS);
  const now = new Date();

  setImmediate(async () => {
    try {
      // Send only if no notification was sent recently, or if client metadata changed
      const updated = await User.findOneAndUpdate(
        {
          _id: user._id,
          $or: [
            { lastLoginNotificationAt: null },
            { lastLoginNotificationAt: { $lt: cutoff } },
            { lastLoginMeta: { $ne: metaHash } }
          ]
        },
        {
          $set: {
            lastLoginNotificationAt: now,
            lastLoginMeta: metaHash
          }
        },
        { new: true }
      ).lean();

      if (!updated) {
        return; // Deduplicated: same client logged in within cooldown window
      }

      const timestamp = now.toLocaleString('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'UTC'
      }) + ' UTC';

      // Resolve approximate geographical location asynchronously without ever exposing raw IP
      const location = await resolveApproxLocation(ipAddress);

      await sendLoginNotificationEmail({
        name: updated.name,
        email: updated.email,
        timestamp,
        location,
        userAgent
      });
    } catch (err) {
      console.error('[Auth] Login notification dispatch failed:', err.message);
    }
  });
}

// ----------------------------------------------------------------------------
// POST /api/auth/register
// ----------------------------------------------------------------------------
router.post('/register', async (req, res, next) => {
  try {
    const body = plainObjectBody(req);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const rawEmail = typeof body.email === 'string' ? body.email : '';
    const email = normalizeEmailAddress(rawEmail);
    const password = typeof body.password === 'string' ? body.password : '';

    // Validate display name, email syntax, and password length rules
    if (
      name.length < 2 ||
      name.length > 80 ||
      hasControlChars(name) ||
      !email ||
      !isValidEmailAddress(rawEmail) ||
      password.length < 8 ||
      password.length > 128
    ) {
      return res.status(400).json({ error: 'Enter a name, valid email and password of at least 8 characters.' });
    }

    // Reject duplicate email registrations with HTTP 409 Conflict
    if (await User.exists({ email })) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    // Hash the password using bcrypt (cost factor 12) before saving to MongoDB
    const user = await User.create({
      name,
      email,
      passwordHash: await bcrypt.hash(password, 12)
    });

    // Send welcome email asynchronously; delivery issues must never block registration
    setImmediate(() => {
      sendWelcomeEmail({ name: user.name, email: user.email }).catch((err) => {
        console.error('[Auth] Welcome email dispatch failed:', err.message);
      });
    });

    return res.status(201).json({
      token: tokenFor(user),
      user: formatUserResponse(user)
    });
  } catch (e) {
    if (e && e.code === 11000) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    return next(e);
  }
});

// ----------------------------------------------------------------------------
// POST /api/auth/login
// ----------------------------------------------------------------------------
router.post('/login', async (req, res, next) => {
  try {
    const body = plainObjectBody(req);
    const email = normalizeEmailAddress(typeof body.email === 'string' ? body.email : '');
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password || password.length > 128) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Return the same generic error whether email or password is wrong to avoid user enumeration
    const user = await User.findOne({ email });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Fire login alert email in the background so login latency is unaffected
    dispatchLoginNotificationAsync(user, req);

    return res.json({
      token: tokenFor(user),
      user: formatUserResponse(user)
    });
  } catch (e) {
    return next(e);
  }
});

// ----------------------------------------------------------------------------
// POST /api/auth/forgot-password
// ----------------------------------------------------------------------------
router.post('/forgot-password', forgotPasswordLimiter, async (req, res, next) => {
  try {
    const body = plainObjectBody(req);
    const rawEmail = typeof body.email === 'string' ? body.email : '';
    const email = normalizeEmailAddress(rawEmail);

    if (!email) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    // Always return a generic success message so attackers cannot probe registered emails
    const genericMessage = 'If an account with that email exists, a password reset code and link have been sent.';
    const user = await User.findOne({ email }).lean();

    if (user) {
      // Invalidate any prior unused reset tokens for this user
      await PasswordReset.updateMany(
        { userId: user._id, usedAt: null },
        { $set: { usedAt: new Date() } }
      );

      // Generate a cryptographically random 6-digit OTP and a 64-character URL token
      const otp = String(crypto.randomInt(100000, 1000000));
      const rawToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + RESET_EXPIRY_MINUTES * 60 * 1000);

      // Store only SHA-256 hashes of the OTP and token in MongoDB
      await PasswordReset.create({
        userId: user._id,
        email: user.email,
        otpHash: sha256Hex(otp),
        tokenHash: sha256Hex(rawToken),
        expiresAt
      });

      const { appUrl } = getResendConfig();
      const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

      // Dispatch reset email without exposing account existence or provider internals
      await sendPasswordResetEmail({
        name: user.name,
        email: user.email,
        otp,
        resetUrl,
        expiresMinutes: RESET_EXPIRY_MINUTES
      }).catch((err) => {
        console.error('[Auth] Password reset email failed:', err.message);
      });
    }

    return res.json({ ok: true, message: genericMessage });
  } catch (e) {
    return next(e);
  }
});

// ----------------------------------------------------------------------------
// POST /api/auth/reset-password
// ----------------------------------------------------------------------------
router.post('/reset-password', resetPasswordLimiter, async (req, res, next) => {
  try {
    const body = plainObjectBody(req);
    const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
    const rawEmail = typeof body.email === 'string' ? body.email : '';
    const rawOtp = body.otp !== undefined && body.otp !== null ? String(body.otp).trim() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
    }

    const now = new Date();
    const invalidMsg = 'Invalid or expired reset code or link.';
    let matchedReset = null;

    // Path A: Reset using the single-use URL token (?token=...)
    if (rawToken) {
      if (!/^[a-f0-9]{64}$/i.test(rawToken)) {
        return res.status(400).json({ error: invalidMsg });
      }
      // Atomically mark the matching unused, non-expired token as used
      const tokenHash = sha256Hex(rawToken);
      matchedReset = await PasswordReset.findOneAndUpdate(
        {
          tokenHash,
          usedAt: null,
          expiresAt: { $gt: now }
        },
        { $set: { usedAt: now } },
        { new: false }
      );
    } else {
      // Path B: Reset using email + 6-digit OTP code
      const email = normalizeEmailAddress(rawEmail);
      if (!email || !/^\d{6}$/.test(rawOtp)) {
        return res.status(400).json({ error: 'Enter your email address and 6-digit reset code.' });
      }

      const candidate = await PasswordReset.findOne({
        email,
        usedAt: null,
        expiresAt: { $gt: now }
      }).sort({ createdAt: -1 });

      // Enforce maximum wrong-OTP attempts before locking out this reset request
      if (!candidate || candidate.attempts >= MAX_OTP_ATTEMPTS) {
        return res.status(400).json({ error: invalidMsg });
      }

      const submittedHash = sha256Hex(rawOtp);
      if (!timingSafeHexEqual(submittedHash, candidate.otpHash)) {
        const nextAttempts = candidate.attempts + 1;
        await PasswordReset.updateOne(
          { _id: candidate._id },
          {
            $inc: { attempts: 1 },
            ...(nextAttempts >= MAX_OTP_ATTEMPTS ? { $set: { usedAt: now } } : {})
          }
        );
        return res.status(400).json({ error: invalidMsg });
      }

      // Atomically claim the verified OTP record so concurrent requests cannot reuse it
      matchedReset = await PasswordReset.findOneAndUpdate(
        {
          _id: candidate._id,
          usedAt: null,
          expiresAt: { $gt: now },
          attempts: { $lt: MAX_OTP_ATTEMPTS }
        },
        { $set: { usedAt: now } },
        { new: false }
      );
    }

    if (!matchedReset) {
      return res.status(400).json({ error: invalidMsg });
    }

    // Re-hash the new password and record passwordChangedAt for auditability
    const passwordHash = await bcrypt.hash(newPassword, 12);
    const updatedUser = await User.findByIdAndUpdate(
      matchedReset.userId,
      { $set: { passwordHash, passwordChangedAt: now } },
      { new: true }
    );

    if (!updatedUser) {
      return res.status(400).json({ error: invalidMsg });
    }

    // Ensure no other reset tokens remain active for this user
    await PasswordReset.updateMany(
      { userId: updatedUser._id, usedAt: null },
      { $set: { usedAt: now } }
    );

    return res.json({
      ok: true,
      message: 'Password reset successful. You can now sign in with your new password.'
    });
  } catch (e) {
    return next(e);
  }
});

// ----------------------------------------------------------------------------
// GET & PUT /api/auth/preferences
// ----------------------------------------------------------------------------
router.get('/preferences', auth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.sub).lean();
    if (!user) return res.status(404).json({ error: 'User not found.' });
    return res.json({
      ok: true,
      emailPreferences: sanitizeEmailPreferences(user.emailPreferences)
    });
  } catch (e) {
    return next(e);
  }
});

router.put('/preferences', auth, async (req, res, next) => {
  try {
    const body = plainObjectBody(req);
    const update = {};

    if (body.notificationsEnabled !== undefined) {
      update['emailPreferences.notificationsEnabled'] = Boolean(body.notificationsEnabled);
    }
    if (body.loginNotifications !== undefined) {
      update['emailPreferences.loginNotifications'] = Boolean(body.loginNotifications);
    }
    if (body.lowStockAlerts !== undefined) {
      update['emailPreferences.lowStockAlerts'] = Boolean(body.lowStockAlerts);
    }
    if (body.expiryReminders !== undefined) {
      update['emailPreferences.expiryReminders'] = Boolean(body.expiryReminders);
    }
    if (body.reminderDays !== undefined) {
      const days = Number(body.reminderDays);
      if (![3, 7, 14, 30].includes(days)) {
        return res.status(400).json({ error: 'reminderDays must be 3, 7, 14, or 30.' });
      }
      update['emailPreferences.reminderDays'] = days;
    }

    if (Object.keys(update).length === 0) {
      return res.status(400).json({ error: 'Provide at least one preference field to update.' });
    }

    const user = await User.findByIdAndUpdate(
      req.user.sub,
      { $set: update },
      { new: true }
    );
    if (!user) return res.status(404).json({ error: 'User not found.' });

    return res.json({
      ok: true,
      emailPreferences: sanitizeEmailPreferences(user.emailPreferences)
    });
  } catch (e) {
    return next(e);
  }
});

// ----------------------------------------------------------------------------
// PUT /api/auth/profile
// ----------------------------------------------------------------------------
router.put('/profile', auth, async (req, res, next) => {
  try {
    const body = plainObjectBody(req);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const rawEmail = typeof body.email === 'string' ? body.email : '';
    const email = normalizeEmailAddress(rawEmail);

    if (name.length < 2 || name.length > 80 || hasControlChars(name) || !email || !isValidEmailAddress(rawEmail)) {
      return res.status(400).json({ error: 'Enter a valid name (at least 2 characters) and a valid email.' });
    }

    const duplicate = await User.findOne({ email, _id: { $ne: req.user.sub } });
    if (duplicate) {
      return res.status(409).json({ error: 'This email is already in use by another account.' });
    }

    const user = await User.findByIdAndUpdate(req.user.sub, { $set: { name, email } }, { new: true });
    if (!user) return res.status(404).json({ error: 'User not found.' });

    return res.json({
      ok: true,
      user: formatUserResponse(user)
    });
  } catch (e) {
    if (e && e.code === 11000) {
      return res.status(409).json({ error: 'This email is already in use by another account.' });
    }
    return next(e);
  }
});

module.exports = router;
