/* ============================================================================
 * SafeShelf React UI — Secondary Views
 * (Expiry, Shopping, Catalog, Warranty, Analytics, Notifications, Settings)
 * ============================================================================ */
(function () {
  const {
    h, Fragment, ProductVisual, StatusPill, SubpageHeader,
    formatShortDate, formatMonthYear, formatShelfLifeLabel,
    JAR_FILLS, CATEGORY_COLORS, FORM_CATEGORIES
  } = window.SafeShelfUI;

  /* ------------------------------------------------------------------------
   * 1. Expiry Tracker View (Expiry.dc.html)
   * ------------------------------------------------------------------------ */
  function ExpiryView({ productsList, onOpenProduct, onEditProduct, onAddToShopping }) {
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

    return h('section', { id: 'expiringView', className: 'ss-animate-up', style: { display: 'flex', flexDirection: 'column', gap: 26 } },
      h(SubpageHeader, {
        eyebrow: `Expiry tracker · ${attentionCount} need attention`,
        titlePrefix: 'What is running out of ',
        titleAccent: 'time'
      }),

      h('div', { className: 'g4' },
        columns.map((col) =>
          h('section', {
            key: col.id,
            style: { background: col.bg, color: col.color, borderRadius: 24, padding: 20 }
          },
            h('h2', null, col.title),
            h('div', { className: 'mu', style: { color: col.color, marginBottom: 12 } }, col.subtitle),
            col.items.length === 0
              ? h('div', { style: { background: 'rgba(255,255,255,0.65)', color: '#4F5F55', borderRadius: 16, padding: 14, fontSize: 13 } }, col.empty)
              : col.items.map(({ item, days }) =>
                h('div', {
                  key: item.id || item._id,
                  style: { background: '#FFFFFF', color: '#14261D', borderRadius: 16, padding: 14, marginBottom: 10, fontSize: 14, cursor: 'pointer' },
                  onClick: () => onOpenProduct(item)
                },
                  h('b', null, item.name),
                  h('div', { className: 'mu' }, `${item.category} · ${item.quantity} · ${formatShortDate(item.expiryDate)}`),
                  h('div', {
                    style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8 },
                    onClick: (e) => e.stopPropagation()
                  },
                    h('b', null, countdownLabel(days)),
                    h('div', { style: { display: 'flex', gap: 6 } },
                      col.id !== 'safe'
                        ? h('button', { type: 'button', className: 'act act-sm', onClick: () => onAddToShopping(item) }, '+ List')
                        : null,
                      h('button', { type: 'button', className: 'act act-sm', onClick: () => onEditProduct(item) }, 'Edit')
                    )
                  )
                )
              )
          )
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 2. Shopping List View (Shopping.dc.html + Mobile.dc.html)
   * ------------------------------------------------------------------------ */
  function ShoppingView({
    shoppingList, onAddItem, onTogglePurchased, onRemoveItem, onClearPurchased, onImportItems
  }) {
    const [statusFilter, setStatusFilter] = React.useState('all'); // 'all' | 'pending' | 'purchased'
    const [categoryFilter, setCategoryFilter] = React.useState('All Categories');
    const [quickName, setQuickName] = React.useState('');
    const [quickCategory, setQuickCategory] = React.useState('Other');
    const [quickQty, setQuickQty] = React.useState('1 unit');
    const [csvPreview, setCsvPreview] = React.useState(null);
    const [csvLoading, setCsvLoading] = React.useState(false);
    const [csvError, setCsvError] = React.useState('');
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

    function reasonBadge(item) {
      if (item.purchased) return h(StatusPill, { tone: 'g', label: 'Purchased' });
      if (item.reason === 'out_of_stock') return h(StatusPill, { tone: 'm', label: 'Auto-added · out of stock' });
      if (item.reason === 'low_stock') return h(StatusPill, { tone: 'm', label: 'Auto-added · low stock' });
      return h(StatusPill, { tone: 'g', label: 'Added by you' });
    }

    return h('section', { id: 'shoppingView', className: 'ss-animate-up', style: { display: 'flex', flexDirection: 'column', gap: 26 } },
      h(SubpageHeader, {
        eyebrow: `Shopping list · ${shoppingList.length} items`,
        titlePrefix: 'What to pick ',
        titleAccent: 'up'
      }),

      h('div', { className: 'ss-shopping-grid', style: { display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 24, alignItems: 'start' } },
        // Left Main Shopping List Card
        h('div', { className: 'c' },
          // Quick Add Bar
          h('form', { id: 'quickAddShoppingForm', className: 'fl', style: { marginBottom: 14 }, onSubmit: handleQuickSubmit },
            h('input', {
              id: 'quickShoppingInput',
              type: 'text',
              className: 'in',
              style: { flex: '2 1 180px' },
              'aria-label': 'Item name',
              placeholder: 'Quick add: item name',
              value: quickName,
              onChange: (e) => setQuickName(e.target.value)
            }),
            h('select', {
              id: 'quickShoppingCategory',
              className: 'pl',
              'aria-label': 'Quick Add Category',
              value: quickCategory,
              onChange: (e) => setQuickCategory(e.target.value)
            }, FORM_CATEGORIES.map((c) => h('option', { key: c, value: c }, c))),
            h('input', {
              type: 'text',
              className: 'in',
              style: { maxWidth: 100, flex: '0 1 90px' },
              'aria-label': 'Quantity',
              placeholder: 'Qty 1',
              value: quickQty,
              onChange: (e) => setQuickQty(e.target.value)
            }),
            h('button', { type: 'submit', className: 'pr' }, 'Add')
          ),

          // Filter Tabs & Category Filter
          h('div', { className: 'fl', style: { marginBottom: 12, justifyContent: 'space-between' } },
            h('div', { id: 'shoppingFilterTabs', className: 'fl' },
              [
                { id: 'all', label: `All (${shoppingList.length})` },
                { id: 'pending', label: `To buy (${pendingCount})` },
                { id: 'purchased', label: `Purchased (${purchasedCount})` }
              ].map((tab) =>
                h('button', {
                  key: tab.id,
                  type: 'button',
                  className: `pl tab-btn ${statusFilter === tab.id ? 'pl-active' : ''}`,
                  'data-filter': tab.id,
                  onClick: () => setStatusFilter(tab.id)
                }, tab.label)
              )
            ),
            h('select', {
              id: 'shoppingCategoryFilter',
              className: 'pl',
              'aria-label': 'Filter shopping list by category',
              value: categoryFilter,
              onChange: (e) => setCategoryFilter(e.target.value)
            }, categories.map((c) => h('option', { key: c, value: c }, c === 'All Categories' ? 'All categories' : c)))
          ),

          // Rows / Empty State
          shoppingList.length === 0
            ? h('div', { id: 'shoppingEmptyState', style: { padding: '28px 8px' } },
              h('h2', null, 'Your list is clear'),
              h('div', { className: 'mu', style: { marginBottom: 14 } },
                'All household provisions are well stocked. Low or out-of-stock items populate here automatically.'
              )
            )
            : filtered.length === 0
              ? h('div', { style: { padding: '24px 8px' } },
                h('div', { className: 'mu' }, 'No shopping items match this filter.')
              )
              : h('div', { id: 'shoppingTableBody' },
                filtered.map((item) =>
                  h('div', {
                    key: item.id,
                    className: `rw rw-cols shopping-item-row ${item.purchased ? 'purchased' : ''}`
                  },
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 } },
                      h('button', {
                        type: 'button',
                        className: `ss-check-box shopping-checkbox ${item.purchased ? 'checked' : ''}`,
                        'aria-label': item.purchased ? `Mark ${item.name} as unpurchased` : `Mark ${item.name} as purchased`,
                        onClick: () => onTogglePurchased(item.id)
                      }, item.purchased ? '✓' : ''),
                      h(ProductVisual, { item, size: 36 }),
                      h('b', {
                        className: 'shopping-item-name',
                        style: {
                          textDecoration: item.purchased ? 'line-through' : 'none',
                          color: item.purchased ? '#4F5F55' : '#14261D',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }
                      }, item.name)
                    ),
                    h('div', { className: 'mu', style: { color: '#14261D' } },
                      `${item.category || 'Other'} · ${item.quantity || '1 unit'}`
                    ),
                    h('div', null, reasonBadge(item)),
                    h('div', { style: { textAlign: 'right' } },
                      h('button', {
                        type: 'button',
                        className: 'act act-sm remove-shopping-item',
                        onClick: () => onRemoveItem(item.id)
                      }, 'Remove')
                    )
                  )
                )
              )
        ),

        // Right Column: Summary Dark Card + List Tools + CSV Preview
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 18 } },
          h('div', { className: 'd' },
            h('div', { id: 'shoppingMetricTotal', className: 'big' }, pendingCount),
            h('div', { style: { marginTop: 6, fontSize: 14, color: '#F3EDE0' } },
              `to buy · ${outOfStockCount} out of stock · ${lowStockCount} low stock · ${purchasedCount} purchased`
            )
          ),

          h('div', { className: 'c' },
            h('h2', null, 'List tools'),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 10 } },
              h('button', {
                type: 'button',
                id: 'importShoppingCsvBtn',
                className: 'act',
                disabled: csvLoading,
                onClick: () => csvInputRef.current && csvInputRef.current.click()
              }, csvLoading ? 'Checking CSV…' : 'Import CSV'),
              h('input', {
                ref: csvInputRef,
                id: 'shoppingCsvFile',
                type: 'file',
                accept: '.csv,text/csv',
                hidden: true,
                onChange: handleCsvFileChange
              }),
              h('button', {
                type: 'button',
                id: 'emailLowStockBtn',
                className: 'act',
                onClick: () => EmailModule.sendLowStockEmail()
              }, 'Email list'),
              h('button', {
                type: 'button',
                id: 'printShoppingListBtn',
                className: 'act',
                onClick: handlePrint
              }, 'Print / save PDF'),
              h('button', {
                type: 'button',
                id: 'clearPurchasedBtn',
                className: 'act',
                onClick: onClearPurchased
              }, 'Clear purchased')
            )
          ),

          (csvPreview || csvError)
            ? h('div', { className: 'c' },
              h('h2', null, 'CSV preview'),
              csvError
                ? h('div', { style: { marginBottom: 10 } }, h(StatusPill, { tone: 'r', label: csvError }))
                : h(Fragment, null,
                  h('div', { className: 'mu' }, `${csvPreview.fileName} · ${csvPreview.items.length} rows ready · max 500 rows`),
                  csvPreview.invalid && csvPreview.invalid.length > 0
                    ? h('div', { style: { margin: '10px 0', display: 'flex', flexDirection: 'column', gap: 6 } },
                      csvPreview.invalid.slice(0, 3).map((inv, idx) =>
                        h(StatusPill, { key: idx, tone: 'r', label: `Row ${inv.row || idx + 1}: ${inv.reason || 'invalid row'}` })
                      )
                    )
                    : h('div', { style: { margin: '10px 0' } },
                      h(StatusPill, { tone: 'g', label: `${csvPreview.items.length} valid item(s) ready to import` })
                    ),
                  h('div', { className: 'fl', style: { marginTop: 10 } },
                    h('button', { type: 'button', className: 'pr', onClick: handleConfirmCsvImport }, 'Confirm import'),
                    h('button', { type: 'button', className: 'act', onClick: () => setCsvPreview(null) }, 'Cancel')
                  )
                )
            )
            : null
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 3. Catalog View (Catalog.dc.html)
   * ------------------------------------------------------------------------ */
  function CatalogView({ productsList, catalogVersion, onSelectCatalogProduct, onAddToShopping }) {
    const [search, setSearch] = React.useState('');
    const [activeCat, setActiveCat] = React.useState('All');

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

    function handleSearchChange(val) {
      setSearch(val);
      if (val.trim().length === 2 && typeof SessionModule !== 'undefined') {
        SessionModule.trackSearch();
      }
    }

    return h('section', { id: 'categoriesView', className: 'ss-animate-up', style: { display: 'flex', flexDirection: 'column', gap: 24 } },
      h(SubpageHeader, {
        eyebrow: `Catalog · ${allCatalogProducts.length} products · ${categories.length} departments`,
        titlePrefix: 'Browse, then add to your ',
        titleAccent: 'shelves'
      }),

      h('div', { className: 'fl' },
        h('input', {
          id: 'categoryCatalogSearch',
          type: 'text',
          className: 'in',
          style: { width: '100%', flex: '1 1 280px' },
          'aria-label': 'Search catalog',
          placeholder: 'Search the catalog',
          value: search,
          onChange: (e) => handleSearchChange(e.target.value)
        })
      ),

      h('div', { id: 'categoryNavigationChips', style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
        h('button', {
          type: 'button',
          className: `pl ${activeCat === 'All' ? 'pl-active' : ''}`,
          onClick: () => setActiveCat('All')
        }, 'All'),
        categories.map((cat) =>
          h('button', {
            key: cat.id,
            type: 'button',
            className: `pl ${activeCat === cat.name ? 'pl-active' : ''}`,
            onClick: () => setActiveCat(cat.name)
          }, cat.name)
        )
      ),

      filtered.length === 0
        ? h('div', { className: 'c' },
          h('h2', null, 'No matching catalog products'),
          h('div', { className: 'mu', style: { marginBottom: 12 } }, `Nothing in the catalog matches “${search}”.`),
          h('button', { type: 'button', className: 'act', onClick: () => { setSearch(''); setActiveCat('All'); } }, 'Clear filters')
        )
        : h('div', { id: 'categoriesContentArea', className: 'g4' },
          filtered.slice(0, 48).map((prod, idx) => {
            const bgTint = JAR_FILLS[idx % JAR_FILLS.length];
            const inInventory = inventoryNames.has(String(prod.name || '').toLowerCase().trim());
            const shelfText = formatShelfLifeLabel(prod.suggestedShelfLifeDays);
            return h('div', {
              key: prod.id,
              className: 'c c-hoverable',
              style: { padding: 16, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', cursor: 'pointer' },
              onClick: () => onSelectCatalogProduct(prod)
            },
              h('div', null,
                h('div', {
                  style: {
                    height: 118, borderRadius: 16, background: bgTint,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden'
                  }
                },
                  h(ProductVisual, { item: prod, size: 96, className: 'ss-thumb-xl' })
                ),
                h('div', { style: { margin: '12px 0 2px' } }, h('b', null, prod.name)),
                h('div', { className: 'mu' }, `${prod.categoryName} · est. shelf life ${shelfText}`)
              ),
              h('div', {
                style: { marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
                onClick: (e) => e.stopPropagation()
              },
                inInventory
                  ? h(StatusPill, { tone: 'g', label: 'In inventory' })
                  : h('button', {
                    type: 'button',
                    className: 'act act-sm',
                    onClick: () => onSelectCatalogProduct(prod)
                  }, 'Add to inventory'),
                h('button', {
                  type: 'button',
                  className: 'act act-sm',
                  onClick: () => onAddToShopping({
                    name: prod.name,
                    category: prod.categoryName,
                    quantity: prod.defaultQuantity || '1 unit',
                    imageUrl: prod.image || '',
                    image: prod.image || '',
                    catalogProductId: prod.id,
                    source: 'manual',
                    reason: 'manual'
                  }),
                  title: 'Add to shopping list'
                }, '+ List')
              )
            );
          })
        ),
      filtered.length > 48
        ? h('div', { className: 'mu' }, `Showing 48 of ${filtered.length} matching catalog items. Narrow with search or department pills.`)
        : null
    );
  }

  /* ------------------------------------------------------------------------
   * 4. Warranty Ledger View (Warranty.dc.html)
   * ------------------------------------------------------------------------ */
  function WarrantyView({ productsList, onOpenAddAppliance, onOpenProduct, onEditProduct }) {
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

    return h('section', { id: 'warrantyView', className: 'ss-animate-up', style: { display: 'flex', flexDirection: 'column', gap: 26 } },
      h(SubpageHeader, {
        eyebrow: `Warranty ledger · ${warranties.length} asset${warranties.length === 1 ? '' : 's'}`,
        titlePrefix: 'Who is still ',
        titleAccent: 'covered',
        action: h('button', { type: 'button', className: 'pr', onClick: onOpenAddAppliance }, '+ Add asset')
      }),

      h('div', { className: 'g4' },
        h('div', { className: 'c' },
          h('div', { id: 'warrantyMetricTotal', className: 'big' }, warranties.length),
          h('div', { className: 'mu' }, 'Protected assets')
        ),
        h('div', { className: 'c' },
          h('div', { id: 'warrantyMetricActive', className: 'big' }, activeCount),
          h('div', { className: 'mu' }, 'Active')
        ),
        h('div', { className: 'c', style: { background: '#F8DFA0' } },
          h('div', { id: 'warrantyMetricExpiring', className: 'big' }, expiringCount),
          h('div', { className: 'mu', style: { color: '#5C3D00' } }, 'Expiring')
        ),
        h('div', { className: 'c', style: { background: '#F3C5B8' } },
          h('div', { id: 'warrantyMetricExpired', className: 'big' }, expiredCount),
          h('div', { className: 'mu', style: { color: '#7A1F0E' } }, 'Expired')
        )
      ),

          h('div', { className: 'c', id: 'warrantyTableBody' },
        rows.length === 0
          ? h('div', { style: { padding: '24px 8px' } },
            h('h2', null, 'No warranties recorded'),
            h('div', { className: 'mu', style: { marginBottom: 14 } },
              'Set a “Warranty end” date when adding appliances or household devices to track protection timelines.'
            ),
            h('button', { type: 'button', className: 'pr', onClick: onOpenAddAppliance }, '+ Add asset')
          )
          : rows.map(({ item, tone, label, pct }) =>
            h('div', {
              key: item.id || item._id,
              className: 'rw rw-cols',
              style: { cursor: 'pointer' },
              onClick: () => onOpenProduct(item)
            },
              h('div', null, h('b', null, item.name)),
              h('div', null, item.category),
              h('div', null, `Until ${formatMonthYear(item.warrantyDate)}`),
              h('div', null, h('div', { className: 'bar' }, h('b', { style: { width: `${pct}%` } }))),
              h('div', { className: 'rw-status-col' }, h(StatusPill, { tone, label })),
              h('div', {
                style: { textAlign: 'right' },
                onClick: (e) => e.stopPropagation()
              },
                h('button', { type: 'button', className: 'act act-sm', onClick: () => onEditProduct(item) }, 'Edit')
              )
            )
          )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 5. Analytics View (Analytics.dc.html)
   * ------------------------------------------------------------------------ */
  function AnalyticsView({ productsList, sessionStats }) {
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

    return h('section', { id: 'analyticsView', className: 'ss-animate-up', style: { display: 'flex', flexDirection: 'column', gap: 26 } },
      h(SubpageHeader, {
        eyebrow: 'Analytics · from your actual inventory',
        titlePrefix: 'How healthy is the ',
        titleAccent: 'shelf'
      }),

      h('div', { className: 'g3' },
        // Card 1: Freshness Integrity Dark Card
        h('div', { className: 'd' },
          h('div', { className: 'eb', style: { color: '#9BDDB0' } }, 'Freshness integrity'),
          h('div', { id: 'analyticsHealthCircle', className: 'big', style: { fontSize: 80, margin: '12px 0' } }, `${pct}%`),
          h('div', { id: 'analyticsHealthRatio' },
            total === 0
              ? 'No products tracked yet.'
              : `${safeCount} of ${total} products are safe. ${attentionCount} need attention.`
          )
        ),

        // Card 2: Category Distribution Bars
        h('div', { className: 'c' },
          h('h2', null, 'Category distribution'),
          categoryRows.length === 0
            ? h('div', { className: 'mu' }, 'No products tracked yet.')
            : categoryRows.map((cat) =>
              h('div', { key: cat.name, style: { marginBottom: 12, fontSize: 13 } },
                h('div', { style: { display: 'flex', justifyContent: 'space-between', marginBottom: 5 } },
                  h('span', null, cat.name),
                  h('b', null, cat.count)
                ),
                h('div', { className: 'bar' },
                  h('b', {
                    style: {
                      width: `${Math.max(10, Math.round((cat.count / maxCount) * 100))}%`,
                      background: CATEGORY_COLORS[cat.name] || '#14261D'
                    }
                  })
                )
              )
            )
        ),

        // Card 3: This Session
        h('div', { className: 'c' },
          h('h2', null, 'This session'),
          h('div', { className: 'rw' },
            h('div', null, 'Session started'),
            h('div', { id: 'analyticsSessionStart', style: { textAlign: 'right', fontWeight: 600 } }, sessionStartText)
          ),
          h('div', { className: 'rw' },
            h('div', null, 'Products added'),
            h('div', { id: 'analyticsSessionAdded', style: { textAlign: 'right', fontWeight: 600 } }, (sessionStats && sessionStats.itemsAdded) || 0)
          ),
          h('div', { className: 'rw' },
            h('div', null, 'Catalog lookups'),
            h('div', { id: 'analyticsSessionSearches', style: { textAlign: 'right', fontWeight: 600 } }, (sessionStats && sessionStats.searchesRun) || 0)
          )
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 6. Notifications Center View (Notifications.dc.html)
   * ------------------------------------------------------------------------ */
  function NotificationsView({
    notifications, dismissedCount, onOpenProduct, onDismiss, onDismissAll, onResetDismissed, notificationsEnabled
  }) {
    return h('section', { id: 'notificationsView', className: 'ss-animate-up', style: { display: 'flex', flexDirection: 'column', gap: 26 } },
      h(SubpageHeader, {
        eyebrow: `Notifications · ${notifications.length} active`,
        titlePrefix: 'Things that need ',
        titleAccent: 'you',
        action: notifications.length > 0
          ? h('button', { type: 'button', className: 'pr', onClick: onDismissAll }, 'Dismiss all')
          : null
      }),

      h('div', { className: 'c', id: 'fullNotificationFeed' },
        !notificationsEnabled
          ? h('div', { style: { padding: '20px 8px' } },
            h('h2', null, 'Notifications are paused'),
            h('div', { className: 'mu' }, 'Turn on “Show expiry badges” in Settings to receive shelf-life alerts.')
          )
          : notifications.length === 0
            ? h('div', { style: { padding: '20px 8px' } },
              h('h2', null, 'All caught up'),
              h('div', { className: 'mu' }, 'No active shelf-life or stock alerts right now.')
            )
            : notifications.map((alert) =>
              h('div', { key: alert.key, className: 'rw rw-cols' },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 } },
                  h(ProductVisual, { item: alert.item, size: 40 }),
                  h('div', { style: { minWidth: 0 } },
                    h('b', null, alert.headline),
                    h('div', { className: 'mu' }, alert.subline)
                  )
                ),
                h('div', null, h(StatusPill, { tone: alert.tone, label: alert.tagLabel })),
                h('div', { style: { textAlign: 'right', display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' } },
                  h('button', { type: 'button', className: 'act act-sm', onClick: () => onOpenProduct(alert.item) }, 'Open product'),
                  h('button', { type: 'button', className: 'act act-sm', onClick: () => onDismiss(alert.key) }, 'Dismiss')
                )
              )
            ),

        h('div', {
          className: 'mu',
          style: { paddingTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }
        },
          h('span', null, `${dismissedCount} dismissed earlier`),
          dismissedCount > 0
            ? h('button', { type: 'button', className: 'act act-sm', onClick: onResetDismissed }, 'Restore dismissed')
            : null
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 7. Settings View (Settings.dc.html)
   * ------------------------------------------------------------------------ */
  function SettingsView({
    user, onUpdateProfile, onUpdatePrefs, onExportBackup, onRestoreBackup, onClearHouseholdData, onLogout
  }) {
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

    const notifsEnabled = !user || user.notificationsEnabled !== false;
    const reminderDays = (user && user.reminderDays) || 7;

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
      const res = await onUpdateProfile(cleanName, cleanEmail);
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

    return h('section', { id: 'profileView', className: 'ss-animate-up', style: { display: 'flex', flexDirection: 'column', gap: 26 } },
      h(SubpageHeader, {
        eyebrow: 'Settings',
        titlePrefix: 'Your ',
        titleAccent: 'household',
        action: h('button', { type: 'button', className: 'act', onClick: onLogout }, 'Sign out')
      }),

      h('div', { className: 'g2' },
        // Left Column
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 24 } },
          // Household identity
          h('form', { id: 'profileForm', className: 'c', onSubmit: handleProfileSubmit, noValidate: true },
            h('h2', null, 'Household identity'),
            h('label', { className: 'mu', htmlFor: 'profileName' }, 'Household name'),
            h('input', {
              id: 'profileName',
              type: 'text',
              className: 'in',
              style: { width: '100%', margin: '6px 0 14px' },
              value: name,
              onChange: (e) => setName(e.target.value)
            }),
            h('label', { className: 'mu', htmlFor: 'profileEmail' }, 'Email'),
            h('input', {
              id: 'profileEmail',
              type: 'email',
              className: 'in',
              style: { width: '100%', margin: '6px 0 14px' },
              value: email,
              onChange: (e) => setEmail(e.target.value)
            }),
            profileMsg.text
              ? h('div', { id: 'profileMessage', style: { marginBottom: 14 } }, h(StatusPill, { tone: profileMsg.tone, label: profileMsg.text }))
              : h('div', { id: 'profileMessage', style: { display: 'none' } }),
            h('button', { type: 'submit', className: 'pr', disabled: savingProfile },
              savingProfile ? 'Saving…' : 'Save changes'
            )
          ),

          // Alerts and freshness
          h('div', { className: 'c' },
            h('h2', null, 'Alerts and freshness'),
            h('div', { className: 'rw', style: { borderTop: 0 } },
              h('div', null, 'Show expiry badges'),
              h('div', { style: { textAlign: 'right' } },
                h('button', {
                  type: 'button',
                  id: 'prefNotifToggleBtn',
                  style: { border: 0, background: 'transparent', padding: '6px 0', minHeight: 40, display: 'inline-flex', alignItems: 'center' },
                  onClick: () => onUpdatePrefs({ notificationsEnabled: !notifsEnabled }),
                  'aria-pressed': notifsEnabled
                }, h(StatusPill, { tone: notifsEnabled ? 'g' : 'm', label: notifsEnabled ? 'On' : 'Off' }))
              )
            ),
            h('div', { className: 'mu', style: { margin: '12px 0 8px' } }, 'Reminder window'),
            h('div', { className: 'fl' },
              [3, 7, 14, 30].map((days) =>
                h('button', {
                  key: days,
                  type: 'button',
                  className: `pl ${reminderDays === days ? 'pl-active' : ''}`,
                  onClick: () => onUpdatePrefs({ reminderDays: days })
                }, `${days} days`)
              )
            )
          )
        ),

        // Right Column
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 24 } },
          // Backup and restore
          h('div', { className: 'c' },
            h('h2', null, 'Backup and restore'),
            h('div', { className: 'mu', style: { marginBottom: 14 } },
              'JSON backup holds inventory, shopping list and preferences.'
            ),
            h('div', { className: 'fl' },
              h('button', { type: 'button', id: 'exportBackupBtn', className: 'act', onClick: onExportBackup }, 'Export backup'),
              h('button', {
                type: 'button',
                id: 'importBackupBtn',
                className: 'act',
                onClick: () => backupFileRef.current && backupFileRef.current.click()
              }, 'Restore from file'),
              h('input', {
                ref: backupFileRef,
                id: 'importBackupFile',
                type: 'file',
                accept: '.json,application/json',
                hidden: true,
                onChange: handleBackupFile
              })
            ),
            backupMsg.text
              ? h('div', { style: { marginTop: 14 } }, h(StatusPill, { tone: backupMsg.tone, label: backupMsg.text }))
              : null
          ),

          // Danger zone
          h('div', { className: 'c', style: { borderColor: '#D8452B' } },
            h('h2', { style: { color: '#A8321C' } }, 'Danger zone'),
            h('div', { style: { marginBottom: 14, fontSize: 14 } },
              'Clears inventory and shopping list from this browser. This cannot be undone.'
            ),
            h('button', {
              type: 'button',
              id: 'clearInventoryBtn',
              className: 'act act-danger',
              onClick: onClearHouseholdData
            }, 'Clear all household data')
          )
        )
      )
    );
  }

  window.SafeShelfSecondaryViews = {
    ExpiryView,
    ShoppingView,
    CatalogView,
    WarrantyView,
    AnalyticsView,
    NotificationsView,
    SettingsView
  };
})();
