import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

/** The service worker's list of the app's files, which the build fills in. */
const LIST = /const PRECACHE = \[[^\]]*\];/;

/**
 * The files the service worker keeps, as addresses relative to it: every file of the build but the
 * service worker itself, source maps and the licence file. The WOFF fonts stay: browsers that read
 * WOFF2 never fetch them for the page, but the PDF export does (packages/core/src/pdf/collect.ts).
 */
export function precacheList(files: Iterable<string>): string[] {
  const kept = [...new Set(files)].map((f) => f.split('\\').join('/')).filter((f) => f !== 'sw.js' && !/\.(map|md)$/.test(f));
  return ['./', ...kept.sort().map((f) => `./${f}`)];
}

/** The files under `dir`, relative to it. */
function* filesIn(dir: string, base = dir): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* filesIn(path, base);
    else yield relative(base, path);
  }
}

/**
 * Writes the files of the build into the service worker's list (`const PRECACHE = […]` in the
 * public sw.js), so that it keeps a copy of all of them when it installs: after one visit, the app
 * works offline.
 */
export function precache(): Plugin {
  let publicDir = '';
  return {
    name: 'marginline-precache',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    // The public files are in the output folder by now, the service worker among them.
    writeBundle(options, bundle) {
      const sw = join(options.dir ?? '', 'sw.js');
      if (!existsSync(sw)) this.error(`no service worker at ${sw} to give the list of the app's files`);
      const source = readFileSync(sw, 'utf8');
      if (!LIST.test(source)) this.error('the service worker has no `const PRECACHE = [...];` list to fill in');
      const files = [...Object.keys(bundle), ...(publicDir && existsSync(publicDir) ? filesIn(publicDir) : [])];
      writeFileSync(`${sw}.tmp`, source.replace(LIST, `const PRECACHE = ${JSON.stringify(precacheList(files))};`));
      renameSync(`${sw}.tmp`, sw);
    },
  };
}
