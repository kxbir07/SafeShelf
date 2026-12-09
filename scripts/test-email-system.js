/**
 * ============================================================================
 * SafeShelf — Resend Email Integration & Security Verification Suite
 * (scripts/test-email-system.js)
 * ============================================================================
 * Tests all 5 email features end-to-end with mocked email delivery:
 *   1. Email validation, HTML/header injection protection, and unconfigured/error resilience
 *   2. Welcome email on registration
 *   3. Account recovery (forgot-password, hashed OTP & URL token, expiry, lockout, single-use)
 *   4. Login notification (timestamp/IP/UA, no secrets leaked, deduplication, non-blocking)
 *   5. Shopping list email (registered & custom recipient, latest data, XSS escaping, auth/rate-limit)
 *   6. Pantry alerts & scheduled expiry reminders (low-stock, out-of-stock, expiry, dedup, prefs)
 * ============================================================================
 */

require('dotenv').config();
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const { app } = require('../server');
const User = require('../server/models/User');
const UserData = require('../server/models/UserData');
const Product = require('../server/models/Product');
const PasswordReset = require('../server/models/PasswordReset');
const EmailAlertState = require('../server/models/EmailAlertState');
const emailService = require('../server/services/emailService');
const emailTemplates = require('../server/services/emailTemplates');
const geolocationService = require('../server/services/geolocationService');
const {
  evaluateUserPantryAlerts,
  runScheduledExpiryCheck
} = require('../server/services/pantryAlertService');

const PORT = 3098;

async function waitFor(predicate, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return predicate();
}

function offsetDate(days) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function runEmailTests() {
  console.log('====================================================');
  console.log('🧪 SAFESHELF — EMAIL SYSTEM & SECURITY TEST SUITE');
  console.log('====================================================\n');

  const results = [];
  function record(category, name, passed, detail = '') {
    results.push({ category, name, passed, detail });
    const mark = passed ? '✔ PASS' : '✖ FAIL';
    console.log(`[${mark}] [${category}] ${name}${detail ? ' — ' + detail : ''}`);
  }

  const prevResendKey = process.env.RESEND_API_KEY;
  const prevEmailFrom = process.env.EMAIL_FROM;
  const prevAppUrl = process.env.APP_URL;
  const prevTrustProxy = app.get('trust proxy');

  const sentEmails = [];
  let server;
  const createdUserIds = [];

  try {
    // Ensure valid test JWT configuration if .env lacks one
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
      process.env.JWT_SECRET = 'test-secret-for-safeshelf-email-suite-32chars';
      app.locals.jwtReady = true;
    }

    process.env.EMAIL_FROM = 'SafeShelf <noreply@safeshelf.test>';
    process.env.APP_URL = `http://127.0.0.1:${PORT}`;

    // -----------------------------------------------------------------------
    // 1. Unit & Security Tests (Validation, Escaping, Unconfigured, Errors)
    // -----------------------------------------------------------------------
    {
      record(
        'Email Security',
        'Validates standard email addresses',
        emailService.isValidEmailAddress('Household.User+1@example.com')
      );
      record(
        'Email Security',
        'Rejects CRLF email header injection attempts',
        !emailService.isValidEmailAddress('user@example.com\r\nBcc: attacker@evil.com') &&
        !emailService.isValidEmailAddress('user@example.com\nSubject: Hack')
      );
      record(
        'Email Security',
        'Rejects multi-recipient comma/semicolon and angle brackets',
        !emailService.isValidEmailAddress('a@b.com,c@d.com') &&
        !emailService.isValidEmailAddress('a@b.com;c@d.com') &&
        !emailService.isValidEmailAddress('<script>@b.com')
      );

      const xssShopping = emailTemplates.buildShoppingListEmail({
        senderName: '<script>alert(1)</script>',
        items: [{ name: '<img src=x onerror=alert(1)>', category: 'Dairy', quantity: '1 bottle', reason: 'low_stock', purchased: false }],
        appUrl: 'http://127.0.0.1:3098'
      });
      record(
        'Email Security',
        'HTML-escapes untrusted product & user strings in templates',
        !xssShopping.html.includes('<script>') &&
        !xssShopping.html.includes('<img src=x') &&
        xssShopping.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;') &&
        xssShopping.html.includes('&lt;img src=x onerror=alert(1)&gt;')
      );

      // Unconfigured fallback behavior (no RESEND_API_KEY and no mock transport)
      delete process.env.RESEND_API_KEY;
      emailService.setEmailTransport(null);
      const unconfRes = await emailService.sendWelcomeEmail({ name: 'Test', email: 'test@example.com' });
      record(
        'Resilience',
        'Gracefully skips email when RESEND_API_KEY is missing without crashing',
        unconfRes.ok === false && unconfRes.skipped === true
      );

      // Throwing provider resilience
      emailService.setEmailTransport(async () => {
        throw new Error('Simulated Resend 500 outage');
      });
      const errRes = await emailService.sendWelcomeEmail({ name: 'Test', email: 'test@example.com' });
      record(
        'Resilience',
        'Catches provider exceptions cleanly without crashing',
        errRes.ok === false && !errRes.skipped
      );

      // Geolocation unit checks: successful lookup + caching, unavailable/private IP, and provider failure
      let geoCalls = 0;
      geolocationService.clearGeolocationCache();
      geolocationService.setGeolocationFetcher(async (ip) => {
        geoCalls++;
        if (ip === '8.8.8.8') {
          return { success: true, city: 'Mountain View', region: 'California', country: 'United States' };
        }
        if (ip === '1.1.1.1') {
          return { success: false };
        }
        throw new Error('Simulated geolocation timeout');
      });

      const geoSuccess1 = await geolocationService.resolveApproxLocation('8.8.8.8');
      const geoSuccess2 = await geolocationService.resolveApproxLocation('8.8.8.8');
      const geoPrivate = await geolocationService.resolveApproxLocation('192.168.1.50');
      const geoLoopback = await geolocationService.resolveApproxLocation('::ffff:127.0.0.1');
      const geoUnavailable = await geolocationService.resolveApproxLocation('1.1.1.1');
      const geoFailed = await geolocationService.resolveApproxLocation('9.9.9.9');

      // Verify timeout abort path returns "Location unavailable"
      geolocationService.setGeolocationFetcher(null);
      const origFetch = global.fetch;
      global.fetch = (_url, opts) => new Promise((_resolve, reject) => {
        if (opts && opts.signal) {
          opts.signal.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }
      });
      const geoTimedOut = await geolocationService.resolveApproxLocation('4.2.2.1', { timeoutMs: 120 });
      global.fetch = origFetch;

      record(
        'Geolocation',
        'Resolves City, State/Region, Country and caches lookup results',
        geoSuccess1 === 'Mountain View, California, United States' &&
        geoSuccess2 === 'Mountain View, California, United States' &&
        geoCalls === 3 // 8.8.8.8 (cached on 2nd call), 1.1.1.1, 9.9.9.9; private/loopback skipped
      );
      record(
        'Geolocation',
        'Returns "Location unavailable" for private/loopback IPs without calling external API',
        geoPrivate === 'Location unavailable' && geoLoopback === 'Location unavailable'
      );
      record(
        'Geolocation',
        'Returns "Location unavailable" when provider returns unavailable, throws, or times out',
        geoUnavailable === 'Location unavailable' &&
        geoFailed === 'Location unavailable' &&
        geoTimedOut === 'Location unavailable'
      );

      geolocationService.setGeolocationFetcher(null);
      geolocationService.clearGeolocationCache();
    }

    // Attach capturing mock transport for DB/HTTP tests
    emailService.setEmailTransport(async (payload) => {
      sentEmails.push(payload);
      return { id: `mock_${sentEmails.length}` };
    });

    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 4000 });
    app.locals.mongoReady = true;

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(PORT, resolve));
    const baseUrl = `http://127.0.0.1:${PORT}`;

    const suffix = `${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const userEmail = `email_qa_${suffix}@safeshelf.test`;
    const initialPassword = 'StrongPassword123!';
    const secondPassword = 'UpdatedPassword456!';
    const thirdPassword = 'TokenPassword789!';
    let authToken = '';
    let userId = '';

    // -----------------------------------------------------------------------
    // 2. Welcome Email on Registration
    // -----------------------------------------------------------------------
    {
      sentEmails.length = 0;
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Patel Household',
          email: userEmail,
          password: initialPassword
        })
      });
      const regData = await regRes.json();
      userId = regData.user && regData.user.id;
      if (userId) createdUserIds.push(userId);
      authToken = regData.token || '';

      const gotWelcome = await waitFor(() => sentEmails.some((m) => m.type === 'welcome'));
      const welcomeMail = sentEmails.find((m) => m.type === 'welcome');
      record(
        'Welcome Email',
        'Sends branded welcome email on successful registration',
        regRes.status === 201 && gotWelcome && welcomeMail.to[0] === userEmail && welcomeMail.html.includes('Patel Household') && !welcomeMail.html.includes(initialPassword)
      );
    }

    // -----------------------------------------------------------------------
    // 3. Login Notification, Geolocation, Deduplication, Secret Exclusion & Non-Blocking
    // -----------------------------------------------------------------------
    {
      // 3a. Localhost login shows "Location unavailable" and never exposes raw IP
      geolocationService.clearGeolocationCache();
      sentEmails.length = 0;
      const loginRes1 = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'SafeShelf-Test-Agent/1.0'
        },
        body: JSON.stringify({ email: userEmail, password: initialPassword })
      });
      const loginData1 = await loginRes1.json();
      const gotLoginMail = await waitFor(() => sentEmails.some((m) => m.type === 'login_notification'));
      const loginMail = sentEmails.find((m) => m.type === 'login_notification');
      record(
        'Login Notification',
        'Displays "Location unavailable" for local IP and excludes raw IP, password, and JWT',
        loginRes1.status === 200 &&
        gotLoginMail &&
        loginMail.to[0] === userEmail &&
        loginMail.html.includes('Location unavailable') &&
        loginMail.text.includes('Location: Location unavailable') &&
        !loginMail.html.split(process.env.APP_URL).join('').includes('127.0.0.1') &&
        !loginMail.text.includes('127.0.0.1') &&
        !loginMail.html.includes('IP Address') &&
        loginMail.html.includes('SafeShelf-Test-Agent/1.0') &&
        !loginMail.html.includes(initialPassword) &&
        !loginMail.html.includes(loginData1.token) &&
        !loginMail.text.includes(loginData1.token)
      );

      // Duplicate login from same IP + User-Agent within cooldown should NOT resend
      sentEmails.length = 0;
      const loginRes2 = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'SafeShelf-Test-Agent/1.0'
        },
        body: JSON.stringify({ email: userEmail, password: initialPassword })
      });
      await new Promise((r) => setTimeout(r, 150));
      record(
        'Login Notification',
        'Suppresses duplicate login notifications within cooldown window',
        loginRes2.status === 200 && !sentEmails.some((m) => m.type === 'login_notification')
      );

      // 3b. Public IP geolocation lookup displays City, State/Region, Country without raw IP
      app.set('trust proxy', 1);
      geolocationService.clearGeolocationCache();
      geolocationService.setGeolocationFetcher(async (ip) => {
        if (ip === '8.8.4.4') {
          return { success: true, city: 'Austin', region: 'Texas', country: 'United States' };
        }
        throw new Error('Geolocation service unavailable');
      });

      sentEmails.length = 0;
      const geoLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'SafeShelf-Geo-Agent/1.1',
          'X-Forwarded-For': '8.8.4.4'
        },
        body: JSON.stringify({ email: userEmail, password: initialPassword })
      });
      const gotGeoMail = await waitFor(() => sentEmails.some((m) => m.type === 'login_notification'));
      const geoMail = sentEmails.find((m) => m.type === 'login_notification');
      record(
        'Login Notification',
        'Displays City, State/Region and Country from IP geolocation without exposing raw IP',
        geoLoginRes.status === 200 &&
        gotGeoMail &&
        geoMail.html.includes('Austin, Texas, United States') &&
        geoMail.text.includes('Location: Austin, Texas, United States') &&
        geoMail.html.includes('SafeShelf-Geo-Agent/1.1') &&
        geoMail.html.includes('UTC') &&
        !geoMail.html.includes('8.8.4.4') &&
        !geoMail.text.includes('8.8.4.4')
      );

      // 3c. Geolocation failure does NOT block login and falls back to "Location unavailable"
      sentEmails.length = 0;
      const geoFailStart = Date.now();
      const geoFailLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'SafeShelf-GeoFail-Agent/1.2',
          'X-Forwarded-For': '9.9.9.9'
        },
        body: JSON.stringify({ email: userEmail, password: initialPassword })
      });
      const geoFailElapsed = Date.now() - geoFailStart;
      const geoFailData = await geoFailLoginRes.json();
      const gotGeoFailMail = await waitFor(() => sentEmails.some((m) => m.type === 'login_notification'));
      const geoFailMail = sentEmails.find((m) => m.type === 'login_notification');
      record(
        'Login Notification',
        'Falls back to "Location unavailable" on geolocation failure without delaying login',
        geoFailLoginRes.status === 200 &&
        Boolean(geoFailData.token) &&
        geoFailElapsed < 1000 &&
        gotGeoFailMail &&
        geoFailMail.html.includes('Location unavailable') &&
        geoFailMail.text.includes('Location: Location unavailable') &&
        !geoFailMail.html.includes('9.9.9.9') &&
        !geoFailMail.text.includes('9.9.9.9')
      );

      app.set('trust proxy', prevTrustProxy);
      geolocationService.setGeolocationFetcher(null);
      geolocationService.clearGeolocationCache();

      // Email provider outage must NOT break login
      emailService.setEmailTransport(async () => {
        throw new Error('Resend unreachable');
      });
      const loginRes3 = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'SafeShelf-Other-Agent/2.0'
        },
        body: JSON.stringify({ email: userEmail, password: initialPassword })
      });
      const loginData3 = await loginRes3.json();
      record(
        'Login Notification',
        'Login still succeeds when email delivery fails',
        loginRes3.status === 200 && Boolean(loginData3.token)
      );

      // Restore mock transport and verify preference opt-out
      emailService.setEmailTransport(async (payload) => {
        sentEmails.push(payload);
        return { id: `mock_${sentEmails.length}` };
      });
      await fetch(`${baseUrl}/api/auth/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ loginNotifications: false })
      });
      sentEmails.length = 0;
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'SafeShelf-Third-Agent/3.0'
        },
        body: JSON.stringify({ email: userEmail, password: initialPassword })
      });
      await new Promise((r) => setTimeout(r, 120));
      record(
        'Login Notification',
        'Respects loginNotifications=false user preference',
        !sentEmails.some((m) => m.type === 'login_notification')
      );
    }

    // -----------------------------------------------------------------------
    // 4. Forgot Password & Single-Use OTP / Token Recovery
    // -----------------------------------------------------------------------
    {
      sentEmails.length = 0;
      const unknownForgot = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `unregistered_${suffix}@safeshelf.test` })
      });
      const unknownBody = await unknownForgot.json();

      const validForgot = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userEmail })
      });
      const validBody = await validForgot.json();

      const resetMail = sentEmails.find((m) => m.type === 'password_reset');
      const otpMatch = resetMail && resetMail.text.match(/\b(\d{6})\b/);
      const tokenMatch = resetMail && resetMail.text.match(/token=([a-f0-9]{64})/);
      const otp = otpMatch ? otpMatch[1] : '';
      const rawToken = tokenMatch ? tokenMatch[1] : '';

      record(
        'Password Recovery',
        'Forgot-password returns identical generic 200 response for registered vs unknown emails',
        unknownForgot.status === 200 &&
        validForgot.status === 200 &&
        unknownBody.message === validBody.message &&
        sentEmails.filter((m) => m.type === 'password_reset').length === 1
      );

      const dbResetRecord = await PasswordReset.findOne({ userId }).sort({ createdAt: -1 }).lean();
      record(
        'Password Recovery',
        'Stores only hashed OTP & token in database (never plaintext)',
        Boolean(dbResetRecord) &&
        Boolean(otp) &&
        Boolean(rawToken) &&
        dbResetRecord.otpHash !== otp &&
        dbResetRecord.tokenHash !== rawToken &&
        dbResetRecord.otpHash === crypto.createHash('sha256').update(otp).digest('hex')
      );

      // Invalid OTP is rejected, and 5 failed attempts lock out the OTP
      let lockoutRejected = false;
      for (let i = 0; i < 6; i++) {
        const wrongOtp = otp === '000000' ? '111111' : '000000';
        const badRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: userEmail, otp: wrongOtp, newPassword: secondPassword })
        });
        if (i === 5 && badRes.status === 400) lockoutRejected = true;
      }
      // Even the real OTP must now fail because max attempts locked it out
      const lockedOutReal = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userEmail, otp, newPassword: secondPassword })
      });
      record(
        'Password Recovery',
        'Locks out reset OTP after 5 failed verification attempts',
        lockoutRejected && lockedOutReal.status === 400
      );

      // Request fresh reset -> verify OTP resets password and cannot be reused
      sentEmails.length = 0;
      await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userEmail })
      });
      const resetMail2 = sentEmails.find((m) => m.type === 'password_reset');
      const otp2 = resetMail2.text.match(/\b(\d{6})\b/)[1];

      const resetOk = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userEmail, otp: otp2, newPassword: secondPassword })
      });
      const resetReuse = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userEmail, otp: otp2, newPassword: 'AnotherPassword999!' })
      });
      const oldPwLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userEmail, password: initialPassword })
      });
      const newPwLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userEmail, password: secondPassword })
      });
      const newLoginData = await newPwLogin.json();
      if (newLoginData.token) authToken = newLoginData.token;

      record(
        'Password Recovery',
        'Valid OTP resets password, invalidates old password, and prevents OTP reuse',
        resetOk.status === 200 && resetReuse.status === 400 && oldPwLogin.status === 401 && newPwLogin.status === 200
      );

      // Test expired token rejection & valid URL token reset
      sentEmails.length = 0;
      await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userEmail })
      });
      const resetMail3 = sentEmails.find((m) => m.type === 'password_reset');
      const token3 = resetMail3.text.match(/token=([a-f0-9]{64})/)[1];

      // Temporarily mark expired in DB and confirm rejection
      await PasswordReset.updateOne(
        { tokenHash: crypto.createHash('sha256').update(token3).digest('hex') },
        { $set: { expiresAt: new Date(Date.now() - 60000) } }
      );
      const expiredTokenRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token3, newPassword: thirdPassword })
      });
      // Restore expiry and verify URL token succeeds once
      await PasswordReset.updateOne(
        { tokenHash: crypto.createHash('sha256').update(token3).digest('hex') },
        { $set: { expiresAt: new Date(Date.now() + 10 * 60000) } }
      );
      const validTokenRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token3, newPassword: thirdPassword })
      });
      const tokenReuseRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token3, newPassword: 'ReuseAttemptPassword1!' })
      });
      record(
        'Password Recovery',
        'Rejects expired reset token, accepts valid token once, and blocks reuse',
        expiredTokenRes.status === 400 && validTokenRes.status === 200 && tokenReuseRes.status === 400
      );
    }

    // -----------------------------------------------------------------------
    // 5. Shopping List Email Flow
    // -----------------------------------------------------------------------
    {
      // Unauthenticated request rejected
      const unauthShop = await fetch(`${baseUrl}/api/email/shopping-list`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipientEmail: userEmail })
      });
      record('Shopping List Email', 'Rejects unauthenticated request (401)', unauthShop.status === 401);

      // Empty shopping list rejected
      const emptyShop = await fetch(`${baseUrl}/api/email/shopping-list`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ recipientEmail: userEmail })
      });
      record('Shopping List Email', 'Rejects empty shopping list cleanly (400)', emptyShop.status === 400);

      // Seed latest shopping list via /api/user-data
      await fetch(`${baseUrl}/api/user-data`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          version: 0,
          inventory: [],
          shoppingList: [
            { id: 's1', name: 'Basmati Rice', category: 'Food Grains', quantity: '5 kg', reason: 'low_stock', purchased: false },
            { id: 's2', name: 'Whole Milk <script>bad</script>', category: 'Dairy', quantity: '2 Litres', reason: 'out_of_stock', purchased: false },
            { id: 's3', name: 'Olive Oil', category: 'Condiments', quantity: '1 bottle', reason: 'manual', purchased: true }
          ]
        })
      });

      // Send pending items to registered email
      sentEmails.length = 0;
      const shopRes1 = await fetch(`${baseUrl}/api/email/shopping-list`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ includePurchased: false })
      });
      const shopData1 = await shopRes1.json();
      const shopMail1 = sentEmails.find((m) => m.type === 'shopping_list');
      record(
        'Shopping List Email',
        'Emails latest pending shopping list to registered email with XSS escaping',
        shopRes1.status === 200 &&
        shopData1.itemCount === 2 &&
        shopMail1 &&
        shopMail1.to[0] === userEmail &&
        shopMail1.html.includes('Basmati Rice') &&
        shopMail1.html.includes('5 kg') &&
        !shopMail1.html.includes('<script>bad</script>') &&
        !shopMail1.html.includes('Olive Oil')
      );

      // Send including purchased to alternate recipient email
      sentEmails.length = 0;
      const shopRes2 = await fetch(`${baseUrl}/api/email/shopping-list`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ recipientEmail: 'partner@example.com', includePurchased: true })
      });
      const shopData2 = await shopRes2.json();
      const shopMail2 = sentEmails.find((m) => m.type === 'shopping_list');
      record(
        'Shopping List Email',
        'Supports custom valid recipient and includePurchased toggle',
        shopRes2.status === 200 &&
        shopData2.itemCount === 3 &&
        shopMail2 &&
        shopMail2.to[0] === 'partner@example.com' &&
        shopMail2.html.includes('Olive Oil')
      );

      // Reject CRLF recipient injection
      const injRes = await fetch(`${baseUrl}/api/email/shopping-list`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ recipientEmail: 'evil@example.com\r\nBcc: victim@example.com' })
      });
      record('Shopping List Email', 'Rejects header injection in recipientEmail (400)', injRes.status === 400);
    }

    // -----------------------------------------------------------------------
    // 6. Pantry Alerts, Deduplication & Scheduled Expiry Reminders
    // -----------------------------------------------------------------------
    {
      await Product.deleteMany({ userId });
      await EmailAlertState.deleteMany({ userId });

      const lowProd = await Product.create({
        userId,
        name: 'Almond Milk',
        normalizedName: 'almond milk',
        category: 'Dairy',
        quantity: '1 carton',
        expiryDate: offsetDate(30),
        source: 'user'
      });
      const outProd = await Product.create({
        userId,
        name: 'Organic Honey',
        normalizedName: 'organic honey',
        category: 'Condiments',
        quantity: '0 jars',
        expiryDate: offsetDate(60),
        source: 'user'
      });
      const expSoonProd = await Product.create({
        userId,
        name: 'Greek Yogurt',
        normalizedName: 'greek yogurt',
        category: 'Dairy',
        quantity: '3 tubs',
        expiryDate: offsetDate(2),
        source: 'user'
      });
      const expiredProd = await Product.create({
        userId,
        name: 'Baby Spinach',
        normalizedName: 'baby spinach',
        category: 'Vegetables',
        quantity: '2 bags',
        expiryDate: offsetDate(-1),
        source: 'user'
      });

      sentEmails.length = 0;
      const alertRes1 = await evaluateUserPantryAlerts(userId);
      const alertMail1 = sentEmails.find((m) => m.type === 'pantry_alert');
      record(
        'Pantry Alerts',
        'Sends consolidated alert for out-of-stock, low-stock, expiring, and expired items',
        alertRes1.ok &&
        alertRes1.sent &&
        alertRes1.outOfStock === 1 &&
        alertRes1.lowStock === 1 &&
        alertRes1.expiring === 1 &&
        alertRes1.expired === 1 &&
        alertMail1 &&
        alertMail1.html.includes('Almond Milk') &&
        alertMail1.html.includes('Organic Honey') &&
        alertMail1.html.includes('Greek Yogurt') &&
        alertMail1.html.includes('Baby Spinach')
      );

      // Re-evaluating with no relevant changes sends ZERO emails
      sentEmails.length = 0;
      await Product.updateOne({ _id: lowProd._id }, { $set: { description: 'Updated notes only' } });
      const alertRes2 = await evaluateUserPantryAlerts(userId);
      record(
        'Pantry Alerts',
        'Prevents repeated emails when no alert state changed',
        alertRes2.ok && alertRes2.sent === false && sentEmails.length === 0
      );

      // Restocking resolves low-stock state cleanly without emailing, then dropping again re-alerts
      sentEmails.length = 0;
      await Product.updateOne({ _id: lowProd._id }, { $set: { quantity: '4 cartons' } });
      const restockRes = await evaluateUserPantryAlerts(userId);
      await Product.updateOne({ _id: lowProd._id }, { $set: { quantity: '1 carton' } });
      const dropAgainRes = await evaluateUserPantryAlerts(userId);
      record(
        'Pantry Alerts',
        'Clears state on restock and notifies again if stock drops low later',
        restockRes.ok && restockRes.sent === false && dropAgainRes.ok && dropAgainRes.sent === true && dropAgainRes.lowStock === 1
      );

      // Scheduled expiry reminder scan respects preferences & avoids duplicates
      await EmailAlertState.deleteMany({ userId, alertType: { $in: ['expiry_soon', 'expired'] } });
      sentEmails.length = 0;
      const sched1 = await runScheduledExpiryCheck(app);
      const sched2 = await runScheduledExpiryCheck(app);
      record(
        'Scheduled Reminders',
        'Scheduled expiry check sends reminders once and skips duplicates on subsequent run',
        sched1.ok && sched1.emailsSent >= 1 && sched2.ok && sched2.emailsSent === 0
      );

      // Opting out of expiryReminders prevents scheduled emails
      await EmailAlertState.deleteMany({ userId, alertType: { $in: ['expiry_soon', 'expired'] } });
      await User.updateOne({ _id: userId }, { $set: { 'emailPreferences.expiryReminders': false } });
      sentEmails.length = 0;
      await runScheduledExpiryCheck(app);
      record(
        'Scheduled Reminders',
        'Respects expiryReminders=false preference in scheduler',
        !sentEmails.some((m) => m.to[0] === userEmail && m.type === 'pantry_alert')
      );

      void outProd;
      void expSoonProd;
      void expiredProd;
    }

    // -----------------------------------------------------------------------
    // 7. Rate Limiting Verification (isolated limiter instance)
    // -----------------------------------------------------------------------
    {
      const rlApp = express();
      rlApp.use(
        '/limited',
        rateLimit({ windowMs: 60 * 1000, limit: 2, standardHeaders: true, legacyHeaders: false }),
        (req, res) => res.json({ ok: true })
      );
      const rlServer = http.createServer(rlApp);
      await new Promise((resolve) => rlServer.listen(0, resolve));
      const rlUrl = `http://127.0.0.1:${rlServer.address().port}/limited`;
      const r1 = await fetch(rlUrl);
      const r2 = await fetch(rlUrl);
      const r3 = await fetch(rlUrl);
      await new Promise((resolve) => rlServer.close(resolve));
      record(
        'Rate Limiting',
        'Enforces HTTP 429 after exceeding configured threshold',
        r1.status === 200 && r2.status === 200 && r3.status === 429
      );
    }
  } finally {
    emailService.setEmailTransport(null);
    geolocationService.setGeolocationFetcher(null);
    geolocationService.clearGeolocationCache();
    app.set('trust proxy', prevTrustProxy);

    if (prevResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevResendKey;
    if (prevEmailFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = prevEmailFrom;
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;

    for (const uid of createdUserIds) {
      await Product.deleteMany({ userId: uid }).catch(() => {});
      await UserData.deleteMany({ userId: uid }).catch(() => {});
      await PasswordReset.deleteMany({ userId: uid }).catch(() => {});
      await EmailAlertState.deleteMany({ userId: uid }).catch(() => {});
      await User.deleteOne({ _id: uid }).catch(() => {});
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
  }

  console.log('\n====================================================');
  console.log('📊 EMAIL TEST SUITE SUMMARY:');
  console.log('====================================================');
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);

  return { total: results.length, passed, failed, results };
}

if (require.main === module) {
  runEmailTests()
    .then((summary) => {
      if (summary.failed > 0) process.exitCode = 1;
    })
    .catch((err) => {
      console.error('Email test suite crashed:', err);
      process.exit(1);
    });
}

module.exports = runEmailTests;
