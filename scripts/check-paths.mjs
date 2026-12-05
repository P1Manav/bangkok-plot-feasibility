import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_EXTS = new Set(['.ts', '.tsx', '.json', '.yml', '.yaml', '.md', '.mjs']);
const DRIVE_PATH_RE = /(?<![A-Za-z0-9_])[A-Za-z]:(?:\/|\\(?![nrt"'\\]))/;
const FILE_URI_RE = new RegExp(['file', ':\\/\\/\\/'].join(''), 'i');
const USERS_PATH_RE = new RegExp(['\\/', 'Users', '\\/'].join(''));
const LOCAL_USER_RE = new RegExp(['max', 'pr'].join(''), 'i');

function getCandidateFiles() {
  try {
    const out = execFileSync('git', ['ls-files'], { encoding: 'utf8' });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else files.push(path.relative(process.cwd(), full).replace(/\\/g, '/'));
      }
    };
    walk(process.cwd());
    return files;
  }
}

const hits = [];
for (const rel of getCandidateFiles()) {
  const norm = rel.replace(/\\/g, '/');
  if (norm.startsWith('node_modules/') || norm.startsWith('dist/')) continue;
  if (norm.startsWith('data-sources/') && norm.endsWith('.txt')) continue;
  const ext = path.extname(norm).toLowerCase();
  if (!ALLOWED_EXTS.has(ext)) continue;
  if (!fs.existsSync(norm)) continue;

  const content = fs.readFileSync(norm, 'utf8');
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (
      DRIVE_PATH_RE.test(line) ||
      FILE_URI_RE.test(line) ||
      USERS_PATH_RE.test(line) ||
      LOCAL_USER_RE.test(line)
    ) {
      hits.push(`${norm}:${i + 1}: ${line.trim().slice(0, 140)}`);
    }
  }
}

if (hits.length > 0) {
  console.error(`[check-paths] FAIL: found ${hits.length} local path / username reference(s):`);
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}

console.log('[check-paths] OK: 0 drive-letter, file-URI, user-home, or local username hits across tracked text files.');
