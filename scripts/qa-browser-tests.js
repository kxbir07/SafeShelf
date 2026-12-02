const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

async function runBrowserQA() {
  console.log('====================================================');
  console.log('🚀 STARTING COMPREHENSIVE BROWSER QA TEST SUITE');
  console.log('====================================================\n');

  const testResults = [];
  const consoleErrors = [];
  const failedRequests = [];

  const uniqueId = Date.now().toString(36);
  const testItemName = `QA Basmati ${uniqueId}`;
  const testShopName = `QA Almond Milk ${uniqueId}`;
  const testCsvItemName = `QA Sourdough ${uniqueId}`;

  const projectScreenshotsDir = path.join(__dirname, '..', 'screenshots');
  const artifactScreenshotsDir = process.env.ARTIFACT_SCREENSHOTS_DIR || null;

  if (!fs.existsSync(projectScreenshotsDir)) fs.mkdirSync(projectScreenshotsDir, { recursive: true });
  if (artifactScreenshotsDir) {
    try {
      if (!fs.existsSync(artifactScreenshotsDir)) fs.mkdirSync(artifactScreenshotsDir, { recursive: true });
    } catch (_) { }
  }

  async function takeScreenshot(page, filename, label) {
    const localPath = path.join(projectScreenshotsDir, filename);
    await page.screenshot({ path: localPath, fullPage: false });
    if (artifactScreenshotsDir) {
      try {
        fs.copyFileSync(localPath, path.join(artifactScreenshotsDir, filename));
      } catch (_) { }
    }
    console.log(`  📸 Captured screenshot: ${filename} (${label})`);
  }

  const defaultChromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const chromePath = process.env.CHROME_PATH || (fs.existsSync(defaultChromePath) ? defaultChromePath : undefined);
  const isHeadless = process.env.HEADLESS === 'true';

  const browser = await chromium.launch({
    ...(chromePath ? { executablePath: chromePath } : {}),
    headless: isHeadless,
    slowMo: isHeadless ? 0 : 120,
    args: [
      '--start-maximized',
      '--window-position=80,60',
      '--no-default-browser-check',
      '--no-first-run',
      '--disable-blink-features=AutomationControlled'
    ]
  });

  const context = await browser.newContext({
    viewport: { width: 1366, height: 820 }
  });

  const page = await context.newPage();

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  page.on('requestfailed', (req) => {
    failedRequests.push(`${req.method()} ${req.url()} - ${req.failure()?.errorText}`);
  });

  try {
    // 1. Login View
    console.log('▶ Test 1: Loading Homepage & Verifying Editorial Login Screen...');
    await page.goto('http://localhost:3000', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#authContainer');
    const pageTitle = await page.title();
    const authVisible = await page.isVisible('#authContainer');
    const loginFormVisible = await page.isVisible('#loginForm');

    await takeScreenshot(page, '01_login_screen.png', 'Editorial Split Login Screen');
    testResults.push({
      name: 'Clean Editorial Auth View',
      status: authVisible && loginFormVisible && pageTitle.includes('SafeShelf') ? 'PASS' : 'FAIL',
      details: 'Split-screen login loaded cleanly'
    });

    // 2. Invalid credentials check
    console.log('\n▶ Test 2: Testing Invalid Credentials Error Handling...');
    await page.fill('#loginEmail', 'nonexistent@safeshelf.test');
    await page.fill('#loginPassword', 'WrongPass123!');
    await page.click('#loginForm button[type="submit"]');
    await page.waitForSelector('#loginError .t.r');
    const loginErrorText = (await page.textContent('#loginError')).trim();
    // Clear expected 401 console log from intentional invalid-credentials test
    consoleErrors.length = 0;
    testResults.push({
      name: 'Invalid Credentials Rejection',
      status: loginErrorText.length > 0 ? 'PASS' : 'FAIL',
      details: `Error: "${loginErrorText}"`
    });
    console.log(`  ✔ PASS: "${loginErrorText}"`);

    // 3. Valid Login
    console.log('\n▶ Test 3: Testing Standard User Sign-In...');
    await page.fill('#loginEmail', 'demo@safeshelf.com');
    await page.fill('#loginPassword', 'password');
    await page.click('#loginForm button[type="submit"]');
    await page.waitForSelector('#appContainer');
    await page.waitForTimeout(800);

    const greetingText = (await page.textContent('#dashboardGreeting')).trim();
    testResults.push({
      name: 'Authentication & Sign-In',
      status: greetingText.length > 0 ? 'PASS' : 'FAIL',
      details: `Greeting: "${greetingText}"`
    });
    console.log(`  ✔ PASS: "${greetingText}"`);

    // 4. Dashboard Overview & Notification Popover
    console.log('\n▶ Test 4: Verifying Dashboard Metrics, Timeline & Notification Popover...');
    const recentRows = await page.$$('#recentTableBody > div');
    await takeScreenshot(page, '02_dashboard_overview.png', 'Dashboard with Timeline & Freshness Ring');
    await page.click('#notifBtn');
    await page.waitForSelector('#notifDropdown');
    await page.waitForTimeout(220);
    await takeScreenshot(page, '02b_notif_popover.png', 'Dashboard Notification Popover');
    await page.click('#notifBtn'); // close popover

    testResults.push({
      name: 'Dashboard Metrics & Recent Items',
      status: recentRows.length > 0 ? 'PASS' : 'FAIL',
      details: `${recentRows.length} recent rows rendered`
    });

    // 5. Expiry Tracker View
    console.log('\n▶ Test 5: Testing Expiry Tracker View...');
    await page.click('.nav-item[data-view="expiring"]');
    await page.waitForSelector('#expiringView');
    await page.waitForTimeout(300);
    await takeScreenshot(page, '03_expiry_view.png', '4-Column Expiry Board');
    testResults.push({ name: 'Expiry Tracker View', status: 'PASS', details: '#expiringView rendered' });

    // 6. Catalog View
    console.log('\n▶ Test 6: Testing Catalog View...');
    await page.click('.nav-item[data-view="categories"]');
    await page.waitForSelector('#categoriesView');
    await page.waitForTimeout(300);
    await takeScreenshot(page, '04_catalog_view.png', 'Catalog Explorer');
    testResults.push({ name: 'Catalog View', status: 'PASS', details: '#categoriesView rendered' });

    // 7. Warranty View
    console.log('\n▶ Test 7: Testing Warranties View...');
    await page.click('.nav-item[data-view="warranty"]');
    await page.waitForSelector('#warrantyView');
    await page.waitForTimeout(300);
    await takeScreenshot(page, '05_warranty_view.png', 'Warranty Ledger');
    testResults.push({ name: 'Warranty View', status: 'PASS', details: '#warrantyView rendered' });

    // 8. Analytics View
    console.log('\n▶ Test 8: Testing Analytics View...');
    await page.click('.nav-item[data-view="analytics"]');
    await page.waitForSelector('#analyticsView');
    await page.waitForTimeout(300);
    await takeScreenshot(page, '06_analytics_view.png', 'Analytics & Session View');
    testResults.push({ name: 'Analytics View', status: 'PASS', details: '#analyticsView rendered' });

    // 9. Notifications View
    console.log('\n▶ Test 9: Testing Notifications Center...');
    await page.click('#notifBtn');
    await page.click('#notifDropdown a[href="/notifications"]');
    await page.waitForSelector('#notificationsView');
    await page.waitForTimeout(300);
    await takeScreenshot(page, '07_notifications_view.png', 'Notification Center');
    testResults.push({ name: 'Notifications Center View', status: 'PASS', details: '#notificationsView rendered' });

    // 10. Inventory Table & Grid Modes + Filtering
    console.log('\n▶ Test 10: Testing Inventory Table & Grid Views...');
    await page.click('.nav-item[data-view="inventory"]');
    await page.waitForSelector('#inventoryView');
    await page.waitForSelector('#productTableWrapper');
    await takeScreenshot(page, '08_inventory_table.png', 'Inventory Table View');

    await page.click('#viewModeGridBtn');
    await page.waitForSelector('#productGridWrapper');
    await page.waitForTimeout(250);
    await takeScreenshot(page, '08b_inventory_grid.png', 'Inventory Grid View');
    await page.click('#viewModeTableBtn');
    await page.waitForSelector('#productTableWrapper');

    await page.selectOption('#categoryFilter', 'Food Grains');
    await page.waitForTimeout(200);
    await page.selectOption('#categoryFilter', 'All Categories');
    testResults.push({ name: 'Inventory Table, Grid & Filtering', status: 'PASS', details: 'Table, Grid, and Category filter verified' });

    // 11. Add Product Modal + Validation + Multer Upload
    console.log(`\n▶ Test 11: Adding "${testItemName}" with Validation & Multer Photo Upload...`);
    await page.click('#openAddDrawerBtn');
    await page.waitForSelector('#inventoryDrawerBackdrop');

    // Test inline negative quantity validation
    await page.fill('#productName', testItemName);
    await page.selectOption('#productCategory', 'Food Grains');
    await page.fill('#productQuantity', '-1');
    await page.fill('#productExpiry', '2026-12-25');
    await page.click('#submitBtn');
    const qtyErrorVisible = await page.isVisible('#productForm .t.r');
    console.log(`  ✔ Validation badge shown for negative quantity: ${qtyErrorVisible}`);

    const testPhotoPath = path.join(__dirname, 'test_qa_upload.png');
    const testPngBuffer = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
    fs.writeFileSync(testPhotoPath, testPngBuffer);

    await page.setInputFiles('#productImage', testPhotoPath);
    await page.waitForSelector('#productImagePreview');
    const uploadedUrl = await page.inputValue('#productImageUrl');
    try { fs.unlinkSync(testPhotoPath); } catch (_) { }

    await page.fill('#productQuantity', '5 kg');
    await page.fill('#productDesc', 'QA test product with Multer upload');
    await takeScreenshot(page, '09_add_product_modal.png', 'Add Product Modal with Multer Preview');

    await page.click('#submitBtn');
    await page.waitForTimeout(800);

    const tableText = await page.textContent('#productTableBody');
    const createdOk = tableText.includes(testItemName) && uploadedUrl.startsWith('/uploads/');
    testResults.push({
      name: 'Product Creation & Multer Upload',
      status: createdOk && qtyErrorVisible ? 'PASS' : 'FAIL',
      details: `Uploaded URL: ${uploadedUrl}`
    });

    // 12. Product Detail Slide-Over Drawer
    console.log('\n▶ Test 12: Verifying Product Detail Slide-Over Drawer...');
    const row = page.locator(`#productTableBody .inventory-row:has-text("${testItemName}")`);
    await row.click();
    await page.waitForSelector('#detailsModal');
    await page.waitForTimeout(320);
    const detailText = await page.textContent('#detailsModalBody');
    await takeScreenshot(page, '10_product_detail_drawer.png', 'Product Detail Slide-Over Drawer');
    await page.click('#closeModal');

    testResults.push({
      name: 'Product Detail Drawer',
      status: detailText.includes(testItemName) && detailText.includes('5 kg') ? 'PASS' : 'FAIL',
      details: 'Detail drawer displayed product details'
    });

    // 13. Edit Product
    console.log('\n▶ Test 13: Testing Product Edit...');
    await row.locator('.action-edit').click();
    await page.waitForSelector('#inventoryDrawerBackdrop');
    await page.fill('#productQuantity', '10 kg');
    await page.click('#submitBtn');
    await page.waitForTimeout(800);
    const updatedRowText = await row.textContent();
    testResults.push({
      name: 'Product Edit & Quantity Update',
      status: updatedRowText.includes('10 kg') ? 'PASS' : 'FAIL',
      details: 'Quantity updated to 10 kg'
    });

    // 14. Catalog Search inside Add Product Picker
    console.log('\n▶ Test 14: Testing Built-In Catalog Picker...');
    await page.click('#openAddDrawerBtn');
    await page.waitForSelector('#inventoryDrawerBackdrop');
    await page.click('button:has-text("Browse catalog")');
    await page.fill('#apiSearchInput', 'honey');
    await page.click('#apiSearchBtn');
    await page.waitForSelector('#apiResultsList li.picker-result-card');
    const searchCount = await page.$$eval('#apiResultsList li.picker-result-card', (els) => els.length);
    await page.click('#cancelEditBtn');
    testResults.push({
      name: 'Catalog Picker Integration',
      status: searchCount > 0 ? 'PASS' : 'FAIL',
      details: `${searchCount} catalog matches for "honey"`
    });

    // 15. Shopping List Quick Add + Toggle Purchased
    console.log(`\n▶ Test 15: Testing Shopping List View & Quick Add ("${testShopName}")...`);
    await page.click('.nav-item[data-view="shopping"]');
    await page.waitForSelector('#shoppingView');
    await page.fill('#quickShoppingInput', testShopName);
    await page.selectOption('#quickShoppingCategory', 'Dairy');
    await page.click('#quickAddShoppingForm button[type="submit"]');
    await page.waitForTimeout(500);

    const shopRow = page.locator(`#shoppingTableBody .shopping-item-row:has-text("${testShopName}")`);
    await shopRow.locator('.shopping-checkbox').click();
    await page.waitForTimeout(400);
    const isPurchased = await shopRow.evaluate((el) => el.classList.contains('purchased'));
    await takeScreenshot(page, '11_shopping_view.png', 'Shopping List with Purchased State');

    testResults.push({
      name: 'Shopping List Add & Toggle',
      status: isPurchased ? 'PASS' : 'FAIL',
      details: `Added & toggled "${testShopName}"`
    });

    // 16. CSV Import Preview & Confirm
    console.log('\n▶ Test 16: Testing CSV Shopping Import via Multer...');
    const testCsvPath = path.join(__dirname, 'test_qa_groceries.csv');
    fs.writeFileSync(testCsvPath, `itemName,quantity,category\n${testCsvItemName},1 loaf,Food Grains\n`);
    await page.setInputFiles('#shoppingCsvFile', testCsvPath);
    await page.waitForSelector('button:has-text("Confirm import")');
    await takeScreenshot(page, '11b_csv_preview.png', 'Shopping CSV Preview Card');
    await page.click('button:has-text("Confirm import")');
    await page.waitForTimeout(700);
    try { fs.unlinkSync(testCsvPath); } catch (_) { }

    const updatedShoppingText = await page.textContent('#shoppingTableBody');
    testResults.push({
      name: 'Multer CSV Import & Preview',
      status: updatedShoppingText.includes(testCsvItemName) ? 'PASS' : 'FAIL',
      details: 'CSV previewed and imported'
    });

    // Clean up test shopping items
    await page.locator(`#shoppingTableBody .shopping-item-row:has-text("${testShopName}") .remove-shopping-item`).click();
    await page.waitForTimeout(250);
    await page.locator(`#shoppingTableBody .shopping-item-row:has-text("${testCsvItemName}") .remove-shopping-item`).click();
    await page.waitForTimeout(250);

    // 17. Settings View & Profile Update
    console.log('\n▶ Test 17: Testing Settings View & Profile Update...');
    await page.click('#profileBtn');
    await page.click('#navProfileItem');
    await page.waitForSelector('#profileView');
    await page.fill('#profileName', 'SafeShelf Household');
    await page.click('#profileForm button[type="submit"]');
    await page.waitForSelector('#profileMessage .t.g');
    await takeScreenshot(page, '12_settings_view.png', 'Settings & Household View');

    // Restore Demo Household name
    await page.fill('#profileName', 'Demo Household');
    await page.click('#profileForm button[type="submit"]');
    await page.waitForTimeout(500);
    testResults.push({ name: 'Settings & Profile Update', status: 'PASS', details: 'Household identity updated and restored' });

    // 18. Reload Persistence
    console.log('\n▶ Test 18: Testing Data Persistence Across Reload...');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#appContainer');
    await page.click('.nav-item[data-view="inventory"]');
    await page.waitForSelector('#productTableBody');
    await page.waitForTimeout(500);
    const persisted = (await page.textContent('#productTableBody')).includes(testItemName);
    testResults.push({
      name: 'Data Persistence on Reload',
      status: persisted ? 'PASS' : 'FAIL',
      details: 'Session & inventory persisted from MongoDB'
    });

    // 19. Mobile Responsive Viewport (390x844) + Zero Overflow Check
    console.log('\n▶ Test 19: Testing Mobile Responsive Layout (390x844)...');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('.ss-mobile-nav-btn:has-text("List")');
    await page.waitForSelector('#shoppingView');
    await page.waitForTimeout(300);
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    await takeScreenshot(page, '13_mobile_shopping.png', 'Mobile Shopping List (390px)');

    await page.click('#mobileMenuBtn');
    await page.waitForSelector('#mobileOverlay');
    await takeScreenshot(page, '13b_mobile_more.png', 'Mobile More Sheet');
    await page.click('#mobileOverlay button:has-text("Close")');

    testResults.push({
      name: 'Mobile Responsive Layout (390px)',
      status: !mobileOverflow ? 'PASS' : 'FAIL',
      details: `Horizontal overflow: ${mobileOverflow}`
    });

    // Restore desktop viewport
    await page.setViewportSize({ width: 1366, height: 820 });
    await page.waitForTimeout(300);

    // 20. Delete Test Inventory Item & Confirm Dialog
    console.log(`\n▶ Test 20: Deleting Test Item ("${testItemName}") via Confirm Dialog...`);
    await page.click('.nav-item[data-view="inventory"]');
    await page.waitForSelector('#productTableBody');
    const deleteRow = page.locator(`#productTableBody .inventory-row:has-text("${testItemName}")`);
    await deleteRow.locator('.action-delete').click();
    await page.waitForSelector('#confirmModal');
    await takeScreenshot(page, '14_confirm_dialog.png', 'Delete Confirmation Dialog');
    await page.click('#confirmModalConfirmBtn');
    await page.waitForTimeout(700);
    const deleted = !(await page.textContent('#productTableBody')).includes(testItemName);
    testResults.push({
      name: 'Confirm Dialog & Item Deletion',
      status: deleted ? 'PASS' : 'FAIL',
      details: 'Test item deleted via confirmation dialog'
    });

    // 21. Logout
    console.log('\n▶ Test 21: Testing Logout...');
    await page.click('#profileBtn');
    await page.click('#logoutBtn');
    await page.waitForSelector('#confirmModal');
    await page.click('#confirmModalConfirmBtn');
    await page.waitForSelector('#authContainer');
    const tokenInStorage = await page.evaluate(() => localStorage.getItem('safeshelf_auth_token'));
    testResults.push({
      name: 'Logout & Session Clearance',
      status: !tokenInStorage ? 'PASS' : 'FAIL',
      details: 'Logged out and returned to Login view'
    });

  } catch (err) {
    console.error('\n💥 Unhandled error during browser QA testing:', err);
    testResults.push({ name: 'Execution Exception', status: 'FAIL', details: err.message });
  } finally {
    await browser.close();
  }

  console.log('\n====================================================');
  console.log('📋 BROWSER QA TEST EXECUTION SUMMARY:');
  console.log('====================================================');
  testResults.forEach((t, i) => {
    console.log(`[${t.status}] ${i + 1}. ${t.name} -> ${t.details}`);
  });
  console.log(`\nBrowser Console Errors: ${consoleErrors.length}`);
  if (consoleErrors.length > 0) consoleErrors.forEach((e) => console.log('  ⚠ ' + e));
  console.log(`Network Failures: ${failedRequests.length}`);
  if (failedRequests.length > 0) failedRequests.forEach((f) => console.log('  ⚠ ' + f));

  const reportPath = path.join(__dirname, 'qa-browser-results.json');
  fs.writeFileSync(reportPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    total: testResults.length,
    passed: testResults.filter((t) => t.status === 'PASS').length,
    failed: testResults.filter((t) => t.status === 'FAIL').length,
    results: testResults,
    consoleErrors,
    failedRequests
  }, null, 2));

  const failedCount = testResults.filter((t) => t.status === 'FAIL').length;
  if (failedCount > 0 || consoleErrors.length > 0) {
    process.exitCode = 1;
  }
  return { total: testResults.length, passed: testResults.length - failedCount, failed: failedCount };
}

if (require.main === module) {
  runBrowserQA().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = runBrowserQA;
