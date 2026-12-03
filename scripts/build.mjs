#!/usr/bin/env node
/* Builds the whole site into _site/, from scratch, every time.
     npm run build        build _site/
     npm run serve        build it and serve it on :8000
   Nothing generated is kept in the repository: _site/ is ignored, and a pull request
   only ever carries content/, templates/ and assets/. */
import { rmSync, mkdirSync, cpSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, ASSETS, CONTENT, SITE, SITE_SHEETS } from './lib/paths.mjs';
import { pageFiles } from './lib/content.mjs';

const step = (name, file, args = []) => {
  process.stdout.write(`\n• ${name}\n`);
  execFileSync(process.execPath, [join(ROOT, 'scripts', file), ...args], { stdio: 'inherit' });
};

if (!existsSync(CONTENT) || !pageFiles().length) {
  console.error('no content/*.yaml to build');
  process.exit(1);
}

process.stdout.write('• clean _site\n');
rmSync(SITE, { recursive: true, force: true });
mkdirSync(SITE_SHEETS, { recursive: true });

process.stdout.write('• copy assets\n');
cpSync(ASSETS, join(SITE, 'assets'), { recursive: true });
// GitHub Pages runs Jekyll by default, which would skip files starting with an underscore.
writeFileSync(join(SITE, '.nojekyll'), '');

step('render pages', 'render.mjs');
step('search index, home cards, related pages', 'build-index.mjs');

console.log(`\n_site/ is ready. Serve it with: npm run serve`);
