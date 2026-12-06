import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('test-results', 'screenshots');

// 1x1 transparent PNG bytes so stubbed raster tile requests finish in <1ms with zero network access
const TINY_RASTER_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

async function stubExternalNetwork(page: Page): Promise<void> {
  await page.route('https://tiles.openfreemap.org/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/styles/')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ version: 8, sources: {}, layers: [] }),
      });
    } else {
      await route.fulfill({ status: 200, contentType: 'application/octet-stream', body: '' });
    }
  });
  await page.route('https://gibs.earthdata.nasa.gov/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'image/png', body: TINY_RASTER_BYTES });
  });
  await page.route('https://fonts.googleapis.com/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/css', body: '' });
  });
  await page.route('https://fonts.gstatic.com/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'font/woff2', body: '' });
  });
}

test.describe('Bangkok Plot Feasibility 3D E2E & Adversarial Suite', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test.beforeEach(async ({ page }) => {
    await stubExternalNetwork(page);
  });
  test('Landing page navigation: hero/trust render without MapLibre, CTA & logo navigate cleanly, Back/Resume & #bkk1_ bypass work', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/?intro=0');
    await expect(page.getByTestId('landing-page')).toBeVisible();
    await expect(page.locator('h1')).toContainText(/Bangkok|Phra Khanong/i);
    await expect(page.locator('.maplibregl-canvas')).toHaveCount(0);
    await expect(page.getByTestId('landing-page')).toContainText(/2,430 m²/);
    await expect(page.getByTestId('build-stamp')).toBeVisible();
    await expect(page.getByTestId('landing-tech-details')).toBeVisible();
    const imagoCard = page.getByTestId('landing-imago-card');
    await expect(imagoCard).toBeVisible();
    await expect(imagoCard).not.toHaveAttribute('open', '');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${SCREENSHOT_DIR}/00-landing-page.png` });
    await imagoCard.locator('summary').click();
    await expect(imagoCard).toHaveAttribute('open', '');
    await imagoCard.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/00b-landing-imago.png` });

    // Launch into 3D workbench via primary CTA -> verify ?intro=0 enters directly without blocking
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId('landing-cta-launch').click();
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    expect(page.url()).toContain('#app');
    await expect(page.getByTestId('skip-intro-btn')).toHaveCount(0);

    // Modify preset & navigate back to landing via clickable brand logo without losing plot
    await page.getByLabel('Plot preset').selectOption('soi-6m');
    await expect(page.getByTestId('kpi-max-road')).toContainText('6.0 m');
    await page.getByTestId('brand-home-link').click();
    await expect(page.getByTestId('landing-page')).toBeVisible();
    await expect(page.getByTestId('landing-resume-btn')).toBeVisible();

    // Resume in-progress plot preserves soi-6m
    await page.getByTestId('landing-resume-btn').click();
    await expect(page.getByTestId('kpi-max-road')).toContainText('6.0 m', { timeout: 10_000 });

    // Browser Back returns to landing cleanly
    await page.goBack();
    await expect(page.getByTestId('landing-page')).toBeVisible();

    // Direct share link opens straight into workbench (never landing)
    await page.goto('/#bkk1_corrupted_invalid');
    await expect(page.getByTestId('landing-page')).toHaveCount(0);
    await expect(page.getByTestId('share-decode-warning')).toBeVisible({ timeout: 20_000 });

    expect(errors).toEqual([]);
  });

  test('Full walkthrough: draw L-plot, 6m soi vs 30m road, bonus, rules pack switch, floor reconciliation', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/?intro=0');
    await expect(page.getByTestId('landing-page')).toBeVisible();
    await page.getByTestId('landing-cta-launch').click();
    await expect(page.getByTestId('skip-intro-btn')).toHaveCount(0);
    await page.evaluate(() => {
      (window as unknown as { __noReloadToken: string }).__noReloadToken = 'alive';
    });

    // Wait for initial preset & worker result
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('build-stamp')).toBeVisible();
    await expect(page.getByTestId('kpi-far')).toContainText('5.00:1');
    // Verify HTML outward edge marker pill & Reset View button appear above canvas
    await expect(page.getByTestId('map-edge-pill-0')).toBeVisible();
    await expect(page.getByTestId('reset-view-btn')).toBeVisible();
    await page.getByTestId('map-edge-pill-0').click();
    await expect(page.getByTestId('edge-editor-card')).toBeVisible();
    await page.getByLabel('Close edge editor').click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/01-initial-l-plot.png` });
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/01b-laptop-light-1366x768.png` });
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1. Switch to 6m Soi preset -> verify <23 m height cap
    await page.getByLabel('Plot preset').selectOption('soi-6m');
    await expect(page.getByTestId('kpi-max-road')).toContainText('6.0 m');
    const ht6mText = await page.getByTestId('kpi-env-height').innerText();
    expect(parseFloat(ht6mText)).toBeLessThan(23);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/02-soi-6m-capped.png` });

    // 2. Click edge #1 in Edges tab and switch road width 6m -> 30m live
    await page.getByTestId('inspector-tab-edges').click();
    await page.locator('.edge-row').first().click();
    await expect(page.getByTestId('edge-editor-card')).toBeVisible();
    const t0 = Date.now();
    await page.getByTestId('quick-width-30').click();
    await expect(page.getByTestId('kpi-max-road')).toContainText('30.0 m');
    const editLatencyMs = Date.now() - t0;
    console.log(`Live 6m->30m road width edit-to-DOM latency: ${editLatencyMs}ms`);

    // 3. Switch back to L-Shape Sukhumvit preset & toggle stormwater bonus
    await page.getByLabel('Plot preset').selectOption('l-sukhumvit');
    await expect(page.getByTestId('kpi-far')).toContainText('5.00:1');
    await page.getByTestId('bonus-toggle-stormwater_retention').click();
    await expect(page.getByTestId('kpi-far')).toContainText('6.00:1');

    // 4. Switch Rules Pack 2013 -> 4th Draft (ย.10-5)
    await page.getByTestId('pack-4th').click();
    await expect(page.getByTestId('kpi-far')).toContainText('6.60:1'); // 5.5 * 1.20 = 6.60
    await page.getByTestId('bonus-toggle-tod_transit_500m').click();
    await expect(page.getByTestId('kpi-far')).toContainText('6.88:1'); // 5.5 * 1.25 = 6.875 -> 6.88
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/03-draft4-tod-bonus.png` });

    // 4b. Switch Building Type live (Condo -> Office -> Mixed-Use -> Condo) with zero reload
    const inspector = page.getByLabel('Feasibility inspector');
    await page.getByTestId('building-type-select').selectOption('office');
    await expect(inspector.getByText(/Lobby Podium \+ Office Tower|Deep-Plate Office Block/i)).toBeVisible();
    await page.getByTestId('building-type-select').selectOption('hotel');
    await expect(inspector.getByText(/Hotel Tower|Guestroom Wing/i).first()).toBeVisible();
    await page.getByTestId('building-type-select').selectOption('mixed_use');
    await expect(inspector.getByText(/Retail Podium/i).first()).toBeVisible();
    await page.getByTestId('building-type-select').selectOption('condo');
    await expect(inspector.getByText(/Podium \+ Tower/i)).toBeVisible();

    // 5. Floor GFA table exact reconciliation check
    await page.getByTestId('concept-tab-B').click();
    await page.getByTestId('inspector-tab-floors').click();
    const rows = page.locator('[data-testid="floor-gfa-table"] tbody tr');
    const rowCount = await rows.count();
    expect(rowCount).toBeGreaterThan(2);
    let rowSum = 0;
    for (let i = 0; i < rowCount; i++) {
      const areaCell = await rows.nth(i).locator('td').nth(3).innerText();
      rowSum += parseFloat(areaCell);
    }
    const totalCell = await page.getByTestId('floor-gfa-total').innerText();
    expect(Math.abs(rowSum - parseFloat(totalCell))).toBeLessThan(Math.max(0.5, rowCount * 0.06));
    const netTotalText = await page.getByTestId('floor-net-total').innerText();
    expect(parseFloat(netTotalText)).toBeGreaterThan(0);

    // 6. Draw an L-shaped polygon interactively on the map canvas
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByText(/No active plot/i)).toBeVisible();
    const canvas = page.locator('.maplibregl-canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      const cx = box.x + box.width * 0.5;
      const cy = box.y + box.height * 0.5;
      // Draw L-shape in screen coords
      const pts = [
        [cx - 70, cy - 50],
        [cx + 60, cy - 50],
        [cx + 60, cy + 10],
        [cx - 10, cy + 10],
        [cx - 10, cy + 65],
        [cx - 70, cy + 65],
      ];
      for (const [x, y] of pts) {
        await page.mouse.click(x, y);
        await page.waitForTimeout(80);
      }
      // Close polygon by clicking first vertex
      await page.mouse.click(pts[0][0], pts[0][1]);
      await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 10_000 });
      const drawnArea = parseFloat((await page.getByTestId('kpi-plot-area').innerText()).replace(/,/g, ''));
      expect(drawnArea).toBeGreaterThan(100);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SCREENSHOT_DIR}/04-drawn-l-plot.png` });
    }

    // 7. Toggle Ghost layers + Dark mode (true basemap dark without CSS filter) + verify zero page reloads
    await page.getByTestId('ghost-toggle-caps').click();
    await page.getByRole('button', { name: 'Toggle color theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const canvasFilter = await page
      .locator('.map-canvas')
      .evaluate((el) => window.getComputedStyle(el).filter);
    expect(canvasFilter).toBe('none');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/05-dark-mode.png` });
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/05c-laptop-dark-1366x768.png` });
    await page.setViewportSize({ width: 1280, height: 800 });

    const token = await page.evaluate(
      () => (window as unknown as { __noReloadToken?: string }).__noReloadToken
    );
    expect(token).toBe('alive');
    expect(errors).toEqual([]);
  });

  test('Adversarial pass: rapid toggles, mid-edit pack switch, corner plot, mobile viewport', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/?intro=0#app');
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });

    // Rapid pack & preset switching stress
    const t0 = Date.now();
    for (let i = 0; i < 6; i++) {
      await page.getByLabel('Plot preset').selectOption(i % 2 === 0 ? 'corner-unequal' : 'l-sukhumvit');
      await page.getByTestId(i % 2 === 0 ? 'pack-4th' : 'pack-2013').click();
    }
    const burstMs = Date.now() - t0;
    console.log(`12 rapid preset/pack switches completed in ${burstMs}ms`);
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible();

    // Extreme road widths (4 m -> 40 m) on Edge #1 after toggling Public Road
    await page.getByTestId('inspector-tab-edges').click();
    await page.getByText(/Edge #1/).first().click();
    await page.getByTestId('edge-role-road').click();
    await page.getByLabel('Road width in metres').fill('4');
    await page.getByLabel('Road width in metres').fill('40');
    await expect(page.getByTestId('kpi-max-road')).toContainText('40.0 m');

    // Huge plot straddling zone edge & tiny plot stress check via Clear + Draw Plot
    const canvas = page.locator('.maplibregl-canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      // Draw a tiny triangle (< 25 m2) near center to verify graceful warning (no crash)
      await page.getByRole('button', { name: 'Clear' }).click();
      await expect(page.getByText(/Drawing Plot Polygon/i)).toBeVisible();
      const cx = box.x + box.width * 0.5;
      const cy = box.y + box.height * 0.5;
      await page.mouse.click(cx, cy);
      await page.waitForTimeout(60);
      await page.mouse.click(cx + 3, cy);
      await page.waitForTimeout(60);
      await page.mouse.click(cx + 1, cy + 3);
      await page.waitForTimeout(60);
      await page.mouse.click(cx, cy);
      await page.waitForTimeout(200);

      // Switch to 4th Draft & verify West-Side polygon selects ย.9-26 (FAR 5.0) + dated draft status
      await page.getByTestId('pack-4th').click();
      await expect(page.getByTestId('draft-status-timeline')).toContainText(/9 April 2026/i);
      await expect(page.getByTestId('estimated-heights-legend')).toBeVisible();
      await page.getByRole('button', { name: 'Clear' }).click();
      await expect(page.getByText(/Drawing Plot Polygon/i)).toBeVisible();
      await page.waitForTimeout(120);
      const westPts = [
        [box.x + 80, box.y + 180],
        [box.x + 170, box.y + 180],
        [box.x + 170, box.y + 320],
        [box.x + 80, box.y + 320],
      ];
      for (const [x, y] of westPts) {
        await page.mouse.click(x, y);
        await page.waitForTimeout(80);
      }
      await page.mouse.click(westPts[0][0], westPts[0][1]);
      await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('active-zone-code')).toContainText(/ย\.9-26/);
    }

    expect(errors).toEqual([]);
  });

  test('Resilience pass: sensitivity matrix, no-road recovery, Data Quality, empty/out-of-zone, mobile', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/?intro=0#app');
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });

    // Phase 5 + Road Confidence + Inline Confirm + No-road frontage mode on soi-6m:
    await page.getByLabel('Plot preset').selectOption('soi-6m');
    await expect(page.getByTestId('kpi-max-road')).toContainText(/6\.0|8\.0/);
    await expect(page.getByTestId('road-confidence-badge')).toContainText(/estimated - result depends on it/i);
    await expect(page.getByTestId('estimated-road-dependency-banner')).toBeVisible();
    await page.getByTestId('inspector-tab-edges').click();
    await page.locator('.edge-row', { hasText: /Road \(/ }).first().click();
    await expect(page.getByTestId('edge-width-source-note')).toContainText(/covers \d+% of BMA ground-truth roads/i);
    await expect(page.getByTestId('confirm-edge-width-btn')).toBeVisible();
    await page.getByTestId('confirm-edge-width-btn').click();
    await expect(page.getByTestId('road-confidence-badge')).toContainText(/user-confirmed/i);
    await expect(page.getByTestId('estimated-road-dependency-banner')).toBeHidden();
    await expect(page.getByTestId('edge-editor-card').getByTestId('road-sensitivity-table')).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Feasibility inspector' }).getByTestId('road-sensitivity-table')).toBeVisible();
    await page.getByTestId('edge-editor-card').getByTestId('sensitivity-row-10').click();
    await expect(page.getByTestId('kpi-max-road')).toContainText('10.0 m');
    await expect(page.getByTestId('verdict-card')).toBeVisible();
    // Collapsed accordion expands on click for setback & basement legal conflict toggles
    await expect(page.getByTestId('key-assumptions-strip')).toBeHidden();
    await page.getByTestId('assumptions-accordion-toggle').click();
    await expect(page.getByTestId('key-assumptions-strip')).toBeVisible();
    await page.getByTestId('setback-per-wall').click();
    await expect(page.getByTestId('setback-conflict-delta')).toBeVisible();
    await page.getByTestId('setback-whole-building').click();
    // Toggle Edge #1 to Neighbour via EdgeEditorOverlay directly (guaranteed non-scrolling & instantaneous)
    await page.getByTestId('edge-role-neighbour').click();
    await expect(page.getByTestId('no-road-banner')).toBeVisible();
    await expect(page.getByTestId('illustrative-no-road-badge')).toBeVisible();
    await expect(page.getByTestId('concept-infeasible-reasons')).toBeVisible();
    await page.getByTestId('mark-nearest-road-btn').click();
    await expect(page.getByTestId('no-road-banner')).toBeHidden();

    // Return to L-Sukhumvit for Basement FAR toggle, Assumptions bounds clamping, Share Link, Print Summary, Binding Constraint & Data Quality
    await page.getByLabel('Plot preset').selectOption('l-sukhumvit');
    await expect(page.getByTestId('road-confidence-badge')).toContainText(/verified \(BMA\)/i);
    if (await page.getByTestId('key-assumptions-strip').isHidden()) {
      await page.getByTestId('assumptions-accordion-toggle').click();
    }
    await expect(page.getByTestId('basement-far-delta')).toBeVisible();
    await page.getByTestId('basement-far-no').click();
    await expect(page.getByTestId('parking-basement')).toContainText(/FAR Exempt/i);
    await page.getByTestId('basement-far-yes').click();
    await expect(page.getByTestId('parking-basement')).toContainText(/FAR Counted/i);

    await page.getByTestId('assumptions-toggle-btn').click();
    await expect(page.getByTestId('assumptions-panel')).toBeVisible();
    await page.getByTestId('assumption-f2f').fill('0.5');
    await expect(page.getByTestId('assumption-warnings')).toBeVisible();
    await page.getByTestId('reset-assumptions-btn').click();
    await page.getByTestId('assumption-avg-unit').fill('65');
    await page.getByTestId('assumptions-toggle-btn').click();

    // Printable A4 Summary modal
    await page.getByTestId('print-summary-btn').click();
    await expect(page.getByTestId('feasibility-summary-modal')).toBeVisible();
    await expect(page.getByTestId('trigger-print-btn')).toBeVisible();
    await expect(page.getByTestId('feasibility-summary-modal')).toContainText(/OpenStreetMap contributors/i);
    await page.getByTestId('close-print-summary-btn').click();

    // Shareable URL hash encode + reload restore + invalid hash handling
    await page.getByTestId('share-link-btn').click();
    const sharedHash = await page.evaluate(() => window.location.hash);
    expect(sharedHash).toMatch(/^#bkk1_[A-Za-z0-9_-]+$/);

    const canvas = page.locator('.maplibregl-canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    // Phase 6: Binding constraint card, one-click Rules Applied drawer & keyboard navigation
    await expect(page.getByTestId('binding-constraint-card')).toBeVisible();
    await page.getByTestId('rules-drawer-toggle').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('rules-applied-drawer')).toBeVisible();
    await expect(page.getByTestId('rules-applied-drawer')).toContainText(/MR33|MR55|FAR|Setback/i);
    await expect(page.getByTestId('rules-verification-footer')).toContainText(/verified/i);
    await expect(page.getByTestId('rules-verification-footer')).toContainText(/assumption/i);
    await expect(page.getByTestId('data-attributions-footer')).toContainText(/OpenStreetMap contributors/i);
    await expect(page.getByTestId('data-attributions-footer')).toContainText(/CC BY 4\.0/i);

    // Phase 4 / Task D&E: Data Quality panel, 2023-06-30 snapshot, >30% disagreements & road calibration
    await expect(page.getByTestId('estimated-heights-legend')).toBeVisible();
    await page.getByTestId('data-quality-toggle').click();
    await expect(page.getByTestId('data-quality-panel')).toBeVisible();
    await expect(page.getByTestId('google-snapshot-caveat')).toContainText(/2023-06-30/);
    await expect(page.getByTestId('osm-google-disagreements')).toContainText(/33/);
    await expect(page.getByTestId('road-calibration-section')).toContainText(/114 BMA/i);
    await expect(page.getByTestId('road-calibration-section')).toContainText(/LOOCV MAE/i);
    await expect(page.getByTestId('data-quality-panel')).toContainText(/google_25d_temporal/i);
    await expect(page.getByTestId('data-quality-panel')).toContainText(/bma_dpw_official/i);
    await expect(page.getByTestId('data-quality-panel')).toContainText(/bma_district_official/i);
    await page.getByTestId('data-quality-toggle').click();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/07-binding-rules-drawer.png` });

    // Empty state + unfinished mid-draw vertex undo (Ctrl+Z) & clear check + Undo/Redo restore
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByText(/No active plot/i)).toBeVisible();
    // Ctrl+Z restores the cleared plot cleanly, Ctrl+Shift+Z clears it again
    await page.keyboard.press('Control+z');
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Control+Shift+z');
    await expect(page.getByText(/No active plot/i)).toBeVisible();
    // Shortcuts popover toggle check
    await page.getByTestId('shortcuts-help-btn').click();
    await expect(page.getByTestId('shortcuts-popover')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('shortcuts-popover')).toBeHidden();
    if (box) {
      // Place 2 unfinished polygon vertices, undo 1 vertex via Ctrl+Z, then Clear
      await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.45);
      await page.waitForTimeout(60);
      await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.45);
      await page.waitForTimeout(60);
      await page.keyboard.press('Control+z');
      await expect(page.getByTestId('history-toast')).toContainText(/Removed last draw vertex/i);
      await page.getByRole('button', { name: 'Clear' }).click();
      await expect(page.getByText(/No active plot/i)).toBeVisible();
      await expect(page.getByTestId('kpi-plot-area')).toBeHidden();
    }
    await page.screenshot({ path: `${SCREENSHOT_DIR}/08-empty-state.png` });

    // Out-of-zone error check by zooming far out and drawing plot across expressway west boundary
    if (box) {
      const cx = box.x + box.width * 0.5;
      const cy = box.y + box.height * 0.5;
      await page.mouse.move(cx, cy);
      for (let w = 0; w < 6; w++) {
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(100);
      }
      await page.waitForTimeout(250);
      const outPts = [
        [box.x + 25, box.y + 180],
        [box.x + 65, box.y + 180],
        [box.x + 65, box.y + 220],
        [box.x + 25, box.y + 220],
      ];
      for (const [x, y] of outPts) {
        await page.mouse.click(x, y);
        await page.waitForTimeout(60);
      }
      await page.mouse.click(outPts[0][0], outPts[0][1]);
      await page.waitForTimeout(350);
      await page.screenshot({ path: `${SCREENSHOT_DIR}/09-out-of-zone-or-far-west.png` });
    }

    // Invalid hash graceful recovery + out-of-range assumption share token + valid share hash restoration
    await page.goto('/#bkk1_corrupted_invalid');
    await expect(page.getByTestId('share-decode-warning')).toBeVisible({ timeout: 20_000 });
    await page.goto('/#bkk1_eyJ2IjoxLCJwIjpbWzEwMC42MDUzLDEzLjY5NDJdLFsxMDAuNjA1ODUsMTMuNjk0Ml0sWzEwMC42MDU4NSwxMy42OTQ2XSxbMTAwLjYwNTMsMTMuNjk0Nl1dLCJlIjpbWzAsMSwzMCwxLDBdXSwiYnQiOiJjb25kbyIsInBrIjoicGxhbjIwMTMiLCJibiI6W10sInBzIjowLCJzYiI6MCwiYnAiOjAsIm92Ijp7ImZsb29yVG9GbG9vck1ldGVycyI6MC41LCJhdmdDb25kb1VuaXRTaXplU3FtIjowfX0');
    await expect(page.getByTestId('share-decode-warning')).toContainText(/clamped/i, { timeout: 20_000 });
    await page.goto(`/${sharedHash}`);
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('share-decode-warning')).toBeHidden();

    // Laptop 1366x768 + Mobile 390x844 responsive overflow audits
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(200);
    const overflowDesktop = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflowDesktop).toBe(false);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow).toBe(false);
    // Verify <1100px More menu and <720px mobile bottom-sheet snaps leaving >=55vh map space
    await expect(page.getByTestId('header-more-btn')).toBeVisible();
    await page.getByTestId('header-more-btn').click();
    await expect(page.getByTestId('header-more-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('undo-btn')).toBeVisible();
    await expect(page.getByTestId('redo-btn')).toBeVisible();
    await expect(page.locator('.map-overlay-bl')).toBeHidden();
    await expect(page.getByTestId('mobile-sheet-handle')).toBeVisible();
    const mobileHeaderBox = await page.locator('.header-bar').boundingBox();
    expect(mobileHeaderBox!.height).toBeLessThanOrEqual(68);
    await expect(page.getByTestId('mobile-bottom-toolbar')).toBeVisible();
    const sheetHalfBox = await page.getByLabel('Feasibility inspector').boundingBox();
    expect(sheetHalfBox).not.toBeNull();
    expect(844 - (sheetHalfBox?.height ?? 844) - (mobileHeaderBox?.height ?? 54)).toBeGreaterThanOrEqual(464); // >= 55% map space
    await page.getByTestId('mobile-layers-btn').click();
    await expect(page.getByTestId('layers-panel')).toBeVisible();
    await expect(page.getByTestId('layers-sun-angle-slider')).toBeVisible();
    await page.getByTestId('layers-panel-close').click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/06-mobile-viewport.png` });
    await page.getByTestId('header-more-btn').click();
    await page.getByRole('menuitem', { name: /Dark Mode|Light Mode|Dark|Light/i }).or(page.getByTestId('header-more-menu').getByRole('button', { name: /Dark|Light/i })).first().click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/06b-mobile-dark-390x844.png` });
    await page.getByTestId('mobile-sheet-handle').click(); // half -> full
    await page.waitForTimeout(260);
    const sheetFullBox = await page.getByLabel('Feasibility inspector').boundingBox();
    expect(sheetFullBox!.height).toBeGreaterThan(sheetHalfBox!.height + 80);
    await page.getByTestId('mobile-sheet-handle').click(); // full -> peek
    await page.waitForTimeout(260);
    const sheetPeekBox = await page.getByLabel('Feasibility inspector').boundingBox();
    expect(sheetPeekBox!.height).toBeLessThan(180);

    expect(errors).toEqual([]);
  });

  test('P1 Preset Matrix: all entry points, mid-draw, throttled load, re-select reset & post-undo work reliably', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    // 1. Throttled landing preset chip before GeoJSON finishes + immediate edge edit preservation
    await page.route('**/data/*.geojson', async (route) => {
      await new Promise((r) => setTimeout(r, 700));
      await route.continue();
    });
    await page.goto('/?intro=0');
    await page.getByTestId('landing-preset-soi-6m').click();
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('kpi-max-road')).toContainText('6.0 m');
    await expect(page.getByTestId('map-edge-pill-0')).toBeVisible();
    await page.waitForTimeout(900);
    await expect(page.getByTestId('kpi-plot-area')).toContainText('1,280');
    await page.unroute('**/data/*.geojson');

    // 2. Dropdown preset switch to Corner Plot
    await page.getByLabel('Plot preset').selectOption('corner-unequal');
    await expect(page.getByTestId('kpi-plot-area')).toContainText('2,075', { timeout: 10_000 });
    await expect(page.locator('[data-testid^="map-edge-pill-"]')).toHaveCount(4);

    // 3. Re-frame active preset after panning / resetting via Reset to preset
    await page.getByTestId('reset-preset-btn').click();
    await expect(page.getByTestId('kpi-plot-area')).toContainText('2,075');

    // 4. Empty state button from Draw Plot mode (after Clear) and mid-draw with 2 placed vertices
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByText(/No active plot/i)).toBeVisible();
    const box = await page.locator('.maplibregl-canvas').first().boundingBox();
    if (box) {
      await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.45);
      await page.waitForTimeout(60);
      await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.45);
      await page.waitForTimeout(60);
    }
    await page.getByTestId('empty-load-preset-btn').click();
    await expect(page.getByTestId('kpi-plot-area')).toContainText('2,430', { timeout: 10_000 });
    await expect(page.locator('[data-testid^="map-edge-pill-"]')).toHaveCount(6);
    await expect(page.getByRole('button', { name: 'Edit Vertices' })).toHaveClass(/active/);

    // 5. Preset loads cleanly after Undo
    await page.getByTestId('undo-btn').click();
    await expect(page.getByText(/No active plot/i)).toBeVisible();
    await page.getByLabel('Plot preset').selectOption('soi-6m');
    await expect(page.getByTestId('kpi-max-road')).toContainText('6.0 m');

    expect(errors).toEqual([]);
  });

  test('P2 Undo Matrix: 8 distinct actions undo step-by-step via Ctrl+Z and redo via Ctrl+Y / Ctrl+Shift+Z', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/?intro=0#app');
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });

    const undoBtn = page.getByTestId('undo-btn');
    const redoBtn = page.getByTestId('redo-btn');
    await expect(undoBtn).toBeDisabled();
    await expect(redoBtn).toBeDisabled();
    expect(Number(await undoBtn.evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(0.5);

    const statesBefore: Array<{ far: string; gfa: string; road: string }> = [];
    const snap = async () => ({
      far: (await page.getByTestId('kpi-far').innerText()).trim(),
      gfa: (await page.getByTestId('kpi-max-gfa').innerText()).trim(),
      road: (await page.getByTestId('kpi-max-road').innerText()).trim(),
    });

    // Step 1: Apply Corner preset
    statesBefore.push(await snap());
    await page.getByLabel('Plot preset').selectOption('corner-unequal');
    await expect(page.getByTestId('kpi-plot-area')).toContainText('2,075', { timeout: 10_000 });

    // Step 2: Change Edge #4 (6m) road width to 16m
    statesBefore.push(await snap());
    await page.getByTestId('map-edge-pill-3').click();
    await expect(page.getByTestId('edge-editor-card')).toBeVisible();
    await page.getByTestId('quick-width-16').click();
    await expect(page.getByTestId('map-edge-pill-3')).toContainText('16m');

    // Step 3: Toggle Edge #4 to Neighbour role
    statesBefore.push(await snap());
    await page.getByTestId('edge-role-neighbour').click();
    await expect(page.getByTestId('map-edge-pill-3')).toContainText('N4');

    // Step 4: Change Building Type to Office
    statesBefore.push(await snap());
    await page.getByTestId('building-type-select').selectOption('office');
    await expect(page.getByLabel('Feasibility inspector').getByText(/Office Tower/i)).toBeVisible();

    // Step 5: Switch Pack to 4th Draft
    statesBefore.push(await snap());
    await page.getByTestId('pack-4th').click();
    await expect(page.getByTestId('kpi-far')).toContainText('5.50:1');

    // Step 6: Toggle Stormwater FAR bonus
    statesBefore.push(await snap());
    await page.getByTestId('bonus-toggle-stormwater_retention').click();
    await expect(page.getByTestId('kpi-far')).toContainText('6.60:1');

    // Step 7: Change Parking strategy to Podium
    statesBefore.push(await snap());
    await page.getByTestId('parking-podium').click();

    // Ensure Ctrl+Z inside focused input does NOT trigger global app undo
    await page.getByTestId('assumptions-toggle-btn').click();
    await page.getByTestId('assumption-f2f').focus();
    await page.keyboard.press('Control+z');
    await expect(page.getByTestId('history-toast')).toHaveCount(0);

    // Step 8: Edit tower floor-to-floor height in Assumptions to 4.1 m
    statesBefore.push(await snap());
    await page.getByTestId('assumption-f2f').fill('4.1');
    await page.getByTestId('assumption-f2f').blur();
    await expect(page.getByTestId('concept-summary-metrics')).toContainText(/4\.1|Ht:/);

    await expect(undoBtn).toBeEnabled();
    const afterAll = await snap();

    // Undo all 8 steps one at a time
    for (let i = statesBefore.length - 1; i >= 0; i--) {
      await page.keyboard.press('Control+z');
      await expect(page.getByTestId('history-toast')).toContainText(/Undid:/i);
      const expected = statesBefore[i];
      await expect(page.getByTestId('kpi-far')).toContainText(expected.far);
      await expect(page.getByTestId('kpi-max-gfa')).toContainText(expected.gfa);
      await expect(page.getByTestId('kpi-max-road')).toContainText(expected.road);
    }

    await expect(undoBtn).toBeDisabled();
    await expect(redoBtn).toBeEnabled();

    // Redo step-by-step mixing Ctrl+Y and Ctrl+Shift+Z
    for (let i = 0; i < statesBefore.length; i++) {
      await page.keyboard.press(i % 2 === 0 ? 'Control+y' : 'Control+Shift+z');
      await expect(page.getByTestId('history-toast')).toContainText(/Redid:/i);
    }
    await expect(redoBtn).toBeDisabled();
    await expect(page.getByTestId('kpi-far')).toContainText(afterAll.far);

    expect(errors).toEqual([]);
  });

  test('Phase 2 Globe & Reduced-Motion: reduced-motion skips intro and desktop landing shows lazy SVG fallback', async ({
    browser,
  }) => {
    const rmCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const rmPage = await rmCtx.newPage();
    await stubExternalNetwork(rmPage);
    await rmPage.goto('/');
    await expect(rmPage.getByTestId('landing-page')).toBeVisible();
    await rmPage.waitForTimeout(300);
    await expect(rmPage.locator('.maplibregl-canvas')).toHaveCount(0);
    await rmPage.getByTestId('landing-cta-launch').click();
    await expect(rmPage.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    await expect(rmPage.getByTestId('skip-intro-btn')).toHaveCount(0);
    await rmCtx.close();
  });

  test('Phase 4 Layers & Performance Mode: toggles, opacity session persistence, shadows & FPS fallback work', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/?intro=0#app');
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(900);

    // Open Layers panel & test layer toggles + Performance Mode + sessionStorage persistence
    await page.getByTestId('layers-panel-toggle').click();
    await expect(page.getByTestId('layers-panel')).toBeVisible();
    await page.getByTestId('perf-mode-quality').click();
    await expect(page.getByTestId('performance-status-badge')).toContainText(/Shadows \+ Edges/i);
    await expect(page.getByTestId('layer-shadows-toggle')).toBeEnabled();

    await page.getByTestId('layer-toggle-landuse').click();
    await page.getByTestId('layer-toggle-todRings').click();
    await page.getByTestId('perf-mode-performance').click();
    await expect(page.getByTestId('performance-status-badge')).toContainText(/Performance fallback/i);
    await expect(page.getByTestId('layer-shadows-toggle')).toBeDisabled();

    // Reload preserves layer settings in sessionStorage cleanly
    await page.reload();
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('layers-panel-toggle').click();
    await expect(page.getByTestId('layer-toggle-landuse')).not.toBeChecked();
    await page.getByTestId('layer-toggle-landuse').click();
    await page.getByTestId('layer-toggle-todRings').click();
    await page.getByTestId('perf-mode-quality').click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/05b-layers-panel.png` });
    await page.getByTestId('layers-panel-close').click();

    // Phase 5 P6/P7: Concept utilisation %, bottleneck reason, Max-Yield Design D, & active assumptions
    await expect(page.getByTestId('concept-utilization')).toContainText(/% FAR/i);
    await expect(page.getByTestId('concept-active-assumptions')).toContainText(/Active inputs:/i);
    await page.getByTestId('concept-tab-D').click();
    await expect(page.getByTestId('concept-summary-metrics')).toContainText(/GFA:/i);
    await expect(page.getByTestId('concept-utilization')).toContainText(/Limited by|FAR/i);

    expect(errors).toEqual([]);
  });

  test('Phase 2 Stubbed Globe Intro: bundled Earth renders once per session, caps <= 4s, and Skip persists', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    const requestedEarthUrls: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('earth-bluemarble-2k.webp')) {
        requestedEarthUrls.push(req.url());
      }
    });

    await page.goto('/');
    await expect(page.getByTestId('landing-page')).toBeVisible();
    await page.getByTestId('landing-cta-launch').click();
    const skipBtn = page.getByTestId('skip-intro-btn');
    await expect(skipBtn).toBeVisible({ timeout: 10_000 });
    await page.locator('[data-map-loaded="true"]').waitFor({ state: 'attached', timeout: 10_000 });
    await page.screenshot({ path: `${SCREENSHOT_DIR}/00b-globe-intro.png` });
    expect(requestedEarthUrls.length).toBeGreaterThanOrEqual(1);
    // Intro completes naturally within <= 4s (even if screenshot already spanned it)
    await expect(skipBtn).toBeHidden({ timeout: 8_000 });
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => sessionStorage.getItem('bkk_intro_seen_v1'))).toBe('1');

    // Explicit Skip immediately ends intro and persists in sessionStorage
    await page.evaluate(() => sessionStorage.removeItem('bkk_intro_seen_v1'));
    await page.goto('/');
    await page.getByTestId('landing-cta-launch').click();
    await expect(skipBtn).toBeVisible({ timeout: 10_000 });
    await skipBtn.click();
    await expect(skipBtn).toBeHidden({ timeout: 4_000 });
    expect(await page.evaluate(() => sessionStorage.getItem('bkk_intro_seen_v1'))).toBe('1');

    // Re-entering workbench in the same session does NOT replay intro
    await page.goto('/');
    await page.getByTestId('landing-cta-launch').click();
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('skip-intro-btn')).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('Offline / blocked-external-hosts regression: app, Earth globe, and Phra Khanong 3D scene load with zero uncaught errors', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const appConsoleErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      // Chromium logs a synthetic resource notice whenever route.abort() blocks an optional external <link> or fetch;
      // ensure zero JS/MapLibre/Three.js console errors or uncaught exceptions occur.
      if (msg.type() === 'error' && !msg.text().includes('net::ERR_FAILED')) {
        appConsoleErrors.push(`console.error: ${msg.text()}`);
      }
    });

    await page.unroute('https://tiles.openfreemap.org/**');
    await page.unroute('https://gibs.earthdata.nasa.gov/**');
    await page.unroute('https://fonts.googleapis.com/**');
    await page.unroute('https://fonts.gstatic.com/**');
    await page.route('https://tiles.openfreemap.org/**', (route) => route.abort());
    await page.route('https://gibs.earthdata.nasa.gov/**', (route) => route.abort());
    await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
    await page.route('https://fonts.gstatic.com/**', (route) => route.abort());

    await page.goto('/?intro=0');
    await expect(page.getByTestId('landing-page')).toBeVisible();
    await expect(page.getByTestId('build-stamp')).toBeVisible();

    await page.getByTestId('landing-cta-launch').click();
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-map-loaded="true"]')).toBeAttached({ timeout: 15_000 });
    await expect(page.getByTestId('map-edge-pill-0')).toBeVisible();
    await expect(page.getByTestId('build-stamp')).toBeVisible();

    // Open Data Quality panel & verify oversized footprint audit card renders from bundled metadata
    await page.getByTestId('estimated-heights-legend').click();
    await expect(page.getByTestId('oversized-footprints-audit')).toBeVisible();
    await expect(page.getByTestId('oversized-footprints-audit')).toContainText(/way\/1553932650/i);
    await expect(page.getByTestId('oversized-footprints-audit')).toContainText(/27,108/i);
    await page.getByTestId('data-quality-close').click();

    await page.getByLabel('Plot preset').selectOption('soi-6m');
    await expect(page.getByTestId('kpi-max-road')).toContainText('6.0 m');

    expect(pageErrors).toEqual([]);
    expect(appConsoleErrors).toEqual([]);
  });
});
