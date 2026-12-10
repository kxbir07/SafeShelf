/**
 * ============================================================================
 * SafeShelf — Reusable Email Templates (server/services/emailTemplates.js)
 * ============================================================================
 * Generates SafeShelf-branded HTML and plain-text email payloads for:
 *   1. Welcome email after registration
 *   2. Password recovery (OTP + single-use reset link)
 *   3. Login security notification
 *   4. Household shopping list email
 *   5. Pantry alerts (low-stock, out-of-stock, expiry & expired reminders)
 *
 * Security:
 *   - All user-supplied or database values are escaped with escapeHtml() before
 *     HTML interpolation to prevent HTML/XSS injection.
 *   - Subjects are sanitized with stripControlChars() to prevent header injection.
 * ============================================================================
 */

// Escapes HTML special characters to neutralize XSS in interpolated email markup
function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

// Replaces CR/LF/NULL bytes with spaces so email subjects cannot inject extra headers
function stripControlChars(value) {
  return String(value == null ? '' : value).replace(/[\r\n\0]+/g, ' ').trim();
}

// Ensures CTA links always use an http/https origin and falls back to localhost if invalid
function safeAppUrl(appUrl) {
  const fallback = 'http://localhost:3000';
  const raw = String(appUrl || fallback).trim();
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    }
  } catch (_) {}
  return fallback;
}

// Wraps every email body in SafeShelf's shared responsive HTML table layout
function renderLayout({ eyebrow, title, preheader, bodyHtml, appUrl, footerNote }) {
  const baseUrl = safeAppUrl(appUrl);
  const safeEyebrow = escapeHtml(eyebrow || 'SafeShelf');
  const safeTitle = escapeHtml(title || 'SafeShelf Notification');
  const safePreheader = escapeHtml(preheader || title || 'SafeShelf');
  const safeFooter = escapeHtml(
    footerNote || 'SafeShelf — Household Pantry & Freshness Ledger'
  );

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#F3EDE0;color:#14261D;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${safePreheader}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F3EDE0;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E2D9C5;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="background-color:#14261D;padding:24px 28px;color:#F3EDE0;">
              <div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#9BDDB0;font-weight:600;margin-bottom:6px;">
                ${safeEyebrow}
              </div>
              <div style="font-size:24px;font-weight:700;line-height:1.25;color:#F3EDE0;">
                ${safeTitle}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px;font-size:15px;line-height:1.6;color:#14261D;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background-color:#FAF7F0;border-top:1px solid #ECE3CF;font-size:12px;color:#4F5F55;line-height:1.5;">
              <div>${safeFooter}</div>
              <div style="margin-top:4px;">
                <a href="${escapeHtml(baseUrl)}" style="color:#14261D;text-decoration:underline;">Open SafeShelf</a>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// Builds the onboarding email sent asynchronously right after account registration
function buildWelcomeEmail({ name, email, appUrl }) {
  const baseUrl = safeAppUrl(appUrl);
  const displayName = stripControlChars(name || 'there');
  const subject = stripControlChars('Welcome to SafeShelf — Your Household Pantry Ledger');

  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi <strong>${escapeHtml(displayName)}</strong>,</p>
    <p style="margin:0 0 14px;">
      Welcome to <strong>SafeShelf</strong>! Your household account (<strong>${escapeHtml(email)}</strong>) is ready.
    </p>
    <p style="margin:0 0 18px;">
      You can now track pantry provisions, monitor upcoming expiry dates, manage appliance warranties, and sync your smart shopping list across sessions.
    </p>
    <div style="background-color:#FAF7F0;border:1px solid #E2D9C5;border-radius:14px;padding:16px 18px;margin:0 0 22px;">
      <div style="font-weight:600;margin-bottom:8px;color:#14261D;">Quick ways to get started:</div>
      <ul style="margin:0;padding-left:18px;color:#4F5F55;">
        <li style="margin-bottom:4px;">Add pantry items or autofill from the 112-item SafeShelf catalog.</li>
        <li style="margin-bottom:4px;">Set your preferred expiry reminder window (3, 7, 14, or 30 days) in Settings.</li>
        <li>Email or print your auto-synced shopping list whenever you head to the store.</li>
      </ul>
    </div>
    <p style="margin:0;">
      <a href="${escapeHtml(baseUrl)}/dashboard" style="display:inline-block;background-color:#14261D;color:#F3EDE0;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:999px;">
        Open Your Pantry
      </a>
    </p>
  `;

  const html = renderLayout({
    eyebrow: 'SafeShelf · Welcome',
    title: 'Your pantry ledger is ready',
    preheader: `Welcome to SafeShelf, ${displayName}.`,
    bodyHtml,
    appUrl: baseUrl
  });

  const text = [
    `Hi ${displayName},`,
    '',
    `Welcome to SafeShelf! Your household account (${email}) is ready.`,
    '',
    'You can now track pantry provisions, monitor upcoming expiry dates, manage appliance warranties, and sync your smart shopping list.',
    '',
    `Open SafeShelf: ${baseUrl}/dashboard`
  ].join('\n');

  return { subject, html, text };
}

// Builds the password-recovery email containing both the 6-digit OTP and optional reset link
function buildPasswordResetEmail({ name, otp, resetUrl, expiresMinutes = 15, appUrl }) {
  const baseUrl = safeAppUrl(appUrl);
  const displayName = stripControlChars(name || 'SafeShelf user');
  const safeOtp = stripControlChars(otp);
  const mins = Number(expiresMinutes) || 15;
  const subject = stripControlChars('SafeShelf Password Reset Code');

  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi <strong>${escapeHtml(displayName)}</strong>,</p>
    <p style="margin:0 0 16px;">
      We received a request to reset the password for your SafeShelf account. Use the one-time verification code below or click the reset button.
    </p>
    <div style="background-color:#FAF7F0;border:1px solid #E2D9C5;border-radius:14px;padding:18px;text-align:center;margin:0 0 20px;">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.1em;color:#4F5F55;margin-bottom:6px;">
        One-Time Reset Code (OTP)
      </div>
      <div style="font-family:'Courier New',monospace;font-size:30px;font-weight:700;letter-spacing:6px;color:#14261D;">
        ${escapeHtml(safeOtp)}
      </div>
      <div style="font-size:12px;color:#4F5F55;margin-top:8px;">
        Expires in ${mins} minutes · Single use only
      </div>
    </div>
    ${resetUrl ? `
    <p style="margin:0 0 20px;">
      <a href="${escapeHtml(resetUrl)}" style="display:inline-block;background-color:#D8452B;color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:999px;">
        Reset Password
      </a>
    </p>
    ` : ''}
    <p style="margin:0;font-size:13px;color:#4F5F55;">
      If you did not request a password reset, you can safely ignore this email. Your password will remain unchanged.
    </p>
  `;

  const html = renderLayout({
    eyebrow: 'SafeShelf · Account Security',
    title: 'Password recovery',
    preheader: `Your SafeShelf password reset code expires in ${mins} minutes.`,
    bodyHtml,
    appUrl: baseUrl
  });

  const text = [
    `Hi ${displayName},`,
    '',
    'We received a request to reset the password for your SafeShelf account.',
    '',
    `Your single-use verification code (OTP): ${safeOtp}`,
    `This code expires in ${mins} minutes.`,
    ...(resetUrl ? ['', `Or reset directly using this single-use link: ${resetUrl}`] : []),
    '',
    'If you did not request a password reset, you can safely ignore this email.'
  ].join('\n');

  return { subject, html, text };
}

// Builds the security alert email showing sign-in time, approximate city/country, and user agent
function buildLoginNotificationEmail({ name, email, timestamp, location, userAgent, appUrl }) {
  const baseUrl = safeAppUrl(appUrl);
  const displayName = stripControlChars(name || 'SafeShelf user');
  const formattedTime = stripControlChars(timestamp || new Date().toUTCString());
  const safeLocation = stripControlChars(location || '') || 'Location unavailable';
  const safeUa = stripControlChars(userAgent || 'Browser session').slice(0, 140);
  const subject = stripControlChars('New sign-in to your SafeShelf account');

  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi <strong>${escapeHtml(displayName)}</strong>,</p>
    <p style="margin:0 0 16px;">
      Your SafeShelf account (<strong>${escapeHtml(email)}</strong>) was just signed in to.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF7F0;border:1px solid #E2D9C5;border-radius:14px;padding:14px 18px;margin:0 0 18px;font-size:14px;">
      <tr>
        <td style="padding:6px 0;color:#4F5F55;width:120px;">Time</td>
        <td style="padding:6px 0;font-weight:600;color:#14261D;">${escapeHtml(formattedTime)}</td>
      </tr>
      <tr>
        <td style="padding:6px 0;color:#4F5F55;border-top:1px solid #ECE3CF;">Location</td>
        <td style="padding:6px 0;font-weight:600;color:#14261D;border-top:1px solid #ECE3CF;">${escapeHtml(safeLocation)}</td>
      </tr>
      <tr>
        <td style="padding:6px 0;color:#4F5F55;border-top:1px solid #ECE3CF;">Device / Client</td>
        <td style="padding:6px 0;color:#14261D;border-top:1px solid #ECE3CF;">${escapeHtml(safeUa)}</td>
      </tr>
    </table>
    <p style="margin:0;font-size:13px;color:#4F5F55;">
      If this was you, no action is needed. If you do not recognize this sign-in, please reset your password immediately from the SafeShelf sign-in screen.
    </p>
  `;

  const html = renderLayout({
    eyebrow: 'SafeShelf · Sign-In Notice',
    title: 'New account sign-in',
    preheader: `New sign-in to SafeShelf at ${formattedTime}.`,
    bodyHtml,
    appUrl: baseUrl
  });

  const text = [
    `Hi ${displayName},`,
    '',
    `Your SafeShelf account (${email}) was just signed in to.`,
    '',
    `Time: ${formattedTime}`,
    `Location: ${safeLocation}`,
    `Device / Client: ${safeUa}`,
    '',
    'If this was not you, reset your password immediately from the SafeShelf sign-in page.'
  ].join('\n');

  return { subject, html, text };
}

function formatShoppingReason(item) {
  if (item.purchased) return 'Purchased';
  if (item.reason === 'out_of_stock') return 'Out of Stock';
  if (item.reason === 'low_stock') return 'Low Stock';
  return 'Need to Buy';
}

// Builds an HTML table and plain-text summary of the household shopping list
function buildShoppingListEmail({ senderName, items, includePurchased = false, appUrl, generatedAt }) {
  const baseUrl = safeAppUrl(appUrl);
  const safeSender = stripControlChars(senderName || 'SafeShelf Household');
  const list = Array.isArray(items) ? items : [];
  const dateLabel = stripControlChars(
    generatedAt || new Date().toLocaleDateString('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })
  );
  const pendingCount = list.filter((i) => !i.purchased).length;
  const purchasedCount = list.filter((i) => i.purchased).length;
  const subject = stripControlChars(`SafeShelf Shopping List (${list.length} item${list.length === 1 ? '' : 's'})`);

  const rowsHtml = list.map((item) => {
    const statusText = formatShoppingReason(item);
    const pillBg = item.purchased ? '#D5EBDD' : (item.reason === 'out_of_stock' ? '#F3C5B8' : (item.reason === 'low_stock' ? '#F8DFA0' : '#EFE5C8'));
    const pillColor = item.purchased ? '#1F4D33' : (item.reason === 'out_of_stock' ? '#7A1F0E' : '#14261D');
    return `
      <tr>
        <td style="padding:10px 8px;border-bottom:1px solid #ECE3CF;font-weight:600;color:#14261D;${item.purchased ? 'text-decoration:line-through;color:#4F5F55;' : ''}">
          ${escapeHtml(item.name || 'Unnamed item')}
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #ECE3CF;color:#4F5F55;">
          ${escapeHtml(item.category || 'Other')}
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #ECE3CF;font-weight:600;color:#14261D;">
          ${escapeHtml(item.quantity || '1 unit')}
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #ECE3CF;text-align:right;">
          <span style="display:inline-block;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:600;background-color:${pillBg};color:${pillColor};">
            ${escapeHtml(statusText)}
          </span>
        </td>
      </tr>
    `;
  }).join('');

  const bodyHtml = `
    <p style="margin:0 0 12px;">
      Here is the latest shopping list shared from <strong>${escapeHtml(safeSender)}</strong> on ${escapeHtml(dateLabel)}.
    </p>
    <div style="margin:0 0 18px;font-size:13px;color:#4F5F55;">
      <strong>${pendingCount}</strong> to buy${includePurchased ? ` · <strong>${purchasedCount}</strong> purchased` : ''}
    </div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:13.5px;margin:0 0 20px;">
      <thead>
        <tr style="background-color:#FAF7F0;text-align:left;">
          <th style="padding:10px 8px;border-bottom:2px solid #E2D9C5;color:#4F5F55;font-size:12px;text-transform:uppercase;">Item</th>
          <th style="padding:10px 8px;border-bottom:2px solid #E2D9C5;color:#4F5F55;font-size:12px;text-transform:uppercase;">Category</th>
          <th style="padding:10px 8px;border-bottom:2px solid #E2D9C5;color:#4F5F55;font-size:12px;text-transform:uppercase;">Qty</th>
          <th style="padding:10px 8px;border-bottom:2px solid #E2D9C5;color:#4F5F55;font-size:12px;text-transform:uppercase;text-align:right;">Status</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
    <p style="margin:0;">
      <a href="${escapeHtml(baseUrl)}/shopping" style="display:inline-block;background-color:#14261D;color:#F3EDE0;text-decoration:none;font-weight:600;padding:10px 20px;border-radius:999px;font-size:14px;">
        View Shopping List
      </a>
    </p>
  `;

  const html = renderLayout({
    eyebrow: 'SafeShelf · Shopping List',
    title: 'Household shopping list',
    preheader: `${list.length} item(s) from ${safeSender}.`,
    bodyHtml,
    appUrl: baseUrl
  });

  const textLines = [
    `SafeShelf Shopping List — ${safeSender} (${dateLabel})`,
    `${pendingCount} to buy${includePurchased ? ` | ${purchasedCount} purchased` : ''}`,
    '',
    ...list.map((item, idx) => (
      `${idx + 1}. ${stripControlChars(item.name)} — ${stripControlChars(item.quantity || '1 unit')} [${stripControlChars(item.category || 'Other')}] (${formatShoppingReason(item)})`
    )),
    '',
    `View in SafeShelf: ${baseUrl}/shopping`
  ];

  return { subject, html, text: textLines.join('\n') };
}

// Renders one alert category group (e.g. Out of Stock or Expiring Soon) if items exist
function buildAlertSectionHtml(title, badgeBg, badgeColor, items, detailFormatter) {
  if (!items || items.length === 0) return '';
  const rows = items.map((item) => `
    <li style="margin-bottom:8px;padding:10px 12px;background-color:#FAF7F0;border:1px solid #ECE3CF;border-radius:10px;list-style:none;">
      <div style="font-weight:600;color:#14261D;">${escapeHtml(item.name)}</div>
      <div style="font-size:13px;color:#4F5F55;margin-top:2px;">
        ${escapeHtml(item.category || 'Other')} · ${escapeHtml(item.quantity || '1 unit')} · ${escapeHtml(detailFormatter(item))}
      </div>
    </li>
  `).join('');

  return `
    <div style="margin:0 0 18px;">
      <div style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background-color:${badgeBg};color:${badgeColor};margin-bottom:10px;">
        ${escapeHtml(title)} (${items.length})
      </div>
      <ul style="margin:0;padding:0;">
        ${rows}
      </ul>
    </div>
  `;
}

// Builds the pantry digest email combining stock and expiry alerts into a single message
function buildPantryAlertEmail({
  name,
  outOfStockItems = [],
  lowStockItems = [],
  expiringItems = [],
  expiredItems = [],
  reminderDays = 7,
  appUrl
}) {
  const baseUrl = safeAppUrl(appUrl);
  const displayName = stripControlChars(name || 'there');
  const totalCount = outOfStockItems.length + lowStockItems.length + expiringItems.length + expiredItems.length;
  const subject = stripControlChars(
    `SafeShelf Pantry Alert: ${totalCount} item${totalCount === 1 ? '' : 's'} need attention`
  );

  const sectionsHtml = [
    buildAlertSectionHtml('Out of Stock', '#F3C5B8', '#7A1F0E', outOfStockItems, () => 'Needs restock'),
    buildAlertSectionHtml('Low Stock', '#F8DFA0', '#5C3D00', lowStockItems, () => 'Running low'),
    buildAlertSectionHtml(
      `Expiring Within ${Number(reminderDays) || 7} Days`,
      '#EFE5C8',
      '#14261D',
      expiringItems,
      (item) => (item.daysRemaining === 0 ? 'Expires today' : (item.daysRemaining === 1 ? `Expires tomorrow (${item.expiryDate})` : `Expires in ${item.daysRemaining} days (${item.expiryDate})`))
    ),
    buildAlertSectionHtml(
      'Expired',
      '#F3C5B8',
      '#7A1F0E',
      expiredItems,
      (item) => `Expired on ${item.expiryDate}`
    )
  ].join('');

  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi <strong>${escapeHtml(displayName)}</strong>,</p>
    <p style="margin:0 0 18px;">
      Here is a summary of new stock or shelf-life alerts in your SafeShelf pantry:
    </p>
    ${sectionsHtml}
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(baseUrl)}/notifications" style="display:inline-block;background-color:#14261D;color:#F3EDE0;text-decoration:none;font-weight:600;padding:10px 20px;border-radius:999px;font-size:14px;">
        Review Pantry Alerts
      </a>
    </p>
  `;

  const html = renderLayout({
    eyebrow: 'SafeShelf · Pantry Alerts',
    title: `${totalCount} pantry update${totalCount === 1 ? '' : 's'}`,
    preheader: `${totalCount} pantry alert(s) for your SafeShelf household.`,
    bodyHtml,
    appUrl: baseUrl,
    footerNote: 'You can customize email alert preferences anytime in SafeShelf Settings.'
  });

  const textSections = [];
  if (outOfStockItems.length) {
    textSections.push('OUT OF STOCK:', ...outOfStockItems.map((i) => `- ${i.name} (${i.category}, ${i.quantity})`));
  }
  if (lowStockItems.length) {
    textSections.push('LOW STOCK:', ...lowStockItems.map((i) => `- ${i.name} (${i.category}, ${i.quantity})`));
  }
  if (expiringItems.length) {
    textSections.push(
      `EXPIRING WITHIN ${Number(reminderDays) || 7} DAYS:`,
      ...expiringItems.map((i) => `- ${i.name} (${i.category}, ${i.quantity}) — ${i.daysRemaining === 0 ? 'Expires today' : `in ${i.daysRemaining} day(s) on ${i.expiryDate}`}`)
    );
  }
  if (expiredItems.length) {
    textSections.push('EXPIRED:', ...expiredItems.map((i) => `- ${i.name} (${i.category}, ${i.quantity}) — expired ${i.expiryDate}`));
  }

  const text = [
    `Hi ${displayName},`,
    '',
    'New stock or shelf-life alerts in your SafeShelf pantry:',
    '',
    ...textSections,
    '',
    `Review in SafeShelf: ${baseUrl}/notifications`
  ].join('\n');

  return { subject, html, text };
}

module.exports = {
  escapeHtml,
  stripControlChars,
  safeAppUrl,
  buildWelcomeEmail,
  buildPasswordResetEmail,
  buildLoginNotificationEmail,
  buildShoppingListEmail,
  buildPantryAlertEmail
};
