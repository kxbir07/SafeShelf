/**
 * Initializes the browser catalogue from the bundled canonical JSON data, then
 * adds only distinct products returned by the optional external catalogue API.
 */
(function () {
  const categoryMeta = {
    'Fruits': ['fruits', '🍎', '#E11D48', 'Fresh fruit for everyday use.'],
    'Vegetables': ['vegetables', '🥦', '#16A34A', 'Fresh vegetables for everyday cooking.'],
    'Dairy, Bread & Eggs': ['dairy-bread-eggs', '🥛', '#0284C7', 'Milk and everyday dairy products.'],
    'Cleaning & Household': ['cleaning-household', '🧹', '#64748B', 'Cleaning and household essentials.'],
    'Atta, Rice & Dal': ['grains-pulses', '🌾', '#B7791F', 'Flour, rice, grains and pulses.'],
    'Personal Care': ['personal-care', '🧴', '#7C3AED', 'Personal care essentials.'],
    'Breakfast & Spreads': ['breakfast-spreads', '🍯', '#C2410C', 'Breakfast staples and spreads.'],
    'Masala, Oil & More': ['spices-condiments', '🧂', '#A16207', 'Spices, oils and condiments.'],
    'Home & Kitchen': ['home-kitchen', '🍳', '#475569', 'Kitchen tools and household essentials.'],
    'Health Essentials': ['health-essentials', '🩺', '#0F766E', 'Everyday health essentials.']
  };

  const normalize = value => String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  const normalizeName = value => normalize(value).split(' ').filter(Boolean).map(word => {
    if (word.length > 4 && /[^s]ies$/.test(word)) return `${word.slice(0, -3)}y`;
    if (word.length > 4 && /[^s]s$/.test(word) && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
    return word;
  }).join(' ');

  function getVariant(product) {
    const text = [
      product.size,
      product.packSize,
      product.packageSize,
      product.netWeight,
      product.volume,
      product.packaging,
      product.priceUnit,
      product.price_unit,
      product.variant,
      product.name
    ].filter(Boolean).join(' ');
    const variants = new Set();
    const pattern = /(\d+(?:\.\d+)?)\s*(kg|g|mg|l|ml|oz|lb|lbs|count|ct|pcs?|pack|packs)\b/gi;
    let match;
    while ((match = pattern.exec(text))) {
      let amount = Number(match[1]);
      let unit = match[2].toLowerCase();
      if (unit === 'kg') { amount *= 1000; unit = 'g'; }
      if (unit === 'mg') { amount /= 1000; unit = 'g'; }
      if (unit === 'l') { amount *= 1000; unit = 'ml'; }
      if (unit === 'lbs' || unit === 'lb') { amount *= 16; unit = 'oz'; }
      if (/^(pcs?|count|ct|packs?)$/.test(unit)) unit = 'count';
      variants.add(`${unit}:${amount}`);
    }
    if (product.variant) variants.add(`variant:${normalize(product.variant)}`);
    return [...variants].sort().join('|');
  }

  function sameProduct(left, right) {
    const leftBarcode = normalize(left.barcode || left.ean || left.upc || '');
    const rightBarcode = normalize(right.barcode || right.ean || right.upc || '');
    if (leftBarcode && rightBarcode) return leftBarcode === rightBarcode;

    const leftName = normalizeName(left.name || left.title);
    const rightName = normalizeName(right.name || right.title);
    if (!leftName || leftName !== rightName) return false;
    const leftBrand = normalizeName(left.brand);
    const rightBrand = normalizeName(right.brand);
    if (leftBrand && rightBrand && leftBrand !== rightBrand) return false;
    const leftVariant = getVariant(left);
    const rightVariant = getVariant(right);
    return !leftVariant || !rightVariant || leftVariant === rightVariant;
  }

  function ensureCategory(categoryName, index) {
    const cleanName = categoryName || 'Other';
    let category = CatalogStore.categories.find(item => normalize(item.name) === normalize(cleanName));
    if (category) return category;
    const meta = categoryMeta[cleanName] || [
      normalize(cleanName).replace(/\s+/g, '-'),
      '📦',
      '#64748B',
      'Everyday household products.'
    ];
    category = {
      id: meta[0],
      name: cleanName,
      icon: meta[1],
      color: meta[2],
      description: meta[3],
      sortOrder: 100 + index,
      products: []
    };
    CatalogStore.categories.push(category);
    return category;
  }

  let apiCatalogRequest = null;
  let catalogRetryTimer = null;
  let catalogRetryCount = 0;

  function addApiProducts(payload) {
    const apiProducts = Array.isArray(payload.products)
      ? payload.products.filter(item => item && item.source === 'api')
      : [];
    apiProducts.forEach((item, index) => {
      if (!item.name || CatalogStore.categories.some(category =>
        category.products.some(product => sameProduct(product, item)))) return;
      const category = ensureCategory(item.category, index);
      category.products.push({
        id: String(item.id || `api_${index}`),
        externalId: item.externalId || '',
        barcode: item.barcode || '',
        size: item.size || '',
        variant: item.variant || '',
        name: item.name,
        brand: item.brand || '',
        categoryId: category.id,
        defaultQuantity: item.priceUnit || '1 unit',
        suggestedShelfLifeDays: 30,
        description: item.description || '',
        image: item.image || '',
        tags: [category.name.toLowerCase(), 'api'],
        price: item.price,
        currency: item.currency || 'USD',
        priceIsEstimate: Boolean(item.priceIsEstimate),
        source: 'api'
      });
    });
    if (typeof emitSafeShelfChange === 'function') emitSafeShelfChange('catalog');
  }

  function scheduleCatalogRetry() {
    if (catalogRetryTimer || catalogRetryCount >= 2 || typeof setTimeout !== 'function') return;
    catalogRetryCount += 1;
    catalogRetryTimer = setTimeout(() => {
      catalogRetryTimer = null;
      refreshCatalogFromApi();
    }, catalogRetryCount * 2500);
  }

  function refreshCatalogFromApi() {
    if (apiCatalogRequest || typeof fetch !== 'function') return apiCatalogRequest;
    if (catalogRetryTimer && typeof clearTimeout === 'function') {
      clearTimeout(catalogRetryTimer);
      catalogRetryTimer = null;
    }

    apiCatalogRequest = fetch('/api/products', { headers: { Accept: 'application/json' } })
      .then(response => {
        if (!response.ok) throw new Error(`Product service returned ${response.status}`);
        return response.json();
      })
      .then(payload => {
        addApiProducts(payload);
        if (payload.sources && payload.sources.apiAvailable === false) {
          scheduleCatalogRetry();
        } else {
          catalogRetryCount = 0;
        }
      })
      .catch(error => {
        console.info('SafeShelf is using the bundled catalogue fallback:', error.message);
        scheduleCatalogRetry();
      })
      .finally(() => {
        apiCatalogRequest = null;
      });
    return apiCatalogRequest;
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', () => {
      catalogRetryCount = 0;
      refreshCatalogFromApi();
    });
  }

  window.initializeSafeShelfCatalog = function initializeSafeShelfCatalog(dataset) {
    if (!Array.isArray(dataset) || typeof CatalogStore === 'undefined' || !Array.isArray(CatalogStore.categories)) {
      throw new Error('SafeShelf catalogue data or CatalogStore is unavailable.');
    }

    CatalogStore.categories.forEach(category => { category.products = []; });
    CatalogStore.categories = CatalogStore.categories.filter(category => category.products.length > 0);
    dataset.forEach((item, index) => {
      const categoryName = item.category || 'Other';
      const category = ensureCategory(categoryName, index);
      if (CatalogStore.categories.some(entry => entry.products.some(product => sameProduct(product, item)))) return;
      category.products.push({
        id: `dataset_${item.id}`,
        datasetId: Number(item.id),
        name: item.name,
        brand: '',
        categoryId: category.id,
        defaultQuantity: item.price_unit || '1 unit',
        suggestedShelfLifeDays: 30,
        description: item.description || '',
        image: item.image || '',
        tags: [categoryName.toLowerCase()],
        price: item.price,
        currency: item.currency || 'INR',
        priceUnit: item.price_unit || '',
        priceIsEstimate: Boolean(item.price_is_estimate),
        source: 'dataset'
      });
    });
    CatalogStore.categories.sort((a, b) => (a.sortOrder || 999) - (b.sortOrder || 999));

    refreshCatalogFromApi();
  };
})();
