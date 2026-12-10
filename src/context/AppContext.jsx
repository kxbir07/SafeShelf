/* ============================================================================
 * SafeShelf — Application Context (Phase 3B)
 * Manages shared cross-component application state (auth identity, user
 * preferences, cloud sync badge state, and toast feedback) while bridging cleanly
 * with the existing global AuthModule, StorageModule, and localStorage state.
 * ============================================================================ */

/* global AuthModule, StorageModule */

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useMemo
} from 'react';
import { apiClient, AUTH_TOKEN_KEY, getApiErrorMessage } from '../services/api.js';

export const AppContext = createContext(null);

// Reads the signed-in user profile from AuthModule or falls back to localStorage
function readStoredUser() {
  if (typeof AuthModule !== 'undefined' && AuthModule) {
    if (AuthModule.currentUser) return AuthModule.currentUser;
    if (typeof AuthModule.getCurrentUser === 'function') {
      return AuthModule.getCurrentUser();
    }
  }
  try {
    const raw = localStorage.getItem('safeshelf_current_user');
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(() => readStoredUser());
  const [syncState, setSyncState] = useState(() => (
    typeof StorageModule !== 'undefined' && StorageModule ? (StorageModule.syncState || 'idle') : 'idle'
  ));
  const [syncDetail, setSyncDetail] = useState(() => (
    typeof StorageModule !== 'undefined' && StorageModule ? (StorageModule.syncDetail || '') : ''
  ));
  const [toasts, setToasts] = useState([]);

  // Queues a transient toast notification and auto-removes it after 3.4 seconds
  const pushToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  // Bridge background module events ('sync' / 'auth') and cross-tab storage changes
  useEffect(() => {
    function onSafeShelfChange(e) {
      const topic = e && e.detail && e.detail.topic;
      if (topic === 'sync' && typeof StorageModule !== 'undefined' && StorageModule) {
        setSyncState(StorageModule.syncState || 'idle');
        setSyncDetail(StorageModule.syncDetail || '');
      } else if (topic === 'auth') {
        setUser(readStoredUser());
      }
    }

    function onStorageChange(e) {
      const userKey = typeof AuthModule !== 'undefined' && AuthModule
        ? AuthModule.CURRENT_USER_KEY
        : 'safeshelf_current_user';
      if (e.key === userKey) {
        const nextUser = readStoredUser();
        if (typeof AuthModule !== 'undefined' && AuthModule) {
          AuthModule.currentUser = nextUser;
        }
        setUser(nextUser);
      }
    }

    window.addEventListener('safeshelf:change', onSafeShelfChange);
    window.addEventListener('storage', onStorageChange);
    return () => {
      window.removeEventListener('safeshelf:change', onSafeShelfChange);
      window.removeEventListener('storage', onStorageChange);
    };
  }, []);

  // Updates the active user in React state, AuthModule, and localStorage
  const setAuthenticatedUser = useCallback((loggedInUser) => {
    if (typeof AuthModule !== 'undefined' && AuthModule) {
      AuthModule.currentUser = loggedInUser || null;
      try {
        if (loggedInUser) {
          localStorage.setItem(AuthModule.CURRENT_USER_KEY, JSON.stringify(loggedInUser));
        } else {
          localStorage.removeItem(AuthModule.CURRENT_USER_KEY);
        }
      } catch (_) {}
    }
    setUser(loggedInUser || null);
  }, []);

  // Persists household name/email to MongoDB when online and mirrors changes locally
  const updateProfile = useCallback(async (newName, newEmail) => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (token) {
      try {
        await apiClient.put('/api/auth/profile', { name: newName, email: newEmail });
      } catch (err) {
        if (err && err.response) {
          return { ok: false, error: getApiErrorMessage(err, 'Failed to update profile on server.') };
        }
        console.warn('Server profile update skipped, updating locally:', err.message);
      }
    }

    const base = user || readStoredUser() || {};
    const updatedUser = { ...base, name: newName, email: newEmail };
    if (typeof AuthModule !== 'undefined' && AuthModule) {
      AuthModule.currentUser = updatedUser;
      localStorage.setItem(AuthModule.CURRENT_USER_KEY, JSON.stringify(updatedUser));
    }
    setUser(updatedUser);
    pushToast('Household identity saved.', 'success');
    return { ok: true, user: updatedUser };
  }, [user, pushToast]);

  // Updates notification/reminder preferences locally and syncs email toggles to /api/auth/preferences
  const updatePrefs = useCallback((patch) => {
    const base = user || readStoredUser() || {};
    const updatedUser = { ...base, ...patch };
    if (typeof AuthModule !== 'undefined' && AuthModule) {
      AuthModule.currentUser = updatedUser;
      localStorage.setItem(AuthModule.CURRENT_USER_KEY, JSON.stringify(updatedUser));
    }
    setUser(updatedUser);

    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (token) {
      const prefKeys = ['notificationsEnabled', 'reminderDays', 'loginNotifications', 'lowStockAlerts', 'expiryReminders'];
      const serverPatch = {};
      prefKeys.forEach((k) => {
        if (patch[k] !== undefined) serverPatch[k] = patch[k];
      });
      if (Object.keys(serverPatch).length > 0) {
        apiClient.put('/api/auth/preferences', serverPatch).catch((err) => {
          console.warn('Could not sync email preferences to server:', err.message);
        });
      }
    }

    pushToast('Preferences updated.', 'success');
  }, [user, pushToast]);

  // Pulls authoritative emailPreferences from MongoDB on login/hydration
  const refreshPrefsFromServer = useCallback(async () => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) return;
    try {
      const { data } = await apiClient.get('/api/auth/preferences');
      if (data && data.emailPreferences) {
        const base = readStoredUser();
        if (!base) return;
        const updatedUser = { ...base, ...data.emailPreferences };
        if (typeof AuthModule !== 'undefined' && AuthModule) {
          AuthModule.currentUser = updatedUser;
          localStorage.setItem(AuthModule.CURRENT_USER_KEY, JSON.stringify(updatedUser));
        }
        setUser(updatedUser);
      }
    } catch (_) {}
  }, []);

  // Opens the confirmation dialog (if mounted) before clearing auth session via AuthModule.logout()
  const logout = useCallback(() => {
    const performLogout = () => {
      if (typeof AuthModule !== 'undefined' && AuthModule && typeof AuthModule.logout === 'function') {
        AuthModule.logout();
      }
    };
    if (typeof window !== 'undefined' && window.__SAFESHELF_UI__ && typeof window.__SAFESHELF_UI__.confirm === 'function') {
      window.__SAFESHELF_UI__.confirm(
        'Sign out?',
        'Are you sure you want to sign out of SafeShelf?',
        performLogout,
        'Sign out'
      );
      return;
    }
    performLogout();
  }, []);

  const notificationsEnabled = !user || user.notificationsEnabled !== false;
  const reminderDays = (user && user.reminderDays) || 7;
  const loginNotifications = !user || user.loginNotifications !== false;
  const lowStockAlerts = !user || user.lowStockAlerts !== false;
  const expiryReminders = !user || user.expiryReminders !== false;

  const value = useMemo(() => ({
    user,
    isAuthenticated: Boolean(user),
    notificationsEnabled,
    reminderDays,
    loginNotifications,
    lowStockAlerts,
    expiryReminders,
    syncState,
    syncDetail,
    toasts,
    pushToast,
    setAuthenticatedUser,
    updateProfile,
    updatePrefs,
    refreshPrefsFromServer,
    logout
  }), [
    user,
    notificationsEnabled,
    reminderDays,
    loginNotifications,
    lowStockAlerts,
    expiryReminders,
    syncState,
    syncDetail,
    toasts,
    pushToast,
    setAuthenticatedUser,
    updateProfile,
    updatePrefs,
    refreshPrefsFromServer,
    logout
  ]);

  return (
    <AppContext.Provider value={value}>
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useAppContext must be used within an AppProvider');
  }
  return context;
}

export default AppContext;
