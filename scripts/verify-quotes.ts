import fs from 'node:fs';
import path from 'node:path';

interface RuleLike {
  id?: string;
  label?: string;
  value?: unknown;
  applicableToCondo?: boolean;
  status?: string;
  matchTier?: 'strict' | 'lenient';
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

export function arabicDigitsToThai(input: string): string {
  const map: Record<string, string> = {
    '0': '๐',
    '1': '๑',
    '2': '๒',
    '3': '๓',
    '4': '๔',
    '5': '๕',
    '6': '๖',
    '7': '๗',
    '8': '๘',
    '9': '๙',
  };
  return input.replace(/[0-9]/g, (ch) => map[ch] ?? ch);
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

  // Match ratio expressions like "5 : 1" or "10 ต่อ 1" -> emit computed ratio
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

/**
 * Losslessly decodes legacy ASA PDF font / PUA encodings while preserving every Thai tone mark
 * (`่ ้ ๊ ๋ ์`). Does NOT strip tone marks.
 */
export function decodeLegacyAsaGlyphs(input: string, sourceFile?: string): string {
  let s = input;
  const puaMap: Record<string, string> = {
    '\uf701': 'ิ',
    '\uf702': 'ี',
    '\uf703': 'ึ',
    '\uf704': 'ื',
    '\uf705': '่',
    '\uf706': '้',
    '\uf70a': '่',
    '\uf70b': '้',
    '\uf70c': '๊',
    '\uf70d': '๋',
    '\uf70e': '์',
    '\uf710': 'ั',
    '\uf711': '็',
    '\uf712': '็',
    '\uf713': '่',
    '\uf714': '้',
  };
  for (const [k, v] of Object.entries(puaMap)) {
    s = s.split(k).join(v);
  }

  // File-exact control glyphs used by legacy ASA PDF fonts (discovered by inspecting raw bytes)
  if (sourceFile === 'bma2544.txt') {
    s = s.split('\u0017').join('่').split('\u0012').join('้');
  } else if (sourceFile === 'mr35-33-upd69.txt') {
    s = s.split('\u0017').join('้').split('\u001a').join('่');
  } else {
    s = s.split('\u001a').join('่').split('\u0012').join('้').split('\u0017').join('้');
  }

  // Legacy ASA ASCII tone-mark substitutions immediately after Thai glyphs (tone marks preserved!)
  s = s.replace(/(?<=[\u0E00-\u0E7F])\u0007(?=[\u0E00-\u0E7F]|\s|$)/g, '่');
  s = s.replace(/(?<=[\u0E00-\u0E7F])>(?=[\u0E00-\u0E7F]|\s|$)/g, '้');
  s = s.replace(/(?<=[\u0E00-\u0E7F])\+(?=[\u0E00-\u0E7F]|\s|$)/g, '่');
  s = s.replace(/(?<=[\u0E00-\u0E7F])=(?=[\u0E00-\u0E7F]|\s|$)/g, '้');
  if (!sourceFile || sourceFile === 'mr35-33-upd69.txt') {
    s = s.replace(/(?<=[\u0E00-\u0E7F])4(?=[\u0E00-\u0E7F]|\s|$)/g, '่');
    s = s.replace(/(?<=[\u0E00-\u0E7F])3(?=[\u0E00-\u0E7F]|\s|$)/g, '้');
  }

  // Normalize decomposed nikhahit + tone + sara-aa (`ํ` + tone? + `า` -> tone? + `ำ`) and NFC
  s = s.replace(/\u0E4D([\u0E48-\u0E4C]?)\u0E32/g, '$1\u0E33');
  return s.normalize('NFC');
}

function normTier1(input: string, sourceFile?: string): string {
  return decodeLegacyAsaGlyphs(input, sourceFile).replace(/\s+/g, '');
}

function normThaiTier2(input: string, sourceFile?: string): string {
  return normTier1(input, sourceFile).replace(/[\u0E48-\u0E4C]/g, '');
}

interface CorpusDoc {
  tier1: string;
  tier2: string;
  sectionsTier1: Map<string, string[]>;
  sectionsTier2: Map<string, string[]>;
}

function buildClauseSections(rawDecoded: string, normFn: (s: string) => string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  const headingRe = /(?:^|\r?\n)\s*(?:[0-9๐-๙]+\s+)?ข้อ\s*([0-9๐-๙]+)(?![0-9๐-๙])/gm;
  const matches = [...rawDecoded.matchAll(headingRe)];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index ?? 0;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? rawDecoded.length) : rawDecoded.length;
    const clauseNum = thaiDigitsToArabic(matches[i][1]);
    const body = normFn(rawDecoded.slice(start, end));
    const list = sections.get(clauseNum) ?? [];
    list.push(body);
    sections.set(clauseNum, list);
  }
  return sections;
}

function loadCorpus(dataDir: string): Record<string, CorpusDoc> {
  const out: Record<string, CorpusDoc> = {};
  if (!fs.existsSync(dataDir)) {
    throw new Error(`Missing data-sources directory: ${dataDir}`);
  }
  for (const fn of fs.readdirSync(dataDir)) {
    if (!fn.endsWith('.txt')) continue;
    const raw = fs.readFileSync(path.join(dataDir, fn), 'utf8');
    const decoded = decodeLegacyAsaGlyphs(raw, fn);
    out[fn] = {
      tier1: decoded.replace(/\s+/g, ''),
      tier2: decoded.replace(/[\u0E48-\u0E4C]/g, '').replace(/\s+/g, ''),
      sectionsTier1: buildClauseSections(decoded, (s) => s.replace(/\s+/g, '')),
      sectionsTier2: buildClauseSections(decoded, (s) => s.replace(/[\u0E48-\u0E4C]/g, '').replace(/\s+/g, '')),
    };
  }
  return out;
}

function extractClauseNumbers(clauseText: string): string[] {
  const arabicClause = thaiDigitsToArabic(clauseText);
  const nums: string[] = [];
  for (const m of arabicClause.matchAll(/(?:ข้อ|Clause)\s*([0-9]+)/gi)) {
    nums.push(m[1]);
  }
  return [...new Set(nums)];
}

function findClauseAlignedMatch(
  clauseText: string,
  fullNormCorpus: string,
  sections: Map<string, string[]>,
  needle: string
): { found: boolean; clauseOk: boolean; reason?: string } {
  if (!fullNormCorpus.includes(needle)) {
    return { found: false, clauseOk: false };
  }

  const clauseNums = extractClauseNumbers(clauseText);
  if (clauseNums.length === 0) {
    return {
      found: true,
      clauseOk: false,
      reason: `Missing numeric clause reference in "${clauseText}"`,
    };
  }

  for (const num of clauseNums) {
    const bodies = sections.get(num);
    if (bodies && bodies.some((b) => b.includes(needle))) {
      return { found: true, clauseOk: true };
    }
  }

  return {
    found: true,
    clauseOk: false,
    reason: `Clause reference "${clauseText}" (clause(s) ${clauseNums.join(', ')}) does not own the quoted passage`,
  };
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

      // 1. Two-tier text match + clause-aligned occurrence lookup
      const clauseStr = (entry.source?.clause ?? '').trim();
      const candidates = entry.sourceFile ? [entry.sourceFile] : Object.keys(corpus);
      let matchedTier: 1 | 2 | 0 = 0;
      let matchedFile = '';
      let clauseMismatchReason: string | undefined;

      for (const sf of candidates) {
        const entryCorpus = corpus[sf];
        if (!entryCorpus) continue;
        const qTier1 = normTier1(excerpt, sf);
        const res1 = findClauseAlignedMatch(
          clauseStr,
          entryCorpus.tier1,
          entryCorpus.sectionsTier1,
          qTier1
        );
        if (res1.found && res1.clauseOk) {
          matchedTier = 1;
          matchedFile = sf;
          clauseMismatchReason = undefined;
          break;
        }
        if (res1.found && !res1.clauseOk) {
          matchedTier = 1;
          matchedFile = sf;
          clauseMismatchReason = res1.reason;
          break;
        }
        const qTier2 = normThaiTier2(excerpt, sf);
        const res2 = findClauseAlignedMatch(
          clauseStr,
          entryCorpus.tier2,
          entryCorpus.sectionsTier2,
          qTier2
        );
        if (res2.found) {
          matchedTier = 2;
          matchedFile = sf;
          clauseMismatchReason = res2.clauseOk ? undefined : res2.reason;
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

      if (clauseMismatchReason) {
        failures.push({
          packFile: relPack,
          rulePath,
          reason: clauseMismatchReason,
          excerpt: excerpt.slice(0, 120),
        });
        if (autoDowngrade) {
          entry.status = 'unverified';
          downgraded++;
          dirty = true;
        }
        return;
      }

      // Enforce declared matchTier consistency
      if (entry.matchTier === 'strict' && matchedTier === 2) {
        failures.push({
          packFile: relPack,
          rulePath,
          reason: `Declared matchTier="strict" but quote matched only under lenient tone-mark stripping`,
          excerpt: excerpt.slice(0, 120),
        });
        return;
      }

      // 3. Value check (numbers + Thai digits/ratios + inclusive FAR boolean semantics)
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
      } else if (entry.id === 'enclosedParkingCountsTowardFar' && entry.value === true) {
        const normEx = normTier1(excerpt, matchedFile);
        if (!normEx.includes('ทุกชั้นของอาคารทุกหลัง')) {
          failures.push({
            packFile: relPack,
            rulePath,
            reason: 'Inclusive all-floors wording ("ทุกชั้นของอาคารทุกหลัง") missing from quote',
            excerpt: excerpt.slice(0, 120),
          });
          return;
        }
      }

      if (matchedTier === 1) {
        tier1Passes++;
      } else {
        warnings.push({
          packFile: relPack,
          rulePath,
          sourceFile: matchedFile,
          reason: 'Matched only via Tier-2 lenient tone-mark stripping',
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
    `[verify-quotes] ${res.checkedVerified} verified rules checked, ${res.failures.length} failure(s): ${res.tier1Passes} strict matches, ${res.warnings.length} lenient matches` +
      (autoDowngrade ? ` (downgraded ${res.downgraded})` : '')
  );
  if (res.warnings.length > 0) {
    console.warn(`[verify-quotes] Lenient Tier-2 warnings (${res.warnings.length}):`);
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
