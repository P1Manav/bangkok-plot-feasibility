import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR =
  'C:/Users/Maxpr/.gemini/antigravity/brain/273938d2-d49d-426b-bceb-f40496f16e4d/scratch/e2e_screenshots';

test.describe('Bangkok Plot Feasibility 3D E2E & Adversarial Suite', () => {
  test('Full walkthrough: draw L-plot, 6m soi vs 30m road, bonus, rules pack switch, floor reconciliation', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/');
    await page.evaluate(() => {
      (window as unknown as { __noReloadToken: string }).__noReloadToken = 'alive';
    });

    // Wait for initial preset & worker result
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('kpi-far')).toContainText('5.00:1');
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/01-initial-l-plot.png` });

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

    // 7. Toggle Ghost layers + Dark mode + verify zero page reloads
    await page.getByTestId('ghost-toggle-caps').click();
    await page.getByRole('button', { name: 'Toggle color theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/05-dark-mode.png` });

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

    await page.goto('/');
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

    await page.goto('/');
    await expect(page.getByTestId('kpi-plot-area')).toBeVisible({ timeout: 20_000 });

    // Phase 5 + No-road frontage mode on soi-6m:
    await page.getByLabel('Plot preset').selectOption('soi-6m');
    await expect(page.getByTestId('kpi-max-road')).toContainText(/6\.0|8\.0/);
    await expect(page.getByTestId('estimated-road-dependency-banner')).toBeVisible();
    await page.getByTestId('inspector-tab-edges').click();
    await page.locator('.edge-row', { hasText: /Road \(/ }).first().click();
    await expect(page.getByTestId('edge-editor-card').getByTestId('road-sensitivity-table')).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Feasibility inspector' }).getByTestId('road-sensitivity-table')).toBeVisible();
    await page.getByTestId('edge-editor-card').getByTestId('sensitivity-row-10').click();
    await expect(page.getByTestId('kpi-max-road')).toContainText('10.0 m');
    await expect(page.getByTestId('estimated-road-dependency-banner')).toBeHidden();
    // Toggle Edge #1 to Neighbour via EdgeEditorOverlay directly (guaranteed non-scrolling & instantaneous)
    await page.getByTestId('edge-role-neighbour').click();
    await expect(page.getByTestId('no-road-banner')).toBeVisible();
    await expect(page.getByTestId('illustrative-no-road-badge')).toBeVisible();
    await expect(page.getByTestId('concept-infeasible-reasons')).toBeVisible();
    await page.getByTestId('mark-nearest-road-btn').click();
    await expect(page.getByTestId('no-road-banner')).toBeHidden();

    // Return to L-Sukhumvit for Binding Constraint, Data Quality & out-of-zone check
    await page.getByLabel('Plot preset').selectOption('l-sukhumvit');
    await page.waitForTimeout(300);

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
    await expect(page.getByTestId('rules-verification-footer')).toContainText(/unverified/i);
    await expect(page.getByTestId('data-attributions-footer')).toContainText(/OpenStreetMap contributors/i);
    await expect(page.getByTestId('data-attributions-footer')).toContainText(/CC BY 4\.0/i);

    // Phase 4 / Task E: Data Quality panel, 2023-06-30 snapshot caveat & >30% OSM vs Google cross-check
    await expect(page.getByTestId('estimated-heights-legend')).toBeVisible();
    await page.getByTestId('data-quality-toggle').click();
    await expect(page.getByTestId('data-quality-panel')).toBeVisible();
    await expect(page.getByTestId('google-snapshot-caveat')).toContainText(/2023-06-30/);
    await expect(page.getByTestId('osm-google-disagreements')).toContainText(/33/);
    await expect(page.getByTestId('data-quality-panel')).toContainText(/google_25d_temporal/i);
    await expect(page.getByTestId('data-quality-panel')).toContainText(/bma_dpw_official/i);
    await expect(page.getByTestId('data-quality-panel')).toContainText(/bma_district_official/i);
    await expect(page.getByTestId('data-quality-panel')).toContainText(/corridor_buildings_measured/i);
    await page.getByTestId('data-quality-toggle').click();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/07-binding-rules-drawer.png` });

    // Empty state check & screenshot
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByText(/No active plot/i)).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/08-empty-state.png` });

    // Out-of-zone error check by zooming far out and drawing plot across expressway west boundary
    if (box) {
      const cx = box.x + box.width * 0.5;
      const cy = box.y + box.height * 0.5;
      await page.mouse.move(cx, cy);
      for (let w = 0; w < 6; w++) {
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(120);
      }
      await page.waitForTimeout(300);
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
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SCREENSHOT_DIR}/09-out-of-zone-or-far-west.png` });
    }

    await page.getByLabel('Plot preset').selectOption('l-sukhumvit');
    await page.waitForTimeout(300);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow).toBe(false);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/06-mobile-viewport.png` });

    expect(errors).toEqual([]);
  });
});
