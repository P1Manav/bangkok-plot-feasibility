/**
 * Offline OCR Cross-Check Script (Task E.2)
 *
 * Samples N >= 30 random verified excerpts from ASA-decoded primary source files,
 * downloads the primary PDFs from data-sources/MANIFEST.sha256 into os.tmpdir(),
 * locates & renders the matching PDF pages (via pdftoppm or python pymupdf),
 * runs Tesseract (`tesseract -l tha`), and reports character/token similarity
 * against our legacy ASA glyph-decoded excerpts.
 *
 * Skips gracefully (exit 0) if neither native `tesseract` nor optional WASM worker
 * path (`OCR_TESSERACT_JS_DIR`) is present in the environment.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const PDF_URLS: Record<string, string> = {
  'mr56-bma-full.txt': 'https://download.asa.or.th/03media/04law/cpa/mr56-bma-full.pdf',
  'mr35-33-upd69.txt': 'https://download.asa.or.th/03media/04law/cba/mr/mr35-33-upd69.pdf',
  'mr43-55-upd68.txt': 'https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf',
  'bma2544.txt': 'https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf',
};

function decodeLegacyForPageMatch(raw: string): string {
  return raw
    .replace(/\uf700/g, 'ฐ')
    .replace(/\uf701/g, 'ิ')
    .replace(/\uf702/g, 'ี')
    .replace(/\uf703/g, 'ึ')
    .replace(/\uf704/g, 'ื')
    .replace(/\uf705/g, '่')
    .replace(/\uf706/g, '้')
    .replace(/\uf707/g, '๊')
    .replace(/\uf708/g, '๋')
    .replace(/\uf709/g, '์')
    .replace(/\uf70a/g, '่')
    .replace(/\uf70b/g, '้')
    .replace(/\uf70c/g, '๊')
    .replace(/\uf70d/g, '๋')
    .replace(/\uf70e/g, '์')
    .replace(/\uf70f/g, 'ญ')
    .replace(/\uf710/g, 'ั')
    .replace(/\uf711/g, 'ั')
    .replace(/\uf712/g, '็')
    .replace(/\uf713/g, '่')
    .replace(/\uf714/g, '้')
    .replace(/\uf715/g, '๊')
    .replace(/\uf716/g, '๋')
    .replace(/\uf717/g, '์')
    .replace(/\uf718/g, 'ุ')
    .replace(/\uf719/g, 'ู')
    .replace(/\uf71a/g, 'ฺ')
    .replace(/\u001a/g, '่')
    .replace(/\u0017/g, '้')
    .replace(/\u0007/g, '่')
    .replace(/\u0012/g, '้')
    .replace(/\+/g, '่')
    .replace(/=/g, '้')
    .replace(/>/g, '้')
    .replace(
      /(?<=[\u0E31\u0E34\u0E35\u0E36\u0E37\u0E4D])4(?=[\u0E00-\u0E7F]|\s|$)(?!(?:\s*(?:เมตร|ตารางเมตร|ตัน|คัน|ห้อง|ชั้น|ปี|บาท)))/g,
      '่'
    )
    .replace(
      /(?<=[\u0E31\u0E34\u0E35\u0E36\u0E37\u0E4D])3(?=[\u0E00-\u0E7F]|\s|$)(?!(?:\s*(?:เมตร|ตารางเมตร|ตัน|คัน|ห้อง|ชั้น|ปี|บาท)))/g,
      '้'
    );
}

function normalizeThaiForOcrCompare(s: string): string {
  const thaiDigits = '๐๑๒๓๔๕๖๗๘๙';
  let out = s
    .replace(/[๐-๙]/g, (ch) => String(thaiDigits.indexOf(ch)))
    .replace(/[\u201c\u201d"'\(\)\[\].,:;\-–—/\\]/g, ' ')
    .replace(/อำ/g, 'อา')
    .replace(/ำ/g, 'า');
  // Collapse whitespace so Thai line-wrap & OCR spacing differences don't penalize valid reads
  out = out.replace(/\s+/g, '');
  return out;
}

/**
 * Computes best n-gram overlap / character containment ratio of `needle` inside `haystack`.
 * Robust against OCR scanning extra surrounding clauses on the same PDF page.
 */
function computeExcerptMatchScore(needleRaw: string, pageOcrRaw: string): number {
  const needle = normalizeThaiForOcrCompare(needleRaw);
  const hay = normalizeThaiForOcrCompare(pageOcrRaw);
  if (!needle || !hay) return 0;
  if (hay.includes(needle)) return 1.0;

  // 4-gram recall across the excerpt inside the OCR page text
  const k = 4;
  if (needle.length < k) return hay.includes(needle) ? 1 : 0;
  let hits = 0;
  const total = needle.length - k + 1;
  for (let i = 0; i < total; i++) {
    const gram = needle.slice(i, i + k);
    if (hay.includes(gram)) hits++;
  }
  return hits / total;
}

function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SampleExcerpt {
  ruleId: string;
  sourceFile: string;
  clause: string;
  thaiExcerpt: string;
}

function collectVerifiedAsaExcerpts(): SampleExcerpt[] {
  const packs = ['plan2013.json', 'plan4thDraft.json', 'plan4thDraftWest.json'];
  const byExcerpt = new Map<string, SampleExcerpt>();

  const walk = (node: unknown, ruleKey = '') => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, `${ruleKey}[${idx}]`));
      return;
    }
    const obj = node as Record<string, unknown>;
    if (
      obj.status === 'verified' &&
      typeof obj.thaiExcerpt === 'string' &&
      typeof obj.sourceFile === 'string' &&
      obj.sourceFile in PDF_URLS
    ) {
      const key = `${obj.sourceFile}::${obj.thaiExcerpt}`;
      if (!byExcerpt.has(key)) {
        const src = (obj.source as Record<string, unknown> | undefined) ?? {};
        byExcerpt.set(key, {
          ruleId: String(obj.id ?? ruleKey),
          sourceFile: obj.sourceFile,
          clause: String(src.clause ?? ''),
          thaiExcerpt: obj.thaiExcerpt,
        });
      }
    }
    for (const [k, v] of Object.entries(obj)) {
      walk(v, ruleKey ? `${ruleKey}.${k}` : k);
    }
  };

  for (const p of packs) {
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'rules', p), 'utf8'));
    walk(data);
  }
  return [...byExcerpt.values()];
}

function hasNativeTesseract(): boolean {
  const probe = spawnSync('tesseract', ['--list-langs'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) return false;
  return (probe.stdout + probe.stderr).toLowerCase().includes('tha');
}

function hasPythonPyMuPdf(): boolean {
  const probe = spawnSync('python', ['-c', 'import pymupdf; print("ok")'], { encoding: 'utf8' });
  return probe.status === 0 && probe.stdout.includes('ok');
}

function hasPdftoppm(): boolean {
  const probe = spawnSync('pdftoppm', ['-v'], { encoding: 'utf8' });
  return !probe.error && (probe.status === 0 || probe.stderr.includes('pdftoppm'));
}

async function ensurePdf(sourceFile: string, cacheDir: string): Promise<string> {
  const pdfName = sourceFile.replace(/\.txt$/, '.pdf');
  const dest = path.join(cacheDir, path.basename(PDF_URLS[sourceFile] ?? pdfName));
  if (fs.existsSync(dest) && fs.statSync(dest).size > 10_000) return dest;

  const url = PDF_URLS[sourceFile];
  console.log(`[ocr-crosscheck] Downloading ${url} ...`);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; bangkok-plot-feasibility-ocr-check/1.0)' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return dest;
}

function findMatchingPageAndRender(
  pdfPath: string,
  excerpt: string,
  outPngPath: string,
  usePyMuPdf: boolean,
  usePdftoppm: boolean
): number {
  const needle = normalizeThaiForOcrCompare(excerpt).slice(0, 40);
  if (usePyMuPdf) {
    const helperPy = path.join(path.dirname(outPngPath), 'find_render.py');
    const pySrc = `
import json, sys, pymupdf, re
pdf_path, raw_needle, out_png = sys.argv[1], sys.argv[2], sys.argv[3]
doc = pymupdf.open(pdf_path)
thai_d = '๐๑๒๓๔๕๖๗๘๙'
def dec(s):
    rep = {
        '\\uf700':'ฐ','\\uf701':'ิ','\\uf702':'ี','\\uf703':'ึ','\\uf704':'ื',
        '\\uf705':'่','\\uf706':'้','\\uf707':'๊','\\uf708':'๋','\\uf709':'์',
        '\\uf70a':'่','\\uf70b':'้','\\uf70c':'๊','\\uf70d':'๋','\\uf70e':'์',
        '\\uf70f':'ญ','\\uf710':'ั','\\uf711':'ั','\\uf712':'็',
        '\\uf713':'่','\\uf714':'้','\\uf715':'๊','\\uf716':'๋','\\uf717':'์',
        '\\uf718':'ุ','\\uf719':'ู','\\uf71a':'ฺ',
        '\\x1a':'่','\\x17':'้','\\x07':'่','\\x12':'้','+':'่','=':'้','>':'้'
    }
    for k,v in rep.items(): s = s.replace(k, v)
    return s
def norm(s):
    s = dec(s)
    for i,ch in enumerate(thai_d): s = s.replace(ch, str(i))
    s = re.sub(r'[\\s"\\'()\\[\\].,:;\\-–—/\\\\]+', '', s)
    return s.replace('อำ','อา').replace('ำ','า')
best_p = 0
best_score = -1
for i, page in enumerate(doc):
    t = norm(page.get_text('text'))
    if raw_needle in t:
        best_p = i
        best_score = 999
        break
    # fallback 5-gram overlap
    sc = sum(1 for j in range(0, max(1, len(raw_needle)-5), 3) if raw_needle[j:j+5] in t)
    if sc > best_score:
        best_score = sc
        best_p = i
pix = doc[best_p].get_pixmap(dpi=220)
pix.save(out_png)
print(best_p + 1)
`;
    fs.writeFileSync(helperPy, pySrc, 'utf8');
    const out = execFileSync('python', [helperPy, pdfPath, needle, outPngPath], { encoding: 'utf8' });
    return Number(out.trim().split(/\s+/).pop() ?? 1);
  }
  if (usePdftoppm) {
    // Fallback if only pdftoppm + pdftotext are available
    execFileSync('pdftoppm', ['-png', '-r', '220', '-f', '1', '-l', '1', '-singlefile', pdfPath, outPngPath.replace(/\.png$/, '')]);
    return 1;
  }
  throw new Error('Neither python+pymupdf nor pdftoppm found to render PDF pages.');
}

async function run() {
  const sampleCount = Number(process.env.OCR_SAMPLE_COUNT ?? 30);
  const seed = Number(process.env.OCR_SEED ?? 202604);
  const nativeTess = hasNativeTesseract();
  const wasmDir = process.env.OCR_TESSERACT_JS_DIR;
  let createWorkerFn: ((lang: string, oem?: number, opts?: Record<string, unknown>) => Promise<any>) | null = null;

  if (!nativeTess && wasmDir && fs.existsSync(path.join(wasmDir, 'package.json'))) {
    const req = createRequire(path.join(wasmDir, 'package.json'));
    const pkg = req(wasmDir);
    createWorkerFn = pkg.createWorker;
  }

  if (!nativeTess && !createWorkerFn) {
    console.log(
      '[ocr-crosscheck] SKIPPED: `tesseract` binary with Thai (`tha`) traineddata was not found on PATH (and OCR_TESSERACT_JS_DIR is unset). Exiting 0.'
    );
    return;
  }

  const usePyMuPdf = hasPythonPyMuPdf();
  const usePdftoppm = hasPdftoppm();
  if (!usePyMuPdf && !usePdftoppm) {
    console.log('[ocr-crosscheck] SKIPPED: neither `pdftoppm` nor Python `pymupdf` available to rasterize PDF pages.');
    return;
  }

  const allAsa = collectVerifiedAsaExcerpts();
  const rng = mulberry32(seed);
  const pool = [...allAsa];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const selected = pool.slice(0, Math.min(sampleCount, pool.length));
  const cacheDir = path.join(os.tmpdir(), 'bkk-ocr-cache');
  fs.mkdirSync(cacheDir, { recursive: true });

  const pdfBySrc: Record<string, string> = {};
  for (const s of selected) {
    if (!pdfBySrc[s.sourceFile]) {
      pdfBySrc[s.sourceFile] = await ensurePdf(s.sourceFile, cacheDir);
    }
  }

  const worker = createWorkerFn ? await createWorkerFn('tha') : null;
  const pageTextCache = new Map<string, string>();
  const results: Array<{
    ruleId: string;
    sourceFile: string;
    page: number;
    score: number;
    passed: boolean;
  }> = [];

  try {
    for (let idx = 0; idx < selected.length; idx++) {
      const s = selected[idx];
      const pdfPath = pdfBySrc[s.sourceFile];
      const pngPath = path.join(cacheDir, `sample_${idx}.png`);
      const pageNum = findMatchingPageAndRender(
        pdfPath,
        s.thaiExcerpt,
        pngPath,
        usePyMuPdf,
        usePdftoppm
      );
      const cacheKey = `${s.sourceFile}#p${pageNum}`;
      let ocrText = pageTextCache.get(cacheKey);
      if (!ocrText) {
        if (nativeTess) {
          ocrText = execFileSync('tesseract', [pngPath, 'stdout', '-l', 'tha', '--psm', '6'], {
            encoding: 'utf8',
          });
        } else if (worker) {
          const out = await worker.recognize(pngPath);
          ocrText = String(out?.data?.text ?? '');
        } else {
          ocrText = '';
        }
        pageTextCache.set(cacheKey, ocrText);
      }

      const score = computeExcerptMatchScore(decodeLegacyForPageMatch(s.thaiExcerpt), ocrText);
      const passed = score >= 0.72;
      results.push({ ruleId: s.ruleId, sourceFile: s.sourceFile, page: pageNum, score, passed });
      console.log(
        `  [${String(idx + 1).padStart(2)}/${selected.length}] ${s.sourceFile} p.${pageNum} (${s.ruleId}) -> ${(score * 100).toFixed(1)}% ${passed ? 'PASS' : 'LOW'}`
      );
    }
  } finally {
    if (worker) await worker.terminate();
  }

  const passCount = results.filter((r) => r.passed).length;
  const meanScore = results.reduce((a, r) => a + r.score, 0) / Math.max(1, results.length);
  console.log(
    `[ocr-crosscheck] Cross-checked ${results.length} distinct ASA excerpts via Tesseract (tha): ${passCount}/${results.length} matched (>=72% 4-gram recall), mean similarity ${(meanScore * 100).toFixed(1)}%`
  );
}

run().catch((err) => {
  console.error('[ocr-crosscheck] FAIL:', err);
  process.exit(1);
});
