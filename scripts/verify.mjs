#!/usr/bin/env node
/* Checks the built site in _site/. Run after `npm run build`; `npm run check` does both.
   Nothing generated is committed any more, so a pull request cannot be checked by diffing
   the output against the repository. This checks the output itself instead. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { SITE, SITE_SHEETS } from './lib/paths.mjs';
import { pageFiles, categories } from './lib/content.mjs';

const problems = [];
const fail = (where, what) => problems.push(`${where}: ${what}`);

if (!existsSync(SITE)) {
  console.error('no _site/ — run `npm run build` first');
  process.exit(1);
}

/* 1. every content file produced a page, and nothing else did */
const slugs = pageFiles().map(f => f.replace(/\.yaml$/, '')).sort();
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
  const terms = count(/<div class="term"[ >]/g);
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
  /* readable without script: reader views and e-reader browsers never open a panel or
     press Play, so the deep dives must be in the document and the steps written out */
  if (/<template\b/.test(html)) fail(where, 'a <template>: reader views cannot see inside it');
  const stepLists = count(/<ol class="anim-steps">/g);
  if (stepLists !== onPage.length) fail(where, `${onPage.length} animations but ${stepLists} written-out step lists`);
  if (!/<article\b[\s\S]*<section id="resources">[\s\S]*<\/article>/.test(html)) fail(where, 'the content is not inside one <article>');
  if (!/<link rel="canonical" href="https:/.test(html)) fail(where, 'no canonical link');

  for (const id of scripted) if (!onPage.some(([, i]) => i === id)) fail(where, `steps for "${id}" but no such animation`);
  for (const k of termKeys) if (!onPage.some(([, , key]) => key === k)) fail(where, `TERM_ANIMS "${k}" matches no animation`);
}

/* 3. every local link and asset resolves inside _site */
const LOCAL = /(?:href|src)="([^"#][^"]*)"/g;
const topLevel = ['index.html', 'graph.html', 'categories.html'].map(name => {
  const file = join(SITE, name);
  if (!existsSync(file)) { fail(name, 'not built'); return null; }
  return { where: name, file, html: readFileSync(file, 'utf8') };
}).filter(Boolean);

for (const { where, file, html } of [
  ...[...pages].map(([slug, html]) => ({ where: `cheatsheets/${slug}.html`, file: join(SITE_SHEETS, `${slug}.html`), html })),
  ...topLevel,
]) {
  for (const [, raw] of html.matchAll(LOCAL)) {
    if (/^(https?:|mailto:|data:|\/\/)/.test(raw)) continue;
    const target = resolve(dirname(file), raw.split(/[?#]/)[0]);
    if (!existsSync(target)) fail(where, `dead link: ${raw}`);
  }
}

/* The map is drawn entirely from the index, so it needs the script and nothing else. */
const map = topLevel.find(t => t.where === 'graph.html');
if (map && !/assets\/graph\.js/.test(map.html)) fail('graph.html', 'does not load assets/graph.js');

/* 4. the search index covers every page */
const index = JSON.parse(readFileSync(join(SITE, 'search-index.json'), 'utf8'));
if (index.pages.length !== slugs.length) fail('search-index.json', `${index.pages.length} pages, expected ${slugs.length}`);
for (const p of index.pages) {
  if (!p.terms.length) fail('search-index.json', `${p.slug} has no terms`);
  if (!p.tagline) fail('search-index.json', `${p.slug} has no tagline`);
  if (!existsSync(join(SITE, p.url))) fail('search-index.json', `${p.slug} points at a missing page`);
}

/* 4b. every page sits in exactly one of the categories, and every category has pages,
   and categories.html shows all of them */
{
  const defined = categories();
  const names = new Set(defined.map(c => c.name));
  const catPage = readFileSync(join(SITE, 'categories.html'), 'utf8');
  for (const p of index.pages) {
    if (!p.category) fail(`cheatsheets/${p.slug}.html`, 'no category');
    else if (!names.has(p.category)) fail(`cheatsheets/${p.slug}.html`, `category "${p.category}" is not in content/_categories.yaml`);
    else if (!catPage.includes(`data-slug="${p.slug}"`)) fail('categories.html', `${p.slug} is in no group`);
  }
  for (const c of defined)
    if (!index.pages.some(p => p.category === c.name)) fail('categories.html', `category "${c.name}" has no pages`);
  const groups = (catPage.match(/<section class="cat-group"/g) || []).length;
  if (groups !== defined.length) fail('categories.html', `${groups} groups, expected ${defined.length}`);
}

/* 5. "see also" targets that name nothing. Not fatal — these are content slips, and the
   panel simply shows no chip — but they are also edges the map cannot draw. */
const warnings = [];
{
  const norm = s => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
  const pageNames = new Set();
  for (const p of index.pages) { pageNames.add(norm(p.title)); for (const a of p.aliases || []) pageNames.add(norm(a)); }
  for (const p of index.pages) {
    const own = new Set(p.terms.map(t => norm(t.term)));
    for (const t of p.terms)
      for (const s of t.see || [])
        if (!own.has(norm(s)) && !pageNames.has(norm(s)))
          warnings.push(`${p.slug}: "${t.term}" points at "${s}", which is neither a concept on that page nor a page`);
  }
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
if (warnings.length) {
  console.warn(`\n${warnings.length} dangling "see also" target(s) — the map cannot draw these edges:`);
  for (const w of warnings.slice(0, 10)) console.warn(`  ${w}`);
  if (warnings.length > 10) console.warn(`  … and ${warnings.length - 10} more`);
}
console.log(`\n_site/ checks out: ${built.length} pages, ${index.pages.reduce((n, p) => n + p.terms.length, 0)} key concepts, every link resolves.`);
