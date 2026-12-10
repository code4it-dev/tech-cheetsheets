/* Where the sources are, and where the built site goes.
   Everything under SITE is generated: it is rebuilt from scratch by `npm run build`
   and is not in the repository. Nothing here is a source of truth except the sources. */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const CONTENT = join(ROOT, 'content');
export const TEMPLATES = join(ROOT, 'templates');
export const ASSETS = join(ROOT, 'assets');

export const SITE = join(ROOT, '_site');
export const SITE_SHEETS = join(SITE, 'cheatsheets');

/* Where the site is published (see .github/workflows/deploy.yml). Canonical links and
   reader-view metadata are absolute, so they need it. */
export const SITE_URL = 'https://code4it-dev.github.io/tech-cheetsheets/';
