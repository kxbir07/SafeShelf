/* ============================================================================
 * SafeShelf React UI — Root Application & State Orchestrator (app.js)
 * ============================================================================ */
(function () {
  const { h, Fragment, buildActiveNotifications } = window.SafeShelfUI;
  const {
    LoginView, HeaderBar, MobileBottomNav, DashboardView, InventoryView
  } = window.SafeShelfCoreViews;
  const {
    ExpiryView, ShoppingView, CatalogView, WarrantyView,
    AnalyticsView, NotificationsView, SettingsView
  } = window.SafeShelfSecondaryViews;
  const {
    ProductFormModal, ProductDetailDrawer, CatalogPreviewModal,
    ConfirmDialog, ToastContainer
  } = window.SafeShelfModals;

  function SafeShelfApp() {
    const [user, setUser] = React.useState(() => AuthModule.currentUser);
    const [activeView, setActiveView] = React.useState('dashboard');
    const [viewFilters, setViewFilters] = React.useState({ category: undefined, status: undefined });
    const [productsList, setProductsList] = React.useState(() => StorageModule.loadProducts());
    const [shoppingList, setShoppingList] = React.useState(() => ShoppingListModule.getShoppingList());
    const [syncState, setSyncState] = React.useState(() => StorageModule.syncState || 'idle');
    const [syncDetail, setSyncDetail] = React.useState(() => StorageModule.syncDetail || '');
    const [sessionStats, setSessionStats] = React.useState(() => SessionModule.getStats());
    const [catalogVersion, setCatalogVersion] = React.useState(0);
    const [dismissedTick, setDismissedTick] = React.useState(0);
    const [initialSyncing, setInitialSyncing] = React.useState(false);

    // Modals & Drawers
    const [formModal, setFormModal] = React.useState({ open: false, mode: 'add', product: null, prefillCatalog: null, prefillCategory: '' });
    const [detailProduct, setDetailProduct] = React.useState(null);
    const [catalogPreview, setCatalogPreview] = React.useState(null);
    const [confirmConfig, setConfirmConfig] = React.useState(null);
    const [toasts, setToasts] = React.useState([]);

    // Toast helper
    const pushToast = React.useCallback((message, type = 'info') => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3400);
    }, []);

    // Register React UI bridge for legacy helpers (showNotification, showConfirm)
    React.useEffect(() => {
      window.__SAFESHELF_UI__ = {
        notify: pushToast,
        confirm: (title, message, onConfirm, confirmText) => {
          setConfirmConfig({ title, message, onConfirm, confirmText });
        }
      };
      window.navigateToView = navigateTo;
      return () => {
        delete window.__SAFESHELF_UI__;
      };
    }, [pushToast]);

    // Subscribe to SafeShelf background events (sync badge, catalog API enrichment, session, conflict resolution)
    React.useEffect(() => {
      function onSafeShelfChange(e) {
        const topic = e && e.detail && e.detail.topic;
        if (topic === 'sync') {
          setSyncState(StorageModule.syncState);
          setSyncDetail(StorageModule.syncDetail || '');
        } else if (topic === 'session') {
          setSessionStats(SessionModule.getStats());
        } else if (topic === 'catalog') {
          setCatalogVersion((v) => v + 1);
        } else if (topic === 'shopping') {
          setShoppingList(ShoppingListModule.getShoppingList());
        } else if (topic === 'data') {
          const loaded = StorageModule.loadProducts();
          products = loaded;
          setProductsList(loaded);
          setShoppingList(ShoppingListModule.getShoppingList());
        }
      }
      window.addEventListener('safeshelf:change', onSafeShelfChange);
      return () => window.removeEventListener('safeshelf:change', onSafeShelfChange);
    }, []);

    // Escape key closes active dialogs/drawers
    React.useEffect(() => {
      function onKeyDown(e) {
        if (e.key === 'Escape') {
          setConfirmConfig(null);
          setCatalogPreview(null);
          setDetailProduct(null);
          setFormModal((prev) => ({ ...prev, open: false }));
        }
      }
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    // Initial cloud sync when authenticated
    const runCloudSync = React.useCallback(async () => {
      if (!AuthModule.currentUser || !localStorage.getItem('safeshelf_auth_token')) return;
      setInitialSyncing(true);
      try {
        const synced = await StorageModule.syncFromServer();
        if (synced) {
          const loaded = StorageModule.loadProducts();
          products = loaded;
          setProductsList(loaded);
          ShoppingListModule.syncShoppingList(loaded);
          setShoppingList(ShoppingListModule.getShoppingList());
        }
      } finally {
        setInitialSyncing(false);
      }
    }, []);

    React.useEffect(() => {
      if (user) {
        runCloudSync();
      }
    }, [user && user.id, runCloudSync]);

    function navigateTo(view, options = {}) {
      setActiveView(view);
      if (view === 'inventory') {
        setViewFilters({
          category: options.category !== undefined ? options.category : undefined,
          status: options.status !== undefined ? options.status : undefined
        });
        if (options.addMode) {
          setFormModal({ open: true, mode: 'add', product: null, prefillCatalog: null, prefillCategory: '' });
        }
      } else {
        setViewFilters({ category: undefined, status: undefined });
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function mirrorProductsLocally(updatedList) {
      products = updatedList;
      setProductsList(updatedList);
      const uid = AuthModule.currentUser ? AuthModule.currentUser.id : null;
      if (uid) {
        try {
          const all = JSON.parse(localStorage.getItem(StorageModule.STORAGE_KEY) || '[]').filter((p) => p.userId !== uid);
          localStorage.setItem(StorageModule.STORAGE_KEY, JSON.stringify([...all, ...updatedList]));
        } catch (_) {}
      }
      ShoppingListModule.syncShoppingList(updatedList);
      setShoppingList(ShoppingListModule.getShoppingList());
    }

    async function handleSaveProduct(formData, editId) {
      if (editId) {
        const result = await StorageModule.updateProduct(editId, formData);
        if (!result || !result.ok) {
          pushToast((result && result.error) || 'Failed to update product in database.', 'warning');
          return false;
        }
        const updatedProduct = result.product;
        const nextList = productsList.map((item) =>
          (item.id === editId || item._id === editId)
            ? { ...item, ...formData, ...updatedProduct }
            : item
        );
        mirrorProductsLocally(nextList);
        pushToast(`${formData.name} saved`, 'success');
        return true;
      }

      const result = await StorageModule.createProduct(formData);
      if (!result || !result.ok) {
        pushToast((result && result.error) || 'Failed to save product to database.', 'warning');
        return false;
      }
      const newProduct = result.product || {
        id: 'prod_' + Date.now(),
        userId: AuthModule.currentUser ? AuthModule.currentUser.id : 'user',
        ...formData
      };
      const nextList = [newProduct, ...productsList];
      mirrorProductsLocally(nextList);
      SessionModule.trackItemAdded();
      pushToast(`${formData.name} saved`, 'success');
      return true;
    }

    async function handleQuickUpdateQuantity(product, newQuantity) {
      const id = product.id || product._id;
      const payload = {
        name: product.name,
        category: product.category,
        quantity: newQuantity,
        expiryDate: product.expiryDate || '',
        warrantyDate: product.warrantyDate || '',
        description: product.description || '',
        imageUrl: product.imageUrl || product.image || '',
        catalogProductId: product.catalogProductId || ''
      };
      const result = await StorageModule.updateProduct(id, payload);
      if (!result || !result.ok) {
        pushToast((result && result.error) || 'Could not update quantity.', 'warning');
        return;
      }
      const nextList = productsList.map((item) =>
        (item.id === id || item._id === id) ? { ...item, ...payload, ...(result.product || {}) } : item
      );
      mirrorProductsLocally(nextList);
      const refreshed = nextList.find((p) => (p.id === id || p._id === id));
      if (refreshed) setDetailProduct(refreshed);
      pushToast(`Updated ${product.name} to ${newQuantity}`, 'success');
    }

    function handleDeleteProduct(product) {
      const id = product.id || product._id;
      setConfirmConfig({
        title: `Delete ${product.name}?`,
        message: 'This removes it from your inventory. This cannot be undone.',
        confirmText: 'Delete',
        onConfirm: async () => {
          const result = await StorageModule.deleteProduct(id);
          if (!result || !result.ok) {
            pushToast((result && result.error) || 'Failed to delete product.', 'warning');
            return;
          }
          const nextList = productsList.filter((p) => p.id !== id && p._id !== id);
          mirrorProductsLocally(nextList);
          pushToast(`${product.name} removed`, 'success');
        }
      });
    }

    // Shopping list operations
    function handleAddToShopping(itemData) {
      ShoppingListModule.addItem(itemData);
      setShoppingList(ShoppingListModule.getShoppingList());
    }

    function handleToggleShopping(id) {
      ShoppingListModule.togglePurchased(id);
      setShoppingList(ShoppingListModule.getShoppingList());
    }

    function handleRemoveShopping(id) {
      ShoppingListModule.removeItem(id);
      setShoppingList(ShoppingListModule.getShoppingList());
    }

    function handleClearPurchased() {
      ShoppingListModule.clearPurchased();
      setShoppingList(ShoppingListModule.getShoppingList());
    }

    async function handleImportCsvItems(items) {
      const current = ShoppingListModule.getShoppingList();
      const norm = (s) => String(s || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const existing = new Set(current.map((x) => norm(x.name || x.productName || x.itemName || x.product)));
      let added = 0;

      items.forEach((item) => {
        const key = norm(item.name);
        if (!key || existing.has(key)) return;
        existing.add(key);

        let matchedImg = '';
        let matchedCatId = '';
        const inv = productsList.find((p) => norm(p.name) === key);
        if (inv) {
          matchedImg = (inv.imageUrl || inv.image || '').trim();
          matchedCatId = inv.catalogProductId || '';
        }
        if (!matchedImg && typeof CatalogStore !== 'undefined' && CatalogStore.getAllProducts) {
          const cp = CatalogStore.getAllProducts().find((p) => norm(p.name) === key);
          if (cp && cp.image) {
            matchedImg = cp.image;
            matchedCatId = cp.id || '';
          }
        }

        current.push({
          id: 'import_' + Date.now().toString(36) + '_' + added,
          name: item.name,
          productName: item.name,
          quantity: item.quantity || '1',
          category: item.category || 'Other',
          imageUrl: matchedImg,
          image: matchedImg,
          catalogProductId: matchedCatId,
          source: 'manual',
          purchased: false
        });
        added++;
      });

      await StorageModule.saveShoppingList(AuthModule.currentUser && AuthModule.currentUser.id, current);
      setShoppingList(ShoppingListModule.getShoppingList());
      return { added, skipped: items.length - added };
    }

    // Notifications computation
    const uid = user && user.id;
    const dismissedKeys = React.useMemo(() => {
      return NotificationState.getDismissed(uid);
    }, [uid, dismissedTick]);

    const notifications = React.useMemo(() => {
      return buildActiveNotifications(
        productsList,
        dismissedKeys,
        (user && user.reminderDays) || 7,
        !user || user.notificationsEnabled !== false
      );
    }, [productsList, dismissedKeys, user]);

    function handleDismissNotification(key) {
      NotificationState.dismiss(uid, key);
      setDismissedTick((t) => t + 1);
    }

    function handleDismissAllNotifications() {
      notifications.forEach((a) => NotificationState.dismiss(uid, a.key));
      setDismissedTick((t) => t + 1);
      pushToast('All active alerts dismissed.', 'info');
    }

    function handleResetDismissed() {
      try {
        const data = JSON.parse(localStorage.getItem(NotificationState.KEY) || '{}');
        if (uid) {
          data[uid] = [];
          localStorage.setItem(NotificationState.KEY, JSON.stringify(data));
        }
      } catch (_) {}
      setDismissedTick((t) => t + 1);
    }

    // Settings handlers
    async function handleUpdateProfile(newName, newEmail) {
      const token = localStorage.getItem('safeshelf_auth_token');
      if (token) {
        try {
          const resp = await fetch('/api/auth/profile', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ name: newName, email: newEmail })
          });
          const data = await resp.json();
          if (!resp.ok) {
            return { ok: false, error: data.error || 'Failed to update profile on server.' };
          }
        } catch (err) {
          console.warn('Server profile update skipped, updating locally:', err.message);
        }
      }
      const updatedUser = { ...user, name: newName, email: newEmail };
      AuthModule.currentUser = updatedUser;
      localStorage.setItem(AuthModule.CURRENT_USER_KEY, JSON.stringify(updatedUser));
      setUser(updatedUser);
      pushToast('Household identity saved.', 'success');
      return { ok: true };
    }

    function handleUpdatePrefs(patch) {
      const updatedUser = { ...user, ...patch };
      AuthModule.currentUser = updatedUser;
      localStorage.setItem(AuthModule.CURRENT_USER_KEY, JSON.stringify(updatedUser));
      setUser(updatedUser);
      pushToast('Preferences updated.', 'success');
    }

    async function handleRestoreBackup(file) {
      try {
        const data = JSON.parse(await file.text());
        if (!data || data.app !== 'SafeShelf' || data.version !== 1 || !Array.isArray(data.inventory) || !Array.isArray(data.shoppingList)) {
          return { error: 'Invalid backup: file is not a SafeShelf export' };
        }
        const validInv = data.inventory.every((item) => item && typeof item.name === 'string' && typeof item.category === 'string' && item.id !== undefined);
        const validShop = data.shoppingList.every((item) => item && typeof item.name === 'string');
        if (!validInv || !validShop) {
          return { error: 'Invalid backup: contents failed validation.' };
        }

        return await new Promise((resolve) => {
          setConfirmConfig({
            title: 'Restore backup?',
            message: `Restore ${data.inventory.length} inventory item(s) and ${data.shoppingList.length} shopping-list item(s)? This replaces your current household data.`,
            confirmText: 'Restore',
            onConfirm: async () => {
              const importedProducts = data.inventory.map((item) => ({ ...item, userId: uid }));
              await StorageModule.saveProducts(importedProducts);
              const syncRes = await StorageModule.saveShoppingList(uid, data.shoppingList);
              const writeMap = (key, val) => {
                let map = {};
                try { map = JSON.parse(localStorage.getItem(key) || '{}'); } catch (_) {}
                map[uid] = val;
                localStorage.setItem(key, JSON.stringify(map));
              };
              writeMap('safeshelf_shopping_suppressed', Array.isArray(data.shoppingSuppressed) ? data.shoppingSuppressed : []);
              writeMap('safeshelf_dismissed_notifications', Array.isArray(data.dismissedNotifications) ? data.dismissedNotifications : []);
              if (data.household) {
                handleUpdatePrefs({
                  notificationsEnabled: data.household.notificationsEnabled !== false,
                  reminderDays: [3, 7, 14, 30].includes(Number(data.household.reminderDays)) ? Number(data.household.reminderDays) : 7
                });
              }
              const loaded = StorageModule.loadProducts();
              products = loaded;
              setProductsList(loaded);
              ShoppingListModule.syncShoppingList(loaded);
              setShoppingList(ShoppingListModule.getShoppingList());
              setDismissedTick((t) => t + 1);
              const msg = syncRes && syncRes.ok ? 'Backup restored and synced.' : 'Backup restored locally.';
              pushToast(msg, 'success');
              resolve({ ok: true, message: msg });
            }
          });
        });
      } catch (_) {
        return { error: 'Invalid backup: file is not a SafeShelf export' };
      }
    }

    function handleClearHouseholdData() {
      setConfirmConfig({
        title: 'Clear all household data?',
        message: 'This permanently removes all inventory items and shopping list entries from this browser. This cannot be undone.',
        confirmText: 'Clear data',
        onConfirm: async () => {
          await StorageModule.saveProducts([]);
          await StorageModule.saveShoppingList(uid, []);
          products = [];
          setProductsList([]);
          setShoppingList([]);
          pushToast('Household data cleared.', 'info');
        }
      });
    }

    function handleLogout() {
      setConfirmConfig({
        title: 'Sign out?',
        message: 'Are you sure you want to sign out of SafeShelf?',
        confirmText: 'Sign out',
        onConfirm: () => AuthModule.logout()
      });
    }

    if (!user) {
      return h(Fragment, null,
        h(LoginView, {
          onAuthenticated: (loggedInUser) => {
            setUser(loggedInUser);
            const loaded = StorageModule.loadProducts();
            products = loaded;
            setProductsList(loaded);
            ShoppingListModule.syncShoppingList(loaded);
            setShoppingList(ShoppingListModule.getShoppingList());
            setActiveView('dashboard');
          }
        }),
        h(ToastContainer, { toasts })
      );
    }

    return h('div', { id: 'appContainer', className: `w ${activeView === 'dashboard' ? 'w-dashboard' : ''}` },
      h('div', { className: 'app-main-container' },
        h(HeaderBar, {
          activeView,
          onNavigate: navigateTo,
          user,
          syncState,
          syncDetail,
          notifications,
          onOpenProduct: (item) => setDetailProduct(item),
          onLogout: handleLogout
        }),

        // Loading skeleton bar when initial cloud sync runs on empty state
        initialSyncing && productsList.length === 0
          ? h('div', { className: 'c' },
            h('h2', null, 'Syncing your household…'),
            h('div', { className: 'sk', style: { width: '90%', marginBottom: 12 } }),
            h('div', { className: 'sk', style: { width: '70%', marginBottom: 12 } }),
            h('div', { className: 'sk', style: { width: '80%' } })
          )
          : null,

        activeView === 'dashboard'
          ? h(DashboardView, {
            user,
            productsList,
            shoppingList,
            onNavigate: navigateTo,
            onOpenAdd: () => setFormModal({ open: true, mode: 'add', product: null, prefillCatalog: null, prefillCategory: '' }),
            onOpenProduct: (item) => setDetailProduct(item),
            onEditProduct: (item) => setFormModal({ open: true, mode: 'edit', product: item, prefillCatalog: null, prefillCategory: '' }),
            onDeleteProduct: handleDeleteProduct,
            onAddToShopping: (item) => handleAddToShopping({
              id: item.id || item._id,
              productId: item.id || item._id,
              name: item.name,
              category: item.category,
              quantity: item.quantity,
              imageUrl: item.imageUrl || item.image || '',
              image: item.imageUrl || item.image || '',
              catalogProductId: item.catalogProductId || '',
              source: 'manual',
              reason: 'manual'
            })
          })
          : null,

        activeView === 'inventory'
          ? h(InventoryView, {
            productsList,
            initialCategory: viewFilters.category,
            initialStatus: viewFilters.status,
            onOpenAdd: () => setFormModal({ open: true, mode: 'add', product: null, prefillCatalog: null, prefillCategory: '' }),
            onOpenProduct: (item) => setDetailProduct(item),
            onEditProduct: (item) => setFormModal({ open: true, mode: 'edit', product: item, prefillCatalog: null, prefillCategory: '' }),
            onDeleteProduct: handleDeleteProduct,
            onAddToShopping: (item) => handleAddToShopping({
              id: item.id || item._id,
              productId: item.id || item._id,
              name: item.name,
              category: item.category,
              quantity: item.quantity,
              imageUrl: item.imageUrl || item.image || '',
              image: item.imageUrl || item.image || '',
              catalogProductId: item.catalogProductId || '',
              source: 'manual',
              reason: 'manual'
            }),
            onNavigate: navigateTo
          })
          : null,

        activeView === 'expiring'
          ? h(ExpiryView, {
            productsList,
            onOpenProduct: (item) => setDetailProduct(item),
            onEditProduct: (item) => setFormModal({ open: true, mode: 'edit', product: item, prefillCatalog: null, prefillCategory: '' }),
            onAddToShopping: (item) => handleAddToShopping({
              id: item.id || item._id,
              productId: item.id || item._id,
              name: item.name,
              category: item.category,
              quantity: item.quantity,
              imageUrl: item.imageUrl || item.image || '',
              image: item.imageUrl || item.image || '',
              catalogProductId: item.catalogProductId || '',
              source: 'manual',
              reason: 'manual'
            })
          })
          : null,

        activeView === 'shopping'
          ? h(ShoppingView, {
            shoppingList,
            onAddItem: handleAddToShopping,
            onTogglePurchased: handleToggleShopping,
            onRemoveItem: handleRemoveShopping,
            onClearPurchased: handleClearPurchased,
            onImportItems: handleImportCsvItems
          })
          : null,

        activeView === 'categories'
          ? h(CatalogView, {
            productsList,
            catalogVersion,
            onSelectCatalogProduct: (prod) => setCatalogPreview(prod),
            onAddToShopping: handleAddToShopping
          })
          : null,

        activeView === 'warranty'
          ? h(WarrantyView, {
            productsList,
            onOpenAddAppliance: () => setFormModal({ open: true, mode: 'add', product: null, prefillCatalog: null, prefillCategory: 'Appliances' }),
            onOpenProduct: (item) => setDetailProduct(item),
            onEditProduct: (item) => setFormModal({ open: true, mode: 'edit', product: item, prefillCatalog: null, prefillCategory: '' })
          })
          : null,

        activeView === 'analytics'
          ? h(AnalyticsView, {
            productsList,
            sessionStats
          })
          : null,

        activeView === 'notifications'
          ? h(NotificationsView, {
            notifications,
            dismissedCount: dismissedKeys.length,
            notificationsEnabled: !user || user.notificationsEnabled !== false,
            onOpenProduct: (item) => setDetailProduct(item),
            onDismiss: handleDismissNotification,
            onDismissAll: handleDismissAllNotifications,
            onResetDismissed: handleResetDismissed
          })
          : null,

        activeView === 'profile'
          ? h(SettingsView, {
            user,
            onUpdateProfile: handleUpdateProfile,
            onUpdatePrefs: handleUpdatePrefs,
            onExportBackup: () => BackupModule.exportCurrentUser(),
            onRestoreBackup: handleRestoreBackup,
            onClearHouseholdData: handleClearHouseholdData,
            onLogout: handleLogout
          })
          : null,

        // Printable Shopping List Container (used by @media print)
        h('div', { id: 'printableShoppingList', className: 'printable-shopping-sheet', style: { display: 'none' } })
      ),

      h(MobileBottomNav, {
        activeView,
        onNavigate: navigateTo,
        notificationsCount: notifications.length,
        onLogout: handleLogout
      }),

      h(ProductFormModal, {
        open: formModal.open,
        mode: formModal.mode,
        initialProduct: formModal.product,
        prefillCatalog: formModal.prefillCatalog,
        prefillCategory: formModal.prefillCategory,
        onClose: () => setFormModal((prev) => ({ ...prev, open: false })),
        onSave: handleSaveProduct
      }),

      h(ProductDetailDrawer, {
        product: detailProduct,
        onClose: () => setDetailProduct(null),
        onEdit: (item) => setFormModal({ open: true, mode: 'edit', product: item, prefillCatalog: null, prefillCategory: '' }),
        onDelete: handleDeleteProduct,
        onAddToShopping: (item) => handleAddToShopping({
          id: item.id || item._id,
          productId: item.id || item._id,
          name: item.name,
          category: item.category,
          quantity: item.quantity,
          imageUrl: item.imageUrl || item.image || '',
          image: item.imageUrl || item.image || '',
          catalogProductId: item.catalogProductId || '',
          source: 'manual',
          reason: 'manual'
        }),
        onUpdateQuantity: handleQuickUpdateQuantity
      }),

      h(CatalogPreviewModal, {
        product: catalogPreview,
        onClose: () => setCatalogPreview(null),
        onAddToInventory: (prod) => {
          setFormModal({ open: true, mode: 'add', product: null, prefillCatalog: prod, prefillCategory: '' });
        },
        onAddToShopping: handleAddToShopping
      }),

      h(ConfirmDialog, {
        config: confirmConfig,
        onClose: () => setConfirmConfig(null)
      }),

      h(ToastContainer, { toasts })
    );
  }

  const rootEl = document.getElementById('root');
  if (rootEl) {
    ReactDOM.createRoot(rootEl).render(h(SafeShelfApp));
  }
})();
