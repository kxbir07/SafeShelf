/* ============================================================================
 * SafeShelf React UI — Modals, Drawers & Toast Notifications (JSX)
 * Migrated from js/react/modals.js in Phase 2B.
 * Preserves window.SafeShelfModals bridge for js/react/app.js while using the
 * existing global React 18 runtime and classic global business modules.
 * ============================================================================ */

/* global React, SessionModule, CatalogStore, showNotification, safeImageURL */

import {
  ProductVisual,
  JarSvg,
  StatusPill,
  FORM_CATEGORIES,
  formatFullDate,
  formatShelfLifeLabel,
  getExpiryVisualMeta,
  validateProductData,
  getSuggestedDaysForCategory
} from '../ui/UiHelpers.jsx';
import { fetchProductCatalog, getApiErrorMessage, uploadProductImage } from '../../services/api.js';

/* ------------------------------------------------------------------------
 * 1. Add / Edit Product Modal (AddProduct.dc.html)
 * ------------------------------------------------------------------------ */
export function ProductFormModal({
  open,
  mode,
  initialProduct,
  prefillCatalog,
  prefillCategory,
  onClose,
  onSave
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
  const [draggingImage, setDraggingImage] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  // Built-in catalog autofill picker
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [pickerQuery, setPickerQuery] = React.useState('');
  const [pickerCategory, setPickerCategory] = React.useState('All');
  const [pickerResults, setPickerResults] = React.useState([]);
  const [pickerLoading, setPickerLoading] = React.useState(false);

  const fileInputRef = React.useRef(null);
  const searchSeqRef = React.useRef(0);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setUploadingImage(false);
    setDraggingImage(false);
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

  // Searches both the backend /api/products catalog and local CatalogStore, deduplicating by name
  const runCatalogSearch = React.useCallback(async (q, cat) => {
    const seq = ++searchSeqRef.current;
    if (typeof SessionModule !== 'undefined') SessionModule.trackSearch();
    setPickerLoading(true);
    let apiResults = [];
    try {
      const params = { q: (q || '').trim() };
      if (cat && cat !== 'All') params.category = cat;
      const data = await fetchProductCatalog(params);
      if (data && Array.isArray(data.products)) {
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
    } catch (_) {}

    if (seq !== searchSeqRef.current) return;

    const localResults = CatalogStore.searchProducts(q, cat);
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const seen = new Set(localResults.map((p) => norm(p.name)));
    const merged = [...localResults, ...apiResults.filter((p) => !seen.has(norm(p.name)))];
    setPickerResults(merged.slice(0, 8));
    setPickerLoading(false);
  }, []);

  React.useEffect(() => {
    if (!open || !pickerOpen) return undefined;
    const trimmed = pickerQuery.trim();
    if (!trimmed) return undefined;
    const timer = setTimeout(() => {
      runCatalogSearch(trimmed, pickerCategory);
    }, 280);
    return () => clearTimeout(timer);
  }, [open, pickerOpen, pickerQuery, pickerCategory, runCatalogSearch]);

  // Autofills the form from a chosen catalog item and estimates an initial expiry date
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

  // Suggests a default expiry date on new items when the user picks a category first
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

  // Validates image MIME/size client-side and uploads multipart FormData to /api/uploads/image
  async function uploadSelectedFile(file, inputEl = null) {
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      showNotification('Only JPEG, PNG or WebP images are allowed.', 'error');
      if (inputEl) inputEl.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showNotification('Photo must be 5MB or smaller.', 'error');
      if (inputEl) inputEl.value = '';
      return;
    }
    const token = localStorage.getItem('safeshelf_auth_token');
    if (!token) {
      showNotification('Sign in before uploading product photos.', 'warning');
      return;
    }
    setUploadingImage(true);
    try {
      const data = await uploadProductImage(file);
      if (!data || !data.url) throw new Error('Upload failed.');
      setImageUrl(data.url);
      setImageFileName(file.name);
      showNotification('Photo uploaded successfully.', 'success');
    } catch (err) {
      showNotification(getApiErrorMessage(err, 'Image upload failed.'), 'error');
      if (inputEl) inputEl.value = '';
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleFileSelect(e) {
    const file = e.target.files && e.target.files[0];
    await uploadSelectedFile(file, e.target);
  }

  function handleDropImage(e) {
    e.preventDefault();
    setDraggingImage(false);
    if (uploadingImage) return;
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) uploadSelectedFile(file, fileInputRef.current);
  }

  // Validates fields with validateProductData() before delegating save to App.jsx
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

  return (
    <div
      id="inventoryDrawerBackdrop"
      className="ss-backdrop show"
      role="dialog"
      aria-modal="true"
      aria-labelledby="formTitle"
      onClick={(e) => { if (e.target.id === 'inventoryDrawerBackdrop' && !saving && !uploadingImage) onClose(); }}
    >
      <div id="inventoryDrawerPanel" className="ss-modal-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <div className="eb">Inventory</div>
            <h1 id="formTitle" className="t1" style={{ fontSize: 40, marginBottom: 18 }}>
              {mode === 'edit' ? 'Edit ' : 'Add '}
              <i style={{ color: '#D8452B' }}>product</i>
            </h1>
          </div>
          <button
            type="button"
            id="closeDrawerBtn"
            className="act act-sm"
            aria-label="Close modal"
            disabled={saving || uploadingImage}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <form id="productForm" onSubmit={handleSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Row 1: Name + Category */}
          <div className="fl" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: '1 1 220px' }}>
              <label className="mu" htmlFor="productName">Product name</label>
              <input
                id="productName"
                type="text"
                className={`in ${errors.name ? 'in-error' : ''}`}
                style={{ width: '100%', marginTop: 6 }}
                placeholder="Toor dal"
                value={name}
                onChange={(e) => { setName(e.target.value); setErrors((prev) => ({ ...prev, name: '' })); }}
              />
              {errors.name ? <div style={{ marginTop: 6 }}><StatusPill tone="r" label={errors.name} /></div> : null}
            </div>
            <div style={{ flex: '1 1 220px' }}>
              <label className="mu" htmlFor="productCategory">Category</label>
              <select
                id="productCategory"
                className={`in ${errors.category ? 'in-error' : ''}`}
                style={{ width: '100%', marginTop: 6 }}
                value={category}
                onChange={(e) => { handleCategoryChange(e.target.value); setErrors((prev) => ({ ...prev, category: '' })); }}
              >
                <option value="">Choose category...</option>
                {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              {errors.category ? <div style={{ marginTop: 6 }}><StatusPill tone="r" label={errors.category} /></div> : null}
            </div>
          </div>

          {/* Row 2: Quantity + Expiry date + Warranty end */}
          <div className="fl" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: '1 1 150px' }}>
              <label className="mu" htmlFor="productQuantity">Quantity</label>
              <input
                id="productQuantity"
                type="text"
                className={`in ${errors.quantity ? 'in-error' : ''}`}
                style={{ width: '100%', marginTop: 6 }}
                placeholder="e.g. 2 kg or 1 bottle"
                value={quantity}
                onChange={(e) => { setQuantity(e.target.value); setErrors((prev) => ({ ...prev, quantity: '' })); }}
              />
              {errors.quantity ? <div style={{ marginTop: 6 }}><StatusPill tone="r" label={errors.quantity} /></div> : null}
            </div>
            <div style={{ flex: '1 1 160px' }}>
              <label className="mu" htmlFor="productExpiry">Expiry date</label>
              <input
                id="productExpiry"
                type="date"
                className={`in ${errors.expiryDate ? 'in-error' : ''}`}
                style={{ width: '100%', marginTop: 6 }}
                value={expiryDate}
                onChange={(e) => { setExpiryDate(e.target.value); setExpirySuggested(false); setErrors((prev) => ({ ...prev, expiryDate: '' })); }}
              />
              {errors.expiryDate ? <div style={{ marginTop: 6 }}><StatusPill tone="r" label={errors.expiryDate} /></div> : null}
              {expirySuggested ? (
                <div id="expirySuggestionMsg" className="mu" style={{ marginTop: 4, color: '#8A5A00', fontSize: 11 }}>
                  Suggested shelf life. Verify label.
                </div>
              ) : null}
            </div>
            <div style={{ flex: '1 1 160px' }}>
              <label className="mu" htmlFor="productWarranty">Warranty end (optional)</label>
              <input
                id="productWarranty"
                type="date"
                className={`in ${errors.warrantyDate ? 'in-error' : ''}`}
                style={{ width: '100%', marginTop: 6 }}
                value={warrantyDate}
                onChange={(e) => { setWarrantyDate(e.target.value); setErrors((prev) => ({ ...prev, warrantyDate: '' })); }}
              />
              {errors.warrantyDate ? <div style={{ marginTop: 6 }}><StatusPill tone="r" label={errors.warrantyDate} /></div> : null}
            </div>
          </div>

          {/* Row 3: Notes + Image Upload Dropzone */}
          <div className="fl" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: '1 1 260px' }}>
              <label className="mu" htmlFor="productDesc">Notes</label>
              <textarea
                id="productDesc"
                className="in"
                style={{ width: '100%', marginTop: 6 }}
                placeholder="Storage notes, brand, or container details…"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div style={{ flex: '0 0 180px', width: '100%' }}>
              <span className="mu">Product photo</span>
              <input
                ref={fileInputRef}
                id="productImage"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                onChange={handleFileSelect}
              />
              <input id="productImageUrl" type="hidden" value={imageUrl} />
              <div
                className={`ss-upload-zone ${draggingImage ? 'dragging' : ''}`}
                style={{ marginTop: 6 }}
                role="button"
                tabIndex={0}
                aria-label="Upload or drop product image"
                onClick={() => !uploadingImage && fileInputRef.current && fileInputRef.current.click()}
                onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !uploadingImage) fileInputRef.current && fileInputRef.current.click(); }}
                onDragOver={(e) => { e.preventDefault(); if (!uploadingImage) setDraggingImage(true); }}
                onDragLeave={() => setDraggingImage(false)}
                onDrop={handleDropImage}
              >
                {uploadingImage
                  ? 'Uploading…'
                  : (imageUrl
                    ? (
                      <div id="productImagePreview" style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
                        <img
                          id="productImagePreviewImg"
                          src={safeImageURL(imageUrl) || imageUrl}
                          alt="Preview"
                          style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 10, border: '1px solid #CFC4A8' }}
                        />
                        <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                          <div
                            id="productImageFileName"
                            style={{ fontSize: 11, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          >
                            {imageFileName || 'Photo ready'}
                          </div>
                          <button
                            type="button"
                            id="removeProductImageBtn"
                            style={{ border: 0, background: 'transparent', padding: 0, color: '#A8321C', fontSize: 11, fontWeight: 600 }}
                            onClick={(ev) => { ev.stopPropagation(); setImageUrl(''); setImageFileName(''); }}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    )
                    : 'Add or drop image')}
              </div>
            </div>
          </div>

          {/* Collapsible Autofill from Built-in Catalog */}
          <div className="ss-picker-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <b style={{ fontSize: 13 }}>Autofill from SafeShelf catalog</b>
              <button
                type="button"
                className="act act-sm"
                onClick={() => {
                  const next = !pickerOpen;
                  setPickerOpen(next);
                  if (next && pickerResults.length === 0) runCatalogSearch('', 'All');
                }}
              >
                {pickerOpen ? 'Hide picker' : 'Browse catalog'}
              </button>
            </div>
            {pickerOpen ? (
              <>
                <div className="fl">
                  <input
                    id="apiSearchInput"
                    type="text"
                    className="in"
                    style={{ height: 40, fontSize: 14 }}
                    placeholder="Search catalog, e.g. milk, rice, apple"
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); runCatalogSearch(pickerQuery, pickerCategory); } }}
                  />
                  <button
                    type="button"
                    id="apiSearchBtn"
                    className="act act-sm"
                    onClick={() => runCatalogSearch(pickerQuery, pickerCategory)}
                  >
                    Search
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {['All', 'Fruits', 'Vegetables', 'Dairy', 'Food Grains', 'Cleaning'].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`pl ${pickerCategory === cat ? 'pl-active' : ''}`}
                      style={{ minHeight: 30, padding: '4px 12px', fontSize: 12 }}
                      onClick={() => { setPickerCategory(cat); runCatalogSearch(pickerQuery, cat); }}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                {pickerLoading
                  ? <div className="sk" style={{ width: '100%' }} />
                  : (
                    <ul id="apiResultsList" className="ss-picker-list">
                      {pickerResults.length === 0
                        ? <li className="mu" style={{ padding: '8px 4px' }}>No matching catalog items.</li>
                        : pickerResults.map((item) => (
                          <li
                            key={item.id}
                            className="picker-result-card"
                            onClick={() => applyPickerItem(item)}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                              <ProductVisual item={item} size={32} />
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 600, fontSize: 13 }}>{item.name}</div>
                                <div className="mu" style={{ fontSize: 11.5 }}>{`${item.categoryName} · ${item.source || 'Catalog'}`}</div>
                              </div>
                            </div>
                            <span className="act act-sm">Fill form</span>
                          </li>
                        ))}
                    </ul>
                  )}
              </>
            ) : null}
          </div>

          <div className="fl" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" id="cancelEditBtn" className="act" disabled={saving || uploadingImage} onClick={onClose}>Cancel</button>
            <button type="submit" id="submitBtn" className="pr" disabled={saving || uploadingImage}>
              <span id="submitBtnText">{saving ? 'Saving…' : (mode === 'edit' ? 'Save changes' : 'Save product')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------
 * 2. Product Detail Slide-Over Drawer (ProductDetail.dc.html)
 * ------------------------------------------------------------------------ */
export function ProductDetailDrawer({
  product,
  onClose,
  onEdit,
  onDelete,
  onAddToShopping,
  onUpdateQuantity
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

  // Inline quantity edit handler used inside the slide-over detail drawer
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

  return (
    <div
      id="detailsModal"
      className="ss-drawer-backdrop show"
      role="dialog"
      aria-modal="true"
      aria-label="Product details"
      onClick={(e) => { if (e.target.id === 'detailsModal') onClose(); }}
    >
      <div id="detailsModalBody" className="ss-drawer-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="eb">Product details</div>
          <button type="button" id="closeModal" className="act act-sm" onClick={onClose}>Close</button>
        </div>

        <div className="fl" style={{ margin: '18px 0 6px', alignItems: 'center' }}>
          <ProductVisual item={product} size={72} className="ss-thumb-xl" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <h1 className="t1" style={{ fontSize: 38, margin: 0, wordBreak: 'break-word' }}>{product.name}</h1>
            <div className="mu" style={{ marginTop: 4 }}>{product.category}</div>
          </div>
        </div>

        <div style={{ margin: '14px 0' }}>
          <StatusPill tone={meta.tone} label={meta.relativeLabel} />
        </div>

        <div className="rw">
          <div>Quantity</div>
          <div style={{ fontWeight: 600, textAlign: 'right' }}>{product.quantity}</div>
        </div>
        <div className="rw">
          <div>Expiry date</div>
          <div style={{ fontWeight: 600, textAlign: 'right' }}>{formatFullDate(product.expiryDate)}</div>
        </div>
        {product.warrantyDate ? (
          <div className="rw">
            <div>Warranty end</div>
            <div style={{ fontWeight: 600, textAlign: 'right' }}>{formatFullDate(product.warrantyDate)}</div>
          </div>
        ) : null}
        <div className="rw">
          <div>Source</div>
          <div style={{ textAlign: 'right' }}>{product.catalogProductId ? 'From catalog' : 'Added by household'}</div>
        </div>
        <div className="rw">
          <div>Notes</div>
          <div style={{ textAlign: 'right', color: '#4F5F55' }}>{product.description || 'No notes recorded'}</div>
        </div>

        {qtyEditing ? (
          <form onSubmit={handleSaveQty} className="fl" style={{ marginTop: 16, padding: 12, background: '#FFFFFF', borderRadius: 16, border: '1px solid #E4DAC4' }}>
            <input
              type="text"
              className="in"
              style={{ height: 40, flex: 1 }}
              value={qtyVal}
              onChange={(e) => setQtyVal(e.target.value)}
              aria-label="New quantity"
            />
            <button type="submit" className="pr" style={{ minHeight: 40, padding: '8px 16px' }} disabled={savingQty}>
              {savingQty ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="act act-sm" onClick={() => setQtyEditing(false)}>Cancel</button>
          </form>
        ) : null}

        <div style={{ margin: '18px 0 6px' }} className="mu">{barCaption}</div>
        <div className="bar">
          <b
            style={{
              width: `${barPct}%`,
              background: meta.tone === 'r' ? '#A8321C' : (meta.tone === 'a' ? '#E09A00' : '#14261D')
            }}
          />
        </div>

        <div className="fl" style={{ marginTop: 28, flexWrap: 'wrap' }}>
          <button type="button" className="pr" onClick={() => { onClose(); onEdit(product); }}>Edit</button>
          <button type="button" className="act" onClick={() => setQtyEditing((v) => !v)}>Update quantity</button>
          <button type="button" className="act" onClick={() => onAddToShopping(product)}>Add to shopping list</button>
          <button
            type="button"
            className="act act-danger"
            onClick={() => { onClose(); onDelete(product); }}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------
 * 3. Catalog Product Preview Modal
 * ------------------------------------------------------------------------ */
// Displays reference catalog metadata (pilot component using Tailwind tw: utilities)
export function CatalogPreviewModal({ product, onClose, onAddToInventory, onAddToShopping }) {
  if (!product) return null;
  const shelfLabel = formatShelfLifeLabel(product.suggestedShelfLifeDays);

  return (
    <div
      className="ss-backdrop show"
      role="dialog"
      aria-modal="true"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="ss-modal-card tw:max-w-[520px]">
        <div className="tw:flex tw:justify-between tw:items-center tw:mb-3.5">
          <span className="eb">{product.source === 'API' || product.source === 'api' ? 'Public API' : 'SafeShelf catalog'}</span>
          <button type="button" className="act act-sm" onClick={onClose}>Close</button>
        </div>

        <div className="fl tw:mb-4">
          <ProductVisual item={product} size={72} className="ss-thumb-xl" />
          <div>
            <h2 className="tw:mt-0 tw:mr-0 tw:ml-0 tw:mb-1 tw:text-[28px]">{product.name}</h2>
            <span className="t g">{product.categoryName || 'Other'}</span>
          </div>
        </div>

        <div className="rw"><div>Default quantity</div><b>{product.defaultQuantity || '1 unit'}</b></div>
        <div className="rw"><div>Estimated shelf life</div><b>{`~${shelfLabel}`}</b></div>
        {product.price ? (
          <div className="rw"><div>Reference price</div><b>{`${product.currency || 'INR'} ${product.price}`}</b></div>
        ) : null}
        <div className="rw">
          <div>Description</div>
          <div className="mu tw:text-right">{product.description || 'Household catalog item.'}</div>
        </div>

        <div className="fl tw:justify-end tw:mt-[22px]">
          <button
            type="button"
            className="act"
            onClick={() => {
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
            }}
          >
            + Shopping list
          </button>
          <button
            type="button"
            className="pr"
            onClick={() => { onClose(); onAddToInventory(product); }}
          >
            Add to inventory
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------
 * 4. Reusable Confirm Dialog (Confirm.dc.html)
 * ------------------------------------------------------------------------ */
// Generic confirmation modal supporting destructive-action styling (pilot tw: component)
export function ConfirmDialog({ config, onClose }) {
  if (!config) return null;
  const isDanger = /delete|clear|remove|sign out/i.test(config.confirmText || config.title || '');

  return (
    <div
      id="confirmModal"
      className="ss-backdrop show"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirmModalTitle"
      onClick={(e) => { if (e.target.id === 'confirmModal') onClose(); }}
    >
      <div className="ss-confirm-card">
        <JarSvg size={56} fill="#EFE5C8" />
        <h2 id="confirmModalTitle" className="tw:mt-3 tw:mr-0 tw:ml-0 tw:mb-1.5 tw:text-[26px]">{config.title || 'Please confirm'}</h2>
        <div id="confirmModalMessage" className="mu tw:text-[15px] tw:mb-[22px] tw:whitespace-pre-line tw:leading-[1.45]">
          {config.message}
        </div>
        <div className="fl tw:justify-end">
          <button type="button" id="confirmModalCancelBtn" className="act" onClick={onClose}>
            {isDanger ? 'Keep it' : 'Cancel'}
          </button>
          <button
            type="button"
            id="confirmModalConfirmBtn"
            className={`pr ${isDanger ? 'pr-danger' : ''}`}
            onClick={() => {
              const fn = config.onConfirm;
              onClose();
              if (typeof fn === 'function') fn();
            }}
          >
            {config.confirmText || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------
 * 5. Toast Stack (States.dc.html)
 * ------------------------------------------------------------------------ */
export function ToastContainer({ toasts }) {
  if (!toasts || toasts.length === 0) return null;
  const toneMap = { success: 'g', error: 'r', warning: 'a', info: 'm' };

  return (
    <div id="notificationContainer" className="ss-toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="ss-toast">
          <span className={`t ${toneMap[toast.type] || 'm'}`}>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}

const SafeShelfModals = {
  ProductFormModal,
  ProductDetailDrawer,
  CatalogPreviewModal,
  ConfirmDialog,
  ToastContainer
};

if (typeof window !== 'undefined') {
  window.SafeShelfModals = SafeShelfModals;
}

export default SafeShelfModals;
