/* ============================================================================
 * SafeShelf React UI — Root Application & State Orchestrator (JSX)
 * Migrated from js/react/app.js in Phase 2E.
 * Coordinates all migrated JSX views/modals while preserving the existing
 * global React 18 runtime and classic business modules.
 * ============================================================================ */

/* global React, ReactDOM, AuthModule, StorageModule, ShoppingListModule, SessionModule, CatalogStore, NotificationState, BackupModule, products:writable */

import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
  useNavigate,
  useLocation,
  useSearchParams
} from 'react-router-dom';
import { ROUTE_PATHS, getPathForView, getViewForPath } from '../routes/routeMap.js';
import { ProtectedRoute } from '../routes/ProtectedRoute.jsx';
import { AppProvider, useAppContext } from '../context/AppContext.jsx';
import { buildActiveNotifications } from './ui/UiHelpers.jsx';
import {
  LoginView,
  HeaderBar,
  MobileBottomNav,
  DashboardView,
  InventoryView
} from './views/ViewsCore.jsx';
import {
  ExpiryView,
  ShoppingView,
  CatalogView,
  WarrantyView,
  AnalyticsView,
  NotificationsView,
  SettingsView
} from './views/ViewsSecondary.jsx';
import {
  ProductFormModal,
  ProductDetailDrawer,
  CatalogPreviewModal,
  ConfirmDialog,
  ToastContainer
} from './modals/Modals.jsx';

export function SafeShelfApp() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const activeView = getViewForPath(location.pathname);

  const {
    user,
    notificationsEnabled,
    reminderDays,
    toasts,
    pushToast,
    setAuthenticatedUser,
    updatePrefs,
    refreshPrefsFromServer
  } = useAppContext();

  const [productsList, setProductsList] = React.useState(() => StorageModule.loadProducts());
  const [shoppingList, setShoppingList] = React.useState(() => ShoppingListModule.getShoppingList());
  const [sessionStats, setSessionStats] = React.useState(() => SessionModule.getStats());
  const [catalogVersion, setCatalogVersion] = React.useState(0);
  const [dismissedTick, setDismissedTick] = React.useState(0);
  const [initialSyncing, setInitialSyncing] = React.useState(false);

  // Modals & Drawers
  const [formModal, setFormModal] = React.useState({ open: false, mode: 'add', product: null, prefillCatalog: null, prefillCategory: '' });
  const [detailProduct, setDetailProduct] = React.useState(null);
  const [catalogPreview, setCatalogPreview] = React.useState(null);
  const [confirmConfig, setConfirmConfig] = React.useState(null);

  // Translates view names into React Router URLs, preserving inventory filter query params
  const navigateTo = React.useCallback((view, options = {}) => {
    const targetPath = getPathForView(view);
    if (targetPath === ROUTE_PATHS.inventory) {
      const params = new URLSearchParams();
      if (options.category) params.set('category', options.category);
      if (options.status) params.set('status', options.status);
      const qs = params.toString();
      navigate(qs ? `${targetPath}?${qs}` : targetPath);
      if (options.addMode) {
        setFormModal({ open: true, mode: 'add', product: null, prefillCatalog: null, prefillCategory: '' });
      }
    } else {
      navigate(targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [navigate]);

  const navigateToRef = React.useRef(navigateTo);
  navigateToRef.current = navigateTo;

  // Register React UI bridge for legacy helpers (showNotification, showConfirm, navigateToView)
  React.useEffect(() => {
    window.__SAFESHELF_UI__ = {
      notify: pushToast,
      confirm: (title, message, onConfirm, confirmText) => {
        setConfirmConfig({ title, message, onConfirm, confirmText });
      }
    };
    window.navigateToView = navigateTo;
    const prevNavModuleMethod = (typeof NavigationModule !== 'undefined' && NavigationModule && typeof NavigationModule.navigateToView === 'function')
      ? NavigationModule.navigateToView
      : null;
    if (prevNavModuleMethod) {
      NavigationModule.navigateToView = navigateTo;
    }
    return () => {
      delete window.__SAFESHELF_UI__;
      if (prevNavModuleMethod && typeof NavigationModule !== 'undefined' && NavigationModule) {
        NavigationModule.navigateToView = prevNavModuleMethod;
      }
    };
  }, [pushToast, navigateTo]);

  // Subscribe to SafeShelf background events (catalog API enrichment, session, inventory data, navigation)
  React.useEffect(() => {
    function onSafeShelfChange(e) {
      const topic = e && e.detail && e.detail.topic;
      if (topic === 'session') {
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
      } else if (topic === 'navigate' || topic === 'route') {
        const rawDetail = e.detail || {};
        const payload = (rawDetail.detail && typeof rawDetail.detail === 'object') ? rawDetail.detail : rawDetail;
        navigateToRef.current(payload.view || payload.path || 'dashboard', payload);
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
      await refreshPrefsFromServer();
    } finally {
      setInitialSyncing(false);
    }
  }, [refreshPrefsFromServer]);

  React.useEffect(() => {
    if (user) {
      runCloudSync();
    }
  }, [user && user.id, runCloudSync]);

  // Keeps localStorage, global `products` array, React state, and auto-generated shopping list in sync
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

  // Creates or updates a pantry item via StorageModule (DB + OCC sync) and updates UI state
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

  // Inline quantity +/- adjustment from the detail drawer without opening the full edit form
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

  // Confirms before deleting an item from StorageModule and mirroring removal locally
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

  // Deduplicates imported CSV shopping items against the active list and attaches matching catalog images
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
      reminderDays,
      notificationsEnabled
    );
  }, [productsList, dismissedKeys, reminderDays, notificationsEnabled]);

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

  // Validates a SafeShelf JSON backup file and prompts before replacing current household data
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
            const restoreRes = await StorageModule.replaceInventoryProducts(importedProducts, data.shoppingList);
            if (!restoreRes || !restoreRes.ok) {
              const errMsg = (restoreRes && restoreRes.error) || 'Failed to restore backup to database.';
              pushToast(errMsg, 'error');
              resolve({ error: errMsg });
              return;
            }
            const writeMap = (key, val) => {
              let map = {};
              try { map = JSON.parse(localStorage.getItem(key) || '{}'); } catch (_) {}
              map[uid] = val;
              localStorage.setItem(key, JSON.stringify(map));
            };
            writeMap('safeshelf_shopping_suppressed', Array.isArray(data.shoppingSuppressed) ? data.shoppingSuppressed : []);
            writeMap('safeshelf_dismissed_notifications', Array.isArray(data.dismissedNotifications) ? data.dismissedNotifications : []);
            const loaded = StorageModule.loadProducts();
            products = loaded;
            setProductsList(loaded);
            const syncRes = await ShoppingListModule.syncShoppingList(loaded);
            setShoppingList(ShoppingListModule.getShoppingList());
            if (!syncRes || !syncRes.ok) {
              const errMsg = (syncRes && (syncRes.error || syncRes.reason)) || 'Shopping list synchronization failed after restore.';
              pushToast(errMsg, 'error');
              resolve({ error: errMsg });
              return;
            }
            if (data.household) {
              updatePrefs({
                notificationsEnabled: data.household.notificationsEnabled !== false,
                reminderDays: [3, 7, 14, 30].includes(Number(data.household.reminderDays)) ? Number(data.household.reminderDays) : 7
              });
            }
            setDismissedTick((t) => t + 1);
            const msg = 'Backup restored and synced.';
            pushToast(msg, 'success');
            resolve({ ok: true, message: msg });
          }
        });
      });
    } catch (_) {
      return { error: 'Invalid backup: file is not a SafeShelf export' };
    }
  }

  // Permanently wipes all inventory and shopping list records after explicit user confirmation
  function handleClearHouseholdData() {
    setConfirmConfig({
      title: 'Clear all household data?',
      message: 'This permanently removes all inventory items and shopping list entries from this browser and your cloud account. This cannot be undone.',
      confirmText: 'Clear data',
      onConfirm: async () => {
        const clearRes = await StorageModule.clearAllHouseholdData();
        if (!clearRes || !clearRes.ok) {
          pushToast((clearRes && clearRes.error) || 'Could not clear household data from database.', 'error');
          return;
        }
        products = [];
        setProductsList([]);
        setShoppingList([]);
        setDismissedTick((t) => t + 1);
        pushToast('Household data cleared.', 'info');
      }
    });
  }

  const appLayout = (
    <div id="appContainer" className={`w ${activeView === 'dashboard' ? 'w-dashboard' : ''}`}>
      <div className="app-main-container">
        <HeaderBar
          activeView={activeView}
          onNavigate={navigateTo}
          notifications={notifications}
          onOpenProduct={(item) => setDetailProduct(item)}
        />

        {/* Loading skeleton bar when initial cloud sync runs on empty state */}
        {initialSyncing && productsList.length === 0 ? (
          <div className="c">
            <h2>Syncing your household…</h2>
            <div className="sk" style={{ width: '90%', marginBottom: 12 }} />
            <div className="sk" style={{ width: '70%', marginBottom: 12 }} />
            <div className="sk" style={{ width: '80%' }} />
          </div>
        ) : null}

        <Outlet />

        {/* Printable Shopping List Container (used by @media print) */}
        <div id="printableShoppingList" className="printable-shopping-sheet" style={{ display: 'none' }} />
      </div>

      <MobileBottomNav
        activeView={activeView}
        onNavigate={navigateTo}
        notificationsCount={notifications.length}
      />

      <ProductFormModal
        open={formModal.open}
        mode={formModal.mode}
        initialProduct={formModal.product}
        prefillCatalog={formModal.prefillCatalog}
        prefillCategory={formModal.prefillCategory}
        onClose={() => setFormModal((prev) => ({ ...prev, open: false }))}
        onSave={handleSaveProduct}
      />

      <ProductDetailDrawer
        product={detailProduct}
        onClose={() => setDetailProduct(null)}
        onEdit={(item) => setFormModal({ open: true, mode: 'edit', product: item, prefillCatalog: null, prefillCategory: '' })}
        onDelete={handleDeleteProduct}
        onAddToShopping={(item) => handleAddToShopping({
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
        })}
        onUpdateQuantity={handleQuickUpdateQuantity}
      />

      <CatalogPreviewModal
        product={catalogPreview}
        onClose={() => setCatalogPreview(null)}
        onAddToInventory={(prod) => {
          setFormModal({ open: true, mode: 'add', product: null, prefillCatalog: prod, prefillCategory: '' });
        }}
        onAddToShopping={handleAddToShopping}
      />

      <ConfirmDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />

      <ToastContainer toasts={toasts} />
    </div>
  );

  return (
    <Routes>
      <Route
        path={ROUTE_PATHS.login}
        element={
          user ? (
            <Navigate to={ROUTE_PATHS.dashboard} replace />
          ) : (
            <>
              <LoginView
                onAuthenticated={(loggedInUser) => {
                  setAuthenticatedUser(loggedInUser);
                  const loaded = StorageModule.loadProducts();
                  products = loaded;
                  setProductsList(loaded);
                  ShoppingListModule.syncShoppingList(loaded);
                  setShoppingList(ShoppingListModule.getShoppingList());
                  navigate(ROUTE_PATHS.dashboard, { replace: true });
                }}
              />
              <ToastContainer toasts={toasts} />
            </>
          )
        }
      />

      <Route
        path={ROUTE_PATHS.resetPassword}
        element={
          <>
            <LoginView
              initialMode="reset"
              initialResetToken={searchParams.get('token') || ''}
              onAuthenticated={(loggedInUser) => {
                setAuthenticatedUser(loggedInUser);
                const loaded = StorageModule.loadProducts();
                products = loaded;
                setProductsList(loaded);
                ShoppingListModule.syncShoppingList(loaded);
                setShoppingList(ShoppingListModule.getShoppingList());
                navigate(ROUTE_PATHS.dashboard, { replace: true });
              }}
            />
            <ToastContainer toasts={toasts} />
          </>
        }
      />

      {/* Main authenticated app shell with persistent header, mobile nav, and global overlays */}
      <Route element={<ProtectedRoute>{appLayout}</ProtectedRoute>}>
        <Route path="/" element={<Navigate to={ROUTE_PATHS.dashboard} replace />} />
        <Route
          path={ROUTE_PATHS.dashboard}
          element={(
            <DashboardView
              productsList={productsList}
              shoppingList={shoppingList}
              onNavigate={navigateTo}
              onOpenAdd={() => setFormModal({ open: true, mode: 'add', product: null, prefillCatalog: null, prefillCategory: '' })}
              onOpenProduct={(item) => setDetailProduct(item)}
              onEditProduct={(item) => setFormModal({ open: true, mode: 'edit', product: item, prefillCatalog: null, prefillCategory: '' })}
              onDeleteProduct={handleDeleteProduct}
              onAddToShopping={(item) => handleAddToShopping({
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
              })}
            />
          )}
        />
        <Route
          path={ROUTE_PATHS.inventory}
          element={(
            <InventoryView
              productsList={productsList}
              initialCategory={searchParams.get('category') || ''}
              initialStatus={searchParams.get('status') || ''}
              onOpenAdd={() => setFormModal({ open: true, mode: 'add', product: null, prefillCatalog: null, prefillCategory: '' })}
              onOpenProduct={(item) => setDetailProduct(item)}
              onEditProduct={(item) => setFormModal({ open: true, mode: 'edit', product: item, prefillCatalog: null, prefillCategory: '' })}
              onDeleteProduct={handleDeleteProduct}
              onAddToShopping={(item) => handleAddToShopping({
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
              })}
              onNavigate={navigateTo}
            />
          )}
        />
        <Route
          path={ROUTE_PATHS.expiring}
          element={(
            <ExpiryView
              productsList={productsList}
              onOpenProduct={(item) => setDetailProduct(item)}
              onEditProduct={(item) => setFormModal({ open: true, mode: 'edit', product: item, prefillCatalog: null, prefillCategory: '' })}
              onAddToShopping={(item) => handleAddToShopping({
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
              })}
            />
          )}
        />
        <Route
          path={ROUTE_PATHS.shopping}
          element={(
            <ShoppingView
              shoppingList={shoppingList}
              onAddItem={handleAddToShopping}
              onTogglePurchased={handleToggleShopping}
              onRemoveItem={handleRemoveShopping}
              onClearPurchased={handleClearPurchased}
              onImportItems={handleImportCsvItems}
            />
          )}
        />
        <Route
          path={ROUTE_PATHS.categories}
          element={(
            <CatalogView
              productsList={productsList}
              catalogVersion={catalogVersion}
              onSelectCatalogProduct={(prod) => setCatalogPreview(prod)}
              onAddToShopping={handleAddToShopping}
            />
          )}
        />
        <Route
          path={ROUTE_PATHS.warranty}
          element={(
            <WarrantyView
              productsList={productsList}
              onOpenAddAppliance={() => setFormModal({ open: true, mode: 'add', product: null, prefillCatalog: null, prefillCategory: 'Appliances' })}
              onOpenProduct={(item) => setDetailProduct(item)}
              onEditProduct={(item) => setFormModal({ open: true, mode: 'edit', product: item, prefillCatalog: null, prefillCategory: '' })}
            />
          )}
        />
        <Route
          path={ROUTE_PATHS.analytics}
          element={(
            <AnalyticsView
              productsList={productsList}
              sessionStats={sessionStats}
            />
          )}
        />
        <Route
          path={ROUTE_PATHS.notifications}
          element={(
            <NotificationsView
              notifications={notifications}
              dismissedCount={dismissedKeys.length}
              onOpenProduct={(item) => setDetailProduct(item)}
              onDismiss={handleDismissNotification}
              onDismissAll={handleDismissAllNotifications}
              onResetDismissed={handleResetDismissed}
            />
          )}
        />
        <Route
          path={ROUTE_PATHS.profile}
          element={(
            <SettingsView
              onExportBackup={() => BackupModule.exportCurrentUser()}
              onRestoreBackup={handleRestoreBackup}
              onClearHouseholdData={handleClearHouseholdData}
            />
          )}
        />
        <Route path="*" element={<Navigate to={ROUTE_PATHS.dashboard} replace />} />
      </Route>

      <Route path="*" element={<Navigate to={user ? ROUTE_PATHS.dashboard : ROUTE_PATHS.login} replace />} />
    </Routes>
  );
}

// Mounts the React 18 root once into #root wrapped with BrowserRouter and AppProvider
export function mountSafeShelfApp() {
  const rootEl = document.getElementById('root');
  if (rootEl && !window.__SAFESHELF_REACT_ROOT__) {
    window.__SAFESHELF_REACT_ROOT__ = ReactDOM.createRoot(rootEl);
    window.__SAFESHELF_REACT_ROOT__.render(
      <BrowserRouter>
        <AppProvider>
          <SafeShelfApp />
        </AppProvider>
      </BrowserRouter>
    );
  }
}

export default SafeShelfApp;

