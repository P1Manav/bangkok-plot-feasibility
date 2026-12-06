import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.cjs',
  '.mjs',
  '.json',
  '.yml',
  '.yaml',
  '.md',
  '.mmd',
  '.html',
  '.css',
  '.txt',
]);

export const DRIVE_PATH_RE = /(?<![A-Za-z0-9_])[A-Za-z]:(?:\/|\\(?![nrt"'\\]))/;
export const FILE_URI_RE = new RegExp(['file', ':\\/\\/\\/'].join(''), 'i');
export const MAC_USER_HOME_RE = new RegExp(['\\/', 'Users', '\\/[A-Za-z0-9._-]+\\/'].join(''));
export const LINUX_USER_HOME_RE = new RegExp(['\\/', 'home', '\\/[A-Za-z0-9._-]+\\/'].join(''));

export function walkDirectoryFiles(rootDir) {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (
        entry.name === 'node_modules' ||
        entry.name === 'dist' ||
        entry.name === '.git' ||
        entry.name === '_local' ||
        entry.name === 'test-results' ||
        entry.name === 'playwright-report'
      ) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  };
  walk(rootDir);
  return files;
}

export function getCandidateFiles(rootDir, useGit = true) {
  if (useGit) {
    try {
      const out = execFileSync('git', ['ls-files'], { cwd: rootDir, encoding: 'utf8' });
      const tracked = out
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (tracked.length > 0) return tracked;
    } catch {
      // Fallback to directory walk when git is unavailable or not a git repository
    }
  }
  return walkDirectoryFiles(rootDir);
}

export function isScannablePath(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  if (
    norm.startsWith('node_modules/') ||
    norm.startsWith('dist/') ||
    norm.startsWith('.git/') ||
    norm.startsWith('test-results/') ||
    norm.startsWith('playwright-report/')
  ) {
    return false;
  }
  if (norm.startsWith('data-sources/') && norm.endsWith('.txt')) return false;
  const base = path.posix.basename(norm);
  const ext = path.posix.extname(norm).toLowerCase();
  if (ALLOWED_EXTS.has(ext)) return true;
  if (base.startsWith('.env') || base.startsWith('.')) return true;
  return false;
}

export function scanFilesForLocalPaths(rootDir = process.cwd(), options = {}) {
  const hits = [];
  const useGit = options.useGit ?? true;
  for (const rel of getCandidateFiles(rootDir, useGit)) {
    const norm = rel.replace(/\\/g, '/');
    if (!isScannablePath(norm)) continue;
    const abs = path.join(rootDir, norm);
    if (!fs.existsSync(abs)) continue;
    const stat = fs.statSync(abs);
    if (!stat.isFile()) continue;

    const buf = fs.readFileSync(abs);
    if (buf.includes(0)) continue;
    const content = buf.toString('utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (
        DRIVE_PATH_RE.test(line) ||
        FILE_URI_RE.test(line) ||
        MAC_USER_HOME_RE.test(line) ||
        LINUX_USER_HOME_RE.test(line)
      ) {
        hits.push(`${norm}:${i + 1}: ${line.trim().slice(0, 140)}`);
      }
    }
  }
  return hits;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const hits = scanFilesForLocalPaths(process.cwd(), { useGit: true });
  if (hits.length > 0) {
    console.error(`[check-paths] FAIL: found ${hits.length} local path reference(s):`);
    for (const h of hits) console.error(`  ${h}`);
    process.exit(1);
  }
  console.log('[check-paths] OK: 0 drive-letter, file-URI, or user-home path hits across tracked/scanned files.');
}
