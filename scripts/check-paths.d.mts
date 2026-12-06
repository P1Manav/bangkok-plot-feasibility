export function scanFilesForLocalPaths(
  rootDir?: string,
  options?: { useGit?: boolean }
): string[];
export function isScannablePath(relPath: string): boolean;
export function walkDirectoryFiles(rootDir: string): string[];
export function getCandidateFiles(rootDir: string, useGit?: boolean): string[];
