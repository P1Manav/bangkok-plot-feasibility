import { execSync } from 'node:child_process';
import { chromium } from '@playwright/test';

const URL = process.env.LIVE_URL || 'https://bangkok-plot-feasibility-seven.vercel.app';
const FAIL_ERRORS = [];

function resolveExpectedSha() {
  if (process.env.EXPECTED_SHA) return process.env.EXPECTED_SHA.trim().slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim().slice(0, 7);
  } catch {
    return null;
  }
}

async function run() {
  const expectedSha = resolveExpectedSha();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  page.on('console', (msg) => {
    if (msg.type() === 'error') FAIL_ERRORS.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    FAIL_ERRORS.push(`pageerror: ${err.message}`);
  });

  const resp = await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (!resp || resp.status() >= 400) {
    throw new Error(`HTTP ${resp ? resp.status() : 'no response'} loading ${URL}`);
  }

  const landingStamp = await page.getByTestId('build-stamp').innerText();
  if (expectedSha && !landingStamp.includes(expectedSha)) {
    throw new Error(`Landing build-stamp mismatch: got "${landingStamp}", expected SHA "${expectedSha}"`);
  }

  const cta = page.getByTestId('landing-cta-launch');
  if ((await cta.count()) > 0 && (await cta.isVisible())) {
    await cta.click();
  }

  await page.waitForSelector('[data-testid="kpi-plot-area"]', { timeout: 20000 });
  await page.waitForSelector('canvas', { timeout: 20000 });

  const workbenchStamp = await page.getByTestId('build-stamp').innerText();
  if (expectedSha && !workbenchStamp.includes(expectedSha)) {
    throw new Error(`Workbench build-stamp mismatch: got "${workbenchStamp}", expected SHA "${expectedSha}"`);
  }

  const canvasBox = await page.locator('canvas').first().boundingBox();
  if (!canvasBox || canvasBox.width < 200 || canvasBox.height < 200) {
    throw new Error(`Canvas did not size cleanly: ${JSON.stringify(canvasBox)}`);
  }

  // Test interactive controls on live build: 4th draft toggle & Data Quality panel if present
  await page.getByTestId('pack-4th').click();
  await page.waitForTimeout(300);
  const farText = await page.getByTestId('kpi-far').innerText();
  if (!/5\.50|6\.8/.test(farText)) {
    console.warn(`[smoke-live] Unexpected FAR text on 4th draft: ${farText}`);
  }

  const dqBtn = page.getByTestId('data-quality-toggle');
  if ((await dqBtn.count()) > 0 && (await dqBtn.isVisible())) {
    await dqBtn.click();
    await page.waitForSelector('[data-testid="data-quality-panel"]', { timeout: 5000 });
  }

  if (FAIL_ERRORS.length > 0) {
    throw new Error(`Runtime errors detected:\n${FAIL_ERRORS.join('\n')}`);
  }

  console.log(`[smoke-live] OK ${URL} (HTTP ${resp.status()}, stamp=${workbenchStamp}, canvas ${Math.round(canvasBox.width)}x${Math.round(canvasBox.height)}, FAR=${farText}, 0 console errors)`);
  await browser.close();
}

run().catch((err) => {
  console.error('[smoke-live] FAILED:', err);
  process.exit(1);
});
