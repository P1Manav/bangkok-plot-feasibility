import { fromUrl } from 'geotiff';
import fs from 'node:fs';
import path from 'node:path';
import proj4 from 'proj4';

const URL_25D =
  'https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_2PjBfguk1SU.tif';
const UTM47N = '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';

// Covers entire Phra Khanong site bbox (100.592..100.622 E, 13.681..13.710 N)
const STUDY_MIN_X = 672100;
const STUDY_MAX_X = 675500;
const STUDY_MIN_Y = 1513000;
const STUDY_MAX_Y = 1516500;

async function main() {
  const outPath = path.resolve('data-sources', 'google_25d_phra_khanong.json');
  const tiff = await fromUrl(URL_25D);
  const imgCount = await tiff.getImageCount();
  const baseImg = await tiff.getImage(0);
  const [ox, oy] = baseImg.getOrigin();
  const [rx0, ry0] = baseImg.getResolution();
  const w0 = baseImg.getWidth();
  const h0 = baseImg.getHeight();

  // Pick the finest overview with 1.0–2.0 m resolution (fallback to native 0.5 m)
  let targetIdx = 0;
  let img = baseImg;
  for (let i = 0; i < imgCount; i++) {
    const cand = i === 0 ? baseImg : await tiff.getImage(i);
    const cw = cand.getWidth();
    const cres = rx0 * (w0 / cw);
    console.log(`  IFD ${i}: ${cw}x${cand.getHeight()} (res=${cres.toFixed(2)} m)`);
    if (cw >= 5000 && cw < img.getWidth()) {
      targetIdx = i;
      img = cand;
    }
  }
  const w = img.getWidth();
  const h = img.getHeight();
  const rx = rx0 * (w0 / w);
  const ry = ry0 * (h0 / h);

  const px0 = Math.max(0, Math.floor((STUDY_MIN_X - ox) / rx));
  const px1 = Math.min(w, Math.ceil((STUDY_MAX_X - ox) / rx));
  const py0 = Math.max(0, Math.floor((STUDY_MAX_Y - oy) / ry));
  const py1 = Math.min(h, Math.ceil((STUDY_MIN_Y - oy) / ry));

  console.log(
    `Reading COG overview idx=${targetIdx} (res=${rx.toFixed(2)}m) window [${px0},${py0}]..[${px1},${py1}] (${px1 - px0}x${py1 - py0} px)...`
  );

  const rasters = await img.readRasters({ window: [px0, py0, px1, py1], interleave: false });
  const heights = rasters[1] as Float32Array;
  const presence = rasters[2] as Float32Array;

  const sitePath = path.resolve('public', 'data', 'site.geojson');
  const site = JSON.parse(fs.readFileSync(sitePath, 'utf8')) as {
    features: Array<{ properties: Record<string, unknown>; geometry: { coordinates: number[][][] } }>;
  };

  const winW = px1 - px0;
  const winH = py1 - py0;
  const map: Record<string, { heightM: number; presence: number }> = {};

  for (const f of site.features) {
    const id = String(f.properties['id'] ?? '');
    const ring = f.geometry.coordinates[0];
    if (!id || !ring || ring.length < 3) continue;

    let minUx = Infinity, minUy = Infinity, maxUx = -Infinity, maxUy = -Infinity;
    for (const [lon, lat] of ring) {
      const [ux, uy] = proj4('EPSG:4326', UTM47N, [lon, lat]) as [number, number];
      if (ux < minUx) minUx = ux;
      if (uy < minUy) minUy = uy;
      if (ux > maxUx) maxUx = ux;
      if (uy > maxUy) maxUy = uy;
    }

    const bx0 = Math.max(0, Math.floor((minUx - ox) / rx) - px0);
    const bx1 = Math.min(winW - 1, Math.floor((maxUx - ox) / rx) - px0);
    const by0 = Math.max(0, Math.floor((maxUy - oy) / ry) - py0);
    const by1 = Math.min(winH - 1, Math.floor((minUy - oy) / ry) - py0);

    const vals: number[] = [];
    let bestPres = 0;
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        const idx = y * winW + x;
        const p = presence[idx];
        const hv = heights[idx];
        if (p >= 0.25 && Number.isFinite(hv) && hv >= 2.2 && hv <= 250) {
          vals.push(hv);
          if (p > bestPres) bestPres = p;
        }
      }
    }

    if (vals.length > 0) {
      vals.sort((a, b) => a - b);
      // Use 80th percentile to capture full roof height without single-pixel tower glint noise
      const p80 = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.8))];
      map[id] = {
        heightM: Math.round(p80 * 10) / 10,
        presence: Math.round(bestPres * 100) / 100,
      };
    }
  }

  fs.writeFileSync(
    outPath,
    JSON.stringify({
      source: 'Google Open Buildings 2.5D Temporal (2023-06-30, CC BY 4.0)',
      tileUrl: URL_25D,
      matchedCount: Object.keys(map).length,
      totalBuildings: site.features.length,
      heightsById: map,
    }),
    'utf8'
  );
  console.log(`Saved ${Object.keys(map).length}/${site.features.length} Google 2.5D building heights -> ${outPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
