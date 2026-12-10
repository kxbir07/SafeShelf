/**
 * ============================================================================
 * SafeShelf — Centralized Resend Email Service (server/services/emailService.js)
 * ============================================================================
 * Purpose:
 *   Provides a single, server-only email delivery layer powered by Resend.
 *
 * Security & Reliability:
 *   - RESEND_API_KEY stays exclusively on the server and is never exposed to clients.
 *   - Strict email address and header validation prevents email/CRLF injection.
 *   - Provider errors are caught and logged without crashing the Express app.
 *   - Supports a test transport hook via setEmailTransport() for automated tests.
 * ============================================================================
 */

const { Resend } = require('resend');
const {
  stripControlChars,
  safeAppUrl,
  buildWelcomeEmail,
  buildPasswordResetEmail,
  buildLoginNotificationEmail,
  buildShoppingListEmail,
  buildPantryAlertEmail
} = require('./emailTemplates');

const EMAIL_PATTERN = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

let cachedApiKey = '';
let cachedClient = null;
let customTransport = null;

/**
 * Validates that an email string is a single, well-formed address without
 * control characters, line breaks, or multiple recipients.
 */
// Reject angle brackets, commas, semicolons, and line breaks to block multi-recipient or header injection
function isValidEmailAddress(email) {
  if (typeof email !== 'string') return false;
  if (/[\r\n\0,;<>]/.test(email)) return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return EMAIL_PATTERN.test(trimmed);
}

function normalizeEmailAddress(email) {
  if (!isValidEmailAddress(email)) return '';
  return email.trim().toLowerCase();
}

function isValidFromAddress(fromValue) {
  if (typeof fromValue !== 'string') return false;
  if (/[\r\n\0]/.test(fromValue)) return false;
  const trimmed = fromValue.trim();
  if (!trimmed || trimmed.length > 320) return false;

  const angleMatch = /^[^<>]{1,100}<([^<>]+)>$/.exec(trimmed);
  if (angleMatch) {
    return isValidEmailAddress(angleMatch[1]);
  }
  return isValidEmailAddress(trimmed);
}

// Reads Resend configuration from env vars and rejects unreplaced placeholder keys
function getResendConfig() {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.EMAIL_FROM || '').trim() || 'SafeShelf <onboarding@resend.dev>';
  const appUrl = safeAppUrl(process.env.APP_URL || 'http://localhost:3000');

  const hasValidKey = Boolean(
    apiKey &&
    !/^(re_your|your_|replace-with|changeme|placeholder)/i.test(apiKey)
  );
  const hasValidFrom = isValidFromAddress(from);

  return {
    apiKey,
    from,
    appUrl,
    configured: hasValidKey && hasValidFrom
  };
}

function isEmailConfigured() {
  if (typeof customTransport === 'function') return true;
  return getResendConfig().configured;
}

// Reuses the Resend SDK client until the configured API key changes
function getResendClient(apiKey) {
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new Resend(apiKey);
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

/**
 * Allows automated tests to intercept email delivery without calling live Resend APIs.
 * Pass `null` to restore normal Resend SDK behavior.
 */
function setEmailTransport(transportFn) {
  customTransport = typeof transportFn === 'function' ? transportFn : null;
}

// Masks local-part characters so logs stay useful without leaking full email addresses
function maskEmailForLog(email) {
  const parts = String(email || '').split('@');
  if (parts.length !== 2) return '***';
  const local = parts[0];
  const prefix = local.length <= 2 ? local.charAt(0) : local.slice(0, 2);
  return `${prefix}***@${parts[1]}`;
}

/**
 * Low-level Resend send wrapper with strict validation and non-throwing error handling.
 */
async function sendEmail({ to, subject, html, text, type = 'general' }) {
  const normalizedTo = normalizeEmailAddress(to);
  if (!normalizedTo) {
    return { ok: false, invalidRecipient: true, error: 'Invalid recipient email address.' };
  }

  const cleanSubject = stripControlChars(subject);
  if (!cleanSubject) {
    return { ok: false, error: 'Email subject cannot be empty.' };
  }

  const config = getResendConfig();
  if (!isValidFromAddress(config.from)) {
    console.warn(`[EmailService] Invalid EMAIL_FROM configuration; skipping ${type} email.`);
    return { ok: false, skipped: true, reason: 'Email sender address is invalid.' };
  }

  const payload = {
    from: config.from,
    to: [normalizedTo],
    subject: cleanSubject,
    html: String(html || ''),
    text: String(text || '')
  };

  // Use test transport hook when registered by automated test suites
  if (typeof customTransport === 'function') {
    try {
      const result = await customTransport({ ...payload, type });
      const id = (result && (result.id || (result.data && result.data.id))) || `mock_${Date.now()}`;
      if (result && result.error) {
        const errMsg = result.error.message || 'Mock email transport error';
        console.error(`[EmailService] ${type} email failed (${maskEmailForLog(normalizedTo)}): ${errMsg}`);
        return { ok: false, error: 'Email delivery failed.' };
      }
      return { ok: true, id, recipient: normalizedTo };
    } catch (err) {
      console.error(`[EmailService] ${type} email transport error (${maskEmailForLog(normalizedTo)}): ${err.message}`);
      return { ok: false, error: 'Email delivery failed.' };
    }
  }

  // Skip cleanly instead of throwing if RESEND_API_KEY has not been configured
  if (!config.configured) {
    console.warn(`[EmailService] RESEND_API_KEY is not configured; skipped ${type} email to ${maskEmailForLog(normalizedTo)}.`);
    return { ok: false, skipped: true, reason: 'Email service is not configured.' };
  }

  try {
    const client = getResendClient(config.apiKey);
    const { data, error } = await client.emails.send(payload);
    if (error) {
      console.error(`[EmailService] Resend rejected ${type} email to ${maskEmailForLog(normalizedTo)}:`, error.message || error.name || 'Unknown provider error');
      return { ok: false, error: 'Email provider rejected the message.' };
    }
    const id = data && data.id ? data.id : null;
    console.log(`[EmailService] Sent ${type} email to ${maskEmailForLog(normalizedTo)} (id=${id || 'n/a'})`);
    return { ok: true, id, recipient: normalizedTo };
  } catch (err) {
    console.error(`[EmailService] Resend exception on ${type} email to ${maskEmailForLog(normalizedTo)}:`, err.message);
    return { ok: false, error: 'Email service request failed.' };
  }
}

// High-level transactional email helpers called by auth, shopping-list, and pantry-alert flows
async function sendWelcomeEmail({ name, email }) {
  const { appUrl } = getResendConfig();
  const rendered = buildWelcomeEmail({ name, email, appUrl });
  return sendEmail({ to: email, ...rendered, type: 'welcome' });
}

async function sendPasswordResetEmail({ name, email, otp, resetUrl, expiresMinutes = 15 }) {
  const { appUrl } = getResendConfig();
  const rendered = buildPasswordResetEmail({ name, otp, resetUrl, expiresMinutes, appUrl });
  return sendEmail({ to: email, ...rendered, type: 'password_reset' });
}

async function sendLoginNotificationEmail({ name, email, timestamp, location, userAgent }) {
  const { appUrl } = getResendConfig();
  const rendered = buildLoginNotificationEmail({
    name,
    email,
    timestamp,
    location,
    userAgent,
    appUrl
  });
  return sendEmail({ to: email, ...rendered, type: 'login_notification' });
}

async function sendShoppingListEmail({ to, senderName, items, includePurchased = false, generatedAt }) {
  const { appUrl } = getResendConfig();
  const rendered = buildShoppingListEmail({
    senderName,
    items,
    includePurchased,
    appUrl,
    generatedAt
  });
  return sendEmail({ to, ...rendered, type: 'shopping_list' });
}

async function sendPantryAlertEmail({
  to,
  name,
  outOfStockItems = [],
  lowStockItems = [],
  expiringItems = [],
  expiredItems = [],
  reminderDays = 7
}) {
  const { appUrl } = getResendConfig();
  const rendered = buildPantryAlertEmail({
    name,
    outOfStockItems,
    lowStockItems,
    expiringItems,
    expiredItems,
    reminderDays,
    appUrl
  });
  return sendEmail({ to, ...rendered, type: 'pantry_alert' });
}

module.exports = {
  isValidEmailAddress,
  normalizeEmailAddress,
  isValidFromAddress,
  getResendConfig,
  isEmailConfigured,
  setEmailTransport,
  sendEmail,
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendLoginNotificationEmail,
  sendShoppingListEmail,
  sendPantryAlertEmail
};
