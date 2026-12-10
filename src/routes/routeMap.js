/* ============================================================================
 * SafeShelf — Route Mapping & Legacy View Compatibility
 * Single source of truth mapping URL paths <-> internal view identifiers.
 * ============================================================================ */

// Canonical browser URL paths keyed by internal SafeShelf view names
export const ROUTE_PATHS = {
  dashboard: '/dashboard',
  inventory: '/inventory',
  expiring: '/expiry',
  shopping: '/shopping',
  categories: '/catalog',
  warranty: '/warranty',
  analytics: '/analytics',
  notifications: '/notifications',
  profile: '/settings',
  login: '/login',
  resetPassword: '/reset-password'
};

// Accepts both new routes (/expiry, /catalog) and legacy aliases (/expiring, /categories)
const PATH_TO_VIEW = {
  '/': 'dashboard',
  '/dashboard': 'dashboard',
  '/inventory': 'inventory',
  '/expiry': 'expiring',
  '/expiring': 'expiring',
  '/shopping': 'shopping',
  '/catalog': 'categories',
  '/categories': 'categories',
  '/warranty': 'warranty',
  '/analytics': 'analytics',
  '/notifications': 'notifications',
  '/settings': 'profile',
  '/profile': 'profile'
};

// Resolves a legacy view name or path string into its canonical React Router URL
export function getPathForView(viewOrPath) {
  if (!viewOrPath || typeof viewOrPath !== 'string') return ROUTE_PATHS.dashboard;
  const trimmed = viewOrPath.trim();
  if (ROUTE_PATHS[trimmed]) return ROUTE_PATHS[trimmed];
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const cleanPath = normalizedPath.replace(/\/+$/, '') || '/';
  const matchedView = PATH_TO_VIEW[cleanPath];
  return matchedView ? ROUTE_PATHS[matchedView] : ROUTE_PATHS.dashboard;
}

// Maps the active URL pathname back to a SafeShelf view identifier for nav highlighting
export function getViewForPath(pathname) {
  const clean = String(pathname || '/').replace(/\/+$/, '') || '/';
  return PATH_TO_VIEW[clean] || 'dashboard';
}
