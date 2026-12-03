/* The two things every script needs to know about content/:
   which files are pages, and what the categories are.

   content/_categories.yaml lists the categories in display order; every page names one
   of them in its `category:` field. Anything in content/ whose name starts with "_" is
   configuration like that file, not a page. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';
import { CONTENT } from './paths.mjs';

/** The content files that are pages: content/<slug>.yaml, sorted, "_*" excluded. */
export const pageFiles = () =>
  readdirSync(CONTENT).filter(f => f.endsWith('.yaml') && !f.startsWith('_')).sort();

/** The categories, in display order: [{ name, blurb }]. */
export const categories = () => {
  const list = YAML.parse(readFileSync(join(CONTENT, '_categories.yaml'), 'utf8'));
  if (!Array.isArray(list) || !list.length) throw new Error('content/_categories.yaml: expected a non-empty list');
  for (const c of list) if (!c?.name || !c?.blurb) throw new Error('content/_categories.yaml: every entry needs a name and a blurb');
  return list;
};

/** The category names, as a Set, for validating a page's `category:`. */
export const categoryNames = () => new Set(categories().map(c => c.name));
