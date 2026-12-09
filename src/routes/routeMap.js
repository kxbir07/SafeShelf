/* ============================================================================
 * SafeShelf — Route Mapping & Legacy View Compatibility
 * Single source of truth mapping URL paths <-> internal view identifiers.
 * ============================================================================ */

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

export function getPathForView(viewOrPath) {
  if (!viewOrPath || typeof viewOrPath !== 'string') return ROUTE_PATHS.dashboard;
  const trimmed = viewOrPath.trim();
  if (ROUTE_PATHS[trimmed]) return ROUTE_PATHS[trimmed];
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const cleanPath = normalizedPath.replace(/\/+$/, '') || '/';
  const matchedView = PATH_TO_VIEW[cleanPath];
  return matchedView ? ROUTE_PATHS[matchedView] : ROUTE_PATHS.dashboard;
}

export function getViewForPath(pathname) {
  const clean = String(pathname || '/').replace(/\/+$/, '') || '/';
  return PATH_TO_VIEW[clean] || 'dashboard';
}
