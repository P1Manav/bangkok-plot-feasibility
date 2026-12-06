import fs from 'node:fs';
import path from 'node:path';

export interface RuleLike {
  id?: string;
  label?: string;
  value?: unknown;
  applicableToCondo?: boolean;
  status?: string;
  matchTier?: 'strict' | 'lenient';
  supportType?: 'explicit' | 'inferred';
  keywordsInExcerpt?: string[];
  sourceFile?: string;
  thaiExcerpt?: string;
  source?: { document?: string; clause?: string; urlOrPage?: string };
}

export interface SubstitutionStat {
  sourceFile: string;
  rule: string;
  count: number;
  samples: string[];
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
 * Legacy ASA PDF glyph heuristic decode, audited per-file and OCR cross-checked on 30 samples.
 * Decodes PUA ligatures (\uF701-\uF714) and file-scoped ASCII tone glyphs while preserving genuine digits
 * (never rewrites digits preceded by whitespace/clauses or followed by units).
 */
export function decodeLegacyAsaGlyphsWithAudit(
  input: string,
  sourceFile?: string
): { decoded: string; audit: SubstitutionStat[] } {
  const sf = sourceFile ?? '(inline)';
  const audit: SubstitutionStat[] = [];

  const trackReplace = (text: string, ruleName: string, re: RegExp, rep: string): string => {
    let count = 0;
    const samples: string[] = [];
    const out = text.replace(re, (m, ...args) => {
      const offset = args[args.length - 2] as number;
      count++;
      if (samples.length < 3 && typeof offset === 'number') {
        const ctx = text
          .slice(Math.max(0, offset - 6), Math.min(text.length, offset + m.length + 6))
          .replace(/\r?\n/g, ' ');
        samples.push(`${ctx} -> ${rep}`);
      }
      return rep;
    });
    if (count > 0) audit.push({ sourceFile: sf, rule: ruleName, count, samples });
    return out;
  };

  let s = input;
  const puaMap: Array<[RegExp, string, string]> = [
    [/\uf701/g, 'ิ', 'PUA_f701->ิ'],
    [/\uf702/g, 'ี', 'PUA_f702->ี'],
    [/\uf703/g, 'ึ', 'PUA_f703->ึ'],
    [/\uf704/g, 'ื', 'PUA_f704->ื'],
    [/\uf705|\uf70a|\uf713/g, '่', 'PUA_mai_ek->่'],
    [/\uf706|\uf70b|\uf714/g, '้', 'PUA_mai_tho->้'],
    [/\uf70c/g, '๊', 'PUA_mai_tri->๊'],
    [/\uf70d/g, '๋', 'PUA_mai_chattawa->๋'],
    [/\uf70e/g, '์', 'PUA_thanthakhat->์'],
    [/\uf710/g, 'ั', 'PUA_f710->ั'],
    [/\uf711|\uf712/g, '็', 'PUA_maitaikhu->็'],
  ];
  for (const [re, rep, label] of puaMap) {
    s = trackReplace(s, label, re, rep);
  }

  // File-exact control glyphs used by legacy ASA PDF fonts
  if (sourceFile === 'bma2544.txt') {
    s = trackReplace(s, 'ctrl_0x17->่', /\u0017/g, '่');
    s = trackReplace(s, 'ctrl_0x12->้', /\u0012/g, '้');
  } else if (sourceFile === 'mr35-33-upd69.txt') {
    s = trackReplace(s, 'ctrl_0x17->้', /\u0017/g, '้');
    s = trackReplace(s, 'ctrl_0x1a->่', /\u001a/g, '่');
  } else {
    s = trackReplace(s, 'ctrl_0x1a->่', /\u001a/g, '่');
    s = trackReplace(s, 'ctrl_0x12->้', /\u0012/g, '้');
    s = trackReplace(s, 'ctrl_0x17->้', /\u0017/g, '้');
  }

  // Legacy ASA ASCII tone-mark substitutions immediately after Thai glyphs (restricted & unit-guarded)
  s = trackReplace(s, 'ctrl_0x07->่', /(?<=[\u0E00-\u0E7F])\u0007(?=[\u0E00-\u0E7F]|\s|$)/g, '่');
  s = trackReplace(s, 'ascii_gt->้', /(?<=[\u0E00-\u0E7F])>(?=[\u0E00-\u0E7F]|\s|$)/g, '้');
  s = trackReplace(s, 'ascii_plus->่', /(?<=[\u0E00-\u0E7F])\+(?=[\u0E00-\u0E7F]|\s|$)/g, '่');
  s = trackReplace(s, 'ascii_eq->้', /(?<=[\u0E00-\u0E7F])=(?=[\u0E00-\u0E7F]|\s|$)/g, '้');

  // Strict guard for digits 3/4 in mr35-33-upd69.txt:
  // Only match after Thai upper-combining vowels / nikhahit (ั ิ ี ึ ื ํ), NEVER after base consonants (so "ข้อ3", "สูง 3 เมตร", "สูง3เมตร", "ชั้น4" are untouched)
  if (sourceFile === 'mr35-33-upd69.txt') {
    const unitGuard = '(?!(?:\\s*(?:เมตร|ตารางเมตร|ตัน|คัน|ห้อง|ชั้น|ปี|บาท)))';
    s = trackReplace(
      s,
      'ascii_digit4->่',
      new RegExp(`(?<=[\\u0E31\\u0E34\\u0E35\\u0E36\\u0E37\\u0E4D])4(?=[\\u0E00-\\u0E7F]|\\s|$)${unitGuard}`, 'g'),
      '่'
    );
    s = trackReplace(
      s,
      'ascii_digit3->้',
      new RegExp(`(?<=[\\u0E31\\u0E34\\u0E35\\u0E36\\u0E37\\u0E4D])3(?=[\\u0E00-\\u0E7F]|\\s|$)${unitGuard}`, 'g'),
      '้'
    );
  }

  // Normalize decomposed nikhahit + tone + sara-aa (`ํ` + tone? + `า` -> tone? + `ำ`) and NFC
  s = s.replace(/\u0E4D([\u0E48-\u0E4C]?)\u0E32/g, '$1\u0E33');
  return { decoded: s.normalize('NFC'), audit };
}

export function decodeLegacyAsaGlyphs(input: string, sourceFile?: string): string {
  return decodeLegacyAsaGlyphsWithAudit(input, sourceFile).decoded;
}

export function normTier1(input: string, sourceFile?: string): string {
  return decodeLegacyAsaGlyphs(input, sourceFile).replace(/\s+/g, '');
}

export function normThaiTier2(input: string, sourceFile?: string): string {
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

function loadCorpus(dataDir: string): { docs: Record<string, CorpusDoc>; audits: SubstitutionStat[] } {
  const docs: Record<string, CorpusDoc> = {};
  const audits: SubstitutionStat[] = [];
  if (!fs.existsSync(dataDir)) {
    throw new Error(`Missing data-sources directory: ${dataDir}`);
  }
  for (const fn of fs.readdirSync(dataDir).sort()) {
    if (!fn.endsWith('.txt')) continue;
    const raw = fs.readFileSync(path.join(dataDir, fn), 'utf8');
    const { decoded, audit } = decodeLegacyAsaGlyphsWithAudit(raw, fn);
    audits.push(...audit);
    docs[fn] = {
      tier1: decoded.replace(/\s+/g, ''),
      tier2: decoded.replace(/[\u0E48-\u0E4C]/g, '').replace(/\s+/g, ''),
      sectionsTier1: buildClauseSections(decoded, (s) => s.replace(/\s+/g, '')),
      sectionsTier2: buildClauseSections(decoded, (s) => s.replace(/[\u0E48-\u0E4C]/g, '').replace(/\s+/g, '')),
    };
  }
  return { docs, audits };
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
  substitutionAudit: SubstitutionStat[];
} {
  const { docs: corpus, audits: substitutionAudit } = loadCorpus(dataDir);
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
      const failAndMaybeDowngrade = (reason: string) => {
        failures.push({
          packFile: relPack,
          rulePath,
          reason,
          excerpt: excerpt.slice(0, 120),
        });
        if (autoDowngrade) {
          entry.status = 'unverified';
          downgraded++;
          dirty = true;
        }
      };

      if (!excerpt) {
        failAndMaybeDowngrade('Missing thaiExcerpt for verified rule');
        return;
      }
      if (excerpt.includes('...') || excerpt.includes('…')) {
        failAndMaybeDowngrade('Excerpt contains elision ("...") instead of contiguous primary text');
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
        failAndMaybeDowngrade(`Quote not found verbatim in ${entry.sourceFile ?? 'data-sources/*.txt'}`);
        return;
      }

      if (clauseMismatchReason) {
        failAndMaybeDowngrade(clauseMismatchReason);
        return;
      }

      if (entry.matchTier === 'strict' && matchedTier === 2) {
        failAndMaybeDowngrade(
          'Declared matchTier="strict" but quote matched only under lenient tone-mark stripping'
        );
        return;
      }

      // 2. Claim-support & Value verification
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
            failAndMaybeDowngrade(`Rule value ${v} not confirmed in quote numbers [${parsedNums.join(', ')}]`);
            return;
          }
        }
      } else {
        // Task B.1: Mandatory claim-support check for ALL verified non-numeric (boolean / string) rules
        if (entry.supportType !== 'explicit') {
          failAndMaybeDowngrade(
            `Non-numeric verified rule requires supportType="explicit" (got "${entry.supportType ?? 'missing'}")`
          );
          return;
        }
        const kws = entry.keywordsInExcerpt ?? [];
        if (!Array.isArray(kws) || kws.length === 0) {
          failAndMaybeDowngrade('Non-numeric verified rule requires non-empty keywordsInExcerpt');
          return;
        }
        const normEx = normTier1(excerpt, matchedFile);
        const missingKws = kws.filter((kw) => !normEx.includes(normTier1(kw, matchedFile)));
        if (missingKws.length > 0) {
          failAndMaybeDowngrade(
            `Non-numeric verified quote missing required support keyword(s): [${missingKws.join(', ')}]`
          );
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

  return {
    checkedVerified,
    tier1Passes,
    warnings,
    failures,
    downgraded,
    substitutionAudit,
  };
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

  // Per-file legacy ASA glyph substitution audit summary (Task E.1)
  const auditByFile = new Map<string, { total: number; rules: string[] }>();
  for (const st of res.substitutionAudit) {
    const cur = auditByFile.get(st.sourceFile) ?? { total: 0, rules: [] };
    cur.total += st.count;
    cur.rules.push(`${st.rule}(${st.count}, ex="${st.samples[0] ?? ''}")`);
    auditByFile.set(st.sourceFile, cur);
  }
  if (auditByFile.size > 0) {
    console.log('[verify-quotes] Legacy glyph decode audit:');
    for (const [sf, info] of auditByFile) {
      console.log(`  AUDIT ${sf}: ${info.total} substitutions [${info.rules.join('; ')}]`);
    }
  }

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
