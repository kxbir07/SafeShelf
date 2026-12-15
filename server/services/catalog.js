function normalizeText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeName(value) {
  return normalizeText(value)
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      if (word.length > 4 && /[^s]ies$/.test(word)) return `${word.slice(0, -3)}y`;
      if (word.length > 4 && /[^s]s$/.test(word) && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
      return word;
    })
    .join(' ');
}

function getBarcode(product) {
  const barcode = product && (
    product.barcode ||
    product.ean ||
    product.upc ||
    (product.meta && product.meta.barcode)
  );
  return normalizeText(barcode).replace(/\s/g, '');
}

function getVariant(product) {
  if (!product || typeof product !== 'object') return '';

  const variants = new Set();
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
    product.name,
    product.title
  ].filter(Boolean).join(' ');
  const measurePattern = /(\d+(?:\.\d+)?)\s*(kg|g|mg|l|ml|oz|lb|lbs|count|ct|pcs?|pack|packs)\b/gi;
  let match;
  while ((match = measurePattern.exec(text))) {
    let amount = Number(match[1]);
    let unit = match[2].toLowerCase();
    if (unit === 'kg') { amount *= 1000; unit = 'g'; }
    if (unit === 'mg') { amount /= 1000; unit = 'g'; }
    if (unit === 'l') { amount *= 1000; unit = 'ml'; }
    if (unit === 'lbs' || unit === 'lb') { amount *= 16; unit = 'oz'; }
    if (unit === 'pcs' || unit === 'pc' || unit === 'count' || unit === 'ct' || unit === 'pack' || unit === 'packs') {
      unit = 'count';
    }
    variants.add(`${unit}:${amount}`);
  }

  const explicitVariant = normalizeText(product.variant);
  if (explicitVariant) variants.add(`variant:${explicitVariant}`);
  return [...variants].sort().join('|');
}

function productIdentity(product) {
  const source = normalizeText(product && product.source);
  const stableId = product && (
    product.datasetId !== undefined ? `dataset:${product.datasetId}` :
      product.externalId ? `external:${product.externalId}` :
        (product.id && source ? `${source}:${product.id}` : '')
  );
  return {
    barcode: getBarcode(product),
    stableId,
    name: normalizeName(product && (product.name || product.title)),
    brand: normalizeName(product && product.brand),
    variant: getVariant(product)
  };
}

function sameProduct(left, right) {
  const a = productIdentity(left);
  const b = productIdentity(right);
  if (a.barcode && b.barcode) return a.barcode === b.barcode;
  if (a.stableId && a.stableId === b.stableId) return true;
  if (!a.name || a.name !== b.name) return false;
  if (a.brand && b.brand && a.brand !== b.brand) return false;
  if (a.variant && b.variant && a.variant !== b.variant) return false;
  return true;
}

function dedupeProducts(products) {
  const unique = [];
  for (const product of products) {
    if (!product || typeof product !== 'object') continue;
    const duplicateIndex = unique.findIndex((candidate) => sameProduct(candidate, product));
    if (duplicateIndex === -1) {
      unique.push(product);
      continue;
    }

    const existing = unique[duplicateIndex];
    unique[duplicateIndex] = {
      ...product,
      ...existing,
      brand: existing.brand || product.brand || '',
      description: existing.description || product.description || '',
      image: existing.image || product.image || '',
      imageUrl: existing.imageUrl || product.imageUrl || product.image || '',
      barcode: existing.barcode || product.barcode || ''
    };
  }
  return unique;
}

function mergeDatasetProducts(localProducts, databaseProducts) {
  const dbByDatasetId = new Map();
  for (const product of databaseProducts || []) {
    const id = Number(product && product.datasetId);
    if (!Number.isInteger(id) || id < 1) continue;
    const previous = dbByDatasetId.get(id);
    if (!previous || new Date(product.updatedAt || 0) > new Date(previous.updatedAt || 0)) {
      dbByDatasetId.set(id, product);
    }
  }

  const localIds = new Set();
  const merged = (localProducts || []).map((product) => {
    const datasetId = Number(product.id);
    localIds.add(datasetId);
    const stored = dbByDatasetId.get(datasetId);
    return {
      ...product,
      ...(stored || {}),
      id: `dataset_${datasetId}`,
      datasetId,
      name: (stored && stored.name) || product.name,
      category: (stored && stored.category) || product.category || 'Other',
      description: (stored && stored.description) || product.description || '',
      image: (stored && (stored.image || stored.imageUrl)) || product.image || '',
      source: 'dataset'
    };
  });

  const extraDatabaseProducts = (databaseProducts || [])
    .filter((product) => !localIds.has(Number(product && product.datasetId)))
    .map((product) => ({
      ...product,
      id: product.datasetId ? `dataset_${product.datasetId}` : String(product._id || product.id || ''),
      source: 'dataset',
      image: product.image || product.imageUrl || ''
    }));

  return dedupeProducts([...merged, ...extraDatabaseProducts]);
}

module.exports = {
  normalizeText,
  normalizeName,
  sameProduct,
  dedupeProducts,
  mergeDatasetProducts
};
