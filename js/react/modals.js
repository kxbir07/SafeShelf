/* ============================================================================
 * SafeShelf React UI — Modals, Drawers & Toast Notifications
 * ============================================================================ */
(function () {
  const {
    h, Fragment, ProductVisual, JarSvg, StatusPill,
    FORM_CATEGORIES, formatFullDate, formatShelfLifeLabel,
    getExpiryVisualMeta, validateProductData, getSuggestedDaysForCategory
  } = window.SafeShelfUI;

  /* ------------------------------------------------------------------------
   * 1. Add / Edit Product Modal (AddProduct.dc.html)
   * ------------------------------------------------------------------------ */
  function ProductFormModal({
    open, mode, initialProduct, prefillCatalog, prefillCategory,
    onClose, onSave
  }) {
    const [name, setName] = React.useState('');
    const [category, setCategory] = React.useState('');
    const [quantity, setQuantity] = React.useState('');
    const [expiryDate, setExpiryDate] = React.useState('');
    const [warrantyDate, setWarrantyDate] = React.useState('');
    const [description, setDescription] = React.useState('');
    const [imageUrl, setImageUrl] = React.useState('');
    const [imageFileName, setImageFileName] = React.useState('');
    const [catalogProductId, setCatalogProductId] = React.useState('');
    const [errors, setErrors] = React.useState({});
    const [expirySuggested, setExpirySuggested] = React.useState(false);
    const [uploadingImage, setUploadingImage] = React.useState(false);
    const [saving, setSaving] = React.useState(false);

    // Built-in catalog autofill picker
    const [pickerOpen, setPickerOpen] = React.useState(false);
    const [pickerQuery, setPickerQuery] = React.useState('');
    const [pickerCategory, setPickerCategory] = React.useState('All');
    const [pickerResults, setPickerResults] = React.useState([]);
    const [pickerLoading, setPickerLoading] = React.useState(false);

    const fileInputRef = React.useRef(null);

    React.useEffect(() => {
      if (!open) return;
      setErrors({});
      setUploadingImage(false);
      setSaving(false);

      if (mode === 'edit' && initialProduct) {
        setName(initialProduct.name || '');
        setCategory(initialProduct.category || '');
        setQuantity(initialProduct.quantity || '');
        setExpiryDate(initialProduct.expiryDate || '');
        setWarrantyDate(initialProduct.warrantyDate || '');
        setDescription(initialProduct.description || '');
        setImageUrl(initialProduct.imageUrl || initialProduct.image || '');
        setImageFileName((initialProduct.imageUrl || '').split('/').pop() || '');
        setCatalogProductId(initialProduct.catalogProductId || '');
        setExpirySuggested(false);
      } else if (prefillCatalog) {
        const cat = prefillCatalog.categoryName || 'Other';
        const days = Number(prefillCatalog.suggestedShelfLifeDays) || getSuggestedDaysForCategory(cat);
        const future = new Date();
        future.setDate(future.getDate() + days);
        const iso = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}`;
        const brandPrefix = prefillCatalog.brand && prefillCatalog.brand !== 'Generic' && prefillCatalog.brand !== 'SafeShelf Dataset'
          ? `Brand: ${prefillCatalog.brand}. ` : '';

        setName(prefillCatalog.name || '');
        setCategory(cat);
        setQuantity(prefillCatalog.defaultQuantity || '1 unit');
        setExpiryDate(iso);
        setWarrantyDate('');
        setDescription(`${brandPrefix}${prefillCatalog.description || ''}`.trim());
        setImageUrl(prefillCatalog.image || '');
        setImageFileName((prefillCatalog.image || '').split('/').pop() || '');
        setCatalogProductId(prefillCatalog.id || '');
        setExpirySuggested(true);
      } else {
        setName('');
        setCategory(prefillCategory || '');
        setQuantity('');
        setExpiryDate('');
        setWarrantyDate('');
        setDescription('');
        setImageUrl('');
        setImageFileName('');
        setCatalogProductId('');
        setExpirySuggested(false);
      }
      setPickerOpen(false);
      setPickerQuery('');
      setPickerCategory('All');
    }, [open, mode, initialProduct, prefillCatalog, prefillCategory]);

    async function runCatalogSearch(q, cat) {
      if (typeof SessionModule !== 'undefined') SessionModule.trackSearch();
      setPickerLoading(true);
      let apiResults = [];
      try {
        let url = `/api/products?q=${encodeURIComponent((q || '').trim())}`;
        if (cat && cat !== 'All') url += `&category=${encodeURIComponent(cat)}`;
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 3500);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(tid);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.products)) {
            apiResults = data.products.map((p) => ({
              id: p.id,
              name: p.name,
              brand: p.brand || 'Generic',
              categoryName: p.category || 'Other',
              defaultQuantity: p.priceUnit || '1 unit',
              suggestedShelfLifeDays: getSuggestedDaysForCategory(p.category),
              description: p.description || '',
              image: p.image || '',
              source: p.source === 'api' ? 'API' : 'Catalog'
            }));
          }
        }
      } catch (_) {}

      const localResults = CatalogStore.searchProducts(q, cat);
      const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const seen = new Set(localResults.map((p) => norm(p.name)));
      const merged = [...localResults, ...apiResults.filter((p) => !seen.has(norm(p.name)))];
      setPickerResults(merged.slice(0, 8));
      setPickerLoading(false);
    }

    function applyPickerItem(item) {
      const cat = item.categoryName || 'Other';
      const days = Number(item.suggestedShelfLifeDays) || getSuggestedDaysForCategory(cat);
      const future = new Date();
      future.setDate(future.getDate() + days);
      const iso = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}`;
      setName(item.name || '');
      setCategory(cat);
      setQuantity(item.defaultQuantity || '1 unit');
      setExpiryDate(iso);
      setDescription(item.description || '');
      setImageUrl(item.image || '');
      setImageFileName((item.image || '').split('/').pop() || '');
      setCatalogProductId(item.id || '');
      setExpirySuggested(true);
      setErrors({});
      setPickerOpen(false);
    }

    function handleCategoryChange(val) {
      setCategory(val);
      if (mode === 'add' && !expiryDate && val) {
        const days = getSuggestedDaysForCategory(val);
        const future = new Date();
        future.setDate(future.getDate() + days);
        const iso = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}`;
        setExpiryDate(iso);
        setExpirySuggested(true);
      }
    }

    async function handleFileSelect(e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const allowed = ['image/jpeg', 'image/png', 'image/webp'];
      if (!allowed.includes(file.type)) {
        showNotification('Only JPEG, PNG or WebP images are allowed.', 'error');
        e.target.value = '';
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        showNotification('Photo must be 5MB or smaller.', 'error');
        e.target.value = '';
        return;
      }
      const token = localStorage.getItem('safeshelf_auth_token');
      if (!token) {
        showNotification('Sign in before uploading product photos.', 'warning');
        return;
      }
      setUploadingImage(true);
      const formData = new FormData();
      formData.append('image', file);
      try {
        const res = await fetch('/api/uploads/image', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload failed.');
        setImageUrl(data.url);
        setImageFileName(file.name);
        showNotification('Photo uploaded successfully.', 'success');
      } catch (err) {
        showNotification(err.message || 'Image upload failed.', 'error');
        e.target.value = '';
      } finally {
        setUploadingImage(false);
      }
    }

    async function handleSubmit(e) {
      e.preventDefault();
      const payload = {
        name: name.trim(),
        category,
        quantity: quantity.trim(),
        expiryDate,
        warrantyDate,
        description,
        imageUrl: imageUrl.trim(),
        catalogProductId
      };
      const check = validateProductData(payload);
      if (!check.valid) {
        setErrors(check.errors);
        return;
      }
      setSaving(true);
      const ok = await onSave(payload, mode === 'edit' ? (initialProduct.id || initialProduct._id) : null);
      setSaving(false);
      if (ok) onClose();
    }

    if (!open) return null;

    const categoryOptions = Array.from(new Set([...FORM_CATEGORIES, ...(category ? [category] : [])]));

    return h('div', {
      id: 'inventoryDrawerBackdrop',
      className: 'ss-backdrop show',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'formTitle',
      onClick: (e) => { if (e.target.id === 'inventoryDrawerBackdrop') onClose(); }
    },
      h('div', { id: 'inventoryDrawerPanel', className: 'ss-modal-card' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 } },
          h('div', null,
            h('div', { className: 'eb' }, 'Inventory'),
            h('h1', { id: 'formTitle', className: 't1', style: { fontSize: 40, marginBottom: 18 } },
              mode === 'edit' ? 'Edit ' : 'Add ',
              h('i', { style: { color: '#D8452B' } }, 'product')
            )
          ),
          h('button', {
            type: 'button',
            id: 'closeDrawerBtn',
            className: 'act act-sm',
            'aria-label': 'Close modal',
            onClick: onClose
          }, '✕')
        ),

        h('form', { id: 'productForm', onSubmit: handleSubmit, noValidate: true, style: { display: 'flex', flexDirection: 'column', gap: 16 } },
          // Row 1: Name + Category
          h('div', { className: 'fl', style: { alignItems: 'flex-start' } },
            h('div', { style: { flex: '1 1 220px' } },
              h('label', { className: 'mu', htmlFor: 'productName' }, 'Product name'),
              h('input', {
                id: 'productName',
                type: 'text',
                className: `in ${errors.name ? 'in-error' : ''}`,
                style: { width: '100%', marginTop: 6 },
                placeholder: 'Toor dal',
                value: name,
                onChange: (e) => { setName(e.target.value); setErrors((prev) => ({ ...prev, name: '' })); }
              }),
              errors.name ? h('div', { style: { marginTop: 6 } }, h(StatusPill, { tone: 'r', label: errors.name })) : null
            ),
            h('div', { style: { flex: '1 1 220px' } },
              h('label', { className: 'mu', htmlFor: 'productCategory' }, 'Category'),
              h('select', {
                id: 'productCategory',
                className: `in ${errors.category ? 'in-error' : ''}`,
                style: { width: '100%', marginTop: 6 },
                value: category,
                onChange: (e) => { handleCategoryChange(e.target.value); setErrors((prev) => ({ ...prev, category: '' })); }
              },
                h('option', { value: '' }, 'Choose category...'),
                categoryOptions.map((c) => h('option', { key: c, value: c }, c))
              ),
              errors.category ? h('div', { style: { marginTop: 6 } }, h(StatusPill, { tone: 'r', label: errors.category })) : null
            )
          ),

          // Row 2: Quantity + Expiry date + Warranty end
          h('div', { className: 'fl', style: { alignItems: 'flex-start' } },
            h('div', { style: { flex: '1 1 150px' } },
              h('label', { className: 'mu', htmlFor: 'productQuantity' }, 'Quantity'),
              h('input', {
                id: 'productQuantity',
                type: 'text',
                className: `in ${errors.quantity ? 'in-error' : ''}`,
                style: { width: '100%', marginTop: 6 },
                placeholder: 'e.g. 2 kg or 1 bottle',
                value: quantity,
                onChange: (e) => { setQuantity(e.target.value); setErrors((prev) => ({ ...prev, quantity: '' })); }
              }),
              errors.quantity ? h('div', { style: { marginTop: 6 } }, h(StatusPill, { tone: 'r', label: errors.quantity })) : null
            ),
            h('div', { style: { flex: '1 1 160px' } },
              h('label', { className: 'mu', htmlFor: 'productExpiry' }, 'Expiry date'),
              h('input', {
                id: 'productExpiry',
                type: 'date',
                className: `in ${errors.expiryDate ? 'in-error' : ''}`,
                style: { width: '100%', marginTop: 6 },
                value: expiryDate,
                onChange: (e) => { setExpiryDate(e.target.value); setExpirySuggested(false); setErrors((prev) => ({ ...prev, expiryDate: '' })); }
              }),
              errors.expiryDate ? h('div', { style: { marginTop: 6 } }, h(StatusPill, { tone: 'r', label: errors.expiryDate })) : null,
              expirySuggested ? h('div', { id: 'expirySuggestionMsg', className: 'mu', style: { marginTop: 4, color: '#8A5A00', fontSize: 11 } }, 'Suggested shelf life. Verify label.') : null
            ),
            h('div', { style: { flex: '1 1 160px' } },
              h('label', { className: 'mu', htmlFor: 'productWarranty' }, 'Warranty end (optional)'),
              h('input', {
                id: 'productWarranty',
                type: 'date',
                className: `in ${errors.warrantyDate ? 'in-error' : ''}`,
                style: { width: '100%', marginTop: 6 },
                value: warrantyDate,
                onChange: (e) => { setWarrantyDate(e.target.value); setErrors((prev) => ({ ...prev, warrantyDate: '' })); }
              }),
              errors.warrantyDate ? h('div', { style: { marginTop: 6 } }, h(StatusPill, { tone: 'r', label: errors.warrantyDate })) : null
            )
          ),

          // Row 3: Notes + Image Upload Dropzone
          h('div', { className: 'fl', style: { alignItems: 'flex-start' } },
            h('div', { style: { flex: '1 1 260px' } },
              h('label', { className: 'mu', htmlFor: 'productDesc' }, 'Notes'),
              h('textarea', {
                id: 'productDesc',
                className: 'in',
                style: { width: '100%', marginTop: 6 },
                placeholder: 'Storage notes, brand, or container details…',
                value: description,
                onChange: (e) => setDescription(e.target.value)
              })
            ),
            h('div', { style: { flex: '0 0 180px', width: '100%' } },
              h('span', { className: 'mu' }, 'Product photo'),
              h('input', {
                ref: fileInputRef,
                id: 'productImage',
                type: 'file',
                accept: 'image/jpeg,image/png,image/webp',
                hidden: true,
                onChange: handleFileSelect
              }),
              h('input', { id: 'productImageUrl', type: 'hidden', value: imageUrl }),
              h('div', {
                className: 'ss-upload-zone',
                style: { marginTop: 6 },
                role: 'button',
                tabIndex: 0,
                onClick: () => fileInputRef.current && fileInputRef.current.click(),
                onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current && fileInputRef.current.click(); }
              },
                uploadingImage
                  ? 'Uploading…'
                  : (imageUrl
                    ? h('div', { id: 'productImagePreview', style: { display: 'flex', alignItems: 'center', gap: 8, width: '100%' } },
                      h('img', {
                        id: 'productImagePreviewImg',
                        src: safeImageURL(imageUrl) || imageUrl,
                        alt: 'Preview',
                        style: { width: 44, height: 44, objectFit: 'cover', borderRadius: 10, border: '1px solid #CFC4A8' }
                      }),
                      h('div', { style: { flex: 1, minWidth: 0, textAlign: 'left' } },
                        h('div', { id: 'productImageFileName', style: { fontSize: 11, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, imageFileName || 'Photo ready'),
                        h('button', {
                          type: 'button',
                          id: 'removeProductImageBtn',
                          style: { border: 0, background: 'transparent', padding: 0, color: '#A8321C', fontSize: 11, fontWeight: 600 },
                          onClick: (ev) => { ev.stopPropagation(); setImageUrl(''); setImageFileName(''); }
                        }, 'Remove')
                      )
                    )
                    : 'Add image')
              )
            )
          ),

          // Collapsible Autofill from Built-in Catalog
          h('div', { className: 'ss-picker-box' },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 } },
              h('b', { style: { fontSize: 13 } }, 'Autofill from SafeShelf catalog'),
              h('button', {
                type: 'button',
                className: 'act act-sm',
                onClick: () => {
                  const next = !pickerOpen;
                  setPickerOpen(next);
                  if (next && pickerResults.length === 0) runCatalogSearch('', 'All');
                }
              }, pickerOpen ? 'Hide picker' : 'Browse catalog')
            ),
            pickerOpen
              ? h(Fragment, null,
                h('div', { className: 'fl' },
                  h('input', {
                    id: 'apiSearchInput',
                    type: 'text',
                    className: 'in',
                    style: { height: 40, fontSize: 14 },
                    placeholder: 'Search catalog, e.g. milk, rice, apple',
                    value: pickerQuery,
                    onChange: (e) => setPickerQuery(e.target.value),
                    onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); runCatalogSearch(pickerQuery, pickerCategory); } }
                  }),
                  h('button', {
                    type: 'button',
                    id: 'apiSearchBtn',
                    className: 'act act-sm',
                    onClick: () => runCatalogSearch(pickerQuery, pickerCategory)
                  }, 'Search')
                ),
                h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
                  ['All', 'Fruits', 'Vegetables', 'Dairy', 'Food Grains', 'Cleaning'].map((cat) =>
                    h('button', {
                      key: cat,
                      type: 'button',
                      className: `pl ${pickerCategory === cat ? 'pl-active' : ''}`,
                      style: { minHeight: 30, padding: '4px 12px', fontSize: 12 },
                      onClick: () => { setPickerCategory(cat); runCatalogSearch(pickerQuery, cat); }
                    }, cat)
                  )
                ),
                pickerLoading
                  ? h('div', { className: 'sk', style: { width: '100%' } })
                  : h('ul', { id: 'apiResultsList', className: 'ss-picker-list' },
                    pickerResults.length === 0
                      ? h('li', { className: 'mu', style: { padding: '8px 4px' } }, 'No matching catalog items.')
                      : pickerResults.map((item) =>
                        h('li', {
                          key: item.id,
                          className: 'picker-result-card',
                          onClick: () => applyPickerItem(item)
                        },
                          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 } },
                            h(ProductVisual, { item, size: 32 }),
                            h('div', { style: { minWidth: 0 } },
                              h('div', { style: { fontWeight: 600, fontSize: 13 } }, item.name),
                              h('div', { className: 'mu', style: { fontSize: 11.5 } }, `${item.categoryName} · ${item.source || 'Catalog'}`)
                            )
                          ),
                          h('span', { className: 'act act-sm' }, 'Fill form')
                        )
                      )
                  )
              )
              : null
          ),

          h('div', { className: 'fl', style: { justifyContent: 'flex-end', marginTop: 8 } },
            h('button', { type: 'button', id: 'cancelEditBtn', className: 'act', onClick: onClose }, 'Cancel'),
            h('button', { type: 'submit', id: 'submitBtn', className: 'pr', disabled: saving },
              h('span', { id: 'submitBtnText' }, saving ? 'Saving…' : (mode === 'edit' ? 'Save changes' : 'Save product'))
            )
          )
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 2. Product Detail Slide-Over Drawer (ProductDetail.dc.html)
   * ------------------------------------------------------------------------ */
  function ProductDetailDrawer({
    product, onClose, onEdit, onDelete, onAddToShopping, onUpdateQuantity
  }) {
    const [qtyEditing, setQtyEditing] = React.useState(false);
    const [qtyVal, setQtyVal] = React.useState('');
    const [savingQty, setSavingQty] = React.useState(false);

    React.useEffect(() => {
      if (product) {
        setQtyVal(product.quantity || '');
        setQtyEditing(false);
      }
    }, [product]);

    if (!product) return null;

    const meta = getExpiryVisualMeta(product);
    const days = meta.days;
    let barPct = 100;
    let barCaption = 'Past its recorded expiry date';
    if (days === Infinity) {
      barPct = 100;
      barCaption = 'No expiry date recorded';
    } else if (days >= 0) {
      barPct = Math.max(8, Math.min(100, Math.round((days / 30) * 100)));
      barCaption = days === 0 ? 'Expires today' : `${days} day${days === 1 ? '' : 's'} remaining`;
    }

    async function handleSaveQty(e) {
      e.preventDefault();
      const trimmed = qtyVal.trim();
      if (!trimmed || trimmed.startsWith('-') || !/[a-zA-Z0-9]/.test(trimmed)) {
        showNotification('Enter a valid non-negative quantity.', 'error');
        return;
      }
      setSavingQty(true);
      await onUpdateQuantity(product, trimmed);
      setSavingQty(false);
      setQtyEditing(false);
    }

    return h('div', {
      id: 'detailsModal',
      className: 'ss-drawer-backdrop show',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Product details',
      onClick: (e) => { if (e.target.id === 'detailsModal') onClose(); }
    },
      h('div', { id: 'detailsModalBody', className: 'ss-drawer-panel' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('div', { className: 'eb' }, 'Product details'),
          h('button', { type: 'button', id: 'closeModal', className: 'act act-sm', onClick: onClose }, 'Close')
        ),

        h('div', { className: 'fl', style: { margin: '18px 0 6px', alignItems: 'center' } },
          h(ProductVisual, { item: product, size: 72, className: 'ss-thumb-xl' }),
          h('div', { style: { minWidth: 0, flex: 1 } },
            h('h1', { className: 't1', style: { fontSize: 38, margin: 0, wordBreak: 'break-word' } }, product.name),
            h('div', { className: 'mu', style: { marginTop: 4 } }, product.category)
          )
        ),

        h('div', { style: { margin: '14px 0' } },
          h(StatusPill, { tone: meta.tone, label: meta.relativeLabel })
        ),

        h('div', { className: 'rw' },
          h('div', null, 'Quantity'),
          h('div', { style: { fontWeight: 600, textAlign: 'right' } }, product.quantity)
        ),
        h('div', { className: 'rw' },
          h('div', null, 'Expiry date'),
          h('div', { style: { fontWeight: 600, textAlign: 'right' } }, formatFullDate(product.expiryDate))
        ),
        product.warrantyDate
          ? h('div', { className: 'rw' },
            h('div', null, 'Warranty end'),
            h('div', { style: { fontWeight: 600, textAlign: 'right' } }, formatFullDate(product.warrantyDate))
          )
          : null,
        h('div', { className: 'rw' },
          h('div', null, 'Source'),
          h('div', { style: { textAlign: 'right' } }, product.catalogProductId ? 'From catalog' : 'Added by household')
        ),
        h('div', { className: 'rw' },
          h('div', null, 'Notes'),
          h('div', { style: { textAlign: 'right', color: '#4F5F55' } }, product.description || 'No notes recorded')
        ),

        qtyEditing
          ? h('form', { onSubmit: handleSaveQty, className: 'fl', style: { marginTop: 16, padding: 12, background: '#FFFFFF', borderRadius: 16, border: '1px solid #E4DAC4' } },
            h('input', {
              type: 'text',
              className: 'in',
              style: { height: 40, flex: 1 },
              value: qtyVal,
              onChange: (e) => setQtyVal(e.target.value),
              'aria-label': 'New quantity'
            }),
            h('button', { type: 'submit', className: 'pr', style: { minHeight: 40, padding: '8px 16px' }, disabled: savingQty }, savingQty ? 'Saving…' : 'Save'),
            h('button', { type: 'button', className: 'act act-sm', onClick: () => setQtyEditing(false) }, 'Cancel')
          )
          : null,

        h('div', { style: { margin: '18px 0 6px' }, className: 'mu' }, barCaption),
        h('div', { className: 'bar' },
          h('b', {
            style: {
              width: `${barPct}%`,
              background: meta.tone === 'r' ? '#A8321C' : (meta.tone === 'a' ? '#E09A00' : '#14261D')
            }
          })
        ),

        h('div', { className: 'fl', style: { marginTop: 28, flexWrap: 'wrap' } },
          h('button', { type: 'button', className: 'pr', onClick: () => { onClose(); onEdit(product); } }, 'Edit'),
          h('button', { type: 'button', className: 'act', onClick: () => setQtyEditing((v) => !v) }, 'Update quantity'),
          h('button', { type: 'button', className: 'act', onClick: () => onAddToShopping(product) }, 'Add to shopping list'),
          h('button', {
            type: 'button',
            className: 'act act-danger',
            onClick: () => { onClose(); onDelete(product); }
          }, 'Delete')
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 3. Catalog Product Preview Modal
   * ------------------------------------------------------------------------ */
  function CatalogPreviewModal({ product, onClose, onAddToInventory, onAddToShopping }) {
    if (!product) return null;
    const shelfLabel = formatShelfLifeLabel(product.suggestedShelfLifeDays);

    return h('div', {
      className: 'ss-backdrop show',
      role: 'dialog',
      'aria-modal': 'true',
      onClick: (e) => { if (e.target === e.currentTarget) onClose(); }
    },
      h('div', { className: 'ss-modal-card', style: { maxWidth: 520 } },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 } },
          h('span', { className: 'eb' }, product.source === 'API' || product.source === 'api' ? 'Public API' : 'SafeShelf catalog'),
          h('button', { type: 'button', className: 'act act-sm', onClick: onClose }, 'Close')
        ),

        h('div', { className: 'fl', style: { marginBottom: 16 } },
          h(ProductVisual, { item: product, size: 72, className: 'ss-thumb-xl' }),
          h('div', null,
            h('h2', { style: { margin: '0 0 4px', fontSize: 28 } }, product.name),
            h('span', { className: 't g' }, product.categoryName || 'Other')
          )
        ),

        h('div', { className: 'rw' }, h('div', null, 'Default quantity'), h('b', null, product.defaultQuantity || '1 unit')),
        h('div', { className: 'rw' }, h('div', null, 'Estimated shelf life'), h('b', null, `~${shelfLabel}`)),
        product.price
          ? h('div', { className: 'rw' }, h('div', null, 'Reference price'), h('b', null, `${product.currency || 'INR'} ${product.price}`))
          : null,
        h('div', { className: 'rw' },
          h('div', null, 'Description'),
          h('div', { className: 'mu', style: { textAlign: 'right' } }, product.description || 'Household catalog item.')
        ),

        h('div', { className: 'fl', style: { justifyContent: 'flex-end', marginTop: 22 } },
          h('button', {
            type: 'button',
            className: 'act',
            onClick: () => {
              onAddToShopping({
                name: product.name,
                category: product.categoryName || 'Other',
                quantity: product.defaultQuantity || '1 unit',
                imageUrl: product.image || '',
                image: product.image || '',
                catalogProductId: product.id || '',
                source: 'manual',
                reason: 'manual'
              });
            }
          }, '+ Shopping list'),
          h('button', {
            type: 'button',
            className: 'pr',
            onClick: () => { onClose(); onAddToInventory(product); }
          }, 'Add to inventory')
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 4. Reusable Confirm Dialog (Confirm.dc.html)
   * ------------------------------------------------------------------------ */
  function ConfirmDialog({ config, onClose }) {
    if (!config) return null;
    const isDanger = /delete|clear|remove|sign out/i.test(config.confirmText || config.title || '');

    return h('div', {
      id: 'confirmModal',
      className: 'ss-backdrop show',
      role: 'alertdialog',
      'aria-modal': 'true',
      'aria-labelledby': 'confirmModalTitle',
      onClick: (e) => { if (e.target.id === 'confirmModal') onClose(); }
    },
      h('div', { className: 'ss-confirm-card' },
        h(JarSvg, { size: 56, fill: '#EFE5C8' }),
        h('h2', { id: 'confirmModalTitle', style: { margin: '12px 0 6px', fontSize: 26 } }, config.title || 'Please confirm'),
        h('div', { id: 'confirmModalMessage', className: 'mu', style: { fontSize: 15, marginBottom: 22, whiteSpace: 'pre-line', lineHeight: 1.45 } }, config.message),
        h('div', { className: 'fl', style: { justifyContent: 'flex-end' } },
          h('button', { type: 'button', id: 'confirmModalCancelBtn', className: 'act', onClick: onClose },
            isDanger ? 'Keep it' : 'Cancel'
          ),
          h('button', {
            type: 'button',
            id: 'confirmModalConfirmBtn',
            className: `pr ${isDanger ? 'pr-danger' : ''}`,
            onClick: () => {
              const fn = config.onConfirm;
              onClose();
              if (typeof fn === 'function') fn();
            }
          }, config.confirmText || 'Confirm')
        )
      )
    );
  }

  /* ------------------------------------------------------------------------
   * 5. Toast Stack (States.dc.html)
   * ------------------------------------------------------------------------ */
  function ToastContainer({ toasts }) {
    if (!toasts || toasts.length === 0) return null;
    const toneMap = { success: 'g', error: 'r', warning: 'a', info: 'm' };

    return h('div', { id: 'notificationContainer', className: 'ss-toast-stack', 'aria-live': 'polite' },
      toasts.map((toast) =>
        h('div', { key: toast.id, className: 'ss-toast' },
          h('span', { className: `t ${toneMap[toast.type] || 'm'}` }, toast.message)
        )
      )
    );
  }

  window.SafeShelfModals = {
    ProductFormModal,
    ProductDetailDrawer,
    CatalogPreviewModal,
    ConfirmDialog,
    ToastContainer
  };
})();
