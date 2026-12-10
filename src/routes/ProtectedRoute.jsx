/* ============================================================================
 * SafeShelf — ProtectedRoute Component
 * Prevents unauthenticated users from accessing protected application routes.
 * ============================================================================ */

/* global React */

import { Navigate } from 'react-router-dom';
import { ROUTE_PATHS } from './routeMap.js';
import { useAppContext } from '../context/AppContext.jsx';

// Redirects unauthenticated visitors to /login while letting authenticated users view nested routes
export function ProtectedRoute({ user: userProp, children }) {
  const { user: contextUser } = useAppContext();
  const activeUser = userProp !== undefined ? userProp : contextUser;
  if (!activeUser) {
    return <Navigate to={ROUTE_PATHS.login} replace />;
  }
  return children;
}

export default ProtectedRoute;
