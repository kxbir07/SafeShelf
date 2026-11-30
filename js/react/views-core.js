/* ============================================================================
 * SafeShelf React UI — Core Views (Login, Header, MobileNav, Dashboard, Inventory)
 * ============================================================================ */
(function () {
  const {
    h, Fragment, LogoMark, ProductVisual, StatusPill, SubpageHeader,
    formatShortDate, formatHeroToday, getExpiryVisualMeta, CATEGORY_COLORS, FORM_CATEGORIES
  } = window.SafeShelfUI;

  /* ------------------------------------------------------------------------
   * 1. Login & Registration View (Login.dc.html)
   * ------------------------------------------------------------------------ */
  function LoginView({ onAuthenticated }) {
    const [mode, setMode] = React.useState('login'); // 'login' | 'register'
    const [email, setEmail] = React.useState('');
    const [password, setPassword] = React.useState('');
    const [regName, setRegName] = React.useState('');
    const [regEmail, setRegEmail] = React.useState('');
    const [regPassword, setRegPassword] = React.useState('');
    const [regConfirm, setRegConfirm] = React.useState('');
    const [error, setError] = React.useState('');
    const [successMsg, setSuccessMsg] = React.useState('');
    const [loading, setLoading] = React.useState(false);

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
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, password })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Email or password is incorrect');
        localStorage.setItem('safeshelf_auth_token', data.token);
        const sessionUser = {
          id: data.user.id,
          name: data.user.name,
          email: data.user.email,
          role: data.user.role,
          notificationsEnabled: true,
          reminderDays: 7
        };
        localStorage.setItem(AuthModule.CURRENT_USER_KEY, JSON.stringify(sessionUser));
        AuthModule.currentUser = sessionUser;
        await StorageModule.syncFromServer();
        onAuthenticated(sessionUser);
      } catch (err) {
        setError(err.message || 'Unable to connect to the server.');
      } finally {
        setLoading(false);
      }
    }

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
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: cleanName, email: cleanEmail, password: regPassword })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Registration failed.');
        setMode('login');
        setEmail(cleanEmail);
        setPassword('');
        setSuccessMsg('Household account created. Please sign in.');
      } catch (err) {
        setError(err.message || 'Unable to connect to the server.');
      } finally {
        setLoading(false);
      }
    }

    return h('div', { id: 'authContainer', className: 'ss-auth-split' },
      h('aside', { className: 'ss-auth-left' },
        h('div', { style: { fontFamily: 'var(--font-serif)', fontWeight: 700, fontSize: 28, display: 'flex', alignItems: 'center', gap: 12 } },
          h('svg', { width: 32, height: 32, viewBox: '0 0 30 30', 'aria-hidden': 'true' },
            h('rect', { x: 3, y: 4, width: 24, height: 3, rx: 1.5, fill: '#F3EDE0' }),
            h('rect', { x: 3, y: 14, width: 24, height: 3, rx: 1.5, fill: '#F3EDE0' }),
            h('rect', { x: 3, y: 24, width: 24, height: 3, rx: 1.5, fill: '#F3EDE0' }),
            h('rect', { x: 7, y: 8, width: 5, height: 6, rx: 1.5, fill: '#D8452B' }),
            h('rect', { x: 14, y: 18, width: 5, height: 6, rx: 1.5, fill: '#3E8E5A' }),
            h('rect', { x: 20, y: 8, width: 4, height: 6, rx: 1.5, fill: '#F2B632' })
          ),
          'SafeShelf'
        ),
        h('div', { className: 't1', style: { fontSize: 'clamp(36px, 4.5vw, 64px)', lineHeight: 1.05 } },
          'Know what you have.',
          h('br'),
          'Know what needs attention.',
          h('br'),
          h('i', { style: { color: '#F2B632' } }, 'Know what to replenish.')
        ),
        h('div', { style: { fontSize: 14, color: '#9BDDB0', fontWeight: 500 } },
          'Inventory · Expiry · Shopping · Warranty'
        )
      ),

      h('main', { className: 'ss-auth-right' },
        h('div', { className: 'ss-auth-form-box' },
          h('div', { className: 'fl', style: { marginBottom: 6 } },
            h('button', {
              type: 'button',
              id: 'showLoginBtn',
              className: `pl ${mode === 'login' ? 'pl-active' : ''}`,
              onClick: () => { setMode('login'); setError(''); }
            }, 'Sign in'),
            h('button', {
              type: 'button',
              id: 'showRegisterBtn',
              className: `pl ${mode === 'register' ? 'pl-active' : ''}`,
              onClick: () => { setMode('register'); setError(''); setSuccessMsg(''); }
            }, 'Register household')
          ),

          mode === 'login'
            ? h('form', { id: 'loginForm', onSubmit: handleLogin, noValidate: true, style: { display: 'flex', flexDirection: 'column', gap: 12 } },
              h('h1', { className: 't1', style: { fontSize: 40, marginBottom: 4 } }, 'Welcome back'),
              h('label', { className: 'mu', htmlFor: 'loginEmail' }, 'Email'),
              h('input', {
                id: 'loginEmail',
                type: 'email',
                className: `in ${error && !email ? 'in-error' : ''}`,
                placeholder: 'sharma@example.com',
                value: email,
                onChange: (e) => setEmail(e.target.value),
                autoComplete: 'email',
                required: true
              }),
              h('label', { className: 'mu', htmlFor: 'loginPassword' }, 'Password'),
              h('input', {
                id: 'loginPassword',
                type: 'password',
                className: `in ${error ? 'in-error' : ''}`,
                placeholder: '••••••••',
                value: password,
                onChange: (e) => setPassword(e.target.value),
                autoComplete: 'current-password',
                required: true
              }),
              error ? h('div', { id: 'loginError' }, h(StatusPill, { tone: 'r', label: error })) : h('div', { id: 'loginError', style: { display: 'none' } }),
              successMsg ? h('div', null, h(StatusPill, { tone: 'g', label: successMsg })) : null,
              h('button', { type: 'submit', className: 'pr', style: { width: '100%', marginTop: 6 }, disabled: loading },
                loading ? 'Signing in…' : 'Sign in'
              )
            )
            : h('form', { id: 'registerForm', onSubmit: handleRegister, noValidate: true, style: { display: 'flex', flexDirection: 'column', gap: 12 } },
              h('h1', { className: 't1', style: { fontSize: 40, marginBottom: 4 } }, 'Create household'),
              h('label', { className: 'mu', htmlFor: 'regName' }, 'Household / Full name'),
              h('input', {
                id: 'regName',
                type: 'text',
                className: 'in',
                placeholder: 'Sharma Household',
                value: regName,
                onChange: (e) => setRegName(e.target.value),
                required: true
              }),
              h('label', { className: 'mu', htmlFor: 'regEmail' }, 'Email'),
              h('input', {
                id: 'regEmail',
                type: 'email',
                className: 'in',
                placeholder: 'sharma@example.com',
                value: regEmail,
                onChange: (e) => setRegEmail(e.target.value),
                required: true
              }),
              h('label', { className: 'mu', htmlFor: 'regPassword' }, 'Password (min 8 characters)'),
              h('input', {
                id: 'regPassword',
                type: 'password',
                className: 'in',
                placeholder: 'Min. 8 characters',
                value: regPassword,
                onChange: (e) => setRegPassword(e.target.value),
                required: true
              }),
              h('label', { className: 'mu', htmlFor: 'regConfirm' }, 'Confirm password'),
              h('input', {
                id: 'regConfirm',
                type: 'password',
                className: 'in',
                placeholder: 'Re-enter password',
                value: regConfirm,
                onChange: (e) => setRegConfirm(e.target.value),
                required: true
              }),
              error ? h('div', { id: 'registerError' }, h(StatusPill, { tone: 'r', label: error })) : h('div', { id: 'registerError', style: { display: 'none' } }),
              h('button', { type: 'submit', className: 'pr', style: { width: '100%', marginTop: 6 }, disabled: loading },
                loading ? 'Creating household…' : 'Create household'
              )
            )
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 2. Top Navigation Bar (HeaderBar)
   * ------------------------------------------------------------------------ */
  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Home' },
    { id: 'inventory', label: 'Inventory' },
    { id: 'expiring', label: 'Expiry' },
    { id: 'shopping', label: 'Shopping' },
    { id: 'categories', label: 'Catalog' },
    { id: 'warranty', label: 'Warranty' },
    { id: 'analytics', label: 'Analytics' }
  ];

  function HeaderBar({
    activeView, onNavigate, user, syncState, syncDetail,
    notifications, onOpenProduct, onLogout
  }) {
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
      document.addEventListener('click', handleOutside);
      return () => document.removeEventListener('click', handleOutside);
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

    return h('header', { className: 'ss-header', ref: headerRef },
      h('button', {
        type: 'button',
        className: 'ss-brand',
        onClick: () => onNavigate('dashboard'),
        'aria-label': 'SafeShelf Home'
      },
        h(LogoMark, { size: 30 }),
        'SafeShelf'
      ),

      h('nav', { className: 'ss-nav-pill-bar', 'aria-label': 'Primary Navigation' },
        NAV_ITEMS.map((item) =>
          h('a', {
            key: item.id,
            href: `#${item.id}`,
            className: `n nav-item ${activeView === item.id ? 'on active' : ''}`,
            'data-view': item.id,
            onClick: (e) => {
              e.preventDefault();
              setNotifOpen(false);
              setProfileOpen(false);
              onNavigate(item.id);
            }
          }, item.label)
        )
      ),

      h('div', { className: 'ss-header-actions' },
        syncText
          ? h('div', {
            id: 'cloudSyncStatus',
            className: `ss-sync-pill cloud-sync-${syncState}`,
            title: syncDetail || syncText
          }, syncText)
          : null,

        // Notification Bell + Floating Popover (Main.dc.html)
        h('div', { className: 'ss-popover-anchor' },
          h('button', {
            type: 'button',
            id: 'notifBtn',
            className: 'ss-icon-circle',
            'aria-label': `Notifications, ${notifications.length} active`,
            onClick: (e) => {
              e.stopPropagation();
              setProfileOpen(false);
              setNotifOpen((v) => !v);
            }
          },
            h('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', 'aria-hidden': 'true' },
              h('path', { d: 'M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4' })
            ),
            notifications.length > 0
              ? h('span', { id: 'notifBadge', className: 'ss-notif-count' }, notifications.length)
              : null
          ),

          notifOpen
            ? h('div', { id: 'notifDropdown', className: 'ss-popover' },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } },
                h('b', { style: { fontFamily: 'var(--font-serif)', fontSize: 18 } }, 'Notifications'),
                h('span', {
                  style: {
                    fontSize: 12,
                    fontWeight: 600,
                    background: notifications.length > 0 ? '#F3C5B8' : '#D5EBDD',
                    color: notifications.length > 0 ? '#7A1F0E' : '#1F4D33',
                    borderRadius: 999,
                    padding: '3px 10px'
                  }
                }, `${notifications.length} active`)
              ),
              notifications.length === 0
                ? h('div', { className: 'mu', style: { padding: '12px 0', borderTop: '1px solid var(--border-row)' } },
                  user && user.notificationsEnabled === false ? 'Notifications are paused in Settings.' : 'All shelves look fresh. No active alerts.'
                )
                : notifications.slice(0, 4).map((alert) =>
                  h('div', {
                    key: alert.key,
                    className: 'ss-popover-item',
                    onClick: () => {
                      setNotifOpen(false);
                      onOpenProduct(alert.item);
                    }
                  },
                    h('b', null, alert.headline),
                    h('div', { style: { fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 } }, alert.subline)
                  )
                ),
              h('a', {
                href: '#notifications',
                style: { display: 'block', marginTop: 10, fontSize: 13, fontWeight: 600, color: 'var(--ink-primary)' },
                onClick: (e) => {
                  e.preventDefault();
                  setNotifOpen(false);
                  onNavigate('notifications');
                }
              }, 'Open Notification Center')
            )
            : null
        ),

        // Profile Avatar + Popover
        h('div', { className: 'ss-popover-anchor' },
          h('button', {
            type: 'button',
            id: 'profileBtn',
            className: 'ss-avatar-circle',
            'aria-label': 'Profile and settings',
            onClick: (e) => {
              e.stopPropagation();
              setNotifOpen(false);
              setProfileOpen((v) => !v);
            }
          }, initial),

          profileOpen
            ? h('div', { id: 'profileDropdown', className: 'ss-popover ss-profile-popover' },
              h('div', { style: { paddingBottom: 10 } },
                h('div', { className: 'profile-name', style: { fontWeight: 700, fontSize: 15 } }, (user && user.name) || 'Household'),
                h('div', { className: 'mu', style: { marginTop: 2 } }, (user && user.email) || '')
              ),
              h('div', {
                id: 'navProfileItem',
                className: 'ss-popover-item',
                onClick: () => { setProfileOpen(false); onNavigate('profile'); }
              }, 'Settings & household'),
              h('div', {
                className: 'ss-popover-item',
                onClick: () => { setProfileOpen(false); onNavigate('notifications'); }
              }, `Notification center (${notifications.length})`),
              h('div', {
                id: 'logoutBtn',
                className: 'ss-popover-item',
                style: { color: '#A8321C', fontWeight: 600 },
                onClick: () => { setProfileOpen(false); onLogout(); }
              }, 'Sign out')
            )
            : null
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 3. Mobile Bottom Navigation + More Sheet (Mobile.dc.html)
   * ------------------------------------------------------------------------ */
  function MobileBottomNav({ activeView, onNavigate, notificationsCount, onLogout }) {
    const [moreOpen, setMoreOpen] = React.useState(false);

    const primaryTabs = [
      { id: 'dashboard', label: 'Home' },
      { id: 'inventory', label: 'Shelf' },
      { id: 'shopping', label: 'List' },
      { id: 'expiring', label: 'Expiry' }
    ];

    const isMoreActive = ['categories', 'warranty', 'analytics', 'notifications', 'profile'].includes(activeView);

    return h(Fragment, null,
      h('nav', { className: 'ss-mobile-bottom-nav', 'aria-label': 'Mobile navigation' },
        primaryTabs.map((tab) =>
          h('button', {
            key: tab.id,
            type: 'button',
            className: `ss-mobile-nav-btn ${activeView === tab.id ? 'active' : ''}`,
            onClick: () => { setMoreOpen(false); onNavigate(tab.id); }
          }, tab.label)
        ),
        h('button', {
          type: 'button',
          id: 'mobileMenuBtn',
          className: `ss-mobile-nav-btn ${isMoreActive ? 'active' : ''}`,
          onClick: () => setMoreOpen((v) => !v)
        }, 'More')
      ),

      moreOpen
        ? h('div', {
          id: 'mobileOverlay',
          className: 'ss-mobile-more-sheet',
          onClick: (e) => { if (e.target.id === 'mobileOverlay') setMoreOpen(false); }
        },
          h('div', { className: 'ss-mobile-more-panel' },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 } },
              h('h2', { style: { margin: 0 } }, 'More views'),
              h('button', { type: 'button', className: 'act act-sm', onClick: () => setMoreOpen(false) }, 'Close')
            ),
            [
              { id: 'categories', label: 'Catalog' },
              { id: 'warranty', label: 'Warranty ledger' },
              { id: 'analytics', label: 'Analytics & session' },
              { id: 'notifications', label: `Notifications (${notificationsCount})` },
              { id: 'profile', label: 'Settings & backup' }
            ].map((item) =>
              h('button', {
                key: item.id,
                type: 'button',
                className: `pl ${activeView === item.id ? 'pl-active' : ''}`,
                style: { width: '100%', justifyContent: 'flex-start' },
                onClick: () => { setMoreOpen(false); onNavigate(item.id); }
              }, item.label)
            ),
            h('button', {
              type: 'button',
              className: 'act act-danger',
              style: { width: '100%', marginTop: 4 },
              onClick: () => { setMoreOpen(false); onLogout(); }
            }, 'Sign out')
          )
        )
        : null
    );
  }

  /* ------------------------------------------------------------------------
   * 4. Dashboard View (Main.dc.html)
   * ------------------------------------------------------------------------ */
  function DashboardView({
    user, productsList, shoppingList, onNavigate, onOpenAdd, onOpenProduct, onEditProduct, onDeleteProduct, onAddToShopping
  }) {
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

    return h('section', { id: 'dashboardView', className: 'ss-animate-up', style: { display: 'flex', flexDirection: 'column', gap: 30 } },
      // Hero + Freshness Ring
      h('div', { className: 'ss-hero-grid' },
        h('div', null,
          h('div', { id: 'dashboardGreeting', className: 'eb' }, `${(user && user.name) || 'Household'} · ${formatHeroToday()}`),
          h('h1', { className: 't1-hero' },
            line1,
            h('br'),
            h('i', { style: { color: line2Color } }, line2)
          ),
          h('div', { className: 'fl', style: { marginTop: 14 } },
            h('button', { type: 'button', id: 'dashAddProductBtn', className: 'pr', onClick: onOpenAdd }, '+ Add product'),
            h('button', {
              type: 'button',
              className: 'act',
              style: { padding: '12px 22px', fontSize: 15 },
              onClick: () => onNavigate(expiredCount > 0 ? 'inventory' : 'expiring', expiredCount > 0 ? { status: 'Expired' } : {})
            }, expiredCount > 0 ? 'Review expired' : 'Expiry tracker'),
            h('button', {
              type: 'button',
              className: 'act',
              style: { padding: '12px 22px', fontSize: 15 },
              onClick: () => onNavigate('shopping')
            }, `Open shopping list · ${pendingShopCount}`)
          )
        ),

        h('div', {
          className: 'ss-freshness-card',
          role: 'button',
          tabIndex: 0,
          onClick: () => onNavigate('analytics'),
          onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') onNavigate('analytics'); },
          style: { cursor: 'pointer' }
        },
          h('svg', { width: 110, height: 110, viewBox: '0 0 110 110', role: 'img', 'aria-label': `Freshness ${healthPct} percent`, style: { flex: 'none' } },
            h('circle', { cx: 55, cy: 55, r: 46, fill: 'none', stroke: '#35503F', strokeWidth: 12 }),
            h('circle', {
              cx: 55, cy: 55, r: 46, fill: 'none', stroke: '#9BDDB0', strokeWidth: 12,
              strokeLinecap: 'round', className: 'ring', strokeDasharray: `${ringDash} 289`,
              transform: 'rotate(-90 55 55)'
            }),
            h('text', {
              id: 'dashboardHealthPercentage',
              x: 55, y: 63, textAnchor: 'middle', fontFamily: 'Fraunces, serif',
              fontSize: 30, fill: '#F3EDE0', fontWeight: 700
            }, `${healthPct}%`)
          ),
          h('div', { style: { fontSize: 14, lineHeight: 1.45 } },
            h('b', { style: { fontFamily: 'var(--font-serif)', fontSize: 18 } }, 'Freshness integrity'),
            h('br'),
            total === 0
              ? 'Add products to begin tracking freshness.'
              : `${safeCount} of ${total} products safely tracked. ${attentionCount} need you.`
          )
        )
      ),

      // Interactive Shelf Timeline ("The shelf, by days left")
      h('section', { 'aria-label': 'Expiry timeline', className: 'ss-timeline-panel' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginBottom: 14 } },
          h('h2', { style: { margin: 0, fontSize: 26 } }, 'The shelf, by days left'),
          h('span', { className: 'mu' }, 'Each product sits where its expiry date falls')
        ),
        h('div', { className: 'ss-timeline-track' },
          h('div', { className: 'ss-timeline-inner', style: { position: 'relative', width: '100%', height: '100%' } },
            h('div', { style: { position: 'absolute', left: 0, width: '26.3%', top: 0, bottom: 0, background: '#F3C5B8' } }),
            h('div', { style: { position: 'absolute', left: '26.3%', width: '21.1%', top: 0, bottom: 0, background: '#F8DFA0' } }),
            h('div', { style: { position: 'absolute', left: '47.4%', width: '15.8%', top: 0, bottom: 0, background: '#EFE5C8' } }),
            h('div', { style: { position: 'absolute', left: '26.3%', top: 0, bottom: 0, width: 3, background: '#14261D' } }),
            h('div', {
              style: {
                position: 'absolute', left: '26.3%', top: 6, transform: 'translateX(-50%)',
                background: '#14261D', color: '#F3EDE0', fontSize: 11, fontWeight: 700,
                padding: '3px 8px', borderRadius: 999, letterSpacing: '.06em'
              }
            }, 'TODAY'),

            timelineChips.length === 0
              ? h('div', {
                style: {
                  position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
                  justifyContent: 'center', pointerEvents: 'none'
                }
              }, h('span', { className: 'mu', style: { background: 'rgba(255,255,255,0.85)', padding: '8px 16px', borderRadius: 999 } }, 'Add products with expiry dates to populate the timeline'))
              : timelineChips.map((chip, idx) =>
                h('button', {
                  key: chip.item.id || chip.item._id || idx,
                  type: 'button',
                  className: 'chip',
                  style: { animationDelay: `${0.12 + idx * 0.06}s`, left: chip.left, top: chip.top },
                  onClick: () => onOpenProduct(chip.item),
                  title: `${chip.item.name} · ${chip.shortLabel}`
                },
                  h('i', { style: { background: chip.dotColor } }),
                  h('b', null, chip.item.name),
                  ' ',
                  chip.shortLabel
                )
              ),

            h('div', {
              style: {
                position: 'absolute', left: 0, right: 0, bottom: 10, display: 'flex',
                fontSize: 12, fontWeight: 600, color: '#14261D', pointerEvents: 'none'
              }
            },
              h('span', { style: { width: '26.3%', paddingLeft: 14 } }, 'Expired'),
              h('span', { style: { width: '21.1%', paddingLeft: 14 } }, 'Urgent · 0–3 days'),
              h('span', { style: { width: '15.8%', paddingLeft: 14 } }, 'Upcoming · 4–7'),
              h('span', { style: { flex: 1, paddingLeft: 18 } }, 'Safe · 8+ days')
            )
          )
        )
      ),

      // Hidden/accessible metric hooks kept clean for analytics/testing visibility
      h('div', { style: { display: 'none' } },
        h('span', { id: 'metricTotal' }, total),
        h('span', { id: 'metricExpiring' }, expiringSoonCount),
        h('span', { id: 'metricExpired' }, expiredCount),
        h('span', { id: 'metricCategories' }, Object.keys(catCounts).length)
      ),

      // 3-Column Bottom Cards: Needs you now / Where it lives / Just stocked
      h('section', { className: 'g3' },
        // Card 1: Needs you now
        h('div', { className: 'c' },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 } },
            h('h2', { style: { margin: 0 } }, 'Needs you now'),
            h('a', {
              href: '#expiring',
              className: 'mu',
              style: { fontWeight: 600, textDecoration: 'none' },
              onClick: (e) => { e.preventDefault(); onNavigate('expiring'); }
            }, 'All alerts →')
          ),
          needsNowItems.length === 0
            ? h('div', { className: 'mu', style: { paddingTop: 18 } }, 'Nothing urgent right now. All stocked items look healthy.')
            : needsNowItems.map(({ item, isOut, isLow, onShoppingList, meta }) =>
              h('div', {
                key: item.id || item._id,
                style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '14px 0', borderTop: '1px solid #EEE6D2' }
              },
                h('div', { style: { minWidth: 0, cursor: 'pointer' }, onClick: () => onOpenProduct(item) },
                  h('div', null, h('b', null, item.name), ` · ${item.quantity}`),
                  h('div', {
                    style: {
                      fontSize: 13,
                      fontWeight: 600,
                      color: meta.tone === 'r' ? '#A8321C' : (meta.tone === 'a' ? '#8A5A00' : '#4F5F55')
                    }
                  }, meta.relativeLabel)
                ),
                h('div', { style: { display: 'flex', gap: 8, flexShrink: 0, alignItems: 'center' } },
                  (isOut || isLow) && onShoppingList
                    ? h('span', { style: { fontSize: 12, fontWeight: 600, background: '#D5EBDD', color: '#1F4D33', padding: '5px 12px', borderRadius: 999 } }, 'On shopping list')
                    : null,
                  h('button', { type: 'button', className: 'act act-sm', onClick: () => onEditProduct(item) }, 'Edit'),
                  meta.days < 0
                    ? h('button', { type: 'button', className: 'act act-sm', onClick: () => onDeleteProduct(item) }, 'Remove')
                    : (!onShoppingList ? h('button', { type: 'button', className: 'act act-sm', onClick: () => onAddToShopping(item) }, '+ List') : null)
                )
              )
            )
        ),

        // Card 2: Where it lives
        h('div', { className: 'c' },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 } },
            h('h2', { style: { margin: 0 } }, 'Where it lives'),
            h('a', {
              href: '#inventory',
              className: 'mu',
              style: { fontWeight: 600, textDecoration: 'none' },
              onClick: (e) => { e.preventDefault(); onNavigate('inventory'); }
            }, 'Browse →')
          ),
          topCategories.length === 0
            ? h('div', { className: 'mu', style: { paddingTop: 10 } }, 'No categories tracked yet.')
            : topCategories.map((cat) =>
              h('div', {
                key: cat.name,
                style: { fontSize: 13, marginBottom: 14, cursor: 'pointer' },
                onClick: () => onNavigate('inventory', { category: cat.name })
              },
                h('div', { style: { display: 'flex', justifyContent: 'space-between', marginBottom: 5 } },
                  h('span', null, cat.name),
                  h('b', null, cat.count)
                ),
                h('div', { className: 'bar' },
                  h('b', { style: { width: `${cat.widthPct}%`, background: CATEGORY_COLORS[cat.name] || '#14261D' } })
                )
              )
            )
        ),

        // Card 3: Just stocked (Dark forest gradient)
        h('div', { className: 'd' },
          h('h2', { style: { margin: '0 0 14px' } }, 'Just stocked'),
          justStocked.length === 0
            ? h('div', { style: { color: '#9BDDB0', fontSize: 14 } }, 'Your recently added items will appear here.')
            : h('div', { id: 'recentTableBody' },
              justStocked.map((item) => {
                const meta = getExpiryVisualMeta(item);
                const labelColor = meta.tone === 'r' ? '#F3C5B8' : (meta.tone === 'a' ? '#F8DFA0' : '#9BDDB0');
                return h('div', {
                  key: item.id || item._id,
                  style: {
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: '11px 0', borderTop: '1px solid #35503F', fontSize: 14, cursor: 'pointer'
                  },
                  onClick: () => onOpenProduct(item)
                },
                  h('span', null, `${item.name} · ${item.quantity}`),
                  h('span', { style: { color: labelColor, fontWeight: 600 } }, meta.shortLabel)
                );
              })
            )
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 5. Inventory View — Table & Grid Modes (Inventory.dc.html, InventoryGrid.dc.html, States.dc.html)
   * ------------------------------------------------------------------------ */
  function InventoryView({
    productsList, initialCategory, initialStatus,
    onOpenAdd, onOpenProduct, onEditProduct, onDeleteProduct, onAddToShopping, onNavigate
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

    return h('section', { id: 'inventoryView', className: 'ss-animate-up', style: { display: 'flex', flexDirection: 'column', gap: 24 } },
      h(SubpageHeader, {
        eyebrow: viewMode === 'grid' ? `Inventory · grid view` : `Inventory · ${productsList.length} products`,
        titlePrefix: viewMode === 'grid' ? 'Shelf by ' : 'Everything on your ',
        titleAccent: viewMode === 'grid' ? 'shelf' : 'shelves',
        action: h('button', { type: 'button', id: 'openAddDrawerBtn', className: 'pr', onClick: onOpenAdd }, '+ Add product')
      }),

      // Search & Filter Toolbar
      h('div', { className: 'fl' },
        h('input', {
          id: 'searchInput',
          type: 'text',
          className: 'in',
          style: { flex: '1 1 280px', minWidth: 240 },
          'aria-label': 'Search inventory',
          placeholder: 'Search by name, brand or notes',
          value: search,
          onChange: (e) => setSearch(e.target.value)
        }),
        h('select', {
          id: 'categoryFilter',
          className: `pl ${categoryFilter !== 'All Categories' ? 'on' : ''}`,
          'aria-label': 'Filter by category',
          value: categoryFilter,
          onChange: (e) => setCategoryFilter(e.target.value)
        }, availableCategories.map((c) => h('option', { key: c, value: c }, c === 'All Categories' ? 'All categories' : c))),

        h('select', {
          id: 'statusFilter',
          className: `pl ${statusFilter !== 'All Statuses' ? 'on' : ''}`,
          'aria-label': 'Filter by status',
          value: statusFilter,
          onChange: (e) => setStatusFilter(e.target.value)
        },
          h('option', { value: 'All Statuses' }, 'All statuses'),
          h('option', { value: 'Safe' }, 'Fresh / Safe'),
          h('option', { value: 'Expiring Soon' }, 'Expiring soon (≤ 7d)'),
          h('option', { value: 'Expired' }, 'Expired'),
          h('option', { value: 'Low stock' }, 'Low stock'),
          h('option', { value: 'Out of stock' }, 'Out of stock')
        ),

        h('button', {
          type: 'button',
          id: 'viewModeTableBtn',
          className: `pl ${viewMode === 'table' ? 'pl-active' : ''}`,
          onClick: () => setViewMode('table')
        }, 'Table'),
        h('button', {
          type: 'button',
          id: 'viewModeGridBtn',
          className: `pl ${viewMode === 'grid' ? 'pl-active' : ''}`,
          onClick: () => setViewMode('grid')
        }, 'Grid')
      ),

      // Empty States (States.dc.html)
      productsList.length === 0
        ? h('div', { className: 'c', style: { textAlign: 'left' } },
          h('h2', null, 'Empty inventory'),
          h('svg', { width: 220, height: 90, viewBox: '0 0 220 90', 'aria-hidden': 'true' },
            h('rect', { x: 10, y: 30, width: 200, height: 4, rx: 2, fill: '#14261D' }),
            h('rect', { x: 10, y: 78, width: 200, height: 4, rx: 2, fill: '#14261D' }),
            h('rect', { x: 40, y: 10, width: 22, height: 20, rx: 5, fill: 'none', stroke: '#14261D', strokeDasharray: '4 4', strokeWidth: 2 }),
            h('rect', { x: 120, y: 58, width: 22, height: 20, rx: 5, fill: 'none', stroke: '#14261D', strokeDasharray: '4 4', strokeWidth: 2 })
          ),
          h('div', { style: { fontSize: 18, margin: '10px 0 14px' } }, 'Your shelves are empty.'),
          h('div', { className: 'fl' },
            h('button', { type: 'button', className: 'pr', onClick: onOpenAdd }, 'Add first product'),
            h('button', { type: 'button', className: 'act', onClick: () => onNavigate('categories') }, 'Browse catalog')
          )
        )
        : filtered.length === 0
          ? h('div', { className: 'c' },
            h('h2', null, 'No search results'),
            h('div', { style: { fontSize: 18, marginBottom: 6 } }, search ? `Nothing matches “${search}”.` : 'Nothing matches the selected filters.'),
            h('div', { className: 'mu', style: { marginBottom: 14 } }, 'Try another spelling, or clear filters.'),
            h('button', { type: 'button', className: 'act', onClick: clearFilters }, 'Clear filters')
          )
          : viewMode === 'table'
            // Table Mode (Inventory.dc.html)
            ? h('div', { id: 'productTableWrapper', className: 'c' },
              h('div', { className: 'rw rw-head rw-cols' },
                h('div', { style: { cursor: 'pointer' }, onClick: () => toggleSort('name') },
                  h('b', { className: 'mu' }, `PRODUCT ${sortBy === 'name' ? (sortDir === 'asc' ? '▲' : '▼') : ''}`)
                ),
                h('div', { style: { cursor: 'pointer' }, onClick: () => toggleSort('category') },
                  h('b', { className: 'mu' }, `CATEGORY ${sortBy === 'category' ? (sortDir === 'asc' ? '▲' : '▼') : ''}`)
                ),
                h('div', { style: { cursor: 'pointer' }, onClick: () => toggleSort('quantity') },
                  h('b', { className: 'mu' }, `QTY ${sortBy === 'quantity' ? (sortDir === 'asc' ? '▲' : '▼') : ''}`)
                ),
                h('div', { style: { cursor: 'pointer' }, onClick: () => toggleSort('expiryDate') },
                  h('b', { className: 'mu' }, `EXPIRY ${sortBy === 'expiryDate' ? (sortDir === 'asc' ? '▲' : '▼') : ''}`)
                ),
                h('div', null, h('b', { className: 'mu' }, 'STATUS')),
                h('div', null)
              ),

              h('div', { id: 'productTableBody' },
                filtered.map((item) => {
                  const meta = getExpiryVisualMeta(item);
                  const id = item.id || item._id;
                  return h('div', {
                    key: id,
                    className: 'rw rw-cols inventory-row',
                    style: { cursor: 'pointer' },
                    onClick: () => onOpenProduct(item)
                  },
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 } },
                      h(ProductVisual, { item, size: 40 }),
                      h('div', { style: { minWidth: 0 } },
                        h('b', { style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.name),
                        item.description ? h('span', { className: 'mu', style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.description) : null
                      )
                    ),
                    h('div', null, item.category),
                    h('div', null, item.quantity),
                    h('div', null, formatShortDate(item.expiryDate)),
                    h('div', null, h(StatusPill, { tone: meta.tone, label: meta.badgeLabel })),
                    h('div', {
                      style: { display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' },
                      onClick: (e) => e.stopPropagation()
                    },
                      h('button', { type: 'button', className: 'act act-sm action-edit', onClick: () => onEditProduct(item) }, 'Edit'),
                      h('button', { type: 'button', className: 'act act-sm action-delete', onClick: () => onDeleteProduct(item) }, 'Delete')
                    )
                  );
                })
              ),

              h('div', { className: 'mu', style: { paddingTop: 14 } },
                `Showing ${filtered.length} of ${productsList.length} products`
              )
            )
            // Grid Mode (InventoryGrid.dc.html)
            : h('div', { id: 'productGridWrapper', className: 'g4' },
              filtered.map((item) => {
                const meta = getExpiryVisualMeta(item);
                const id = item.id || item._id;
                return h('div', {
                  key: id,
                  className: 'c c-hoverable',
                  style: { padding: 20, cursor: 'pointer', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' },
                  onClick: () => onOpenProduct(item)
                },
                  h('div', null,
                    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 } },
                      h(ProductVisual, { item, size: 64, className: 'ss-thumb-lg' }),
                      h(StatusPill, { tone: meta.tone, label: meta.badgeLabel })
                    ),
                    h('div', { style: { margin: '14px 0 2px', fontFamily: 'var(--font-serif)', fontSize: 22, fontWeight: 600 } }, item.name),
                    h('div', { className: 'mu' }, item.category)
                  ),
                  h('div', {
                    style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, gap: 8 },
                    onClick: (e) => e.stopPropagation()
                  },
                    h('b', null, item.quantity),
                    h('div', { style: { display: 'flex', gap: 6 } },
                      h('button', { type: 'button', className: 'act act-sm action-shop', onClick: () => onAddToShopping(item), title: 'Add to shopping list' }, '+ List'),
                      h('button', { type: 'button', className: 'act act-sm action-edit', onClick: () => onEditProduct(item) }, 'Edit')
                    )
                  )
                );
              })
            )
    );
  }

  window.SafeShelfCoreViews = {
    LoginView,
    HeaderBar,
    MobileBottomNav,
    DashboardView,
    InventoryView
  };
})();
