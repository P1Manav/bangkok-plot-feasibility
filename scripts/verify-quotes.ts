import fs from 'node:fs';
import path from 'node:path';

interface RuleLike {
  id?: string;
  label?: string;
  value?: unknown;
  applicableToCondo?: boolean;
  status?: string;
  sourceFile?: string;
  thaiExcerpt?: string;
  source?: { document?: string; clause?: string; urlOrPage?: string };
}

export function thaiDigitsToArabic(input: string): string {
  const map: Record<string, string> = {
    '๐': '0',
    '๑': '1',
    '๒': '2',
    '๓': '3',
    '๔': '4',
    '๕': '5',
    '๖': '6',
    '๗': '7',
    '๘': '8',
    '๙': '9',
  };
  return input.replace(/[๐-๙]/g, (ch) => map[ch] ?? ch);
}

const THAI_WORD_NUMBERS: Array<[RegExp, number]> = [
  [/ร้อยละเจ็ดจุดห้า|7\.5/g, 7.5],
  [/ร้อยละยี่สิบห้า/g, 25],
  [/ร้อยละสิบห้า/g, 15],
  [/ร้อยละห้าสิบ/g, 50],
  [/ร้อยละสี่สิบ/g, 40],
  [/ร้อยละสามสิบ/g, 30],
  [/ร้อยละยี่สิบ/g, 20],
  [/ร้อยละสิบ(?!ห้า)/g, 10],
  [/ร้อยละแปด/g, 8],
  [/ร้อยละหก/g, 6],
  [/ร้อยละห้า(?!สิบ)/g, 5],
  [/แปดเท่า/g, 8],
  [/สี่เท่า/g, 4],
  [/สองเท่า/g, 2],
  [/หนึ่งเท่า/g, 1],
];

export function extractQuoteNumbers(excerpt: string): number[] {
  const arabic = thaiDigitsToArabic(excerpt);
  const found = new Set<number>();

  // Match integers, decimals, and comma-formatted numbers (e.g. 10,000 / 7.5)
  const digitMatches = arabic.matchAll(/\d+(?:,\d+)*(?:\.\d+)?/g);
  for (const m of digitMatches) {
    const num = Number.parseFloat(m[0].replace(/,/g, ''));
    if (Number.isFinite(num)) found.add(num);
  }

  // Match ratio expressions like "5 : 1" or "10 ต่อ 1" -> emit numerator & computed ratio
  const ratioMatches = arabic.matchAll(/(\d+(?:\.\d+)?)\s*(?::|ต่อ)\s*(\d+(?:\.\d+)?)/g);
  for (const m of ratioMatches) {
    const a = Number.parseFloat(m[1]);
    const b = Number.parseFloat(m[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && b > 0) {
      found.add(a / b);
    }
  }

  // Match spelled Thai legal numerals (e.g. "ร้อยละหก", "ร้อยละเจ็ดจุดห้า", "สองเท่า")
  const noWs = arabic.replace(/\s+/g, '');
  for (const [pat, val] of THAI_WORD_NUMBERS) {
    if (pat.test(noWs)) found.add(val);
    pat.lastIndex = 0;
  }

  return [...found];
}

function normTier1(input: string): string {
  // Pure Unicode canonicalization (sara-am & NFC) + whitespace removal (no tone-mark stripping)
  return input.replace(/\u0E4D\u0E32/g, '\u0E33').normalize('NFC').replace(/\s+/g, '');
}

function normThaiTier2(input: string): string {
  let s = input.replace(/\u0E4D\u0E32/g, '\u0E33').normalize('NFC');
  const glyphMap: Record<string, string> = {
    '\uf70a': '่',
    '\uf70b': '้',
    '\uf70c': '๊',
    '\uf70d': '๋',
    '\uf70e': '์',
    '\uf701': 'ิ',
    '\uf702': 'ี',
    '\uf703': 'ึ',
    '\uf704': 'ื',
    '\uf710': 'ั',
    '\uf711': '็',
    '\uf712': '็',
    '\uf713': '่',
    '\uf714': '้',
  };
  for (const [k, v] of Object.entries(glyphMap)) {
    s = s.split(k).join(v);
  }
  // Remove legacy ASA PDF ASCII tone-mark digits/symbols directly after Thai glyphs
  s = s.replace(/(?<=[\u0E00-\u0E7F])[34+=>\u0007](?=[\u0E00-\u0E7F]|\s|$)/g, '');
  // Strip Thai combining tone/diacritic marks (U+0E48..U+0E4C) for legacy PDF tolerance
  s = s.replace(/[\u0E48-\u0E4C]/g, '');
  return s.replace(/\s+/g, '');
}

function loadCorpus(dataDir: string): Record<string, { tier1: string; tier2: string }> {
  const out: Record<string, { tier1: string; tier2: string }> = {};
  if (!fs.existsSync(dataDir)) {
    throw new Error(`Missing data-sources directory: ${dataDir}`);
  }
  for (const fn of fs.readdirSync(dataDir)) {
    if (!fn.endsWith('.txt')) continue;
    const raw = fs.readFileSync(path.join(dataDir, fn), 'utf8');
    out[fn] = {
      tier1: normTier1(raw),
      tier2: normThaiTier2(raw),
    };
  }
  return out;
}

export interface QuoteFailure {
  packFile: string;
  rulePath: string;
  reason: string;
  excerpt: string;
}

export interface QuoteWarning {
  packFile: string;
  rulePath: string;
  sourceFile: string;
  reason: string;
}

export function verifyPackQuotes(
  packFiles: string[],
  dataDir: string,
  autoDowngrade = false
): {
  checkedVerified: number;
  tier1Passes: number;
  warnings: QuoteWarning[];
  failures: QuoteFailure[];
  downgraded: number;
} {
  const corpus = loadCorpus(dataDir);
  const failures: QuoteFailure[] = [];
  const warnings: QuoteWarning[] = [];
  let checkedVerified = 0;
  let tier1Passes = 0;
  let downgraded = 0;

  for (const relPack of packFiles) {
    const absPack = path.resolve(relPack);
    const pack = JSON.parse(fs.readFileSync(absPack, 'utf8')) as {
      rules: Record<string, RuleLike>;
      bonuses: RuleLike[];
      buildingTypes: Array<Record<string, unknown>>;
    };
    let dirty = false;

    const verifyEntry = (rulePath: string, entry: RuleLike) => {
      if (entry.status !== 'verified') return;
      checkedVerified++;
      const excerpt = (entry.thaiExcerpt ?? '').trim();
      if (!excerpt) {
        failures.push({
          packFile: relPack,
          rulePath,
          reason: 'Missing thaiExcerpt for verified rule',
          excerpt: '',
        });
        if (autoDowngrade) {
          entry.status = 'unverified';
          downgraded++;
          dirty = true;
        }
        return;
      }
      if (excerpt.includes('...') || excerpt.includes('…')) {
        failures.push({
          packFile: relPack,
          rulePath,
          reason: 'Excerpt contains elision ("...") instead of contiguous primary text',
          excerpt,
        });
        if (autoDowngrade) {
          entry.status = 'unverified';
          downgraded++;
          dirty = true;
        }
        return;
      }

      // 1. Two-tier text match (Tier 1 = strict NFC+whitespace, Tier 2 = warning for legacy tone-mark stripping)
      const qTier1 = normTier1(excerpt);
      const qTier2 = normThaiTier2(excerpt);
      const candidates = entry.sourceFile ? [entry.sourceFile] : Object.keys(corpus);
      let matchedTier: 1 | 2 | 0 = 0;
      let matchedFile = '';
      for (const sf of candidates) {
        const entryCorpus = corpus[sf];
        if (!entryCorpus) continue;
        if (entryCorpus.tier1.includes(qTier1)) {
          matchedTier = 1;
          matchedFile = sf;
          break;
        }
        if (entryCorpus.tier2.includes(qTier2)) {
          matchedTier = 2;
          matchedFile = sf;
        }
      }

      if (matchedTier === 0) {
        failures.push({
          packFile: relPack,
          rulePath,
          reason: `Quote not found verbatim in ${entry.sourceFile ?? 'data-sources/*.txt'}`,
          excerpt: excerpt.slice(0, 120),
        });
        if (autoDowngrade) {
          entry.status = 'unverified';
          downgraded++;
          dirty = true;
        }
        return;
      }

      // 2. Numeric value check against parsed numbers in quote (including Thai digits ๐-๙ & ratios)
      if (typeof entry.value === 'number' && Number.isFinite(entry.value)) {
        const isIneligibleBonusSentinel =
          rulePath.startsWith('bonuses.') &&
          entry.value === 0 &&
          entry.applicableToCondo === false;
        if (!isIneligibleBonusSentinel) {
          const parsedNums = extractQuoteNumbers(excerpt);
          const v = entry.value;
          const pctEquivalent = v > 0 && v < 1 ? v * 100 : null;
          const valueMatched = parsedNums.some(
            (n) =>
              Math.abs(n - v) < 1e-4 ||
              (pctEquivalent !== null && Math.abs(n - pctEquivalent) < 1e-4)
          );
          if (!valueMatched) {
            failures.push({
              packFile: relPack,
              rulePath,
              reason: `Rule value ${v} not confirmed in quote numbers [${parsedNums.join(', ')}]`,
              excerpt: excerpt.slice(0, 120),
            });
            if (autoDowngrade) {
              entry.status = 'unverified';
              downgraded++;
              dirty = true;
            }
            return;
          }
        }
      }

      if (matchedTier === 1) {
        tier1Passes++;
      } else {
        warnings.push({
          packFile: relPack,
          rulePath,
          sourceFile: matchedFile,
          reason: 'Matched only via Tier-2 tone-mark / legacy ASA glyph normalization',
        });
      }
    };

    for (const [k, v] of Object.entries(pack.rules)) {
      if (v && typeof v === 'object') verifyEntry(`rules.${k}`, v);
    }
    for (const b of pack.bonuses ?? []) {
      verifyEntry(`bonuses.${b.id ?? 'unknown'}`, b);
    }
    for (const bt of pack.buildingTypes ?? []) {
      const btId = String(bt['id'] ?? 'unknown');
      for (const [k, v] of Object.entries(bt)) {
        if (v && typeof v === 'object' && 'status' in v) {
          verifyEntry(`buildingTypes.${btId}.${k}`, v as RuleLike);
        }
      }
    }

    if (dirty && autoDowngrade) {
      fs.writeFileSync(absPack, JSON.stringify(pack, null, 2) + '\n', 'utf8');
    }
  }

  return { checkedVerified, tier1Passes, warnings, failures, downgraded };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith('verify-quotes.ts');
if (isMain) {
  const autoDowngrade = process.argv.includes('--fix');
  const packs = ['rules/plan2013.json', 'rules/plan4thDraft.json', 'rules/plan4thDraftWest.json'];
  const res = verifyPackQuotes(packs, path.resolve('data-sources'), autoDowngrade);
  console.log(
    `[verify-quotes] Checked ${res.checkedVerified} verified rules (${res.tier1Passes} strict Tier-1 passes, ${res.warnings.length} Tier-2 warnings, ${res.failures.length} failure(s))` +
      (autoDowngrade ? `, downgraded ${res.downgraded} to unverified` : '')
  );
  if (res.warnings.length > 0) {
    console.warn(`[verify-quotes] Tier-2 warnings (${res.warnings.length} legacy-PDF tone/glyph matches):`);
    for (const w of res.warnings) {
      console.warn(`  WARN ${w.packFile} :: ${w.rulePath} (${w.sourceFile}) -> ${w.reason}`);
    }
  }
  if (res.failures.length > 0) {
    for (const f of res.failures) {
      console.error(`  FAIL ${f.packFile} :: ${f.rulePath} -> ${f.reason} | "${f.excerpt}"`);
    }
    process.exit(1);
  }
}
