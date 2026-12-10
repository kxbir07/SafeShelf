/**
 * ============================================================================
 * SafeShelf — Approximate IP Geolocation Service
 * (server/services/geolocationService.js)
 * ============================================================================
 * Purpose:
 *   Resolves a login request's IP address to an approximate geographical
 *   location string ("City, State/Region, Country") for security sign-in
 *   notification emails without ever exposing the raw IP address.
 *
 * Security & Reliability:
 *   - Skips external API calls for loopback, private, link-local, multicast,
 *     or malformed IP addresses, returning "Location unavailable".
 *   - Enforces a short request timeout so lookups cannot stall background tasks.
 *   - Caches results in a bounded in-memory TTL cache and deduplicates
 *     concurrent lookups for the same IP.
 *   - Never logs raw IP addresses or resolved user locations.
 *   - Supports setGeolocationFetcher() for deterministic automated tests.
 * ============================================================================
 */

const net = require('net');
const { stripControlChars } = require('./emailTemplates');

const UNAVAILABLE_LOCATION = 'Location unavailable';
const DEFAULT_TIMEOUT_MS = 1500;
const SUCCESS_CACHE_TTL_MS = 60 * 60 * 1000;
const FAILURE_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

const locationCache = new Map();
const inFlightLookups = new Map();

let customFetcher = null;

// Strips port numbers, IPv6 brackets, IPv4-mapped prefixes, and zone IDs before validation
function normalizeIpAddress(rawIp) {
  let ip = String(rawIp || '').trim();
  if (!ip) return '';

  // Strip IPv6 brackets and optional port (e.g. "[2001:db8::1]:443" or "1.2.3.4:8080")
  if (ip.startsWith('[')) {
    const endBracket = ip.indexOf(']');
    if (endBracket !== -1) {
      ip = ip.slice(1, endBracket);
    }
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.slice(0, ip.lastIndexOf(':'));
  }

  // Normalize IPv4-mapped IPv6 addresses
  if (/^::ffff:/i.test(ip)) {
    ip = ip.slice(7);
  }

  // Strip IPv6 zone index if present (e.g. "fe80::1%eth0")
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) {
    ip = ip.slice(0, zoneIdx);
  }

  return net.isIP(ip) ? ip.toLowerCase() : '';
}

// Filters out loopback, private LAN, CGNAT, link-local, and reserved ranges that have no public geo location
function isNonPublicIp(ip) {
  const version = net.isIP(ip);
  if (!version) return true;

  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8 ("this network")
    if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true; // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
    if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // Multicast & reserved (224.0.0.0/4+)
    return false;
  }

  // IPv6 checks
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // Unique local fc00::/7
  if (/^fe[89ab]/.test(lower)) return true; // Link-local fe80::/10
  if (lower.startsWith('ff')) return true; // Multicast ff00::/8
  if (lower.startsWith('2001:db8:')) return true; // Documentation prefix
  return false;
}

// Combines non-empty city, region, and country strings while removing adjacent duplicates
function formatLocationParts(payload) {
  if (!payload || typeof payload !== 'object' || payload.success === false || payload.error) {
    return '';
  }

  const rawCity = stripControlChars(payload.city || '').slice(0, 80);
  const rawRegion = stripControlChars(payload.region || payload.regionName || payload.state || '').slice(0, 80);
  const rawCountry = stripControlChars(payload.country || payload.country_name || '').slice(0, 80);

  const parts = [];
  for (const part of [rawCity, rawRegion, rawCountry]) {
    if (!part) continue;
    // Avoid repeating identical adjacent labels (e.g. city === region)
    if (parts.length > 0 && parts[parts.length - 1].toLowerCase() === part.toLowerCase()) {
      continue;
    }
    parts.push(part);
  }

  if (parts.length === 0) return '';
  return parts.join(', ').slice(0, 180);
}

// Simple FIFO-bounded TTL cache avoids repeating external API calls for the same IP
function getCachedLocation(ip) {
  const entry = locationCache.get(ip);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    locationCache.delete(ip);
    return null;
  }
  return entry.location;
}

function setCachedLocation(ip, location, ttlMs) {
  if (locationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = locationCache.keys().next().value;
    if (oldestKey !== undefined) {
      locationCache.delete(oldestKey);
    }
  }
  locationCache.set(ip, {
    location,
    expiresAt: Date.now() + ttlMs
  });
}

// Clamps configurable timeout between 100 ms and 5000 ms so login notifications stay responsive
function getTimeoutMs(overrideMs) {
  const candidate = Number(overrideMs !== undefined ? overrideMs : process.env.GEOLOCATION_TIMEOUT_MS);
  if (Number.isFinite(candidate) && candidate >= 100 && candidate <= 5000) {
    return candidate;
  }
  return DEFAULT_TIMEOUT_MS;
}

async function fetchGeolocationPayload(ip, timeoutMs) {
  if (typeof customFetcher === 'function') {
    return customFetcher(ip, { timeoutMs });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://ipwho.is/${encodeURIComponent(ip)}?fields=success,city,region,country`;
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP_${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves an IP address to "City, State/Region, Country" or "Location unavailable".
 * Never throws and never exposes raw IP or location values in logs.
 */
async function resolveApproxLocation(rawIp, options = {}) {
  const ip = normalizeIpAddress(rawIp);
  if (!ip || isNonPublicIp(ip)) {
    return UNAVAILABLE_LOCATION;
  }

  const cached = getCachedLocation(ip);
  if (cached !== null) {
    return cached;
  }

  // Deduplicate concurrent lookups so simultaneous logins from the same IP share one request
  if (inFlightLookups.has(ip)) {
    return inFlightLookups.get(ip);
  }

  const timeoutMs = getTimeoutMs(options.timeoutMs);

  const lookupPromise = (async () => {
    try {
      const payload = await fetchGeolocationPayload(ip, timeoutMs);
      const formatted = formatLocationParts(payload);
      if (formatted) {
        setCachedLocation(ip, formatted, SUCCESS_CACHE_TTL_MS);
        return formatted;
      }
      setCachedLocation(ip, UNAVAILABLE_LOCATION, FAILURE_CACHE_TTL_MS);
      return UNAVAILABLE_LOCATION;
    } catch (err) {
      const reason = err && err.name === 'AbortError' ? 'timeout' : (err && err.message ? err.message : 'unavailable');
      console.warn(`[Geolocation] Approximate location lookup failed (${reason}); using fallback.`);
      setCachedLocation(ip, UNAVAILABLE_LOCATION, FAILURE_CACHE_TTL_MS);
      return UNAVAILABLE_LOCATION;
    } finally {
      inFlightLookups.delete(ip);
    }
  })();

  inFlightLookups.set(ip, lookupPromise);
  return lookupPromise;
}

/**
 * Allows automated tests to supply a deterministic geolocation fetcher.
 * Pass `null` to restore live HTTPS geolocation lookups.
 */
function setGeolocationFetcher(fetcherFn) {
  customFetcher = typeof fetcherFn === 'function' ? fetcherFn : null;
}

function clearGeolocationCache() {
  locationCache.clear();
  inFlightLookups.clear();
}

module.exports = {
  UNAVAILABLE_LOCATION,
  normalizeIpAddress,
  isNonPublicIp,
  formatLocationParts,
  resolveApproxLocation,
  setGeolocationFetcher,
  clearGeolocationCache
};
