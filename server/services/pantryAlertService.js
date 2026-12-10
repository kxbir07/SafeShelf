/**
 * ============================================================================
 * SafeShelf — Pantry Alert Evaluator & Expiry Scheduler
 * (server/services/pantryAlertService.js)
 * ============================================================================
 * Purpose:
 *   1. Evaluates a user's pantry items for:
 *      - Out-of-stock (quantity <= 0)
 *      - Low-stock (0 < quantity <= 1)
 *      - Approaching expiry (0 <= daysRemaining <= user reminderDays)
 *      - Expired (daysRemaining < 0)
 *   2. Deduplicates alerts via EmailAlertState so repeated events or edits
 *      that do not change alert status never trigger duplicate emails.
 *   3. Clears resolved alert states (e.g. restocked or deleted products) so
 *      future transitions notify properly.
 *   4. Provides a lightweight interval scheduler for periodic expiry checks.
 * ============================================================================
 */

const mongoose = require('mongoose');
const crypto = require('crypto');
const User = require('../models/User');
const Product = require('../models/Product');
const UserData = require('../models/UserData');
const EmailAlertState = require('../models/EmailAlertState');
const { sendPantryAlertEmail, isEmailConfigured } = require('./emailService');

const userEvaluationQueues = new Map();
let schedulerTimer = null;
let initialTimer = null;
let scheduledCheckInProgress = false;

const SCHEDULER_LOCK_ID = 'expiry-reminder-scheduler';
const SCHEDULER_LEASE_MS = 2 * 60 * 1000;
const SCHEDULER_HEARTBEAT_MS = 30 * 1000;

// Distributed MongoDB lease prevents multiple app instances from sending duplicate scheduled scans
async function tryAcquireSchedulerLease(ownerId, collection = mongoose.connection.collection('safeshelf_scheduler_locks')) {
  const now = new Date();
  try {
    const lease = await collection.findOneAndUpdate(
      { _id: SCHEDULER_LOCK_ID, leaseUntil: { $lte: now } },
      {
        $set: {
          ownerId,
          leaseUntil: new Date(now.getTime() + SCHEDULER_LEASE_MS)
        }
      },
      { upsert: true, returnDocument: 'after' }
    );
    return Boolean(lease && lease.ownerId === ownerId);
  } catch (err) {
    if (err && err.code === 11000) return false;
    throw err;
  }
}

async function renewSchedulerLease(ownerId) {
  const result = await mongoose.connection.collection('safeshelf_scheduler_locks').updateOne(
    { _id: SCHEDULER_LOCK_ID, ownerId },
    { $set: { leaseUntil: new Date(Date.now() + SCHEDULER_LEASE_MS) } }
  );
  return result.matchedCount === 1;
}

async function releaseSchedulerLease(ownerId, collection = mongoose.connection.collection('safeshelf_scheduler_locks')) {
  await collection.deleteOne({
    _id: SCHEDULER_LOCK_ID,
    ownerId
  });
}

// Serializes pantry evaluations per userId so rapid back-to-back updates cannot race EmailAlertState
function enqueueUserEvaluation(userId, fn) {
  const key = String(userId);
  const prev = userEvaluationQueues.get(key) || Promise.resolve();
  const next = prev.then(fn);
  const tail = next.catch(() => {}).finally(() => {
    if (userEvaluationQueues.get(key) === tail) {
      userEvaluationQueues.delete(key);
    }
  });
  userEvaluationQueues.set(key, tail);
  return next;
}

// Extracts the leading numeric value from quantity strings like "2 kg" or "0.5 L"
function getNumericQuantity(quantityStr) {
  if (typeof quantityStr === 'number') {
    return Number.isFinite(quantityStr) && quantityStr >= 0 ? quantityStr : null;
  }
  if (typeof quantityStr !== 'string' || !quantityStr.trim()) return null;
  const match = quantityStr.trim().match(/^([0-9]+(?:\.[0-9]+)?)(?=\s|$|[a-zA-Z])/);
  return match ? Number.parseFloat(match[1]) : null;
}

// Computes whole calendar days between today (midnight) and YYYY-MM-DD target date
function getDaysRemaining(targetDateStr, nowDate = new Date()) {
  if (!targetDateStr || typeof targetDateStr !== 'string') return Infinity;
  let target;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(targetDateStr.trim());
  if (dateOnly) {
    target = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    if (
      target.getFullYear() !== Number(dateOnly[1]) ||
      target.getMonth() !== Number(dateOnly[2]) - 1 ||
      target.getDate() !== Number(dateOnly[3])
    ) {
      return Infinity;
    }
  } else {
    target = new Date(targetDateStr);
  }
  if (Number.isNaN(target.getTime())) return Infinity;

  const today = new Date(nowDate);
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);

  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function getProductKey(item) {
  if (!item) return '';
  const rawId = item._id ? item._id.toString() : (item.id || item.customId || '');
  if (rawId) return String(rawId);
  return `name:${String(item.name || '').trim().toLowerCase()}`;
}

// Prefers normalized Product documents and falls back to legacy UserData.inventory array
async function loadUserInventory(userId) {
  const productDocs = await Product.find({ userId, source: 'user' }).lean();
  if (productDocs.length > 0) {
    return productDocs;
  }
  const ud = await UserData.findOne({ userId }).lean();
  return ud && Array.isArray(ud.inventory) ? ud.inventory : [];
}

/**
 * Evaluates a single user's pantry for new stock and/or expiry alerts.
 * Never throws; returns a structured summary for testing and logging.
 */
async function evaluateUserPantryAlerts(userId, options = {}) {
  const {
    includeStock = true,
    includeExpiry = true,
    now = new Date()
  } = options;

  if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
    return { ok: false, skipped: true, reason: 'Invalid userId' };
  }

  if (mongoose.connection.readyState !== 1) {
    return { ok: false, skipped: true, reason: 'Database disconnected' };
  }

  return enqueueUserEvaluation(userId, async () => {
    try {
      const user = await User.findById(userId).lean();
      if (!user) return { ok: false, skipped: true, reason: 'User not found' };

      const prefs = user.emailPreferences || {};
      const notificationsEnabled = prefs.notificationsEnabled !== false;
      const lowStockEnabled = includeStock && notificationsEnabled && prefs.lowStockAlerts !== false;
      const expiryEnabled = includeExpiry && notificationsEnabled && prefs.expiryReminders !== false;
      const reminderDays = [3, 7, 14, 30].includes(Number(prefs.reminderDays))
        ? Number(prefs.reminderDays)
        : 7;

      const items = await loadUserInventory(userId);
      const existingStates = await EmailAlertState.find({ userId }).lean();
      const existingMap = new Map(
        existingStates.map((s) => [`${s.productKey}::${s.alertType}`, s])
      );

      const activeKeys = new Set();
      const pendingStatesToUpsert = [];
      const outOfStockItems = [];
      const lowStockItems = [];
      const expiringItems = [];
      const expiredItems = [];

      for (const item of items) {
        if (!item || !item.name) continue;
        const productKey = getProductKey(item);
        if (!productKey) continue;

        // 1. Stock status checks (only mark active if condition holds)
        const qtyNum = getNumericQuantity(item.quantity);
        if (qtyNum !== null && qtyNum <= 0) {
          const alertType = 'out_of_stock';
          const eventSignature = 'out_of_stock';
          activeKeys.add(`${productKey}::${alertType}`);

          if (lowStockEnabled) {
            const prev = existingMap.get(`${productKey}::${alertType}`);
            if (!prev || prev.eventSignature !== eventSignature) {
              outOfStockItems.push({
                name: item.name,
                category: item.category || 'Other',
                quantity: item.quantity || '0'
              });
              pendingStatesToUpsert.push({ productKey, alertType, eventSignature });
            }
          }
        } else if (qtyNum !== null && qtyNum > 0 && qtyNum <= 1) {
          const alertType = 'low_stock';
          const eventSignature = 'low_stock';
          activeKeys.add(`${productKey}::${alertType}`);

          if (lowStockEnabled) {
            const prev = existingMap.get(`${productKey}::${alertType}`);
            if (!prev || prev.eventSignature !== eventSignature) {
              lowStockItems.push({
                name: item.name,
                category: item.category || 'Other',
                quantity: item.quantity || '1 unit'
              });
              pendingStatesToUpsert.push({ productKey, alertType, eventSignature });
            }
          }
        }

        // 2. Expiry status checks
        if (item.expiryDate) {
          const days = getDaysRemaining(item.expiryDate, now);
          if (days !== Infinity && days < 0) {
            const alertType = 'expired';
            const eventSignature = `expired:${item.expiryDate}`;
            activeKeys.add(`${productKey}::${alertType}`);

            if (expiryEnabled) {
              const prev = existingMap.get(`${productKey}::${alertType}`);
              if (!prev || prev.eventSignature !== eventSignature) {
                expiredItems.push({
                  name: item.name,
                  category: item.category || 'Other',
                  quantity: item.quantity || '1 unit',
                  expiryDate: item.expiryDate,
                  daysRemaining: days
                });
                pendingStatesToUpsert.push({ productKey, alertType, eventSignature });
              }
            }
          } else if (days !== Infinity && days <= reminderDays) {
            const alertType = 'expiry_soon';
            const eventSignature = `expiry_soon:${item.expiryDate}`;
            activeKeys.add(`${productKey}::${alertType}`);

            if (expiryEnabled) {
              const prev = existingMap.get(`${productKey}::${alertType}`);
              if (!prev || prev.eventSignature !== eventSignature) {
                expiringItems.push({
                  name: item.name,
                  category: item.category || 'Other',
                  quantity: item.quantity || '1 unit',
                  expiryDate: item.expiryDate,
                  daysRemaining: days
                });
                pendingStatesToUpsert.push({ productKey, alertType, eventSignature });
              }
            }
          }
        }
      }

      // Clean up stale alert states for conditions that resolved or products that were deleted
      const staleIds = existingStates
        .filter((s) => {
          if (s.alertType === 'low_stock' || s.alertType === 'out_of_stock') {
            return includeStock && !activeKeys.has(`${s.productKey}::${s.alertType}`);
          }
          if (s.alertType === 'expiry_soon' || s.alertType === 'expired') {
            return includeExpiry && !activeKeys.has(`${s.productKey}::${s.alertType}`);
          }
          return false;
        })
        .map((s) => s._id);

      if (staleIds.length > 0) {
        await EmailAlertState.deleteMany({ _id: { $in: staleIds } });
      }

      const totalAlerts =
        outOfStockItems.length +
        lowStockItems.length +
        expiringItems.length +
        expiredItems.length;

      if (totalAlerts === 0) {
        return { ok: true, sent: false, alertCount: 0, cleaned: staleIds.length };
      }

      if (!isEmailConfigured()) {
        return {
          ok: false,
          skipped: true,
          sent: false,
          alertCount: totalAlerts,
          reason: 'Email service is not configured.'
        };
      }

      const sendRes = await sendPantryAlertEmail({
        to: user.email,
        name: user.name,
        outOfStockItems,
        lowStockItems,
        expiringItems,
        expiredItems,
        reminderDays
      });

      if (!sendRes.ok) {
        return {
          ok: false,
          sent: false,
          alertCount: totalAlerts,
          error: sendRes.error || sendRes.reason || 'Failed to send pantry alert email.'
        };
      }

      // Persist alert states ONLY after email delivery succeeds
      // This ensures transient email failures do not silence future alerts
      const nowDate = new Date();
      await EmailAlertState.bulkWrite(
        pendingStatesToUpsert.map((entry) => ({
          updateOne: {
            filter: { userId, productKey: entry.productKey, alertType: entry.alertType },
            update: {
              $set: {
                eventSignature: entry.eventSignature,
                lastNotifiedAt: nowDate
              }
            },
            upsert: true
          }
        }))
      );

      return {
        ok: true,
        sent: true,
        alertCount: totalAlerts,
        outOfStock: outOfStockItems.length,
        lowStock: lowStockItems.length,
        expiring: expiringItems.length,
        expired: expiredItems.length
      };
    } catch (err) {
      if (mongoose.connection.readyState !== 1 || /client was closed|Topology is closed/i.test(err.message || '')) {
        return { ok: false, skipped: true, sent: false, reason: 'Database closed' };
      }
      console.error('[PantryAlertService] Evaluation error:', err.message);
      return { ok: false, sent: false, error: err.message };
    }
  });
}

// Non-blocking wrapper triggered after inventory/sync mutations when MongoDB is online
function triggerPantryAlertCheckAsync(app, userId, options = {}) {
  if (!app || !app.locals || !app.locals.mongoReady) return;
  setImmediate(() => {
    evaluateUserPantryAlerts(userId, options).catch((err) => {
      console.error('[PantryAlertService] Async check failed:', err.message);
    });
  });
}

/**
 * Runs a scheduled expiry reminder scan across all users who have notifications
 * and expiry reminders enabled.
 */
async function runScheduledExpiryCheck(app, options = {}) {
  if (app && app.locals && !app.locals.mongoReady) {
    return { ok: false, skipped: true, reason: 'MongoDB offline' };
  }
  if (mongoose.connection.readyState !== 1) {
    return { ok: false, skipped: true, reason: 'MongoDB disconnected' };
  }

  if (scheduledCheckInProgress) {
    return { ok: true, skipped: true, reason: 'Expiry check is already running in this process.' };
  }

  scheduledCheckInProgress = true;
  const ownerId = crypto.randomUUID();
  let leaseAcquired = false;
  let heartbeat = null;

  try {
    leaseAcquired = await tryAcquireSchedulerLease(ownerId);
    if (!leaseAcquired) {
      return { ok: true, skipped: true, reason: 'Another application instance holds the expiry-check lease.' };
    }

    // Keep the distributed lease alive during large user scans via a background heartbeat
    heartbeat = setInterval(() => {
      renewSchedulerLease(ownerId).then((renewed) => {
        if (!renewed) {
          console.error('[PantryAlertService] Scheduler lease was lost while the expiry scan was running.');
        }
      }).catch((err) => {
        console.error('[PantryAlertService] Scheduler lease renewal failed:', err.message);
      });
    }, SCHEDULER_HEARTBEAT_MS);
    if (typeof heartbeat.unref === 'function') heartbeat.unref();

    const users = await User.find({
      'emailPreferences.notificationsEnabled': { $ne: false },
      'emailPreferences.expiryReminders': { $ne: false }
    })
      .select('_id')
      .lean();

    let checked = 0;
    let emailsSent = 0;

    for (const u of users) {
      checked++;
      const res = await evaluateUserPantryAlerts(u._id, {
        includeStock: false,
        includeExpiry: true,
        now: options.now || new Date()
      });
      if (res && res.sent) emailsSent++;
    }

    return { ok: true, checked, emailsSent };
  } catch (err) {
    console.error('[PantryAlertService] Scheduled expiry scan failed:', err.message);
    return { ok: false, error: err.message };
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (leaseAcquired) {
      try {
        await releaseSchedulerLease(ownerId);
      } catch (err) {
        console.error('[PantryAlertService] Failed to release scheduler lease:', err.message);
      }
    }
    scheduledCheckInProgress = false;
  }
}

// Schedules an initial scan 30s after boot and periodic scans thereafter (minimum 5 minutes)
function startExpiryReminderScheduler(app) {
  stopExpiryReminderScheduler();

  if (process.env.EXPIRY_REMINDER_ENABLED === 'false') {
    return;
  }

  const rawMinutes = Number(process.env.EXPIRY_REMINDER_INTERVAL_MINUTES);
  const intervalMinutes = Number.isFinite(rawMinutes) && rawMinutes >= 5 ? rawMinutes : 60;
  const intervalMs = intervalMinutes * 60 * 1000;

  initialTimer = setTimeout(() => {
    runScheduledExpiryCheck(app).catch((err) => {
      console.error('[PantryAlertService] Initial expiry scan failed:', err.message);
    });
  }, 30 * 1000);
  if (typeof initialTimer.unref === 'function') initialTimer.unref();

  schedulerTimer = setInterval(() => {
    runScheduledExpiryCheck(app).catch((err) => {
      console.error('[PantryAlertService] Scheduled expiry scan failed:', err.message);
    });
  }, intervalMs);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
}

function stopExpiryReminderScheduler() {
  if (initialTimer) {
    clearTimeout(initialTimer);
    initialTimer = null;
  }
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

module.exports = {
  getNumericQuantity,
  getDaysRemaining,
  evaluateUserPantryAlerts,
  triggerPantryAlertCheckAsync,
  runScheduledExpiryCheck,
  tryAcquireSchedulerLease,
  releaseSchedulerLease,
  startExpiryReminderScheduler,
  stopExpiryReminderScheduler
};
