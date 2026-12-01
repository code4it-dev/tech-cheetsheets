#!/usr/bin/env node
/* Checks the built site in _site/. Run after `npm run build`; `npm run check` does both.
   Nothing generated is committed any more, so a pull request cannot be checked by diffing
   the output against the repository. This checks the output itself instead. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { CONTENT, SITE, SITE_SHEETS } from './lib/paths.mjs';

const problems = [];
const fail = (where, what) => problems.push(`${where}: ${what}`);

if (!existsSync(SITE)) {
  console.error('no _site/ — run `npm run build` first');
  process.exit(1);
}

/* 1. every content file produced a page, and nothing else did */
const slugs = readdirSync(CONTENT).filter(f => f.endsWith('.yaml')).map(f => f.replace(/\.yaml$/, '')).sort();
const built = readdirSync(SITE_SHEETS).filter(f => f.endsWith('.html')).map(f => f.replace(/\.html$/, '')).sort();
for (const s of slugs) if (!built.includes(s)) fail(s, 'content file produced no page');
for (const s of built) if (!slugs.includes(s)) fail(s, 'page has no content file');

/* 2. each page has the shape the theme and the search index expect */
const pages = new Map();
for (const slug of built) {
  const where = `cheatsheets/${slug}.html`;
  const html = readFileSync(join(SITE_SHEETS, `${slug}.html`), 'utf8');
  pages.set(slug, html);
  const count = re => (html.match(re) || []).length;

  const sections = count(/<section id="/g);
  if (sections !== 11) fail(where, `${sections} sections, expected 11`);
  if (!count(/<div class="anim"/g)) fail(where, 'no animation');
  if (!/<section id="architecture">[\s\S]*?<svg/.test(html)) fail(where, 'no architecture diagram');
  if (!/<!-- RELATED:START/.test(html)) fail(where, 'no Related pages block');
  if (!/href="#related"/.test(html)) fail(where, 'no Related link in the nav');
  const terms = count(/<div class="term">/g);
  if (terms < 8) fail(where, `${terms} key concepts, expected at least 8`);

  // every animation on the page must have steps, and every set of steps an animation
  const onPage = [...html.matchAll(/<div class="anim" id="([^"]+)"(?: data-steps="([^"]+)")?/g)];
  const scripted = new Set([...html.matchAll(/createAnimation\('([^']+)'/g)].map(m => m[1]));
  const termKeys = new Set([...(html.match(/window\.TERM_ANIMS\s*=\s*\{([\s\S]*?)\n\};/) || [, ''])[1]
    .matchAll(/^\s{2}([A-Za-z0-9_$]+):/gm)].map(m => m[1]));
  for (const [, id, key] of onPage) {
    if (key) { if (!termKeys.has(key)) fail(where, `panel animation "${key}" has no steps`); }
    else if (!scripted.has(id)) fail(where, `animation "${id}" has no steps`);
  }
  for (const id of scripted) if (!onPage.some(([, i]) => i === id)) fail(where, `steps for "${id}" but no such animation`);
  for (const k of termKeys) if (!onPage.some(([, , key]) => key === k)) fail(where, `TERM_ANIMS "${k}" matches no animation`);
}

/* 3. every local link and asset resolves inside _site */
const LOCAL = /(?:href|src)="([^"#][^"]*)"/g;
for (const [slug, html] of [...pages, ['index.html', readFileSync(join(SITE, 'index.html'), 'utf8')]]) {
  const file = slug === 'index.html' ? join(SITE, 'index.html') : join(SITE_SHEETS, `${slug}.html`);
  const where = slug === 'index.html' ? 'index.html' : `cheatsheets/${slug}.html`;
  for (const [, raw] of html.matchAll(LOCAL)) {
    if (/^(https?:|mailto:|data:|\/\/)/.test(raw)) continue;
    const target = resolve(dirname(file), raw.split(/[?#]/)[0]);
    if (!existsSync(target)) fail(where, `dead link: ${raw}`);
  }
}

/* 4. the search index covers every page */
const index = JSON.parse(readFileSync(join(SITE, 'search-index.json'), 'utf8'));
if (index.pages.length !== slugs.length) fail('search-index.json', `${index.pages.length} pages, expected ${slugs.length}`);
for (const p of index.pages) {
  if (!p.terms.length) fail('search-index.json', `${p.slug} has no terms`);
  if (!p.tagline) fail('search-index.json', `${p.slug} has no tagline`);
  if (!existsSync(join(SITE, p.url))) fail('search-index.json', `${p.slug} points at a missing page`);
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`_site/ checks out: ${built.length} pages, ${index.pages.reduce((n, p) => n + p.terms.length, 0)} key concepts, every link resolves.`);
