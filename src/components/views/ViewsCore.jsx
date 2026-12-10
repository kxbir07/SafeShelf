/* ============================================================================
 * SafeShelf React UI — Core Views (JSX)
 * (Login, Header, MobileNav, Dashboard, Inventory)
 * Migrated from js/react/views-core.js in Phase 2D.
 * Preserves window.SafeShelfCoreViews bridge for js/react/app.js while using
 * the existing global React 18 runtime and classic global business modules.
 * ============================================================================ */

/* global React, AuthModule, StorageModule, DashboardModule, isValidEmail */

import { NavLink, Link } from 'react-router-dom';
import { ROUTE_PATHS } from '../../routes/routeMap.js';
import { useAppContext } from '../../context/AppContext.jsx';
import { apiClient, AUTH_TOKEN_KEY, getApiErrorMessage } from '../../services/api.js';
import {
  LogoMark,
  ProductVisual,
  StatusPill,
  SubpageHeader,
  formatShortDate,
  formatHeroToday,
  getExpiryVisualMeta,
  CATEGORY_COLORS,
  FORM_CATEGORIES
} from '../ui/UiHelpers.jsx';

/* ------------------------------------------------------------------------
 * 1. Login & Registration View (Login.dc.html)
 * ------------------------------------------------------------------------ */
function PasswordField({ id, value, onChange, placeholder, autoComplete, hasError = false }) {
  const [visible, setVisible] = React.useState(false);
  return (
    <div className="ss-password-wrap">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        className={`in ss-password-input ${hasError ? 'in-error' : ''}`}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        aria-invalid={hasError ? 'true' : undefined}
        required
      />
      <button
        type="button"
        className="ss-password-toggle"
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

// Handles sign-in, registration, forgot-password OTP request, and password-reset flows
export function LoginView({ onAuthenticated, initialMode = 'login', initialResetToken = '' }) {
  const [mode, setMode] = React.useState(initialMode); // 'login' | 'register' | 'forgot' | 'reset'
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [regName, setRegName] = React.useState('');
  const [regEmail, setRegEmail] = React.useState('');
  const [regPassword, setRegPassword] = React.useState('');
  const [regConfirm, setRegConfirm] = React.useState('');
  const [forgotEmail, setForgotEmail] = React.useState('');
  const [resetEmail, setResetEmail] = React.useState('');
  const [resetOtp, setResetOtp] = React.useState('');
  const [resetToken, setResetToken] = React.useState(initialResetToken || '');
  const [resetNewPassword, setResetNewPassword] = React.useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = React.useState('');
  const [error, setError] = React.useState('');
  const [successMsg, setSuccessMsg] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setMode('reset');
    }
  }, [initialResetToken]);

  // Authenticates via /api/auth/login, stores JWT + user prefs locally, and hydrates cloud inventory
  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const cleanEmail = email.trim();
    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }
    setLoading(true);
    try {
      const { data } = await apiClient.post('/api/auth/login', { email: cleanEmail, password }, { skipAuth: true });
      localStorage.setItem(AUTH_TOKEN_KEY, data.token);
      const prefs = (data.user && data.user.emailPreferences) || {};
      const sessionUser = {
        id: data.user.id,
        name: data.user.name,
        email: data.user.email,
        role: data.user.role,
        notificationsEnabled: prefs.notificationsEnabled !== false,
        reminderDays: [3, 7, 14, 30].includes(Number(prefs.reminderDays)) ? Number(prefs.reminderDays) : 7,
        loginNotifications: prefs.loginNotifications !== false,
        lowStockAlerts: prefs.lowStockAlerts !== false,
        expiryReminders: prefs.expiryReminders !== false
      };
      localStorage.setItem(AuthModule.CURRENT_USER_KEY, JSON.stringify(sessionUser));
      AuthModule.currentUser = sessionUser;
      await StorageModule.syncFromServer();
      onAuthenticated(sessionUser);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Email or password is incorrect'));
    } finally {
      setLoading(false);
    }
  }

  // Validates household registration inputs and creates a new account via /api/auth/register
  async function handleRegister(e) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const cleanName = regName.trim();
    const cleanEmail = regEmail.trim();
    if (cleanName.length < 2) {
      setError('Household name must contain at least 2 characters.');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (regPassword.length < 8) {
      setError('Password must contain at least 8 characters.');
      return;
    }
    if (regPassword !== regConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await apiClient.post('/api/auth/register', { name: cleanName, email: cleanEmail, password: regPassword }, { skipAuth: true });
      setMode('login');
      setEmail(cleanEmail);
      setPassword('');
      setSuccessMsg('Household account created. Please sign in.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Registration failed.'));
    } finally {
      setLoading(false);
    }
  }

  // Requests a single-use OTP and reset link via /api/auth/forgot-password
  async function handleForgotPassword(e) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const cleanEmail = forgotEmail.trim();
    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    setLoading(true);
    try {
      const { data } = await apiClient.post('/api/auth/forgot-password', { email: cleanEmail }, { skipAuth: true });
      setResetEmail(cleanEmail);
      setResetToken('');
      setSuccessMsg(
        (data && data.message) ||
        'If an account with that email exists, a password reset code and link have been sent.'
      );
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to process password reset request.'));
    } finally {
      setLoading(false);
    }
  }

  // Completes password reset using either URL ?token=... or email + 6-digit OTP
  async function handleResetPassword(e) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const cleanEmail = resetEmail.trim();
    const cleanOtp = resetOtp.trim();
    if (!resetToken) {
      if (!cleanEmail || !isValidEmail(cleanEmail)) {
        setError('Please enter your email address.');
        return;
      }
      if (!/^\d{6}$/.test(cleanOtp)) {
        setError('Please enter the 6-digit reset code from your email.');
        return;
      }
    }
    if (resetNewPassword.length < 8 || resetNewPassword.length > 128) {
      setError('New password must contain between 8 and 128 characters.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const payload = resetToken
        ? { token: resetToken, newPassword: resetNewPassword }
        : { email: cleanEmail, otp: cleanOtp, newPassword: resetNewPassword };
      const { data } = await apiClient.post('/api/auth/reset-password', payload, { skipAuth: true });
      setMode('login');
      if (cleanEmail) setEmail(cleanEmail);
      setPassword('');
      setResetOtp('');
      setResetToken('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      setSuccessMsg((data && data.message) || 'Password reset successful. You can now sign in.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Invalid or expired reset code or link.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div id="authContainer" className="ss-auth-split">
      <aside className="ss-auth-left">
        <div style={{ fontFamily: 'var(--font-serif)', fontWeight: 700, fontSize: 28, display: 'flex', alignItems: 'center', gap: 12 }}>
          <svg width={32} height={32} viewBox="0 0 30 30" aria-hidden="true">
            <rect x={3} y={4} width={24} height={3} rx={1.5} fill="#F3EDE0" />
            <rect x={3} y={14} width={24} height={3} rx={1.5} fill="#F3EDE0" />
            <rect x={3} y={24} width={24} height={3} rx={1.5} fill="#F3EDE0" />
            <rect x={7} y={8} width={5} height={6} rx={1.5} fill="#D8452B" />
            <rect x={14} y={18} width={5} height={6} rx={1.5} fill="#3E8E5A" />
            <rect x={20} y={8} width={4} height={6} rx={1.5} fill="#F2B632" />
          </svg>
          SafeShelf
        </div>
        <div className="t1" style={{ fontSize: 'clamp(36px, 4.5vw, 64px)', lineHeight: 1.05 }}>
          Know what you have.
          <br />
          Know what needs attention.
          <br />
          <i style={{ color: '#F2B632' }}>Know what to replenish.</i>
        </div>
        <div style={{ fontSize: 14, color: '#9BDDB0', fontWeight: 500 }}>
          Inventory · Expiry · Shopping · Warranty
        </div>
      </aside>

      <main className="ss-auth-right">
        <div className="ss-auth-form-box">
          <div className="fl" style={{ marginBottom: 6 }}>
            <button
              type="button"
              id="showLoginBtn"
              className={`pl ${mode === 'login' ? 'pl-active' : ''}`}
              onClick={() => { setMode('login'); setError(''); }}
            >
              Sign in
            </button>
            <button
              type="button"
              id="showRegisterBtn"
              className={`pl ${mode === 'register' ? 'pl-active' : ''}`}
              onClick={() => { setMode('register'); setError(''); setSuccessMsg(''); }}
            >
              Register household
            </button>
          </div>

          {mode === 'login' ? (
            <form id="loginForm" onSubmit={handleLogin} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h1 className="t1" style={{ fontSize: 40, marginBottom: 4 }}>Welcome back</h1>
              <label className="mu" htmlFor="loginEmail">Email</label>
              <input
                id="loginEmail"
                type="email"
                className={`in ${error && !email ? 'in-error' : ''}`}
                placeholder="sharma@example.com"
                value={email}
                onChange={(e) => { setEmail(e.target.value); if (error) setError(''); }}
                autoComplete="email"
                aria-invalid={error && !email ? 'true' : undefined}
                required
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="mu" htmlFor="loginPassword">Password</label>
                <button
                  type="button"
                  id="showForgotPasswordBtn"
                  style={{ border: 0, background: 'transparent', padding: 0, color: '#14261D', fontSize: 12, fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}
                  onClick={() => {
                    setForgotEmail(email.trim());
                    setMode('forgot');
                    setError('');
                    setSuccessMsg('');
                  }}
                >
                  Forgot password?
                </button>
              </div>
              <PasswordField
                id="loginPassword"
                placeholder="••••••••"
                value={password}
                onChange={(e) => { setPassword(e.target.value); if (error) setError(''); }}
                autoComplete="current-password"
                hasError={Boolean(error)}
              />
              {error ? (
                <div id="loginError" role="alert"><StatusPill tone="r" label={error} /></div>
              ) : (
                <div id="loginError" style={{ display: 'none' }} />
              )}
              {successMsg ? <div id="loginSuccess" aria-live="polite"><StatusPill tone="g" label={successMsg} /></div> : null}
              <button type="submit" className="pr" style={{ width: '100%', marginTop: 6 }} disabled={loading}>
                {loading ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          ) : mode === 'register' ? (
            <form id="registerForm" onSubmit={handleRegister} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h1 className="t1" style={{ fontSize: 40, marginBottom: 4 }}>Create household</h1>
              <label className="mu" htmlFor="regName">Household / Full name</label>
              <input
                id="regName"
                type="text"
                className={`in ${error && regName.trim().length < 2 ? 'in-error' : ''}`}
                placeholder="Sharma Household"
                value={regName}
                onChange={(e) => { setRegName(e.target.value); if (error) setError(''); }}
                aria-invalid={error && regName.trim().length < 2 ? 'true' : undefined}
                required
              />
              <label className="mu" htmlFor="regEmail">Email</label>
              <input
                id="regEmail"
                type="email"
                className={`in ${error && !isValidEmail(regEmail.trim()) ? 'in-error' : ''}`}
                placeholder="sharma@example.com"
                value={regEmail}
                onChange={(e) => { setRegEmail(e.target.value); if (error) setError(''); }}
                aria-invalid={error && !isValidEmail(regEmail.trim()) ? 'true' : undefined}
                required
              />
              <label className="mu" htmlFor="regPassword">Password (min 8 characters)</label>
              <PasswordField
                id="regPassword"
                placeholder="Min. 8 characters"
                value={regPassword}
                onChange={(e) => { setRegPassword(e.target.value); if (error) setError(''); }}
                autoComplete="new-password"
                hasError={Boolean(error && regPassword.length < 8)}
              />
              <label className="mu" htmlFor="regConfirm">Confirm password</label>
              <PasswordField
                id="regConfirm"
                placeholder="Re-enter password"
                value={regConfirm}
                onChange={(e) => { setRegConfirm(e.target.value); if (error) setError(''); }}
                autoComplete="new-password"
                hasError={Boolean(error && regPassword !== regConfirm)}
              />
              {error ? (
                <div id="registerError" role="alert"><StatusPill tone="r" label={error} /></div>
              ) : (
                <div id="registerError" style={{ display: 'none' }} />
              )}
              <button type="submit" className="pr" style={{ width: '100%', marginTop: 6 }} disabled={loading}>
                {loading ? 'Creating household…' : 'Create household'}
              </button>
            </form>
          ) : mode === 'forgot' ? (
            <form id="forgotPasswordForm" onSubmit={handleForgotPassword} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h1 className="t1" style={{ fontSize: 38, marginBottom: 4 }}>Recover account</h1>
              <div className="mu">Enter your registered email and we will send a single-use 6-digit reset code and link.</div>
              <label className="mu" htmlFor="forgotEmailInput">Email</label>
              <input
                id="forgotEmailInput"
                type="email"
                className={`in ${error ? 'in-error' : ''}`}
                placeholder="sharma@example.com"
                value={forgotEmail}
                onChange={(e) => { setForgotEmail(e.target.value); if (error) setError(''); }}
                autoComplete="email"
                aria-invalid={error ? 'true' : undefined}
                required
              />
              {error ? <div id="forgotError" role="alert"><StatusPill tone="r" label={error} /></div> : null}
              {successMsg ? <div id="forgotSuccess" aria-live="polite"><StatusPill tone="g" label={successMsg} /></div> : null}
              <button type="submit" className="pr" style={{ width: '100%', marginTop: 6 }} disabled={loading}>
                {loading ? 'Sending reset code…' : 'Send reset code'}
              </button>
              <div className="fl" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                <button
                  type="button"
                  id="enterResetCodeBtn"
                  className="act act-sm"
                  onClick={() => {
                    if (forgotEmail.trim()) setResetEmail(forgotEmail.trim());
                    setResetToken('');
                    setMode('reset');
                    setError('');
                    setSuccessMsg('');
                  }}
                >
                  I have a reset code
                </button>
                <button
                  type="button"
                  className="act act-sm"
                  onClick={() => { setMode('login'); setError(''); setSuccessMsg(''); }}
                >
                  Back to sign in
                </button>
              </div>
            </form>
          ) : (
            <form id="resetPasswordForm" onSubmit={handleResetPassword} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h1 className="t1" style={{ fontSize: 38, marginBottom: 4 }}>Reset password</h1>
              {resetToken ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <StatusPill tone="g" label="Using secure email reset link" />
                  <button
                    type="button"
                    className="act act-sm"
                    onClick={() => setResetToken('')}
                  >
                    Use 6-digit code instead
                  </button>
                </div>
              ) : (
                <>
                  <label className="mu" htmlFor="resetEmailInput">Email</label>
                  <input
                    id="resetEmailInput"
                    type="email"
                    className={`in ${error && !isValidEmail(resetEmail.trim()) ? 'in-error' : ''}`}
                    placeholder="sharma@example.com"
                    value={resetEmail}
                    onChange={(e) => { setResetEmail(e.target.value); if (error) setError(''); }}
                    aria-invalid={error && !isValidEmail(resetEmail.trim()) ? 'true' : undefined}
                    required
                  />
                  <label className="mu" htmlFor="resetOtpInput">6-digit reset code</label>
                  <input
                    id="resetOtpInput"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    className={`in ${error && !/^\d{6}$/.test(resetOtp.trim()) ? 'in-error' : ''}`}
                    placeholder="123456"
                    value={resetOtp}
                    onChange={(e) => { setResetOtp(e.target.value.replace(/\D/g, '').slice(0, 6)); if (error) setError(''); }}
                    aria-invalid={error && !/^\d{6}$/.test(resetOtp.trim()) ? 'true' : undefined}
                    required
                  />
                </>
              )}
              <label className="mu" htmlFor="resetNewPasswordInput">New password (min 8 characters)</label>
              <PasswordField
                id="resetNewPasswordInput"
                placeholder="Min. 8 characters"
                value={resetNewPassword}
                onChange={(e) => { setResetNewPassword(e.target.value); if (error) setError(''); }}
                autoComplete="new-password"
                hasError={Boolean(error && (resetNewPassword.length < 8 || resetNewPassword.length > 128))}
              />
              <label className="mu" htmlFor="resetConfirmPasswordInput">Confirm new password</label>
              <PasswordField
                id="resetConfirmPasswordInput"
                placeholder="Re-enter new password"
                value={resetConfirmPassword}
                onChange={(e) => { setResetConfirmPassword(e.target.value); if (error) setError(''); }}
                autoComplete="new-password"
                hasError={Boolean(error && resetNewPassword !== resetConfirmPassword)}
              />
              {error ? <div id="resetError" role="alert"><StatusPill tone="r" label={error} /></div> : null}
              <button type="submit" className="pr" style={{ width: '100%', marginTop: 6 }} disabled={loading}>
                {loading ? 'Updating password…' : 'Update password'}
              </button>
              <div className="fl" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                <button
                  type="button"
                  className="act act-sm"
                  onClick={() => { setMode('forgot'); setError(''); setSuccessMsg(''); }}
                >
                  Request new code
                </button>
                <button
                  type="button"
                  className="act act-sm"
                  onClick={() => { setMode('login'); setError(''); setSuccessMsg(''); }}
                >
                  Back to sign in
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------------
 * 2. Top Navigation Bar (HeaderBar)
 * ------------------------------------------------------------------------ */
const NAV_ITEMS = [
  { id: 'dashboard', path: ROUTE_PATHS.dashboard, label: 'Home' },
  { id: 'inventory', path: ROUTE_PATHS.inventory, label: 'Inventory' },
  { id: 'expiring', path: ROUTE_PATHS.expiring, label: 'Expiry' },
  { id: 'shopping', path: ROUTE_PATHS.shopping, label: 'Shopping' },
  { id: 'categories', path: ROUTE_PATHS.categories, label: 'Catalog' },
  { id: 'warranty', path: ROUTE_PATHS.warranty, label: 'Warranty' },
  { id: 'analytics', path: ROUTE_PATHS.analytics, label: 'Analytics' }
];

// Top navigation bar with route links, cloud sync status pill, notification popover, and profile menu
export function HeaderBar({
  activeView,
  onNavigate,
  notifications,
  onOpenProduct
}) {
  const { user, syncState, syncDetail, logout } = useAppContext();
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);
  const headerRef = React.useRef(null);

  React.useEffect(() => {
    function handleOutside(e) {
      if (headerRef.current && !headerRef.current.contains(e.target)) {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    }
    function handleEscape(e) {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    }
    document.addEventListener('click', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('click', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const initial = user && user.name ? user.name.trim().charAt(0).toUpperCase() : 'S';
  const syncTextMap = {
    pending: '☁️ Syncing…',
    saved: '☁️ Synced',
    offline: '☁️ Offline',
    conflict: '⚠️ Conflict',
    failed: '⚠️ Sync error'
  };
  const syncText = syncTextMap[syncState] || '';

  return (
    <header className="ss-header" ref={headerRef}>
      <button
        type="button"
        className="ss-brand"
        onClick={() => onNavigate('dashboard')}
        aria-label="SafeShelf Home"
      >
        <LogoMark size={30} />
        SafeShelf
      </button>

      <nav className="ss-nav-pill-bar" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.id}
            to={item.path}
            data-view={item.id}
            className={({ isActive }) => `n nav-item ${isActive ? 'on active' : ''}`}
            onClick={() => {
              setNotifOpen(false);
              setProfileOpen(false);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      <div className="ss-header-actions">
        {syncText ? (
          <div
            id="cloudSyncStatus"
            className={`ss-sync-pill cloud-sync-${syncState}`}
            title={syncDetail || syncText}
          >
            {syncText}
          </div>
        ) : null}

        {/* Notification Bell + Floating Popover (Main.dc.html) */}
        <div className="ss-popover-anchor">
          <button
            type="button"
            id="notifBtn"
            className="ss-icon-circle"
            aria-label={`Notifications, ${notifications.length} active`}
            aria-expanded={notifOpen}
            aria-haspopup="true"
            onClick={(e) => {
              e.stopPropagation();
              setProfileOpen(false);
              setNotifOpen((v) => !v);
            }}
          >
            <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
              <path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" />
            </svg>
            {notifications.length > 0 ? (
              <span id="notifBadge" className="ss-notif-count">{notifications.length}</span>
            ) : null}
          </button>

          {notifOpen ? (
            <div id="notifDropdown" className="ss-popover">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <b style={{ fontFamily: 'var(--font-serif)', fontSize: 18 }}>Notifications</b>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    background: notifications.length > 0 ? '#F3C5B8' : '#D5EBDD',
                    color: notifications.length > 0 ? '#7A1F0E' : '#1F4D33',
                    borderRadius: 999,
                    padding: '3px 10px'
                  }}
                >
                  {`${notifications.length} active`}
                </span>
              </div>
              {notifications.length === 0 ? (
                <div className="mu" style={{ padding: '12px 0', borderTop: '1px solid var(--border-row)' }}>
                  {user && user.notificationsEnabled === false
                    ? 'Notifications are paused in Settings.'
                    : 'All shelves look fresh. No active alerts.'}
                </div>
              ) : (
                notifications.slice(0, 4).map((alert) => (
                  <div
                    key={alert.key}
                    className="ss-popover-item"
                    onClick={() => {
                      setNotifOpen(false);
                      onOpenProduct(alert.item);
                    }}
                  >
                    <b>{alert.headline}</b>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>{alert.subline}</div>
                  </div>
                ))
              )}
              <Link
                to={ROUTE_PATHS.notifications}
                data-view="notifications"
                style={{ display: 'block', marginTop: 10, fontSize: 13, fontWeight: 600, color: 'var(--ink-primary)' }}
                onClick={() => {
                  setNotifOpen(false);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Open Notification Center
              </Link>
            </div>
          ) : null}
        </div>

        {/* Profile Avatar + Popover */}
        <div className="ss-popover-anchor">
          <button
            type="button"
            id="profileBtn"
            className="ss-avatar-circle"
            aria-label="Profile and settings"
            aria-expanded={profileOpen}
            aria-haspopup="true"
            onClick={(e) => {
              e.stopPropagation();
              setNotifOpen(false);
              setProfileOpen((v) => !v);
            }}
          >
            {initial}
          </button>

          {profileOpen ? (
            <div id="profileDropdown" className="ss-popover ss-profile-popover">
              <div style={{ paddingBottom: 10 }}>
                <div className="profile-name" style={{ fontWeight: 700, fontSize: 15 }}>
                  {(user && user.name) || 'Household'}
                </div>
                <div className="mu" style={{ marginTop: 2 }}>{(user && user.email) || ''}</div>
              </div>
              <div
                id="navProfileItem"
                className="ss-popover-item"
                onClick={() => { setProfileOpen(false); onNavigate('profile'); }}
              >
                Settings &amp; household
              </div>
              <div
                className="ss-popover-item"
                onClick={() => { setProfileOpen(false); onNavigate('notifications'); }}
              >
                {`Notification center (${notifications.length})`}
              </div>
              <div
                id="logoutBtn"
                className="ss-popover-item"
                style={{ color: '#A8321C', fontWeight: 600 }}
                onClick={() => { setProfileOpen(false); logout(); }}
              >
                Sign out
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------------
 * 3. Mobile Bottom Navigation + More Sheet (Mobile.dc.html)
 * ------------------------------------------------------------------------ */
export function MobileBottomNav({ activeView, onNavigate, notificationsCount }) {
  const { logout } = useAppContext();
  const [moreOpen, setMoreOpen] = React.useState(false);

  const primaryTabs = [
    { id: 'dashboard', label: 'Home' },
    { id: 'inventory', label: 'Shelf' },
    { id: 'shopping', label: 'List' },
    { id: 'expiring', label: 'Expiry' }
  ];

  const isMoreActive = ['categories', 'warranty', 'analytics', 'notifications', 'profile'].includes(activeView);

  React.useEffect(() => {
    if (!moreOpen) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') setMoreOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  return (
    <>
      <nav className="ss-mobile-bottom-nav" aria-label="Mobile navigation">
        {primaryTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`ss-mobile-nav-btn ${activeView === tab.id ? 'active' : ''}`}
            onClick={() => { setMoreOpen(false); onNavigate(tab.id); }}
          >
            {tab.label}
          </button>
        ))}
        <button
          type="button"
          id="mobileMenuBtn"
          className={`ss-mobile-nav-btn ${isMoreActive ? 'active' : ''}`}
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          onClick={() => setMoreOpen((v) => !v)}
        >
          More
        </button>
      </nav>

      {moreOpen ? (
        <div
          id="mobileOverlay"
          className="ss-mobile-more-sheet"
          onClick={(e) => { if (e.target.id === 'mobileOverlay') setMoreOpen(false); }}
        >
          <div className="ss-mobile-more-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <h2 style={{ margin: 0 }}>More views</h2>
              <button type="button" className="act act-sm" onClick={() => setMoreOpen(false)}>Close</button>
            </div>
            {[
              { id: 'categories', label: 'Catalog' },
              { id: 'warranty', label: 'Warranty ledger' },
              { id: 'analytics', label: 'Analytics & session' },
              { id: 'notifications', label: `Notifications (${notificationsCount})` },
              { id: 'profile', label: 'Settings & backup' }
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`pl ${activeView === item.id ? 'pl-active' : ''}`}
                style={{ width: '100%', justifyContent: 'flex-start' }}
                onClick={() => { setMoreOpen(false); onNavigate(item.id); }}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              className="act act-danger"
              style={{ width: '100%', marginTop: 4 }}
              onClick={() => { setMoreOpen(false); logout(); }}
            >
              Sign out
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------------
 * 4. Dashboard View (Main.dc.html)
 * ------------------------------------------------------------------------ */
// Aggregates shelf freshness metrics, editorial headline status, and timeline zone placement
export function DashboardView({
  productsList,
  shoppingList,
  onNavigate,
  onOpenAdd,
  onOpenProduct,
  onEditProduct,
  onDeleteProduct,
  onAddToShopping
}) {
  const { user } = useAppContext();
  const total = productsList.length;
  let expiredCount = 0;
  let expiringSoonCount = 0;
  const catCounts = {};

  productsList.forEach((item) => {
    if (item.category) catCounts[item.category] = (catCounts[item.category] || 0) + 1;
    const days = DashboardModule.getDaysRemaining(item.expiryDate);
    if (days !== Infinity) {
      if (days < 0) expiredCount++;
      else if (days <= 7) expiringSoonCount++;
    }
  });

  const attentionCount = expiredCount + expiringSoonCount;
  const safeCount = Math.max(0, total - attentionCount);
  const healthPct = total > 0 ? Math.max(0, Math.min(100, Math.round((safeCount / total) * 100))) : 100;
  const ringDash = Math.round((healthPct / 100) * 289);
  const pendingShopCount = (shoppingList || []).filter((i) => !i.purchased).length;

  // Headline matching Main.dc.html editorial cadence
  let line1 = 'All shelves look calm.';
  let line2 = 'Everything is fresh.';
  let line2Color = '#3E8E5A';
  if (total === 0) {
    line1 = 'Your shelves are empty.';
    line2 = 'Add your first item.';
    line2Color = '#D8452B';
  } else if (expiredCount > 0 && expiringSoonCount > 0) {
    line1 = `${expiredCount} ${expiredCount === 1 ? 'thing has' : 'things have'} turned.`;
    line2 = `${expiringSoonCount} ${expiringSoonCount === 1 ? 'is' : 'are'} turning.`;
    line2Color = '#D8452B';
  } else if (expiredCount > 0) {
    line1 = `${expiredCount} ${expiredCount === 1 ? 'thing has' : 'things have'} turned.`;
    line2 = 'Needs your attention.';
    line2Color = '#D8452B';
  } else if (expiringSoonCount > 0) {
    line1 = 'Nothing has turned.';
    line2 = `${expiringSoonCount} ${expiringSoonCount === 1 ? 'is' : 'are'} turning.`;
    line2Color = '#D8452B';
  }

  // Build timeline chips placed across the 4 zones
  const timelineChips = React.useMemo(() => {
    const dated = productsList
      .map((item) => ({ item, days: DashboardModule.getDaysRemaining(item.expiryDate) }))
      .filter((x) => x.days !== Infinity)
      .sort((a, b) => a.days - b.days);

    const expiredBucket = dated.filter((x) => x.days < 0).slice(0, 3);
    const urgentBucket = dated.filter((x) => x.days >= 0 && x.days <= 3).slice(0, 3);
    const upcomingBucket = dated.filter((x) => x.days >= 4 && x.days <= 7).slice(0, 2);
    const safeBucket = dated.filter((x) => x.days >= 8).slice(0, 3);

    const placeBucket = (bucket, startPct, endPct, dotColor, topRows) => {
      return bucket.map((entry, idx) => {
        const span = Math.max(2, endPct - startPct);
        const leftPct = bucket.length === 1 ? startPct : startPct + (idx / Math.max(bucket.length - 1, 1)) * span;
        const top = topRows[idx % topRows.length];
        const meta = getExpiryVisualMeta(entry.item);
        return {
          item: entry.item,
          left: `${Math.min(82, Math.max(1.5, leftPct)).toFixed(1)}%`,
          top,
          dotColor,
          shortLabel: meta.shortLabel
        };
      });
    };

    return [
      ...placeBucket(expiredBucket, 1.5, 11, '#D8452B', [36, 138, 86]),
      ...placeBucket(urgentBucket, 28, 36, '#E09A00', [86, 138, 36]),
      ...placeBucket(upcomingBucket, 49, 54, '#8A7A4A', [36, 138]),
      ...placeBucket(safeBucket, 65, 79, '#3E8E5A', [36, 86, 138])
    ];
  }, [productsList]);

  // "Needs you now" items: expired, expiring <= 7 days, out of stock, or low stock
  const needsNowItems = React.useMemo(() => {
    const shoppingNames = new Set((shoppingList || []).filter((s) => !s.purchased).map((s) => String(s.name || '').toLowerCase().trim()));
    const ranked = [];
    productsList.forEach((item) => {
      const days = DashboardModule.getDaysRemaining(item.expiryDate);
      const isOut = StorageModule.isOutOfStock(item.quantity);
      const isLow = StorageModule.isLowStock(item.quantity, 1);
      const isUrgent = days !== Infinity && days <= 7;
      if (isUrgent || isOut || isLow) {
        let score = 100;
        if (days !== Infinity && days < 0) score = days; // negative -> highest priority
        else if (days !== Infinity && days <= 3) score = days;
        else if (isOut) score = 4;
        else if (days !== Infinity && days <= 7) score = days + 1;
        else if (isLow) score = 9;
        ranked.push({
          item,
          score,
          isOut,
          isLow,
          onShoppingList: shoppingNames.has(String(item.name || '').toLowerCase().trim()),
          meta: getExpiryVisualMeta(item)
        });
      }
    });
    ranked.sort((a, b) => a.score - b.score);
    return ranked.slice(0, 4);
  }, [productsList, shoppingList]);

  // "Where it lives" top 4 categories
  const topCategories = React.useMemo(() => {
    const entries = Object.keys(catCounts).map((name) => ({ name, count: catCounts[name] }));
    entries.sort((a, b) => b.count - a.count);
    const max = entries.length ? entries[0].count : 1;
    return entries.slice(0, 4).map((e) => ({ ...e, widthPct: Math.max(12, Math.round((e.count / max) * 100)) }));
  }, [catCounts]);

  // "Just stocked" latest 4 items
  const justStocked = React.useMemo(() => {
    return [...productsList].slice(0, 4);
  }, [productsList]);

  return (
    <section id="dashboardView" className="ss-animate-up" style={{ display: 'flex', flexDirection: 'column', gap: 30 }}>
      {/* Hero + Freshness Ring */}
      <div className="ss-hero-grid">
        <div>
          <div id="dashboardGreeting" className="eb">{`${(user && user.name) || 'Household'} · ${formatHeroToday()}`}</div>
          <h1 className="t1-hero">
            {line1}
            <br />
            <i style={{ color: line2Color }}>{line2}</i>
          </h1>
          <div className="fl" style={{ marginTop: 14 }}>
            <button type="button" id="dashAddProductBtn" className="pr" onClick={onOpenAdd}>+ Add product</button>
            <button
              type="button"
              className="act"
              style={{ padding: '12px 22px', fontSize: 15 }}
              onClick={() => onNavigate(expiredCount > 0 ? 'inventory' : 'expiring', expiredCount > 0 ? { status: 'Expired' } : {})}
            >
              {expiredCount > 0 ? 'Review expired' : 'Expiry tracker'}
            </button>
            <button
              type="button"
              className="act"
              style={{ padding: '12px 22px', fontSize: 15 }}
              onClick={() => onNavigate('shopping')}
            >
              {`Open shopping list · ${pendingShopCount}`}
            </button>
          </div>
        </div>

        <div
          className="ss-freshness-card"
          role="button"
          tabIndex={0}
          onClick={() => onNavigate('analytics')}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onNavigate('analytics'); }}
          style={{ cursor: 'pointer' }}
        >
          <svg width={110} height={110} viewBox="0 0 110 110" role="img" aria-label={`Freshness ${healthPct} percent`} style={{ flex: 'none' }}>
            <circle cx={55} cy={55} r={46} fill="none" stroke="#35503F" strokeWidth={12} />
            <circle
              cx={55}
              cy={55}
              r={46}
              fill="none"
              stroke="#9BDDB0"
              strokeWidth={12}
              strokeLinecap="round"
              className="ring"
              strokeDasharray={`${ringDash} 289`}
              transform="rotate(-90 55 55)"
            />
            <text
              id="dashboardHealthPercentage"
              x={55}
              y={63}
              textAnchor="middle"
              fontFamily="Fraunces, serif"
              fontSize={30}
              fill="#F3EDE0"
              fontWeight={700}
            >
              {`${healthPct}%`}
            </text>
          </svg>
          <div style={{ fontSize: 14, lineHeight: 1.45 }}>
            <b style={{ fontFamily: 'var(--font-serif)', fontSize: 18 }}>Freshness integrity</b>
            <br />
            {total === 0
              ? 'Add products to begin tracking freshness.'
              : `${safeCount} of ${total} products safely tracked. ${attentionCount} need you.`}
          </div>
        </div>
      </div>

      {/* Interactive Shelf Timeline ("The shelf, by days left") */}
      <section aria-label="Expiry timeline" className="ss-timeline-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 26 }}>The shelf, by days left</h2>
          <span className="mu">Each product sits where its expiry date falls</span>
        </div>
        <div className="ss-timeline-track">
          <div className="ss-timeline-inner" style={{ position: 'relative', width: '100%', height: '100%' }}>
            <div style={{ position: 'absolute', left: 0, width: '26.3%', top: 0, bottom: 0, background: '#F3C5B8' }} />
            <div style={{ position: 'absolute', left: '26.3%', width: '21.1%', top: 0, bottom: 0, background: '#F8DFA0' }} />
            <div style={{ position: 'absolute', left: '47.4%', width: '15.8%', top: 0, bottom: 0, background: '#EFE5C8' }} />
            <div style={{ position: 'absolute', left: '26.3%', top: 0, bottom: 0, width: 3, background: '#14261D' }} />
            <div
              style={{
                position: 'absolute',
                left: '26.3%',
                top: 6,
                transform: 'translateX(-50%)',
                background: '#14261D',
                color: '#F3EDE0',
                fontSize: 11,
                fontWeight: 700,
                padding: '3px 8px',
                borderRadius: 999,
                letterSpacing: '.06em'
              }}
            >
              TODAY
            </div>

            {timelineChips.length === 0 ? (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none'
                }}
              >
                <span className="mu" style={{ background: 'rgba(255,255,255,0.85)', padding: '8px 16px', borderRadius: 999 }}>
                  Add products with expiry dates to populate the timeline
                </span>
              </div>
            ) : (
              timelineChips.map((chip, idx) => (
                <button
                  key={chip.item.id || chip.item._id || idx}
                  type="button"
                  className="chip"
                  style={{ animationDelay: `${0.12 + idx * 0.06}s`, left: chip.left, top: chip.top }}
                  onClick={() => onOpenProduct(chip.item)}
                  title={`${chip.item.name} · ${chip.shortLabel}`}
                >
                  <i style={{ background: chip.dotColor }} />
                  <b>{chip.item.name}</b>
                  {' '}
                  {chip.shortLabel}
                </button>
              ))
            )}

            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 10,
                display: 'flex',
                fontSize: 12,
                fontWeight: 600,
                color: '#14261D',
                pointerEvents: 'none'
              }}
            >
              <span style={{ width: '26.3%', paddingLeft: 14 }}>Expired</span>
              <span style={{ width: '21.1%', paddingLeft: 14 }}>Urgent · 0–3 days</span>
              <span style={{ width: '15.8%', paddingLeft: 14 }}>Upcoming · 4–7</span>
              <span style={{ flex: 1, paddingLeft: 18 }}>Safe · 8+ days</span>
            </div>
          </div>
        </div>
      </section>

      {/* Hidden/accessible metric hooks kept clean for analytics/testing visibility */}
      <div style={{ display: 'none' }}>
        <span id="metricTotal">{total}</span>
        <span id="metricExpiring">{expiringSoonCount}</span>
        <span id="metricExpired">{expiredCount}</span>
        <span id="metricCategories">{Object.keys(catCounts).length}</span>
      </div>

      {/* 3-Column Bottom Cards: Needs you now / Where it lives / Just stocked */}
      <section className="g3">
        {/* Card 1: Needs you now */}
        <div className="c">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
            <h2 style={{ margin: 0 }}>Needs you now</h2>
            <Link
              to={ROUTE_PATHS.expiring}
              className="mu"
              style={{ fontWeight: 600, textDecoration: 'none' }}
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              All alerts →
            </Link>
          </div>
          {needsNowItems.length === 0 ? (
            <div className="mu" style={{ paddingTop: 18 }}>Nothing urgent right now. All stocked items look healthy.</div>
          ) : (
            needsNowItems.map(({ item, isOut, isLow, onShoppingList, meta }) => (
              <div
                key={item.id || item._id}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '14px 0', borderTop: '1px solid #EEE6D2' }}
              >
                <div style={{ minWidth: 0, cursor: 'pointer' }} onClick={() => onOpenProduct(item)}>
                  <div><b>{item.name}</b>{` · ${item.quantity}`}</div>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 600,
                      color: meta.tone === 'r' ? '#A8321C' : (meta.tone === 'a' ? '#8A5A00' : '#4F5F55')
                    }}
                  >
                    {meta.relativeLabel}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexShrink: 0, alignItems: 'center' }}>
                  {(isOut || isLow) && onShoppingList ? (
                    <span style={{ fontSize: 12, fontWeight: 600, background: '#D5EBDD', color: '#1F4D33', padding: '5px 12px', borderRadius: 999 }}>
                      On shopping list
                    </span>
                  ) : null}
                  <button type="button" className="act act-sm" onClick={() => onEditProduct(item)}>Edit</button>
                  {meta.days < 0 ? (
                    <button type="button" className="act act-sm" onClick={() => onDeleteProduct(item)}>Remove</button>
                  ) : (!onShoppingList ? (
                    <button type="button" className="act act-sm" onClick={() => onAddToShopping(item)}>+ List</button>
                  ) : null)}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Card 2: Where it lives */}
        <div className="c">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
            <h2 style={{ margin: 0 }}>Where it lives</h2>
            <Link
              to={ROUTE_PATHS.inventory}
              className="mu"
              style={{ fontWeight: 600, textDecoration: 'none' }}
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              Browse →
            </Link>
          </div>
          {topCategories.length === 0 ? (
            <div className="mu" style={{ paddingTop: 10 }}>No categories tracked yet.</div>
          ) : (
            topCategories.map((cat) => (
              <div
                key={cat.name}
                style={{ fontSize: 13, marginBottom: 14, cursor: 'pointer' }}
                onClick={() => onNavigate('inventory', { category: cat.name })}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                  <span>{cat.name}</span>
                  <b>{cat.count}</b>
                </div>
                <div className="bar">
                  <b style={{ width: `${cat.widthPct}%`, background: CATEGORY_COLORS[cat.name] || '#14261D' }} />
                </div>
              </div>
            ))
          )}
        </div>

        {/* Card 3: Just stocked (Dark forest gradient) */}
        <div className="d">
          <h2 style={{ margin: '0 0 14px' }}>Just stocked</h2>
          {justStocked.length === 0 ? (
            <div style={{ color: '#9BDDB0', fontSize: 14 }}>Your recently added items will appear here.</div>
          ) : (
            <div id="recentTableBody">
              {justStocked.map((item) => {
                const meta = getExpiryVisualMeta(item);
                const labelColor = meta.tone === 'r' ? '#F3C5B8' : (meta.tone === 'a' ? '#F8DFA0' : '#9BDDB0');
                return (
                  <div
                    key={item.id || item._id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '11px 0',
                      borderTop: '1px solid #35503F',
                      fontSize: 14,
                      cursor: 'pointer'
                    }}
                    onClick={() => onOpenProduct(item)}
                  >
                    <span>{`${item.name} · ${item.quantity}`}</span>
                    <span style={{ color: labelColor, fontWeight: 600 }}>{meta.shortLabel}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </section>
  );
}

/* ------------------------------------------------------------------------
 * 5. Inventory View — Table & Grid Modes (Inventory.dc.html, InventoryGrid.dc.html, States.dc.html)
 * ------------------------------------------------------------------------ */
// Filterable, sortable pantry ledger supporting Table and Grid views plus URL query filters
export function InventoryView({
  productsList,
  initialCategory,
  initialStatus,
  onOpenAdd,
  onOpenProduct,
  onEditProduct,
  onDeleteProduct,
  onAddToShopping,
  onNavigate
}) {
  const [viewMode, setViewMode] = React.useState('table'); // 'table' | 'grid'
  const [search, setSearch] = React.useState('');
  const [categoryFilter, setCategoryFilter] = React.useState(initialCategory || 'All Categories');
  const [statusFilter, setStatusFilter] = React.useState(initialStatus || 'All Statuses');
  const [sortBy, setSortBy] = React.useState('expiryDate');
  const [sortDir, setSortDir] = React.useState('asc');

  React.useEffect(() => {
    if (initialCategory !== undefined) setCategoryFilter(initialCategory || 'All Categories');
  }, [initialCategory]);

  React.useEffect(() => {
    if (initialStatus !== undefined) setStatusFilter(initialStatus || 'All Statuses');
  }, [initialStatus]);

  const availableCategories = React.useMemo(() => {
    const set = new Set(FORM_CATEGORIES);
    productsList.forEach((p) => { if (p.category) set.add(p.category); });
    return ['All Categories', ...Array.from(set)];
  }, [productsList]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = productsList.filter((item) => {
      const matchesSearch = !q ||
        (item.name && item.name.toLowerCase().includes(q)) ||
        (item.description && item.description.toLowerCase().includes(q)) ||
        (item.category && item.category.toLowerCase().includes(q));
      const matchesCat = categoryFilter === 'All Categories' || item.category === categoryFilter;
      const statusInfo = DashboardModule.getItemStatus(item.expiryDate);
      const isOut = StorageModule.isOutOfStock(item.quantity);
      const isLow = StorageModule.isLowStock(item.quantity, 1);

      let matchesStatus = true;
      if (statusFilter === 'Safe' || statusFilter === 'Expiring Soon' || statusFilter === 'Expired') {
        matchesStatus = statusInfo.text === statusFilter;
      } else if (statusFilter === 'Low stock') {
        matchesStatus = isLow;
      } else if (statusFilter === 'Out of stock') {
        matchesStatus = isOut;
      }
      return matchesSearch && matchesCat && matchesStatus;
    });
    return DashboardModule.sortProducts(list, sortBy, sortDir);
  }, [productsList, search, categoryFilter, statusFilter, sortBy, sortDir]);

  function toggleSort(field) {
    if (sortBy === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(field);
      setSortDir('asc');
    }
  }

  function clearFilters() {
    setSearch('');
    setCategoryFilter('All Categories');
    setStatusFilter('All Statuses');
  }

  return (
    <section id="inventoryView" className="ss-animate-up" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <SubpageHeader
        eyebrow={viewMode === 'grid' ? 'Inventory · grid view' : `Inventory · ${productsList.length} products`}
        titlePrefix={viewMode === 'grid' ? 'Shelf by ' : 'Everything on your '}
        titleAccent={viewMode === 'grid' ? 'shelf' : 'shelves'}
        action={(
          <button type="button" id="openAddDrawerBtn" className="pr" onClick={onOpenAdd}>
            + Add product
          </button>
        )}
      />

      {/* Search & Filter Toolbar */}
      <div className="fl ss-search-toolbar">
        <input
          id="searchInput"
          type="text"
          className="in"
          style={{ flex: '1 1 220px', minWidth: 0 }}
          aria-label="Search inventory"
          placeholder="Search by name, brand or notes"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {(search || categoryFilter !== 'All Categories' || statusFilter !== 'All Statuses') ? (
          <button type="button" className="act act-sm" onClick={clearFilters}>
            Reset
          </button>
        ) : null}
        <select
          id="categoryFilter"
          className={`pl ${categoryFilter !== 'All Categories' ? 'on' : ''}`}
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          {availableCategories.map((c) => (
            <option key={c} value={c}>{c === 'All Categories' ? 'All categories' : c}</option>
          ))}
        </select>

        <select
          id="statusFilter"
          className={`pl ${statusFilter !== 'All Statuses' ? 'on' : ''}`}
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="All Statuses">All statuses</option>
          <option value="Safe">Fresh / Safe</option>
          <option value="Expiring Soon">Expiring soon (≤ 7d)</option>
          <option value="Expired">Expired</option>
          <option value="Low stock">Low stock</option>
          <option value="Out of stock">Out of stock</option>
        </select>

        <button
          type="button"
          id="viewModeTableBtn"
          className={`pl ${viewMode === 'table' ? 'pl-active' : ''}`}
          onClick={() => setViewMode('table')}
        >
          Table
        </button>
        <button
          type="button"
          id="viewModeGridBtn"
          className={`pl ${viewMode === 'grid' ? 'pl-active' : ''}`}
          onClick={() => setViewMode('grid')}
        >
          Grid
        </button>
      </div>

      {/* Empty States (States.dc.html) */}
      {productsList.length === 0 ? (
        <div className="c" style={{ textAlign: 'left' }}>
          <h2>Empty inventory</h2>
          <svg width={220} height={90} viewBox="0 0 220 90" aria-hidden="true">
            <rect x={10} y={30} width={200} height={4} rx={2} fill="#14261D" />
            <rect x={10} y={78} width={200} height={4} rx={2} fill="#14261D" />
            <rect x={40} y={10} width={22} height={20} rx={5} fill="none" stroke="#14261D" strokeDasharray="4 4" strokeWidth={2} />
            <rect x={120} y={58} width={22} height={20} rx={5} fill="none" stroke="#14261D" strokeDasharray="4 4" strokeWidth={2} />
          </svg>
          <div style={{ fontSize: 18, margin: '10px 0 14px' }}>Your shelves are empty.</div>
          <div className="fl">
            <button type="button" className="pr" onClick={onOpenAdd}>Add first product</button>
            <button type="button" className="act" onClick={() => onNavigate('categories')}>Browse catalog</button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="c">
          <h2>No search results</h2>
          <div style={{ fontSize: 18, marginBottom: 6 }}>
            {search ? `Nothing matches “${search}”.` : 'Nothing matches the selected filters.'}
          </div>
          <div className="mu" style={{ marginBottom: 14 }}>Try another spelling, or clear filters.</div>
          <button type="button" className="act" onClick={clearFilters}>Clear filters</button>
        </div>
      ) : viewMode === 'table' ? (
        /* Table Mode (Inventory.dc.html) */
        <div id="productTableWrapper" className="c">
          <div className="rw rw-head rw-cols">
            {[
              { field: 'name', label: 'PRODUCT' },
              { field: 'category', label: 'CATEGORY' },
              { field: 'quantity', label: 'QTY' },
              { field: 'expiryDate', label: 'EXPIRY' }
            ].map((col) => (
              <div
                key={col.field}
                className="ss-sort-header"
                role="button"
                tabIndex={0}
                aria-sort={sortBy === col.field ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                onClick={() => toggleSort(col.field)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleSort(col.field);
                  }
                }}
              >
                <b className="mu">{`${col.label} ${sortBy === col.field ? (sortDir === 'asc' ? '▲' : '▼') : ''}`}</b>
              </div>
            ))}
            <div><b className="mu">STATUS</b></div>
            <div />
          </div>

          <div id="productTableBody">
            {filtered.map((item) => {
              const meta = getExpiryVisualMeta(item);
              const id = item.id || item._id;
              return (
                <div
                  key={id}
                  className="rw rw-cols inventory-row"
                  style={{ cursor: 'pointer' }}
                  onClick={() => onOpenProduct(item)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <ProductVisual item={item} size={40} />
                    <div style={{ minWidth: 0 }}>
                      <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</b>
                      {item.description ? (
                        <span className="mu" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.description}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div>{item.category}</div>
                  <div>{item.quantity}</div>
                  <div>{formatShortDate(item.expiryDate)}</div>
                  <div><StatusPill tone={meta.tone} label={meta.badgeLabel} /></div>
                  <div
                    style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button type="button" className="act act-sm action-edit" onClick={() => onEditProduct(item)}>Edit</button>
                    <button type="button" className="act act-sm action-delete" onClick={() => onDeleteProduct(item)}>Delete</button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mu" style={{ paddingTop: 14 }}>
            {`Showing ${filtered.length} of ${productsList.length} products`}
          </div>
        </div>
      ) : (
        /* Grid Mode (InventoryGrid.dc.html) */
        <div id="productGridWrapper" className="g4">
          {filtered.map((item) => {
            const meta = getExpiryVisualMeta(item);
            const id = item.id || item._id;
            return (
              <div
                key={id}
                className="c c-hoverable"
                style={{ padding: 20, cursor: 'pointer', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
                onClick={() => onOpenProduct(item)}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <ProductVisual item={item} size={64} className="ss-thumb-lg" />
                    <StatusPill tone={meta.tone} label={meta.badgeLabel} />
                  </div>
                  <div style={{ margin: '14px 0 2px', fontFamily: 'var(--font-serif)', fontSize: 22, fontWeight: 600 }}>{item.name}</div>
                  <div className="mu">{item.category}</div>
                </div>
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, gap: 8 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <b>{item.quantity}</b>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="act act-sm action-shop" onClick={() => onAddToShopping(item)} title="Add to shopping list">+ List</button>
                    <button type="button" className="act act-sm action-edit" onClick={() => onEditProduct(item)}>Edit</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

const SafeShelfCoreViews = {
  LoginView,
  HeaderBar,
  MobileBottomNav,
  DashboardView,
  InventoryView
};

if (typeof window !== 'undefined') {
  window.SafeShelfCoreViews = SafeShelfCoreViews;
}

export default SafeShelfCoreViews;
