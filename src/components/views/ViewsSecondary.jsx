/* ============================================================================
 * SafeShelf React UI — Secondary Views (JSX)
 * (Expiry, Shopping, Catalog, Warranty, Analytics, Notifications, Settings)
 * Migrated from js/react/views-secondary.js in Phase 2C.
 * Preserves window.SafeShelfSecondaryViews bridge for js/react/app.js while
 * using the existing global React 18 runtime and classic global modules.
 * ============================================================================ */

/* global React, DashboardModule, ShoppingListModule, StorageModule, CatalogStore, SessionModule, showNotification, isValidEmail */

import { useAppContext } from '../../context/AppContext.jsx';
import { apiClient, AUTH_TOKEN_KEY, getApiErrorMessage } from '../../services/api.js';
import {
  ProductVisual,
  StatusPill,
  SubpageHeader,
  formatShortDate,
  formatMonthYear,
  formatShelfLifeLabel,
  JAR_FILLS,
  CATEGORY_COLORS,
  FORM_CATEGORIES
} from '../ui/UiHelpers.jsx';

/* ------------------------------------------------------------------------
 * 1. Expiry Tracker View (Expiry.dc.html)
 * ------------------------------------------------------------------------ */
export function ExpiryView({ productsList, onOpenProduct, onEditProduct, onAddToShopping }) {
  const groups = React.useMemo(() => {
    const expired = [];
    const urgent = [];
    const upcoming = [];
    const safe = [];
    productsList.forEach((item) => {
      const days = DashboardModule.getDaysRemaining(item.expiryDate);
      if (days === Infinity) return;
      const entry = { item, days };
      if (days < 0) expired.push(entry);
      else if (days <= 3) urgent.push(entry);
      else if (days <= 7) upcoming.push(entry);
      else safe.push(entry);
    });
    const byDays = (a, b) => a.days - b.days;
    expired.sort(byDays);
    urgent.sort(byDays);
    upcoming.sort(byDays);
    safe.sort(byDays);
    return { expired, urgent, upcoming, safe };
  }, [productsList]);

  const attentionCount = groups.expired.length + groups.urgent.length + groups.upcoming.length;

  const columns = [
    {
      id: 'expired',
      title: 'Expired',
      bg: '#F3C5B8',
      color: '#7A1F0E',
      subtitle: `${groups.expired.length} item${groups.expired.length === 1 ? '' : 's'}`,
      items: groups.expired,
      empty: 'No expired items.'
    },
    {
      id: 'urgent',
      title: 'Urgent',
      bg: '#F8DFA0',
      color: '#5C3D00',
      subtitle: `0–3 days · ${groups.urgent.length} item${groups.urgent.length === 1 ? '' : 's'}`,
      items: groups.urgent,
      empty: 'No urgent items in 0–3 days.'
    },
    {
      id: 'upcoming',
      title: 'Upcoming',
      bg: '#EFE5C8',
      color: '#14261D',
      subtitle: `4–7 days · ${groups.upcoming.length} item${groups.upcoming.length === 1 ? '' : 's'}`,
      items: groups.upcoming,
      empty: 'No upcoming items in 4–7 days.'
    },
    {
      id: 'safe',
      title: 'Safe',
      bg: '#D5EBDD',
      color: '#1F4D33',
      subtitle: `Over 7 days · ${groups.safe.length} item${groups.safe.length === 1 ? '' : 's'}`,
      items: groups.safe,
      empty: 'No items beyond 7 days.'
    }
  ];

  function countdownLabel(days) {
    if (days < 0) {
      const abs = Math.abs(days);
      return abs === 1 ? '1 day ago' : `${abs} days ago`;
    }
    if (days === 0) return 'Today';
    if (days === 1) return '1 day';
    return `${days} days`;
  }

  return (
    <section id="expiringView" className="ss-animate-up" style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
      <SubpageHeader
        eyebrow={`Expiry tracker · ${attentionCount} need attention`}
        titlePrefix="What is running out of "
        titleAccent="time"
      />

      <div className="g4">
        {columns.map((col) => (
          <section
            key={col.id}
            style={{ background: col.bg, color: col.color, borderRadius: 24, padding: 20 }}
          >
            <h2>{col.title}</h2>
            <div className="mu" style={{ color: col.color, marginBottom: 12 }}>{col.subtitle}</div>
            {col.items.length === 0 ? (
              <div style={{ background: 'rgba(255,255,255,0.65)', color: '#4F5F55', borderRadius: 16, padding: 14, fontSize: 13 }}>
                {col.empty}
              </div>
            ) : (
              col.items.map(({ item, days }) => (
                <div
                  key={item.id || item._id}
                  style={{ background: '#FFFFFF', color: '#14261D', borderRadius: 16, padding: 14, marginBottom: 10, fontSize: 14, cursor: 'pointer' }}
                  onClick={() => onOpenProduct(item)}
                >
                  <b>{item.name}</b>
                  <div className="mu">{`${item.category} · ${item.quantity} · ${formatShortDate(item.expiryDate)}`}</div>
                  <div
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <b>{countdownLabel(days)}</b>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {col.id !== 'safe' ? (
                        <button type="button" className="act act-sm" onClick={() => onAddToShopping(item)}>
                          + List
                        </button>
                      ) : null}
                      <button type="button" className="act act-sm" onClick={() => onEditProduct(item)}>
                        Edit
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </section>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------
 * 2. Shopping List View (Shopping.dc.html + Mobile.dc.html)
 * ------------------------------------------------------------------------ */
export function ShoppingView({
  shoppingList,
  onAddItem,
  onTogglePurchased,
  onRemoveItem,
  onClearPurchased,
  onImportItems
}) {
  const { user, pushToast } = useAppContext();
  const [statusFilter, setStatusFilter] = React.useState('all'); // 'all' | 'pending' | 'purchased'
  const [categoryFilter, setCategoryFilter] = React.useState('All Categories');
  const [quickName, setQuickName] = React.useState('');
  const [quickCategory, setQuickCategory] = React.useState('Other');
  const [quickQty, setQuickQty] = React.useState('1 unit');
  const [csvPreview, setCsvPreview] = React.useState(null);
  const [csvLoading, setCsvLoading] = React.useState(false);
  const [csvError, setCsvError] = React.useState('');
  const [emailModalOpen, setEmailModalOpen] = React.useState(false);
  const [recipientEmail, setRecipientEmail] = React.useState((user && user.email) || '');
  const [includePurchased, setIncludePurchased] = React.useState(false);
  const [emailSending, setEmailSending] = React.useState(false);
  const [emailFeedback, setEmailFeedback] = React.useState({ text: '', tone: 'g' });
  const csvInputRef = React.useRef(null);

  const pendingCount = shoppingList.filter((i) => !i.purchased).length;
  const outOfStockCount = shoppingList.filter((i) => i.reason === 'out_of_stock' && !i.purchased).length;
  const lowStockCount = shoppingList.filter((i) => i.reason === 'low_stock' && !i.purchased).length;
  const purchasedCount = shoppingList.filter((i) => i.purchased).length;

  const categories = React.useMemo(() => {
    const set = new Set(FORM_CATEGORIES);
    shoppingList.forEach((i) => { if (i.category) set.add(i.category); });
    return ['All Categories', ...Array.from(set)];
  }, [shoppingList]);

  const filtered = React.useMemo(() => {
    return shoppingList.filter((item) => {
      if (statusFilter === 'pending' && item.purchased) return false;
      if (statusFilter === 'purchased' && !item.purchased) return false;
      if (categoryFilter !== 'All Categories' && item.category !== categoryFilter) return false;
      return true;
    });
  }, [shoppingList, statusFilter, categoryFilter]);

  function handleQuickSubmit(e) {
    e.preventDefault();
    const name = quickName.trim();
    if (!name) return;
    onAddItem({
      name,
      category: quickCategory || 'Other',
      quantity: quickQty.trim() || '1 unit',
      source: 'manual',
      reason: 'manual'
    });
    setQuickName('');
  }

  async function handleCsvFileChange(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;

    const token = localStorage.getItem('safeshelf_auth_token');
    if (!token) {
      showNotification('Please sign in before importing a CSV.', 'warning');
      return;
    }

    setCsvLoading(true);
    setCsvError('');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/shopping-import/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'CSV import failed.');
      const items = payload.items || [];
      if (!items.length) throw new Error('No valid items were found in this CSV.');
      setCsvPreview({
        fileName: file.name,
        items,
        invalid: payload.invalid || []
      });
    } catch (err) {
      setCsvPreview(null);
      setCsvError(err.message || 'Unable to preview CSV.');
      showNotification(err.message || 'Unable to import CSV.', 'error');
    } finally {
      setCsvLoading(false);
    }
  }

  async function handleConfirmCsvImport() {
    if (!csvPreview || !csvPreview.items.length) return;
    const result = await onImportItems(csvPreview.items);
    setCsvPreview(null);
    setCsvError('');
    if (result) {
      showNotification(
        `Import complete. Added ${result.added} item(s); ${result.skipped} duplicate(s) skipped.`,
        'success'
      );
    }
  }

  function handlePrint() {
    ShoppingListModule.exportShoppingListPDF();
  }

  function handleOpenEmailModal() {
    if (shoppingList.length === 0) {
      pushToast('Your shopping list is empty. Add items before emailing.', 'warning');
      return;
    }
    setRecipientEmail((user && user.email) || '');
    setIncludePurchased(pendingCount === 0 && shoppingList.length > 0);
    setEmailFeedback({ text: '', tone: 'g' });
    setEmailModalOpen(true);
  }

  async function handleSendShoppingEmail(e) {
    e.preventDefault();
    setEmailFeedback({ text: '', tone: 'g' });
    const cleanRecipient = recipientEmail.trim();
    if (!cleanRecipient || !isValidEmail(cleanRecipient)) {
      setEmailFeedback({ text: 'Please enter a valid recipient email address.', tone: 'r' });
      return;
    }
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) {
      setEmailFeedback({ text: 'Please sign in to send shopping list emails.', tone: 'r' });
      return;
    }
    const itemsCount = includePurchased ? shoppingList.length : pendingCount;
    if (itemsCount === 0) {
      setEmailFeedback({ text: 'No pending items to send. Enable "Include purchased items" or add items.', tone: 'a' });
      return;
    }

    setEmailSending(true);
    try {
      // Wait for any in-flight shopping list save to finish, then ensure latest data is synced to MongoDB
      if (typeof StorageModule !== 'undefined' && StorageModule) {
        const waitStart = Date.now();
        while (StorageModule.isSyncing && Date.now() - waitStart < 4000) {
          await new Promise((resolve) => setTimeout(resolve, 60));
        }
        if (StorageModule.syncState !== 'saved') {
          const syncRes = await StorageModule.syncToServer(StorageModule.loadProducts(), shoppingList);
          if (syncRes && !syncRes.ok && (syncRes.status === 'offline' || syncRes.status === 'conflict')) {
            const syncErr = syncRes.reason || 'Could not sync your latest shopping list to the server.';
            setEmailFeedback({ text: syncErr, tone: 'r' });
            pushToast(syncErr, 'error');
            return;
          }
        }
      }
      const { data } = await apiClient.post('/api/email/shopping-list', {
        recipientEmail: cleanRecipient,
        includePurchased
      });
      const msg = (data && data.message) || `Shopping list emailed to ${cleanRecipient}.`;
      setEmailFeedback({ text: msg, tone: 'g' });
      pushToast(msg, 'success');
    } catch (err) {
      const errMsg = getApiErrorMessage(err, 'Unable to send shopping list email right now.');
      setEmailFeedback({ text: errMsg, tone: 'r' });
      pushToast(errMsg, 'error');
    } finally {
      setEmailSending(false);
    }
  }

  function reasonBadge(item) {
    if (item.purchased) return <StatusPill tone="g" label="Purchased" />;
    if (item.reason === 'out_of_stock') return <StatusPill tone="m" label="Auto-added · out of stock" />;
    if (item.reason === 'low_stock') return <StatusPill tone="m" label="Auto-added · low stock" />;
    return <StatusPill tone="g" label="Added by you" />;
  }

  return (
    <section id="shoppingView" className="ss-animate-up" style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
      <SubpageHeader
        eyebrow={`Shopping list · ${shoppingList.length} items`}
        titlePrefix="What to pick "
        titleAccent="up"
      />

      <div className="ss-shopping-grid" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 24, alignItems: 'start' }}>
        {/* Left Main Shopping List Card */}
        <div className="c">
          {/* Quick Add Bar */}
          <form id="quickAddShoppingForm" className="fl" style={{ marginBottom: 14 }} onSubmit={handleQuickSubmit}>
            <input
              id="quickShoppingInput"
              type="text"
              className="in"
              style={{ flex: '2 1 180px' }}
              aria-label="Item name"
              placeholder="Quick add: item name"
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
            />
            <select
              id="quickShoppingCategory"
              className="pl"
              aria-label="Quick Add Category"
              value={quickCategory}
              onChange={(e) => setQuickCategory(e.target.value)}
            >
              {FORM_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              type="text"
              className="in"
              style={{ maxWidth: 100, flex: '0 1 90px' }}
              aria-label="Quantity"
              placeholder="Qty 1"
              value={quickQty}
              onChange={(e) => setQuickQty(e.target.value)}
            />
            <button type="submit" className="pr">Add</button>
          </form>

          {/* Filter Tabs & Category Filter */}
          <div className="fl" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
            <div id="shoppingFilterTabs" className="fl">
              {[
                { id: 'all', label: `All (${shoppingList.length})` },
                { id: 'pending', label: `To buy (${pendingCount})` },
                { id: 'purchased', label: `Purchased (${purchasedCount})` }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`pl tab-btn ${statusFilter === tab.id ? 'pl-active' : ''}`}
                  data-filter={tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <select
              id="shoppingCategoryFilter"
              className="pl"
              aria-label="Filter shopping list by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c} value={c}>{c === 'All Categories' ? 'All categories' : c}</option>
              ))}
            </select>
          </div>

          {/* Rows / Empty State */}
          {shoppingList.length === 0 ? (
            <div id="shoppingEmptyState" style={{ padding: '28px 8px' }}>
              <h2>Your list is clear</h2>
              <div className="mu" style={{ marginBottom: 14 }}>
                All household provisions are well stocked. Low or out-of-stock items populate here automatically.
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: '24px 8px' }}>
              <div className="mu">No shopping items match this filter.</div>
            </div>
          ) : (
            <div id="shoppingTableBody">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className={`rw rw-cols shopping-item-row ${item.purchased ? 'purchased' : ''}`}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <button
                      type="button"
                      className={`ss-check-box shopping-checkbox ${item.purchased ? 'checked' : ''}`}
                      aria-label={item.purchased ? `Mark ${item.name} as unpurchased` : `Mark ${item.name} as purchased`}
                      onClick={() => onTogglePurchased(item.id)}
                    >
                      {item.purchased ? '✓' : ''}
                    </button>
                    <ProductVisual item={item} size={36} />
                    <b
                      className="shopping-item-name"
                      style={{
                        textDecoration: item.purchased ? 'line-through' : 'none',
                        color: item.purchased ? '#4F5F55' : '#14261D',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {item.name}
                    </b>
                  </div>
                  <div className="mu" style={{ color: '#14261D' }}>
                    {`${item.category || 'Other'} · ${item.quantity || '1 unit'}`}
                  </div>
                  <div>{reasonBadge(item)}</div>
                  <div style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className="act act-sm remove-shopping-item"
                      onClick={() => onRemoveItem(item.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Column: Summary Dark Card + List Tools + CSV Preview */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="d">
            <div id="shoppingMetricTotal" className="big">{pendingCount}</div>
            <div style={{ marginTop: 6, fontSize: 14, color: '#F3EDE0' }}>
              {`to buy · ${outOfStockCount} out of stock · ${lowStockCount} low stock · ${purchasedCount} purchased`}
            </div>
          </div>

          <div className="c">
            <h2>List tools</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                id="importShoppingCsvBtn"
                className="act"
                disabled={csvLoading}
                onClick={() => csvInputRef.current && csvInputRef.current.click()}
              >
                {csvLoading ? 'Checking CSV…' : 'Import CSV'}
              </button>
              <input
                ref={csvInputRef}
                id="shoppingCsvFile"
                type="file"
                accept=".csv,text/csv"
                hidden
                onChange={handleCsvFileChange}
              />
              <button
                type="button"
                id="emailLowStockBtn"
                className="act"
                onClick={handleOpenEmailModal}
              >
                Email list
              </button>
              <button
                type="button"
                id="printShoppingListBtn"
                className="act"
                onClick={handlePrint}
              >
                Print / save PDF
              </button>
              <button
                type="button"
                id="clearPurchasedBtn"
                className="act"
                onClick={onClearPurchased}
              >
                Clear purchased
              </button>
            </div>
          </div>

          {(csvPreview || csvError) ? (
            <div className="c">
              <h2>CSV preview</h2>
              {csvError ? (
                <div style={{ marginBottom: 10 }}><StatusPill tone="r" label={csvError} /></div>
              ) : (
                <>
                  <div className="mu">{`${csvPreview.fileName} · ${csvPreview.items.length} rows ready · max 500 rows`}</div>
                  {csvPreview.invalid && csvPreview.invalid.length > 0 ? (
                    <div style={{ margin: '10px 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {csvPreview.invalid.slice(0, 3).map((inv, idx) => (
                        <StatusPill key={idx} tone="r" label={`Row ${inv.row || idx + 1}: ${inv.reason || 'invalid row'}`} />
                      ))}
                    </div>
                  ) : (
                    <div style={{ margin: '10px 0' }}>
                      <StatusPill tone="g" label={`${csvPreview.items.length} valid item(s) ready to import`} />
                    </div>
                  )}
                  <div className="fl" style={{ marginTop: 10 }}>
                    <button type="button" className="pr" onClick={handleConfirmCsvImport}>Confirm import</button>
                    <button type="button" className="act" onClick={() => setCsvPreview(null)}>Cancel</button>
                  </div>
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {emailModalOpen ? (
        <div
          id="emailShoppingModalBackdrop"
          className="ss-backdrop show"
          role="dialog"
          aria-modal="true"
          aria-labelledby="emailShoppingModalTitle"
          onClick={(e) => { if (e.target.id === 'emailShoppingModalBackdrop' && !emailSending) setEmailModalOpen(false); }}
        >
          <div className="ss-modal-card" style={{ maxWidth: 480 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <div className="eb">Shopping list</div>
                <h2 id="emailShoppingModalTitle" className="t1" style={{ fontSize: 32, marginBottom: 8 }}>
                  Email <i style={{ color: '#D8452B' }}>list</i>
                </h2>
              </div>
              <button
                type="button"
                className="act act-sm"
                aria-label="Close email dialog"
                disabled={emailSending}
                onClick={() => setEmailModalOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="mu" style={{ marginBottom: 16 }}>
              {`Send your latest shopping list (${includePurchased ? shoppingList.length : pendingCount} item${(includePurchased ? shoppingList.length : pendingCount) === 1 ? '' : 's'}) cleanly formatted via email.`}
            </div>
            <form id="emailShoppingListForm" onSubmit={handleSendShoppingEmail} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label className="mu" htmlFor="shoppingRecipientEmail">Recipient email</label>
                <input
                  id="shoppingRecipientEmail"
                  type="email"
                  className="in"
                  style={{ width: '100%', marginTop: 6 }}
                  placeholder="name@example.com"
                  value={recipientEmail}
                  onChange={(e) => { setRecipientEmail(e.target.value); setEmailFeedback({ text: '', tone: 'g' }); }}
                  required
                />
                {user && user.email && recipientEmail.trim().toLowerCase() !== user.email.toLowerCase() ? (
                  <button
                    type="button"
                    className="act act-sm"
                    style={{ marginTop: 8 }}
                    onClick={() => setRecipientEmail(user.email)}
                  >
                    Use my email ({user.email})
                  </button>
                ) : null}
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
                <input
                  id="emailIncludePurchased"
                  type="checkbox"
                  checked={includePurchased}
                  onChange={(e) => setIncludePurchased(e.target.checked)}
                />
                <span>Include purchased items ({purchasedCount})</span>
              </label>

              {emailFeedback.text ? (
                <div id="emailShoppingFeedback">
                  <StatusPill tone={emailFeedback.tone} label={emailFeedback.text} />
                </div>
              ) : null}

              <div className="fl" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
                <button
                  type="button"
                  className="act"
                  disabled={emailSending}
                  onClick={() => setEmailModalOpen(false)}
                >
                  Close
                </button>
                <button
                  type="submit"
                  id="sendShoppingEmailConfirmBtn"
                  className="pr"
                  disabled={emailSending}
                >
                  {emailSending ? 'Sending…' : 'Send email'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------------
 * 3. Catalog View (Catalog.dc.html)
 * ------------------------------------------------------------------------ */
export function CatalogView({ productsList, catalogVersion, onSelectCatalogProduct, onAddToShopping }) {
  const [search, setSearch] = React.useState('');
  const [activeCat, setActiveCat] = React.useState('All');
  const [sortBy, setSortBy] = React.useState('name-asc');
  const [page, setPage] = React.useState(0);
  const pageSize = 48;

  const categories = React.useMemo(() => {
    return CatalogStore.getCategories();
  }, [catalogVersion]);

  const allCatalogProducts = React.useMemo(() => {
    return CatalogStore.getAllProducts();
  }, [catalogVersion]);

  const inventoryNames = React.useMemo(() => {
    return new Set(productsList.map((p) => String(p.name || '').toLowerCase().trim()));
  }, [productsList]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return allCatalogProducts.filter((p) => {
      const matchesCat = activeCat === 'All' || p.categoryName === activeCat || p.categoryId === activeCat;
      const matchesSearch = !q ||
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.brand && p.brand.toLowerCase().includes(q)) ||
        (p.description && p.description.toLowerCase().includes(q)) ||
        (p.categoryName && p.categoryName.toLowerCase().includes(q));
      return matchesCat && matchesSearch;
    });
  }, [allCatalogProducts, search, activeCat]);

  const sorted = React.useMemo(() => {
    return [...filtered].sort((a, b) => {
      if (sortBy !== 'name-asc') {
        const priceA = Number.isFinite(Number(a.price)) && a.price !== null && a.price !== '' ? Number(a.price) : null;
        const priceB = Number.isFinite(Number(b.price)) && b.price !== null && b.price !== '' ? Number(b.price) : null;
        if (priceA === null && priceB !== null) return 1;
        if (priceB === null && priceA !== null) return -1;
        if (priceA !== null && priceB !== null && priceA !== priceB) {
          return sortBy === 'price-asc' ? priceA - priceB : priceB - priceA;
        }
      }
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
  }, [filtered, sortBy]);

  const pageCount = Math.ceil(sorted.length / pageSize);
  const pageProducts = sorted.slice(page * pageSize, (page + 1) * pageSize);

  React.useEffect(() => {
    setPage(0);
  }, [search, activeCat, sortBy]);

  function handleSearchChange(val) {
    setSearch(val);
    if (val.trim().length === 2 && typeof SessionModule !== 'undefined') {
      SessionModule.trackSearch();
    }
  }

  return (
    <section id="categoriesView" className="ss-animate-up" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <SubpageHeader
        eyebrow={`Catalog · ${allCatalogProducts.length} products · ${categories.length} departments`}
        titlePrefix="Browse, then add to your "
        titleAccent="shelves"
      />

      <div className="fl">
        <input
          id="categoryCatalogSearch"
          type="text"
          className="in"
          style={{ width: '100%', flex: '1 1 280px' }}
          aria-label="Search catalog"
          placeholder="Search the catalog"
          value={search}
          onChange={(e) => {
            setPage(0);
            handleSearchChange(e.target.value);
          }}
        />
        <select
          className="pl"
          aria-label="Sort catalogue"
          value={sortBy}
          onChange={(e) => {
            setPage(0);
            setSortBy(e.target.value);
          }}
        >
          <option value="name-asc">Name A–Z</option>
          <option value="price-asc">Price low to high</option>
          <option value="price-desc">Price high to low</option>
        </select>
      </div>

      <div id="categoryNavigationChips" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button
          type="button"
          className={`pl ${activeCat === 'All' ? 'pl-active' : ''}`}
          onClick={() => { setPage(0); setActiveCat('All'); }}
        >
          All
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={`pl ${activeCat === cat.name ? 'pl-active' : ''}`}
            onClick={() => { setPage(0); setActiveCat(cat.name); }}
          >
            {cat.name}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="c">
          <h2>No matching catalog products</h2>
          <div className="mu" style={{ marginBottom: 12 }}>{`Nothing in the catalog matches “${search}”.`}</div>
          <button type="button" className="act" onClick={() => { setPage(0); setSearch(''); setActiveCat('All'); }}>
            Clear filters
          </button>
        </div>
      ) : (
        <div id="categoriesContentArea" className="g4">
          {pageProducts.map((prod, idx) => {
            const bgTint = JAR_FILLS[idx % JAR_FILLS.length];
            const inInventory = inventoryNames.has(String(prod.name || '').toLowerCase().trim());
            const shelfText = formatShelfLifeLabel(prod.suggestedShelfLifeDays);
            return (
              <div
                key={prod.id}
                className="c c-hoverable"
                style={{ padding: 16, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', cursor: 'pointer' }}
                onClick={() => onSelectCatalogProduct(prod)}
              >
                <div>
                  <div
                    style={{
                      height: 118,
                      borderRadius: 16,
                      background: bgTint,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden'
                    }}
                  >
                    <ProductVisual item={prod} size={96} className="ss-thumb-xl" />
                  </div>
                  <div style={{ margin: '12px 0 2px' }}><b>{prod.name}</b></div>
                  <div className="mu">{`${prod.categoryName} · est. shelf life ${shelfText}`}</div>
                </div>
                <div
                  style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {inInventory ? (
                    <StatusPill tone="g" label="In inventory" />
                  ) : (
                    <button
                      type="button"
                      className="act act-sm"
                      onClick={() => onSelectCatalogProduct(prod)}
                    >
                      Add to inventory
                    </button>
                  )}
                  <button
                    type="button"
                    className="act act-sm"
                    onClick={() => onAddToShopping({
                      name: prod.name,
                      category: prod.categoryName,
                      quantity: prod.defaultQuantity || '1 unit',
                      imageUrl: prod.image || '',
                      image: prod.image || '',
                      catalogProductId: prod.id,
                      source: 'manual',
                      reason: 'manual'
                    })}
                    title="Add to shopping list"
                  >
                    + List
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pageCount > 1 ? (
        <div className="fl" style={{ justifyContent: 'center' }} aria-label="Catalogue pagination">
          <button type="button" className="act" disabled={page === 0} onClick={() => setPage((current) => Math.max(0, current - 1))}>
            Previous
          </button>
          <div className="mu" aria-live="polite">
            {`Showing ${page * pageSize + 1}–${Math.min((page + 1) * pageSize, sorted.length)} of ${sorted.length} matching catalog items · Page ${page + 1} of ${pageCount}`}
          </div>
          <button type="button" className="act" disabled={page >= pageCount - 1} onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))}>
            Next
          </button>
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------------
 * 4. Warranty Ledger View (Warranty.dc.html)
 * ------------------------------------------------------------------------ */
export function WarrantyView({ productsList, onOpenAddAppliance, onOpenProduct, onEditProduct }) {
  const warranties = React.useMemo(() => {
    return productsList.filter((p) => p.warrantyDate && p.warrantyDate.trim() !== '');
  }, [productsList]);

  let activeCount = 0;
  let expiringCount = 0;
  let expiredCount = 0;

  const rows = warranties.map((item) => {
    const days = DashboardModule.getDaysRemaining(item.warrantyDate);
    let tone = 'g';
    let label = '';
    let pct = 75;
    if (days < 0) {
      expiredCount++;
      tone = 'r';
      const abs = Math.abs(days);
      label = abs >= 60 ? `Expired · ${Math.round(abs / 30)} months ago` : `Expired · ${abs} days ago`;
      pct = 0;
    } else if (days <= 30) {
      expiringCount++;
      tone = 'a';
      label = `Expiring · ${days} days`;
      pct = Math.max(5, Math.round((days / 365) * 100));
    } else {
      activeCount++;
      tone = 'g';
      label = days >= 60 ? `Active · ${Math.round(days / 30)} months` : `Active · ${days} days`;
      pct = Math.min(95, Math.max(20, Math.round((days / 730) * 100)));
    }
    return { item, days, tone, label, pct };
  });

  return (
    <section id="warrantyView" className="ss-animate-up" style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
      <SubpageHeader
        eyebrow={`Warranty ledger · ${warranties.length} asset${warranties.length === 1 ? '' : 's'}`}
        titlePrefix="Who is still "
        titleAccent="covered"
        action={(
          <button type="button" className="pr" onClick={onOpenAddAppliance}>
            + Add asset
          </button>
        )}
      />

      <div className="g4">
        <div className="c">
          <div id="warrantyMetricTotal" className="big">{warranties.length}</div>
          <div className="mu">Protected assets</div>
        </div>
        <div className="c">
          <div id="warrantyMetricActive" className="big">{activeCount}</div>
          <div className="mu">Active</div>
        </div>
        <div className="c" style={{ background: '#F8DFA0' }}>
          <div id="warrantyMetricExpiring" className="big">{expiringCount}</div>
          <div className="mu" style={{ color: '#5C3D00' }}>Expiring</div>
        </div>
        <div className="c" style={{ background: '#F3C5B8' }}>
          <div id="warrantyMetricExpired" className="big">{expiredCount}</div>
          <div className="mu" style={{ color: '#7A1F0E' }}>Expired</div>
        </div>
      </div>

      <div className="c" id="warrantyTableBody">
        {rows.length === 0 ? (
          <div style={{ padding: '24px 8px' }}>
            <h2>No warranties recorded</h2>
            <div className="mu" style={{ marginBottom: 14 }}>
              Set a “Warranty end” date when adding appliances or household devices to track protection timelines.
            </div>
            <button type="button" className="pr" onClick={onOpenAddAppliance}>+ Add asset</button>
          </div>
        ) : (
          rows.map(({ item, tone, label, pct }) => (
            <div
              key={item.id || item._id}
              className="rw rw-cols"
              style={{ cursor: 'pointer' }}
              onClick={() => onOpenProduct(item)}
            >
              <div><b>{item.name}</b></div>
              <div>{item.category}</div>
              <div>{`Until ${formatMonthYear(item.warrantyDate)}`}</div>
              <div><div className="bar"><b style={{ width: `${pct}%` }} /></div></div>
              <div className="rw-status-col"><StatusPill tone={tone} label={label} /></div>
              <div style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                <button type="button" className="act act-sm" onClick={() => onEditProduct(item)}>Edit</button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------
 * 5. Analytics View (Analytics.dc.html)
 * ------------------------------------------------------------------------ */
export function AnalyticsView({ productsList, sessionStats }) {
  const total = productsList.length;
  let attentionCount = 0;
  const catCounts = {};

  productsList.forEach((p) => {
    const st = DashboardModule.getItemStatus(p.expiryDate);
    if (st.text !== 'Safe') attentionCount++;
    const c = p.category || 'Other';
    catCounts[c] = (catCounts[c] || 0) + 1;
  });

  const safeCount = Math.max(0, total - attentionCount);
  const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((safeCount / total) * 100))) : 100;

  const categoryRows = Object.keys(catCounts)
    .map((name) => ({ name, count: catCounts[name] }))
    .sort((a, b) => b.count - a.count);
  const maxCount = categoryRows.length ? categoryRows[0].count : 1;

  const sessionStartText = sessionStats && sessionStats.sessionStart
    ? new Date(sessionStats.sessionStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '--:--';

  return (
    <section id="analyticsView" className="ss-animate-up" style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
      <SubpageHeader
        eyebrow="Analytics · from your actual inventory"
        titlePrefix="How healthy is the "
        titleAccent="shelf"
      />

      <div className="g3">
        {/* Card 1: Freshness Integrity Dark Card */}
        <div className="d">
          <div className="eb" style={{ color: '#9BDDB0' }}>Freshness integrity</div>
          <div id="analyticsHealthCircle" className="big" style={{ fontSize: 80, margin: '12px 0' }}>{`${pct}%`}</div>
          <div id="analyticsHealthRatio">
            {total === 0
              ? 'No products tracked yet.'
              : `${safeCount} of ${total} products are safe. ${attentionCount} need attention.`}
          </div>
        </div>

        {/* Card 2: Category Distribution Bars */}
        <div className="c">
          <h2>Category distribution</h2>
          {categoryRows.length === 0 ? (
            <div className="mu">No products tracked yet.</div>
          ) : (
            categoryRows.map((cat) => (
              <div key={cat.name} style={{ marginBottom: 12, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                  <span>{cat.name}</span>
                  <b>{cat.count}</b>
                </div>
                <div className="bar">
                  <b
                    style={{
                      width: `${Math.max(10, Math.round((cat.count / maxCount) * 100))}%`,
                      background: CATEGORY_COLORS[cat.name] || '#14261D'
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </div>

        {/* Card 3: This Session */}
        <div className="c">
          <h2>This session</h2>
          <div className="rw">
            <div>Session started</div>
            <div id="analyticsSessionStart" style={{ textAlign: 'right', fontWeight: 600 }}>{sessionStartText}</div>
          </div>
          <div className="rw">
            <div>Products added</div>
            <div id="analyticsSessionAdded" style={{ textAlign: 'right', fontWeight: 600 }}>{(sessionStats && sessionStats.itemsAdded) || 0}</div>
          </div>
          <div className="rw">
            <div>Catalog lookups</div>
            <div id="analyticsSessionSearches" style={{ textAlign: 'right', fontWeight: 600 }}>{(sessionStats && sessionStats.searchesRun) || 0}</div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------
 * 6. Notifications Center View (Notifications.dc.html)
 * ------------------------------------------------------------------------ */
export function NotificationsView({
  notifications,
  dismissedCount,
  onOpenProduct,
  onDismiss,
  onDismissAll,
  onResetDismissed
}) {
  const { notificationsEnabled } = useAppContext();
  return (
    <section id="notificationsView" className="ss-animate-up" style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
      <SubpageHeader
        eyebrow={`Notifications · ${notifications.length} active`}
        titlePrefix="Things that need "
        titleAccent="you"
        action={notifications.length > 0 ? (
          <button type="button" className="pr" onClick={onDismissAll}>
            Dismiss all
          </button>
        ) : null}
      />

      <div className="c" id="fullNotificationFeed">
        {!notificationsEnabled ? (
          <div style={{ padding: '20px 8px' }}>
            <h2>Notifications are paused</h2>
            <div className="mu">Turn on “Show expiry badges” in Settings to receive shelf-life alerts.</div>
          </div>
        ) : notifications.length === 0 ? (
          <div style={{ padding: '20px 8px' }}>
            <h2>All caught up</h2>
            <div className="mu">No active shelf-life or stock alerts right now.</div>
          </div>
        ) : (
          notifications.map((alert) => (
            <div key={alert.key} className="rw rw-cols">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <ProductVisual item={alert.item} size={40} />
                <div style={{ minWidth: 0 }}>
                  <b>{alert.headline}</b>
                  <div className="mu">{alert.subline}</div>
                </div>
              </div>
              <div><StatusPill tone={alert.tone} label={alert.tagLabel} /></div>
              <div style={{ textAlign: 'right', display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="act act-sm" onClick={() => onOpenProduct(alert.item)}>Open product</button>
                <button type="button" className="act act-sm" onClick={() => onDismiss(alert.key)}>Dismiss</button>
              </div>
            </div>
          ))
        )}

        <div
          className="mu"
          style={{ paddingTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}
        >
          <span>{`${dismissedCount} dismissed earlier`}</span>
          {dismissedCount > 0 ? (
            <button type="button" className="act act-sm" onClick={onResetDismissed}>
              Restore dismissed
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------
 * 7. Settings View (Settings.dc.html)
 * ------------------------------------------------------------------------ */
export function SettingsView({
  onExportBackup,
  onRestoreBackup,
  onClearHouseholdData
}) {
  const {
    user,
    updateProfile,
    updatePrefs,
    logout,
    notificationsEnabled: notifsEnabled,
    reminderDays,
    loginNotifications,
    lowStockAlerts,
    expiryReminders
  } = useAppContext();
  const [name, setName] = React.useState((user && user.name) || '');
  const [email, setEmail] = React.useState((user && user.email) || '');
  const [profileMsg, setProfileMsg] = React.useState({ text: '', tone: 'g' });
  const [backupMsg, setBackupMsg] = React.useState({ text: '', tone: 'g' });
  const [savingProfile, setSavingProfile] = React.useState(false);
  const backupFileRef = React.useRef(null);

  React.useEffect(() => {
    setName((user && user.name) || '');
    setEmail((user && user.email) || '');
  }, [user]);

  async function handleProfileSubmit(e) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    if (!cleanName) {
      setProfileMsg({ text: 'Household name is required.', tone: 'r' });
      return;
    }
    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setProfileMsg({ text: 'Please enter a valid email address.', tone: 'r' });
      return;
    }
    setSavingProfile(true);
    const res = await updateProfile(cleanName, cleanEmail);
    setSavingProfile(false);
    if (res.ok) {
      setProfileMsg({ text: 'Profile updated successfully.', tone: 'g' });
    } else {
      setProfileMsg({ text: res.error || 'Could not update profile.', tone: 'r' });
    }
  }

  async function handleBackupFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const res = await onRestoreBackup(file);
    if (res && res.error) {
      setBackupMsg({ text: res.error, tone: 'r' });
    } else if (res && res.ok) {
      setBackupMsg({ text: res.message || 'Backup restored.', tone: 'g' });
    }
  }

  return (
    <section id="profileView" className="ss-animate-up" style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
      <SubpageHeader
        eyebrow="Settings"
        titlePrefix="Your "
        titleAccent="household"
        action={(
          <button type="button" className="act" onClick={logout}>
            Sign out
          </button>
        )}
      />

      <div className="g2">
        {/* Left Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {/* Household identity */}
          <form id="profileForm" className="c" onSubmit={handleProfileSubmit} noValidate>
            <h2>Household identity</h2>
            <label className="mu" htmlFor="profileName">Household name</label>
            <input
              id="profileName"
              type="text"
              className="in"
              style={{ width: '100%', margin: '6px 0 14px' }}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <label className="mu" htmlFor="profileEmail">Email</label>
            <input
              id="profileEmail"
              type="email"
              className="in"
              style={{ width: '100%', margin: '6px 0 14px' }}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {profileMsg.text ? (
              <div id="profileMessage" style={{ marginBottom: 14 }}>
                <StatusPill tone={profileMsg.tone} label={profileMsg.text} />
              </div>
            ) : (
              <div id="profileMessage" style={{ display: 'none' }} />
            )}
            <button type="submit" className="pr" disabled={savingProfile}>
              {savingProfile ? 'Saving…' : 'Save changes'}
            </button>
          </form>

          {/* Alerts and freshness */}
          <div className="c">
            <h2>Alerts and freshness</h2>
            <div className="rw" style={{ borderTop: 0 }}>
              <div>Show expiry badges</div>
              <div style={{ textAlign: 'right' }}>
                <button
                  type="button"
                  id="prefNotifToggleBtn"
                  style={{ border: 0, background: 'transparent', padding: '6px 0', minHeight: 40, display: 'inline-flex', alignItems: 'center' }}
                  onClick={() => updatePrefs({ notificationsEnabled: !notifsEnabled })}
                  aria-pressed={notifsEnabled}
                >
                  <StatusPill tone={notifsEnabled ? 'g' : 'm'} label={notifsEnabled ? 'On' : 'Off'} />
                </button>
              </div>
            </div>
            <div className="rw">
              <div>Expiry reminder emails</div>
              <div style={{ textAlign: 'right' }}>
                <button
                  type="button"
                  id="prefExpiryEmailBtn"
                  style={{ border: 0, background: 'transparent', padding: '6px 0', minHeight: 40, display: 'inline-flex', alignItems: 'center' }}
                  onClick={() => updatePrefs({ expiryReminders: !expiryReminders })}
                  aria-pressed={expiryReminders}
                >
                  <StatusPill tone={expiryReminders ? 'g' : 'm'} label={expiryReminders ? 'On' : 'Off'} />
                </button>
              </div>
            </div>
            <div className="rw">
              <div>Low &amp; out-of-stock emails</div>
              <div style={{ textAlign: 'right' }}>
                <button
                  type="button"
                  id="prefStockEmailBtn"
                  style={{ border: 0, background: 'transparent', padding: '6px 0', minHeight: 40, display: 'inline-flex', alignItems: 'center' }}
                  onClick={() => updatePrefs({ lowStockAlerts: !lowStockAlerts })}
                  aria-pressed={lowStockAlerts}
                >
                  <StatusPill tone={lowStockAlerts ? 'g' : 'm'} label={lowStockAlerts ? 'On' : 'Off'} />
                </button>
              </div>
            </div>
            <div className="rw">
              <div>Login security emails</div>
              <div style={{ textAlign: 'right' }}>
                <button
                  type="button"
                  id="prefLoginEmailBtn"
                  style={{ border: 0, background: 'transparent', padding: '6px 0', minHeight: 40, display: 'inline-flex', alignItems: 'center' }}
                  onClick={() => updatePrefs({ loginNotifications: !loginNotifications })}
                  aria-pressed={loginNotifications}
                >
                  <StatusPill tone={loginNotifications ? 'g' : 'm'} label={loginNotifications ? 'On' : 'Off'} />
                </button>
              </div>
            </div>
            <div className="mu" style={{ margin: '12px 0 8px' }}>Reminder window</div>
            <div className="fl">
              {[3, 7, 14, 30].map((days) => (
                <button
                  key={days}
                  type="button"
                  className={`pl ${reminderDays === days ? 'pl-active' : ''}`}
                  onClick={() => updatePrefs({ reminderDays: days })}
                >
                  {`${days} days`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {/* Backup and restore */}
          <div className="c">
            <h2>Backup and restore</h2>
            <div className="mu" style={{ marginBottom: 14 }}>
              JSON backup holds inventory, shopping list and preferences.
            </div>
            <div className="fl">
              <button type="button" id="exportBackupBtn" className="act" onClick={onExportBackup}>Export backup</button>
              <button
                type="button"
                id="importBackupBtn"
                className="act"
                onClick={() => backupFileRef.current && backupFileRef.current.click()}
              >
                Restore from file
              </button>
              <input
                ref={backupFileRef}
                id="importBackupFile"
                type="file"
                accept=".json,application/json"
                hidden
                onChange={handleBackupFile}
              />
            </div>
            {backupMsg.text ? (
              <div style={{ marginTop: 14 }}>
                <StatusPill tone={backupMsg.tone} label={backupMsg.text} />
              </div>
            ) : null}
          </div>

          {/* Danger zone */}
          <div className="c" style={{ borderColor: '#D8452B' }}>
            <h2 style={{ color: '#A8321C' }}>Danger zone</h2>
            <div style={{ marginBottom: 14, fontSize: 14 }}>
              Clears inventory and shopping list from this browser. This cannot be undone.
            </div>
            <button
              type="button"
              id="clearInventoryBtn"
              className="act act-danger"
              onClick={onClearHouseholdData}
            >
              Clear all household data
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

const SafeShelfSecondaryViews = {
  ExpiryView,
  ShoppingView,
  CatalogView,
  WarrantyView,
  AnalyticsView,
  NotificationsView,
  SettingsView
};

if (typeof window !== 'undefined') {
  window.SafeShelfSecondaryViews = SafeShelfSecondaryViews;
}

export default SafeShelfSecondaryViews;
