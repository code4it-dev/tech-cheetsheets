# Tech cheatsheets

One-page, animated cheatsheets on backend and infrastructure technologies, in a hand-written "field notebook" style. Each page covers what the technology is, how it works (step-by-step SVG animations), key concepts, commands, pros and cons, use cases, when to use it, common mistakes and alternatives.

- Click any key concept to open a deep-dive panel (common values, related terms, sometimes a diagram or animation).
- Mentions of other cheatsheets become links, and every page ends with generated "Related pages".
- Press `/` anywhere to search pages, sections and concepts.
- The **categories** page groups every cheatsheet by subject — architecture, data, messaging, APIs, security, reliability, capacity, cloud, AI, governance.
- The **map** draws every page and what links it to the others; search a concept there to see what it touches.
- Every page reads in full without JavaScript: concept deep dives and animation steps are plain HTML that the panels and players fold away. So Instapaper, browser reader views and e-reader browsers get the whole page, and e-ink screens get a black-and-white theme with no motion.

Live site: https://code4it-dev.github.io/tech-cheetsheets/

## Run locally

```bash
npm ci
npm run serve
```

That builds the site into `_site/` and serves it on http://localhost:8000. Rerun it after
editing a page: the build is a second or two.

## How the site is built

The site is headless. The repository holds only sources — the HTML is generated, never
committed, and `_site/` is rebuilt from scratch on every build.

```
content/<slug>.yaml        the whole page: text, tables, code, animation steps
content/<slug>/*.svg       its diagrams, one file each
content/_categories.yaml   the categories, in display order; each page names one
templates/page.html        the page template
templates/home.html        the home page, minus its generated cards
templates/categories.html  the categories page, minus its generated groups
templates/graph.html       the map; assets/graph.js draws it from the search index
assets/                    the theme, the search box, the animation player
scripts/build.mjs          the build: clean _site/, copy assets, render, index
scripts/render.mjs         content -> _site/cheatsheets/<slug>.html
scripts/build-index.mjs    search index, home cards, "Related pages", syntax highlighting
scripts/verify.mjs         checks the built site
_site/                     the built site. Not in git, safe to delete.
```

| | |
|---|---|
| `npm run build` | build `_site/` |
| `npm run check` | build it, then check it — what CI runs |
| `npm run serve` | build it and serve it on :8000 |

`npm run check` is the gate: every page must render with the sections the theme expects,
every animation must have its steps, every local link must resolve, the search index
must cover every page, and every page must sit in one of the categories listed in
`content/_categories.yaml`.

## Add or edit a cheatsheet

Pages are generated with Claude Code using the project skill in `.claude/skills/tech-cheatsheet/`. From this folder, ask Claude:

```
/tech-cheatsheet postgresql
```

By hand: copy `.claude/skills/tech-cheatsheet/template.yaml` to `content/<slug>.yaml`, draw the diagrams into `content/<slug>/`, and run `npm run serve`.

## Deploy

Every push to `main` runs `.github/workflows/deploy.yml`, which builds the site and publishes `_site/` to GitHub Pages. Pull requests run `.github/workflows/check.yml`, which builds and checks it, and attaches the built site to the run so you can download and open it.

One-time setup: in the repository on GitHub, open **Settings → Pages** and set **Source** to **GitHub Actions**.
