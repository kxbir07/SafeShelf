const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');
const products = require('../data/products.json');
const {
  dedupeProducts,
  mergeDatasetProducts,
  sameProduct
} = require('../server/services/catalog');

const local = products.map((product) => ({
  ...product,
  datasetId: product.id,
  source: 'dataset'
}));

assert.equal(local.length, 112, 'the bundled offline catalogue contains all 112 products');
assert.equal(dedupeProducts(local).length, 112, 'the bundled catalogue has no duplicate identities');

assert.equal(
  sameProduct(
    { id: 'dataset_1', name: 'Apples', category: 'Fruits', source: 'dataset' },
    { id: 'api_1', name: 'Apple', category: 'groceries', source: 'api' }
  ),
  true,
  'singular/plural cross-source matches resolve to one product'
);
assert.equal(
  sameProduct(
    { name: 'Almond Milk 1 L', source: 'dataset' },
    { name: 'almond milk 500 ml', source: 'api' }
  ),
  false,
  'different package sizes remain distinct products'
);
assert.equal(
  sameProduct(
    { name: 'Greek Yogurt', brand: 'Brand A', source: 'dataset' },
    { name: 'Greek Yogurt', brand: 'Brand B', source: 'api' }
  ),
  false,
  'same-name products from different brands remain distinct'
);
assert.equal(
  sameProduct(
    { name: 'Product A', barcode: '0123456789012', source: 'dataset' },
    { name: 'A different label', barcode: '0123456789012', source: 'api' }
  ),
  true,
  'matching barcodes provide a strong cross-source identity'
);

const mergedDataset = mergeDatasetProducts(local, [
  { datasetId: 1, name: 'Apples', category: 'Fruits', source: 'dataset', image: '' },
  { datasetId: 1, name: 'Apples (updated)', category: 'Fruits', source: 'dataset', image: '/updated.png', updatedAt: new Date('2026-01-01') }
]);
assert.equal(mergedDataset.length, 112, 'database overlap does not remove bundled fallback products');
const mergedApple = mergedDataset.find((product) => product.datasetId === 1);
assert.equal(mergedApple.id, 'dataset_1', 'catalogue IDs remain stable across database and fallback records');
assert.equal(mergedApple.image, '/updated.png', 'the newest database record enriches the matching fallback record');

async function testBrowserCatalog() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'dataset-catalog.js'), 'utf8');
  const store = {
    categories: [{
      id: 'fruits',
      name: 'Fruits',
      icon: 'fruit',
      color: '#000',
      description: '',
      sortOrder: 1,
      products: [{ id: 'apple', name: 'Apple', brand: 'Legacy brand' }]
    }],
    getAllProducts() {
      return this.categories.flatMap((category) => category.products);
    }
  };
  let apiRequestCount = 0;
  const sandbox = {
    CatalogStore: store,
    window: {},
    fetch: async () => {
      apiRequestCount += 1;
      return {
        ok: true,
        json: async () => ({
          products: [
            { id: 'api_apple', name: 'Apple', category: 'Fruits', source: 'api' },
            { id: 'api_new', name: 'New Pantry Product', category: 'Other', source: 'api' }
          ]
        })
      };
    },
    setTimeout: () => 1,
    clearTimeout() {},
    console: { info() {} },
    emitSafeShelfChange() {}
  };

  vm.runInNewContext(source, sandbox);
  sandbox.window.initializeSafeShelfCatalog(products);
  sandbox.window.initializeSafeShelfCatalog(products);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.getAllProducts().length, 113, 'browser fallback is canonical and API enrichment is idempotently deduplicated');
  assert.equal(store.categories.length, 11, 'only populated departments plus the distinct API department are shown');
  assert.equal(store.getAllProducts().filter((product) => product.name === 'Apple').length, 0, 'legacy seed products are replaced by the bundled canonical record');
  assert.equal(apiRequestCount, 1, 'overlapping browser initialization shares one API request');
  sandbox.window.initializeSafeShelfCatalog(products);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.getAllProducts().length, 113, 'repeated browser synchronization does not append duplicate products');
  assert.equal(apiRequestCount, 2, 'a later synchronization can refresh the external catalogue');

  const offlineStore = {
    categories: [],
    getAllProducts() {
      return this.categories.flatMap((category) => category.products);
    }
  };
  const offlineSandbox = {
    CatalogStore: offlineStore,
    window: {},
    fetch: async () => { throw new Error('offline'); },
    setTimeout: () => 1,
    clearTimeout() {},
    console: { info() {} }
  };
  vm.runInNewContext(source, offlineSandbox);
  offlineSandbox.window.initializeSafeShelfCatalog(products);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(offlineStore.getAllProducts().length, 112, 'offline browsing keeps the complete bundled catalogue');
}

function getJson(port) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}/api/products`, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        try {
          resolve({ status: response.statusCode, data: JSON.parse(body) });
        } catch (error) {
          reject(error);
        }
      });
    }).on('error', reject);
  });
}

async function testCatalogEndpoint() {
  const previousFetch = global.fetch;
  const previousEnabled = process.env.EXTERNAL_PRODUCTS_ENABLED;
  const previousUrl = process.env.EXTERNAL_PRODUCTS_URL;
  const productsRouter = require('../server/routes/products');
  let externalFetchCount = 0;
  let server;

  process.env.EXTERNAL_PRODUCTS_ENABLED = 'true';
  process.env.EXTERNAL_PRODUCTS_URL = 'https://catalog.test/products';
  global.fetch = async (url) => {
    externalFetchCount += 1;
    assert.equal(url, process.env.EXTERNAL_PRODUCTS_URL);
    await new Promise((resolve) => setTimeout(resolve, 25));
    return {
      ok: true,
      json: async () => ({
        products: [
          { id: 101, title: 'Honey', category: 'groceries', description: 'Same product as fallback.' },
          { id: 102, title: 'Milk', size: '1 L', category: 'groceries' },
          { id: 103, title: 'Distinct API Product', category: 'household' }
        ]
      })
    };
  };

  try {
    const app = express();
    app.locals.mongoReady = false;
    app.use('/api/products', productsRouter);
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const [first, second] = await Promise.all([getJson(port), getJson(port)]);

    assert.equal(first.status, 200, 'catalogue endpoint returns successfully with external data');
    assert.equal(second.status, 200, 'concurrent catalogue request returns successfully');
    assert.equal(externalFetchCount, 1, 'concurrent catalogue requests share one upstream request');
    assert.equal(first.data.products.length, 114, 'the endpoint adds new API products but suppresses fallback overlap');
    assert.equal(first.data.products.filter((item) => item.name === 'Honey').length, 1, 'API/fallback overlap appears once');
    assert.equal(first.data.products.filter((item) => item.name === 'Milk').length, 2, 'different explicit package sizes remain distinct');
    assert.equal(first.data.products.filter((item) => item.source === 'api').length, 2, 'only genuinely distinct API products are returned');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    global.fetch = previousFetch;
    if (previousEnabled === undefined) delete process.env.EXTERNAL_PRODUCTS_ENABLED;
    else process.env.EXTERNAL_PRODUCTS_ENABLED = previousEnabled;
    if (previousUrl === undefined) delete process.env.EXTERNAL_PRODUCTS_URL;
    else process.env.EXTERNAL_PRODUCTS_URL = previousUrl;
  }
}

testBrowserCatalog()
  .then(testCatalogEndpoint)
  .then(() => console.log('Catalogue deduplication tests passed.'))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
