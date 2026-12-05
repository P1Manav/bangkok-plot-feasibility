import fs from 'node:fs';
import path from 'node:path';

interface RuleLike {
  id?: string;
  label?: string;
  status?: string;
  sourceFile?: string;
  thaiExcerpt?: string;
  source?: { document?: string; clause?: string; urlOrPage?: string };
}

function normThaiStrict(input: string): string {
  let s = input.replace(/\u0E4D\u0E32/g, '\u0E33');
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
  s = s.replace(/(?<=[\u0E00-\u0E7F])[34+=>](?=[\u0E00-\u0E7F]|\s|$)/g, '');
  // Strip Thai combining tone/diacritic marks (U+0E48..U+0E4C) for legacy PDF tolerance
  s = s.replace(/[\u0E48-\u0E4C]/g, '');
  // Collapse all whitespace
  return s.replace(/\s+/g, '');
}

function loadCorpus(dataDir: string): Record<string, { rawNoWs: string; norm: string }> {
  const out: Record<string, { rawNoWs: string; norm: string }> = {};
  if (!fs.existsSync(dataDir)) {
    throw new Error(`Missing data-sources directory: ${dataDir}`);
  }
  for (const fn of fs.readdirSync(dataDir)) {
    if (!fn.endsWith('.txt')) continue;
    const raw = fs.readFileSync(path.join(dataDir, fn), 'utf8');
    out[fn] = {
      rawNoWs: raw.replace(/\s+/g, ''),
      norm: normThaiStrict(raw),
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

export function verifyPackQuotes(
  packFiles: string[],
  dataDir: string,
  autoDowngrade = false
): { checkedVerified: number; failures: QuoteFailure[]; downgraded: number } {
  const corpus = loadCorpus(dataDir);
  const failures: QuoteFailure[] = [];
  let checkedVerified = 0;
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

      const normQuote = normThaiStrict(excerpt);
      const rawQuote = excerpt.replace(/\s+/g, '');
      const candidates = entry.sourceFile ? [entry.sourceFile] : Object.keys(corpus);
      let matched = false;
      for (const sf of candidates) {
        const entryCorpus = corpus[sf];
        if (!entryCorpus) continue;
        if (entryCorpus.rawNoWs.includes(rawQuote) || entryCorpus.norm.includes(normQuote)) {
          matched = true;
          break;
        }
      }

      if (!matched) {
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

  return { checkedVerified, failures, downgraded };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith('verify-quotes.ts');
if (isMain) {
  const autoDowngrade = process.argv.includes('--fix');
  const packs = ['rules/plan2013.json', 'rules/plan4thDraft.json', 'rules/plan4thDraftWest.json'];
  const res = verifyPackQuotes(packs, path.resolve('data-sources'), autoDowngrade);
  console.log(
    `[verify-quotes] Checked ${res.checkedVerified} verified rules across ${packs.length} packs: ${res.failures.length} failure(s)` +
      (autoDowngrade ? `, downgraded ${res.downgraded} to unverified` : '')
  );
  if (res.failures.length > 0) {
    for (const f of res.failures) {
      console.error(`  FAIL ${f.packFile} :: ${f.rulePath} -> ${f.reason} | "${f.excerpt}"`);
    }
    process.exit(1);
  }
}
