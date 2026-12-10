/**
 * ============================================================================
 * SafeShelf V1 — Product Catalog & Inventory CRUD Routes (products.js)
 * ============================================================================
 * Purpose:
 *   Manages two main types of product data:
 *     1. Master Catalog: Searchable pantry items for auto-complete and catalog browsing.
 *        Sources include local 112-item dataset (data/products.json) and optional
 *        external enrichment from DummyJSON, with a 30-minute in-memory cache.
 *     2. User Inventory CRUD: Allows authenticated users to create, view, update,
 *        and delete items in their personal pantry ledger.
 *
 * Key Architectural Highlights:
 *   - Offline Resilience: Catalog browsing and categories work even if MongoDB is offline.
 *   - Multi-Tenant Isolation: Queries enforce `userId: req.user.sub` so users
 *     can only access and modify their own inventory items.
 *   - Dual-Sync Architecture: Automatically keeps `products` collection and legacy
 *     `UserData.inventory` array synchronized for complete backward compatibility.
 * ============================================================================
 */

const express = require('express');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const UserData = require('../models/UserData');
const auth = require('../middleware/auth');
const localProducts = require('../../data/products.json');
const { triggerPantryAlertCheckAsync } = require('../services/pantryAlertService');

const router = express.Router();

/**
 * Helper: Normalizes a string for clean, accent-free text comparison.
 *
 * @param {string} s - Input text.
 * @returns {string} Lowercase string with accents removed and non-alphanumeric chars replaced by spaces.
 */
const norm = s => String(s || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Normalizes an external API product object (e.g. from DummyJSON)
 * into SafeShelf's unified product schema.
 *
 * @param {Object} p - Raw product object from external API.
 * @returns {Object|null} Standardized SafeShelf product object, or null if invalid.
 */
function normalizeApi(p) {
  const name = String(p.title || p.name || '').trim();
  if (!name) return null;
  const rawImage = p.thumbnail || (Array.isArray(p.images) && p.images[0]) || p.image || '';
  let image = '';
  try {
    const u = new URL(rawImage);
    if (u.protocol === 'https:') image = u.href;
  } catch (_) {}
  return {
    id: `api_${p.id || norm(name).replace(/ /g, '-')}`,
    name,
    brand: p.brand || '',
    category: typeof p.category === 'string' ? p.category : (p.category && p.category.name) || 'Other',
    description: p.description || '',
    price: Number.isFinite(Number(p.price)) ? Number(p.price) : null,
    currency: 'USD',
    image,
    source: 'api',
    priceIsEstimate: false
  };
}

// In-memory cache for external third-party catalog items
let externalCache = {
  data: null,
  timestamp: 0
};
const EXTERNAL_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes Time-To-Live (TTL)

/**
 * Fetches and caches product items from external catalog (DummyJSON).
 * Avoids outbound network latency on repeated requests by serving from cache.
 *
 * @returns {Promise<Array<Object>>} Array of normalized external catalog items.
 */
async function externalProducts() {
  if (process.env.EXTERNAL_PRODUCTS_ENABLED === 'false') return [];
  const now = Date.now();

  // Return cached results if still fresh within the 30-minute window
  if (externalCache.data && (now - externalCache.timestamp) < EXTERNAL_CACHE_TTL_MS) {
    return externalCache.data;
  }
  const url = process.env.EXTERNAL_PRODUCTS_URL || 'https://dummyjson.com/products?limit=100';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!response.ok) throw new Error(`External catalog returned ${response.status}`);
    const data = await response.json();
    const normalized = (data.products || data.items || []).map(normalizeApi).filter(Boolean);
    externalCache = { data: normalized, timestamp: now };
    return normalized;
  } catch (e) {
    // If fetch fails but we have stale cached data, gracefully return stale cache
    if (externalCache.data) {
      console.warn('External product fetch failed; returning cached external catalog:', e.message);
      return externalCache.data;
    }
    throw e;
  }
}

function isValidOptionalDate(value) {
  if (!value) return true;
  if (value.length > 40) return false;
  const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (isoDateOnly) {
    const year = Number(isoDateOnly[1]);
    const month = Number(isoDateOnly[2]);
    const day = Number(isoDateOnly[3]);
    const dt = new Date(year, month - 1, day);
    return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day;
  }
  return !Number.isNaN(Date.parse(value));
}

function isValidQuantity(value) {
  return Boolean(value) && value.length <= 60 && !value.startsWith('-') && /[a-zA-Z0-9]/.test(value);
}

function sanitizeProductImageUrl(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  if (raw.length > 500 || /[\u0000-\u001F\u007F]/.test(raw)) return null;
  if (/^(\.\.?\/|\/)?(dataset_assets|uploads)\/[a-zA-Z0-9_.-]+\.(?:png|jpe?g|webp|gif|svg)$/i.test(raw)) {
    return raw;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
      return parsed.href;
    }
  } catch (_) {}
  return null;
}

/**
 * Validates and normalizes product payload fields for create and update requests.
 *
 * @param {Object} body - Incoming request body.
 * @param {{ isCreate?: boolean }} options - Validation mode options.
 * @returns {{ error?: string, fields?: Object }} Either a validation error or sanitized fields.
 */
function validateProductInput(body, { isCreate = false } = {}) {
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const fields = {};

  if (isCreate || source.name !== undefined) {
    const name = String(source.name || '').trim();
    if (!name) return { error: isCreate ? 'Product name is required.' : 'Product name cannot be empty.' };
    if (name.length > 100) return { error: 'Product name must not exceed 100 characters.' };
    fields.name = name;
    fields.normalizedName = norm(name);
  }

  if (isCreate || source.category !== undefined) {
    const category = String(source.category || '').trim();
    if (!category) return { error: isCreate ? 'Product category is required.' : 'Product category cannot be empty.' };
    if (category.length > 80) return { error: 'Product category must not exceed 80 characters.' };
    fields.category = category;
  }

  if (isCreate || source.quantity !== undefined) {
    const quantity = source.quantity !== undefined ? String(source.quantity).trim() : '1 unit';
    if (!isValidQuantity(quantity)) {
      return { error: 'Quantity must be non-negative, under 60 characters, and contain letters or numbers.' };
    }
    fields.quantity = quantity;
  }

  if (isCreate || source.expiryDate !== undefined) {
    const expiryDate = source.expiryDate !== undefined ? String(source.expiryDate).trim() : '';
    if (!isValidOptionalDate(expiryDate)) {
      return { error: 'Invalid expiry date format.' };
    }
    fields.expiryDate = expiryDate;
  }

  if (isCreate || source.warrantyDate !== undefined) {
    const warrantyDate = source.warrantyDate !== undefined ? String(source.warrantyDate).trim() : '';
    if (!isValidOptionalDate(warrantyDate)) {
      return { error: 'Invalid warranty date format.' };
    }
    fields.warrantyDate = warrantyDate;
  }

  if (isCreate || source.description !== undefined) {
    fields.description = source.description !== undefined ? String(source.description).slice(0, 500).trim() : '';
  }

  if (isCreate || source.imageUrl !== undefined || source.image !== undefined) {
    const rawImg = source.imageUrl !== undefined ? source.imageUrl : source.image;
    const sanitizedImg = sanitizeProductImageUrl(rawImg);
    if (sanitizedImg === null) {
      return { error: 'Invalid image URL. Use an uploaded path, dataset asset, or HTTPS URL.' };
    }
    fields.imageUrl = sanitizedImg;
    fields.image = sanitizedImg;
  }

  if (isCreate || source.status !== undefined) {
    const status = String(source.status || 'Safe').trim();
    if (!status || status.length > 40) {
      return { error: 'Product status must be between 1 and 40 characters.' };
    }
    fields.status = status;
  }

  if (isCreate || source.catalogProductId !== undefined) {
    fields.catalogProductId = String(source.catalogProductId || '').slice(0, 120).trim();
  }

  return { fields };
}

/**
 * Standardizes a MongoDB product document into a client-safe inventory response object.
 *
 * @param {Object} doc - Raw Mongoose document or lean JavaScript object.
 * @returns {Object|null} Formatted inventory item with consistent id, status, and dates.
 */
function formatInventoryProduct(doc) {
  if (!doc) return null;
  const id = doc._id ? doc._id.toString() : (doc.id || doc.customId || '');
  return {
    id,
    _id: id,
    userId: doc.userId ? doc.userId.toString() : '',
    name: doc.name || '',
    category: doc.category || '',
    quantity: doc.quantity || '1 unit',
    expiryDate: doc.expiryDate || '',
    warrantyDate: doc.warrantyDate || '',
    description: doc.description || '',
    imageUrl: doc.imageUrl || doc.image || '',
    image: doc.image || doc.imageUrl || '',
    status: doc.status || 'Safe',
    source: doc.source || 'user',
    catalogProductId: doc.catalogProductId || '',
    customId: doc.customId || id,
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null
  };
}

// ----------------------------------------------------------------------------
// 1. GET /api/products/categories
// ----------------------------------------------------------------------------
// Returns an aggregated list of product categories along with item counts.
// Example response: [{ name: "Fruits", count: 17 }, { name: "Vegetables", count: 23 }]
// If MongoDB is connected, performs an aggregation pipeline on the database.
// If MongoDB is offline, falls back to computing counts from local JSON.
router.get('/categories', async (req, res, next) => {
  try {
    let items = localProducts;
    if (req.app.locals.mongoReady) {
      try {
        const docs = await Product.aggregate([
          { $match: { source: 'dataset' } },
          { $group: { _id: '$category', count: { $sum: 1 } } },
          { $sort: { _id: 1 } }
        ]);
        if (docs.length) return res.json(docs.map(d => ({ name: d._id, count: d.count })));
      } catch (dbErr) {
        console.warn('Mongo product categories query unavailable; using local dataset:', dbErr.message);
      }
    }
    // Offline fallback: tally counts directly from the local JSON array
    const counts = {};
    items.forEach(p => counts[p.category] = (counts[p.category] || 0) + 1);
    res.json(Object.keys(counts).sort().map(name => ({ name, count: counts[name] })));
  } catch (e) { next(e); }
});

// ----------------------------------------------------------------------------
// 2. GET /api/products/inventory
// ----------------------------------------------------------------------------
// Protected endpoint: returns all pantry provisions belonging to the authenticated user.
// Enforces multi-tenant isolation: only returns items where userId matches req.user.sub.
router.get('/inventory', auth, async (req, res, next) => {
  try {
    if (!req.app.locals.mongoReady) {
      return res.status(503).json({ error: 'MongoDB is unavailable. Inventory products could not be retrieved from the database.' });
    }

    let docs = await Product.find({ userId: req.user.sub, source: 'user' }).sort({ createdAt: -1 }).lean();

    // Migration helper: If user has no documents in products collection yet,
    // check if UserData has inventory records for this user and migrate them.
    if (docs.length === 0) {
      try {
        const ud = await UserData.findOne({ userId: req.user.sub }).lean();
        if (ud && Array.isArray(ud.inventory) && ud.inventory.length > 0) {
          const toInsert = ud.inventory.map(item => ({
            userId: req.user.sub,
            name: String(item.name || 'Untitled').trim(),
            normalizedName: norm(item.name || 'Untitled'),
            category: item.category || 'Other',
            quantity: item.quantity || '1 unit',
            expiryDate: item.expiryDate || '',
            warrantyDate: item.warrantyDate || '',
            description: item.description || '',
            imageUrl: item.imageUrl || item.image || '',
            image: item.image || item.imageUrl || '',
            status: item.status || 'Safe',
            source: 'user',
            customId: item.id || undefined,
            catalogProductId: item.catalogProductId || ''
          }));
          await Product.insertMany(toInsert);
          docs = await Product.find({ userId: req.user.sub, source: 'user' }).sort({ createdAt: -1 }).lean();
        }
      } catch (migErr) {
        console.warn('Automatic UserData inventory migration notice:', migErr.message);
      }
    }

    const formatted = docs.map(formatInventoryProduct);
    res.set('Cache-Control', 'no-store').json({ products: formatted, count: formatted.length });
  } catch (e) { next(e); }
});

// ----------------------------------------------------------------------------
// 3. GET /api/products
// ----------------------------------------------------------------------------
// Searchable catalogue listing.
// Supports query parameters:
//   - ?q=keyword      (fuzzy search on name, brand, description)
//   - ?category=name  (filter by department)
// Merges local bundled items with external API items while suppressing duplicates.
router.get('/', async (req, res, next) => {
  try {
    // If request explicitly asks for inventory products and has auth
    if (req.query.inventory === 'true' || req.query.source === 'user') {
      if (!req.app.locals.mongoReady) {
        return res.status(503).json({ error: 'MongoDB is unavailable. Inventory products could not be retrieved.' });
      }
      return auth(req, res, async () => {
        const docs = await Product.find({ userId: req.user.sub, source: 'user' }).sort({ createdAt: -1 }).lean();
        const formatted = docs.map(formatInventoryProduct);
        return res.set('Cache-Control', 'no-store').json({ products: formatted, count: formatted.length });
      });
    }

    const q = norm(req.query.q);
    const category = String(req.query.category || '').trim();
    let dataset = localProducts;

    try {
      if (req.app.locals.mongoReady) {
        const filter = { source: 'dataset' };
        if (category) filter.category = category;
        if (q) filter.normalizedName = { $regex: q.split(' ').map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*'), $options: 'i' };
        const docs = await Product.find(filter).lean();
        if (docs.length) dataset = docs.map(p => ({ ...p, id: `dataset_${p.datasetId}`, priceUnit: p.priceUnit, priceIsEstimate: p.priceIsEstimate }));
      }
    } catch (dbErr) {
      console.warn('Mongo product query unavailable; using local dataset:', dbErr.message);
    }

    dataset = dataset.map(p => ({ ...p, id: p.id || `dataset_${p.datasetId}`, source: 'dataset', image: p.image || '' }));
    let api = [];
    let apiAvailable = false;

    try {
      api = await externalProducts();
      apiAvailable = true;
    } catch (e) {
      console.warn('External product API unavailable; serving dataset only:', e.message);
    }

    const seen = new Set(dataset.map(p => norm(p.name)));
    const merged = [...dataset, ...api.filter(p => {
      const key = norm(p.name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })];

    const filtered = merged.filter(p => (!q || norm(`${p.name} ${p.brand} ${p.description}`).includes(q)) && (!category || norm(p.category) === norm(category)));
    res.set('Cache-Control', 'no-store').json({ products: filtered, count: filtered.length, sources: { dataset: dataset.length, api: api.length, apiAvailable } });
  } catch (e) { next(e); }
});

// ----------------------------------------------------------------------------
// 4. POST /api/products/inventory (and POST /api/products)
// ----------------------------------------------------------------------------
// Creates a new custom inventory provision in MongoDB for the logged-in user.
// Validates:
//   - Product name (required, max 100 characters)
//   - Product category (required)
//   - Sanitizes quantity, dates, description, and photo URL
// Automatically syncs the new item with legacy UserData.inventory for compatibility.
async function handleCreateProduct(req, res, next) {
  try {
    if (!req.app.locals.mongoReady) {
      return res.status(503).json({ error: 'MongoDB is unavailable. Product could not be saved to the database.' });
    }

    const { error, fields } = validateProductInput(req.body, { isCreate: true });
    if (error) {
      return res.status(400).json({ error });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const customId = body.id ? String(body.id).trim() : (body.customId ? String(body.customId).trim() : undefined);

    const doc = await Product.create({
      userId: req.user.sub,
      ...fields,
      source: 'user',
      customId
    });

    const formatted = formatInventoryProduct(doc);

    // Keep legacy UserData.inventory in sync for full backwards compatibility
    try {
      await UserData.findOneAndUpdate(
        { userId: req.user.sub },
        {
          $push: {
            inventory: {
              id: formatted.id,
              userId: req.user.sub,
              name: fields.name,
              category: fields.category,
              quantity: fields.quantity,
              expiryDate: fields.expiryDate,
              warrantyDate: fields.warrantyDate,
              description: fields.description,
              imageUrl: fields.imageUrl,
              status: fields.status
            }
          }
        }
      );
    } catch (udErr) {
      console.warn('UserData inventory sync notice on product create:', udErr.message);
    }

    res.status(201).json({ success: true, product: formatted });
    triggerPantryAlertCheckAsync(req.app, req.user.sub);
  } catch (e) { next(e); }
}

router.post('/inventory', auth, handleCreateProduct);
router.post('/', auth, handleCreateProduct);

/**
 * Checks whether the connected MongoDB deployment supports multi-document
 * transactions (replica set or mongos). Standalone instances do not.
 */
async function supportsMongoTransactions() {
  try {
    const admin = mongoose.connection && mongoose.connection.db && mongoose.connection.db.admin();
    if (!admin) return false;
    const hello = await admin.command({ hello: 1 });
    return Boolean(hello && (hello.setName || hello.msg === 'isdbgrid'));
  } catch (_) {
    return false;
  }
}

const userMutationQueues = new Map();

function enqueueUserMutation(userId, task) {
  const key = String(userId);
  const prev = userMutationQueues.get(key) || Promise.resolve();
  const next = prev.then(task);
  const tail = next.catch(() => {}).finally(() => {
    if (userMutationQueues.get(key) === tail) {
      userMutationQueues.delete(key);
    }
  });
  userMutationQueues.set(key, tail);
  return next;
}

/**
 * Runs a multi-collection (Product + UserData) mutation for one user.
 * Uses a MongoDB transaction when supported; otherwise serializes mutations
 * per user, snapshots both collections beforehand, and performs a compensating
 * rollback if any step fails.
 */
async function runWithProductAndUserDataSafety(userId, fn) {
  if (await supportsMongoTransactions()) {
    const session = await mongoose.startSession();
    try {
      let outcome;
      await session.withTransaction(async () => {
        outcome = await fn(session);
      });
      return outcome;
    } finally {
      await session.endSession();
    }
  }

  return enqueueUserMutation(userId, async () => {
    const prevProducts = await Product.find({ userId, source: 'user' }).lean();
    const prevUserData = await UserData.findOne({ userId }).lean();

    try {
      return await fn(null);
    } catch (err) {
      try {
        await Product.deleteMany({ userId, source: 'user' });
        if (prevProducts.length > 0) {
          await Product.insertMany(prevProducts, { ordered: true });
        }
        if (prevUserData) {
          await UserData.replaceOne({ userId }, prevUserData, { upsert: true });
        } else {
          await UserData.deleteOne({ userId });
        }
      } catch (rollbackErr) {
        console.error('Compensating rollback failed:', rollbackErr.message);
      }
      throw err;
    }
  });
}

function makeConflictError(message, currentVersion, existingDoc) {
  return Object.assign(new Error(message), {
    status: 409,
    currentVersion,
    serverData: existingDoc
      ? {
          inventory: existingDoc.inventory || [],
          shoppingList: existingDoc.shoppingList || [],
          updatedAt: existingDoc.updatedAt || null
        }
      : null
  });
}

function buildUserDataVersionUpdate(existingUd, hasVersion, clientVersion, setFields) {
  const hasStoredVersion = existingUd.version !== undefined && existingUd.version !== null;
  const filter = {
    _id: existingUd._id,
    userId: existingUd.userId,
    ...(hasVersion ? { $or: [{ version: clientVersion }, { version: { $exists: false } }] } : {})
  };
  if (hasStoredVersion) {
    return {
      filter,
      update: { $set: setFields, $inc: { version: 1 } }
    };
  }
  return {
    filter,
    update: { $set: { ...setFields, version: 2 } }
  };
}

// ----------------------------------------------------------------------------
// 4b. DELETE /api/products/inventory — Clear all user inventory (& optional shoppingList)
// ----------------------------------------------------------------------------
router.delete('/inventory', auth, async (req, res, next) => {
  try {
    if (!req.app.locals.mongoReady) {
      return res.status(503).json({ error: 'MongoDB is unavailable. Household inventory could not be cleared.' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const clearShoppingList = Boolean(body.clearShoppingList);
    const hasVersion = body.version !== undefined && body.version !== null;
    const clientVersion = hasVersion ? Number(body.version) : null;
    if (hasVersion && (!Number.isInteger(clientVersion) || clientVersion < 0)) {
      return res.status(400).json({ error: 'A non-negative integer version is required.' });
    }

    const result = await runWithProductAndUserDataSafety(req.user.sub, async (session) => {
      const sessionOpts = session ? { session } : {};
      const existingUd = await UserData.findOne({ userId: req.user.sub }, null, sessionOpts);

      if (hasVersion) {
        if (!existingUd && clientVersion !== 0) {
          throw makeConflictError(
            'Conflict: Document does not exist on server yet, but client sent a non-zero version.',
            0,
            null
          );
        }
        if (existingUd) {
          const currentVer = Number(existingUd.version) || 1;
          if (clientVersion !== currentVer) {
            throw makeConflictError(
              'Conflict: Your data is out of date. Another session has saved newer changes.',
              currentVer,
              existingUd
            );
          }
        }
      }

      const delRes = await Product.deleteMany({ userId: req.user.sub, source: 'user' }, sessionOpts);

      if (!existingUd) {
        return {
          deletedCount: delRes.deletedCount || 0,
          version: 0,
          updatedAt: null
        };
      }

      const setFields = {
        inventory: []
      };
      if (clearShoppingList) {
        setFields.shoppingList = [];
      }

      const { filter, update } = buildUserDataVersionUpdate(existingUd, hasVersion, clientVersion, setFields);
      const updatedUd = await UserData.findOneAndUpdate(
        filter,
        update,
        { new: true, runValidators: true, ...sessionOpts }
      );

      if (!updatedUd) {
        const latest = await UserData.findOne({ userId: req.user.sub }, null, sessionOpts).lean();
        throw makeConflictError(
          'Conflict: Another session updated this document concurrently.',
          latest ? (Number(latest.version) || 1) : 1,
          latest
        );
      }

      return {
        deletedCount: delRes.deletedCount || 0,
        version: updatedUd.version,
        updatedAt: updatedUd.updatedAt
      };
    });

    triggerPantryAlertCheckAsync(req.app, req.user.sub);

    return res.set('Cache-Control', 'no-store').json({
      success: true,
      ok: true,
      deletedCount: result.deletedCount,
      version: result.version,
      updatedAt: result.updatedAt
    });
  } catch (e) {
    if (e && e.status === 409) {
      return res.status(409).json({
        error: e.message,
        currentVersion: e.currentVersion,
        serverData: e.serverData || null
      });
    }
    return next(e);
  }
});

// ----------------------------------------------------------------------------
// 4c. PUT /api/products/inventory — Atomically replace user inventory (Backup Restore)
// ----------------------------------------------------------------------------
router.put('/inventory', auth, async (req, res, next) => {
  try {
    if (!req.app.locals.mongoReady) {
      return res.status(503).json({ error: 'MongoDB is unavailable. Backup could not be restored to the database.' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawProducts = Array.isArray(body.products)
      ? body.products
      : (Array.isArray(body.inventory) ? body.inventory : null);

    if (!rawProducts) {
      return res.status(400).json({ error: 'products must be an array.' });
    }
    if (rawProducts.length > 5000) {
      return res.status(413).json({ error: 'Too many inventory records.' });
    }

    const hasShoppingList = body.shoppingList !== undefined;
    const shoppingList = hasShoppingList ? (Array.isArray(body.shoppingList) ? body.shoppingList : null) : null;
    if (hasShoppingList && !shoppingList) {
      return res.status(400).json({ error: 'shoppingList must be an array.' });
    }
    if (shoppingList && shoppingList.length > 2000) {
      return res.status(413).json({ error: 'Too many shopping list records.' });
    }

    const isPlainRecord = value =>
      value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
    if (shoppingList && !shoppingList.every(isPlainRecord)) {
      return res.status(400).json({ error: 'Each shopping-list entry must be an object.' });
    }

    const serializedSize = Buffer.byteLength(
      JSON.stringify({ products: rawProducts, shoppingList: shoppingList || [] }),
      'utf8'
    );
    if (serializedSize > 900 * 1024) {
      return res.status(413).json({ error: 'Restored data exceeds the 900 KB limit.' });
    }

    const hasVersion = body.version !== undefined && body.version !== null;
    const clientVersion = hasVersion ? Number(body.version) : null;
    if (hasVersion && (!Number.isInteger(clientVersion) || clientVersion < 0)) {
      return res.status(400).json({ error: 'A non-negative integer version is required.' });
    }

    const docsToInsert = [];
    for (let i = 0; i < rawProducts.length; i++) {
      const item = rawProducts[i];
      if (!isPlainRecord(item)) {
        return res.status(400).json({ error: `Inventory item at index ${i} must be an object.` });
      }
      const name = String(item.name || '').trim();
      if (!name || name.length > 100) {
        return res.status(400).json({ error: `Inventory item at index ${i} requires a name (1-100 characters).` });
      }
      const category = String(item.category || '').trim();
      if (!category) {
        return res.status(400).json({ error: `Inventory item at index ${i} requires a category.` });
      }
      const imageUrl = String(item.imageUrl || item.image || '').trim();
      const customIdRaw = item.customId !== undefined ? item.customId : item.id;
      const customId = customIdRaw !== undefined && customIdRaw !== null && String(customIdRaw).trim() !== ''
        ? String(customIdRaw).trim()
        : undefined;

      docsToInsert.push({
        userId: req.user.sub,
        name,
        normalizedName: norm(name),
        category,
        quantity: item.quantity !== undefined ? String(item.quantity).trim() || '1 unit' : '1 unit',
        expiryDate: item.expiryDate !== undefined ? String(item.expiryDate).trim() : '',
        warrantyDate: item.warrantyDate !== undefined ? String(item.warrantyDate).trim() : '',
        description: item.description !== undefined ? String(item.description).slice(0, 500).trim() : '',
        imageUrl,
        image: imageUrl,
        status: item.status !== undefined ? String(item.status).trim() || 'Safe' : 'Safe',
        source: 'user',
        catalogProductId: String(item.catalogProductId || '').trim(),
        customId
      });
    }

    const result = await runWithProductAndUserDataSafety(req.user.sub, async (session) => {
      const sessionOpts = session ? { session } : {};
      const existingUd = await UserData.findOne({ userId: req.user.sub }, null, sessionOpts);

      if (hasVersion) {
        if (!existingUd && clientVersion !== 0) {
          throw makeConflictError(
            'Conflict: Document does not exist on server yet, but client sent a non-zero version.',
            0,
            null
          );
        }
        if (existingUd) {
          const currentVer = Number(existingUd.version) || 1;
          if (clientVersion !== currentVer) {
            throw makeConflictError(
              'Conflict: Your data is out of date. Another session has saved newer changes.',
              currentVer,
              existingUd
            );
          }
        }
      }

      await Product.deleteMany({ userId: req.user.sub, source: 'user' }, sessionOpts);

      const inserted = docsToInsert.length > 0
        ? await Product.insertMany(docsToInsert, { ...sessionOpts, ordered: true })
        : [];

      const formatted = inserted.map(formatInventoryProduct);
      const udInventory = formatted.map(item => ({
        id: item.id,
        userId: req.user.sub,
        name: item.name,
        category: item.category,
        quantity: item.quantity,
        expiryDate: item.expiryDate,
        warrantyDate: item.warrantyDate,
        description: item.description,
        imageUrl: item.imageUrl,
        status: item.status
      }));

      if (!existingUd) {
        const createdArr = await UserData.create([{
          userId: req.user.sub,
          inventory: udInventory,
          shoppingList: hasShoppingList ? shoppingList : [],
          version: 1
        }], sessionOpts);
        const createdUd = Array.isArray(createdArr) ? createdArr[0] : createdArr;
        return {
          products: formatted,
          shoppingList: createdUd.shoppingList || [],
          version: createdUd.version,
          updatedAt: createdUd.updatedAt
        };
      }

      const setFields = {
        inventory: udInventory
      };
      if (hasShoppingList) {
        setFields.shoppingList = shoppingList;
      }

      const { filter, update } = buildUserDataVersionUpdate(existingUd, hasVersion, clientVersion, setFields);
      const updatedUd = await UserData.findOneAndUpdate(
        filter,
        update,
        { new: true, runValidators: true, ...sessionOpts }
      );

      if (!updatedUd) {
        const latest = await UserData.findOne({ userId: req.user.sub }, null, sessionOpts).lean();
        throw makeConflictError(
          'Conflict: Another session updated this document concurrently.',
          latest ? (Number(latest.version) || 1) : 1,
          latest
        );
      }

      return {
        products: formatted,
        shoppingList: updatedUd.shoppingList || [],
        version: updatedUd.version,
        updatedAt: updatedUd.updatedAt
      };
    });

    triggerPantryAlertCheckAsync(req.app, req.user.sub);

    return res.set('Cache-Control', 'no-store').json({
      success: true,
      ok: true,
      products: result.products,
      shoppingList: result.shoppingList,
      version: result.version,
      updatedAt: result.updatedAt
    });
  } catch (e) {
    if (e && e.status === 409) {
      return res.status(409).json({
        error: e.message,
        currentVersion: e.currentVersion,
        serverData: e.serverData || null
      });
    }
    return next(e);
  }
});

// ----------------------------------------------------------------------------
// 5. GET /api/products/:id
// ----------------------------------------------------------------------------
// Retrieves a single product by its MongoDB _id, customId, or dataset ID.
// Public catalog/dataset records ('dataset', 'api') remain readable without auth.
// User-owned pantry records ('user') require JWT auth and strict owner match.
router.get('/:id', async (req, res, next) => {
  try {
    const id = String(req.params.id || '').trim();
    const isObjectId = mongoose.Types.ObjectId.isValid(id);
    const datasetIdRaw = id.startsWith('dataset_') ? id.slice(8) : id;
    const parsedDatasetId = /^\d+$/.test(datasetIdRaw) ? Number(datasetIdRaw) : null;

    let publicDoc = null;
    if (req.app.locals.mongoReady) {
      const publicClauses = [];
      if (isObjectId) publicClauses.push({ _id: id });
      if (parsedDatasetId !== null) publicClauses.push({ datasetId: parsedDatasetId });
      if (publicClauses.length > 0) {
        publicDoc = await Product.findOne({
          source: { $ne: 'user' },
          $or: publicClauses
        }).lean();
      }
    }

    if (!publicDoc) {
      const match = localProducts.find(p => String(p.id) === id || `dataset_${p.id}` === id);
      if (match) publicDoc = { ...match, id: `dataset_${match.id}`, source: 'dataset' };
    }

    if (publicDoc) {
      return res.json({ product: publicDoc });
    }

    // Non-catalog lookups require authentication and strict owner scoping
    return auth(req, res, async () => {
      try {
        if (!req.app.locals.mongoReady) {
          return res.status(503).json({
            error: 'MongoDB is unavailable. Inventory products could not be retrieved from the database.'
          });
        }

        const userDoc = await Product.findOne({
          userId: req.user.sub,
          source: 'user',
          $or: [
            ...(isObjectId ? [{ _id: id }] : []),
            { customId: id }
          ]
        }).lean();

        if (!userDoc) {
          return res.status(404).json({ error: 'Product not found or unauthorized.' });
        }

        return res.set('Cache-Control', 'no-store').json({
          product: formatInventoryProduct(userDoc)
        });
      } catch (innerErr) {
        return next(innerErr);
      }
    });
  } catch (e) { next(e); }
});

// ----------------------------------------------------------------------------
// 6. PUT /api/products/:id (and PUT /api/products/inventory/:id)
// ----------------------------------------------------------------------------
// Updates an existing pantry inventory item in MongoDB.
// Multi-tenant security check: query must match `userId: req.user.sub`.
// If user B tries to update user A's product, the filter returns null (HTTP 404).
async function handleUpdateProduct(req, res, next) {
  try {
    if (!req.app.locals.mongoReady) {
      return res.status(503).json({ error: 'MongoDB is unavailable. Changes could not be saved to the database.' });
    }

    const id = req.params.id;
    const isObjectId = mongoose.Types.ObjectId.isValid(id);
    const filter = {
      userId: req.user.sub,
      source: 'user',
      $or: [
        ...(isObjectId ? [{ _id: id }] : []),
        { customId: id }
      ]
    };

    const { error, fields } = validateProductInput(req.body, { isCreate: false });
    if (error) {
      return res.status(400).json({ error });
    }
    if (Object.keys(fields).length === 0) {
      return res.status(400).json({ error: 'Provide at least one product field to update.' });
    }
    const updateFields = { ...fields, updatedAt: new Date() };

    const updatedDoc = await Product.findOneAndUpdate(filter, { $set: updateFields }, { new: true, runValidators: true });
    if (!updatedDoc) {
      return res.status(404).json({ error: 'Product not found or unauthorized.' });
    }

    const formatted = formatInventoryProduct(updatedDoc);

    // Keep legacy UserData.inventory in sync
    try {
      const ud = await UserData.findOne({ userId: req.user.sub });
      if (ud && Array.isArray(ud.inventory)) {
        const itemIdx = ud.inventory.findIndex(item => item && (item.id === id || item._id === id || item.id === formatted.id));
        if (itemIdx !== -1) {
          Object.assign(ud.inventory[itemIdx], updateFields);
          ud.markModified('inventory');
          await ud.save();
        }
      }
    } catch (udErr) {
      console.warn('UserData inventory sync notice on product update:', udErr.message);
    }

    res.json({ success: true, product: formatted });
    triggerPantryAlertCheckAsync(req.app, req.user.sub);
  } catch (e) { next(e); }
}

router.put('/inventory/:id', auth, handleUpdateProduct);
router.put('/:id', auth, handleUpdateProduct);

// ----------------------------------------------------------------------------
// 7. DELETE /api/products/:id (and DELETE /api/products/inventory/:id)
// ----------------------------------------------------------------------------
// Removes an inventory provision from MongoDB for the authenticated user.
// Strictly checks `userId: req.user.sub` so users cannot delete others' items.
async function handleDeleteProduct(req, res, next) {
  try {
    if (!req.app.locals.mongoReady) {
      return res.status(503).json({ error: 'MongoDB is unavailable. Product could not be deleted from the database.' });
    }

    const id = req.params.id;
    const isObjectId = mongoose.Types.ObjectId.isValid(id);
    const filter = {
      userId: req.user.sub,
      source: 'user',
      $or: [
        ...(isObjectId ? [{ _id: id }] : []),
        { customId: id }
      ]
    };

    const deletedDoc = await Product.findOneAndDelete(filter);
    if (!deletedDoc) {
      return res.status(404).json({ error: 'Product not found or unauthorized.' });
    }

    // Keep legacy UserData.inventory in sync
    try {
      const ud = await UserData.findOne({ userId: req.user.sub });
      if (ud && Array.isArray(ud.inventory)) {
        ud.inventory = ud.inventory.filter(item => item && item.id !== id && item._id !== id && item.id !== deletedDoc._id.toString());
        ud.markModified('inventory');
        await ud.save();
      }
    } catch (udErr) {
      console.warn('UserData inventory sync notice on product delete:', udErr.message);
    }

    res.json({ success: true, message: 'Product deleted successfully.' });
    triggerPantryAlertCheckAsync(req.app, req.user.sub);
  } catch (e) { next(e); }
}

router.delete('/inventory/:id', auth, handleDeleteProduct);
router.delete('/:id', auth, handleDeleteProduct);

module.exports = router;
