/* Site chrome for Tech cheatsheets:
   1. anchors for glossary terms      4. search over search-index.json
   2. sticky top bar + search box     5. key-concept detail panel
   3. cross-links to other cheatsheets
   Every page sets <body data-root=".."> (or "." on the home page) so links work under any base path,
   e.g. https://<org>.github.io/tech-cheetsheets/. */
(function () {
  'use strict';
  const root = (document.body.dataset.root || '.').replace(/\/$/, '');
  const slugify = s => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /* ---------- 0. Fold the reader-view content away ----------
     Pages ship complete without script, for reader views and e-reader browsers: each concept's
     deep dive is an open <details>, each animation also lists its steps. Here, where the panel
     and the player can show them, each deep dive is copied whole into a <template> for the
     panel, and html.js hides the <details> and the step lists.
     The <details> stays in the document, hidden only by the stylesheet: Firefox Reader View
     reads the live page and ignores stylesheet hiding, and print shows it again. It keeps the
     text, tables, code and step list but loses its diagrams and ids, which the panel's copy
     would otherwise duplicate (the player finds its root by id).
     The inline script in <head> sets html.js first, to spare the flash. Same test here: a
     browser that fails it would stop at fetch() below, after hiding the content and before
     wiring the panel, so it keeps the script-less page instead. */
  if (!([].at && window.fetch && 'content' in document.createElement('template'))) {
    document.documentElement.classList.remove('js');
    return;
  }
  document.documentElement.classList.add('js');
  document.querySelectorAll('.term > details.term-detail').forEach(d => {
    const tpl = document.createElement('template');
    tpl.className = 'term-detail';
    if (d.dataset.see) tpl.dataset.see = d.dataset.see;
    d.childNodes.forEach(n => { if (n.nodeName !== 'SUMMARY') tpl.content.append(n.cloneNode(true)); });
    d.querySelectorAll('svg, .anim .stage, .anim .controls, .anim .narration, .figure').forEach(el => el.remove());
    d.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    d.after(tpl);
  });

  /* ---------- 1. Glossary anchors (same slug rule as scripts/build-index.mjs) ---------- */
  const terms =[...document.querySelectorAll('.term')].filter(t => t.querySelector(':scope > b'));
  const termName = t => t.querySelector(':scope > b').textContent.trim();
  // render.mjs writes the same ids for script-less readers; this stays the authority because
  // the search index derives its links from the text, exactly as here.
  terms.forEach(t => { t.id = 'term-' + slugify(termName(t)); });

  /* ---------- 2. Top bar ---------- */
  const bar = document.createElement('header');
  bar.className = 'topbar';
  bar.innerHTML = `
    <div class="topbar-inner">
      <a class="brand" href="${root}/">Tech <span>cheatsheets</span></a>
      <a class="barlink" href="${root}/categories.html">Categories</a>
      <a class="barlink" href="${root}/graph.html">Map</a>
      <div class="search" role="search">
        <input id="site-search" type="search" placeholder="Search a technology or a term" autocomplete="off" spellcheck="false"
               aria-label="Search cheatsheets" aria-controls="search-results" aria-expanded="false">
        <kbd>/</kbd>
        <ul id="search-results" class="results" role="listbox" hidden></ul>
      </div>
    </div>`;
  document.body.prepend(bar);

  const input = bar.querySelector('#site-search');
  const list = bar.querySelector('#search-results');
  const cards = [...document.querySelectorAll('.sheet-card[data-slug]')];
  const noMatch = document.querySelector('.no-match');
  // categories.html only: a group whose cards are all filtered out steps aside, and the
  // jump list above dims the link to it.
  const groups = [...document.querySelectorAll('.cat-group')].map(section => ({
    section,
    cards: [...section.querySelectorAll('.sheet-card[data-slug]')],
    empty: section.querySelector('.cat-empty'),
    link: document.querySelector(`.cat-jump a[href="#${section.id}"]`),
  }));
  let pages = null, active = -1;

  fetch(root + '/search-index.json')
    .then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(data => {
      pages = data.pages;
      linkMentions([document.querySelector('header.hero'), ...document.querySelectorAll('main > article > section')]);
      if (panel && !panel.hidden) linkMentions([panelBody]);
      if (input.value) update();
    })
    .catch(() => { input.placeholder = 'Search unavailable (open the site through a web server)'; });

  /* ---------- 3. Cross-links ----------
     The first mention of another cheatsheet (title or alias) in each block becomes a link to it.
     Code, diagrams, headings and existing links are left alone. */
  let mention = null;
  function mentionMatcher() {
    if (mention !== null) return mention;
    const norm = u => u.replace(/\.html$/, '').replace(/\/$/, '');
    const here = pages.find(p => norm(location.pathname).endsWith('/' + norm(p.url)));
    const targets = pages.filter(p => p !== here)
      .flatMap(p => (p.aliases && p.aliases.length ? p.aliases : [p.title]).map(a => ({ a, p })))
      .sort((x, y) => y.a.length - x.a.length);          // prefer "Apache Kafka" over "Kafka"
    mention = !here || !targets.length ? false : {
      re: new RegExp('(?<![\\w-])(' + targets.map(t => escRe(t.a)).join('|') + ')(?![\\w-])', 'g'),
      byAlias: new Map(targets.map(t => [t.a, t.p])),
    };
    return mention;
  }
  function linkMentions(blocks) {
    if (!pages) return;
    const m = mentionMatcher();
    if (!m) return;
    const SKIP = 'a, code, pre, svg, h1, h2, h3, h4, nav, button, .tagline, .meta, .term > b, #related, .anim, script, style, .term > details.term-detail';
    for (const block of blocks.filter(Boolean)) {
      const linked = new Set();
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
        acceptNode: n => n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
      });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (let node of nodes) {
        m.re.lastIndex = 0;
        let hit;
        while ((hit = m.re.exec(node.nodeValue))) {
          const page = m.byAlias.get(hit[1]);
          if (linked.has(page.slug)) continue;
          linked.add(page.slug);
          const word = node.splitText(hit.index);
          node = word.splitText(hit[1].length);       // keep scanning the remainder
          const a = document.createElement('a');
          a.className = 'xref';
          a.href = `${root}/${page.url}`;
          a.title = `${page.title}: ${page.tagline}`;
          word.replaceWith(a);
          a.append(word);
          m.re.lastIndex = 0;
        }
      }
    }
  }

  /* ---------- 4. Search ----------
     Every word must appear somewhere in the page; score favours titles, aliases, tags and term names. */
  function search(q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length || !pages) return [];
    const has = (text, w) => (text || '').toLowerCase().includes(w);
    const out = [];
    for (const p of pages) {
      const hay = [p.title, (p.aliases || []).join(' '), p.tagline, p.tags.join(' '), p.sections.map(s => s.title).join(' '),
                   p.terms.map(t => `${t.term} ${t.def} ${t.detail || ''}`).join(' ')].join(' ').toLowerCase();
      if (!words.every(w => hay.includes(w))) continue;
      let score = 0;
      for (const w of words) {
        if (has(p.title, w) || (p.aliases || []).some(a => has(a, w))) score += 20;
        if (p.tags.some(t => has(t, w))) score += 6;
        if (has(p.tagline, w)) score += 3;
      }
      const terms = p.terms
        .map(t => ({ t, s: words.reduce((a, w) => a + (has(t.term, w) ? 5 : has(t.def, w) ? 2 : has(t.detail, w) ? 1 : 0), 0),
                     all: words.every(w => has(`${t.term} ${t.def} ${t.detail || ''}`, w)) }))
        .filter(x => x.all && x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 3);
      const sections = p.sections.filter(s => words.some(w => has(s.title, w))).slice(0, 2);
      score += terms.reduce((a, x) => a + x.s, 0);
      out.push({ p, score, terms: terms.map(x => x.t), sections });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  function highlight(text, q) {
    let html = esc(text);
    q.toLowerCase().split(/\s+/).filter(w => w.length > 1).forEach(w => {
      html = html.replace(new RegExp('(' + escRe(w) + ')(?![^<]*>)', 'gi'), '<mark>$1</mark>');
    });
    return html;
  }
  const clip = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;

  function update() {
    const q = input.value.trim();
    const res = search(q);
    active = -1;

    if (cards.length) {
      const keep = new Set(res.map(r => r.p.slug));
      cards.forEach(c => { c.hidden = q !== '' && !keep.has(c.dataset.slug); });
      for (const g of groups) {
        const shown = g.cards.filter(c => !c.hidden).length;
        g.section.classList.toggle('faded', shown === 0);
        if (g.empty) g.empty.hidden = shown !== 0;
        if (g.link) { g.link.classList.toggle('faded', shown === 0); g.link.querySelector('span').textContent = q ? shown : g.cards.length; }
      }
      if (noMatch) { noMatch.hidden = !(q && pages && !res.length); noMatch.textContent = `Nothing about “${q}” yet. Ask Claude for a new cheatsheet!`; }
    }

    if (!q) { closeResults(); return; }
    let html = '';
    if (!pages) html = '<li class="empty">Loading…</li>';
    else if (!res.length) html = `<li class="empty">No cheatsheet mentions “${esc(q)}”.</li>`;
    for (const r of res) {
      const url = `${root}/${r.p.url}`;
      html += `<li role="option"><a class="page" href="${url}"><b>${highlight(r.p.title, q)}</b><span class="sub">${highlight(r.p.tagline, q)}</span></a></li>`;
      for (const s of r.sections)
        html += `<li role="option"><a class="hit" href="${url}#${s.id}">§ ${highlight(s.title, q)}</a></li>`;
      for (const t of r.terms)
        html += `<li role="option"><a class="hit" href="${url}#${t.id}"><code>${highlight(t.term, q)}</code> <span class="sub">${highlight(clip(t.def, 90), q)}</span></a></li>`;
    }
    list.innerHTML = html;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }
  function closeResults() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; }
  function move(d) {
    const links = [...list.querySelectorAll('a')];
    if (!links.length) return;
    links.forEach(a => a.classList.remove('active'));
    active = (active + d + links.length) % links.length;
    links[active].classList.add('active');
    links[active].scrollIntoView({ block: 'nearest' });
  }

  input.addEventListener('input', update);
  input.addEventListener('focus', () => { if (input.value.trim()) update(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') {
      const links = list.querySelectorAll('a');
      const link = links[active >= 0 ? active : 0];
      if (link) { e.preventDefault(); closeResults(); input.blur(); location.href = link.href; }
    } else if (e.key === 'Escape') { input.value = ''; update(); input.blur(); }
  });
  list.addEventListener('mousedown', e => e.preventDefault()); // keep focus while clicking a result
  list.addEventListener('click', () => { closeResults(); input.blur(); });
  input.addEventListener('blur', closeResults);
  document.addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
    const cmdK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k';
    if ((cmdK || (e.key === '/' && !typing)) && (!panel || panel.hidden)) { e.preventDefault(); input.focus(); input.select(); }
  });

  /* ---------- 5. Key-concept panel ----------
     Each .term may contain <template class="term-detail" data-see="other term, another term">…</template>.
     Clicking the card opens it in a side panel (bottom sheet on phones). A .anim[data-steps="key"]
     inside the detail is animated with window.TERM_ANIMS[key] (defined by the page). */
  let panel = null, panelBody = null, backdrop = null, current = null, lastFocus = null;
  const pageTitle = (document.querySelector('main h1') || {}).textContent || '';

  function buildPanel() {
    backdrop = document.createElement('div');
    backdrop.className = 'tp-backdrop';
    backdrop.hidden = true;
    panel = document.createElement('aside');
    panel.className = 'term-panel';
    panel.hidden = true;
    panel.tabIndex = -1;   // clicking plain text focuses the panel, not <body>, so its keys keep working
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'tp-title');
    panel.innerHTML = `
      <div class="tp-head"><span class="tp-eyebrow">Key concept · ${esc(pageTitle)}</span>
        <button type="button" class="tp-close" aria-label="Close panel">✕</button></div>
      <h2 id="tp-title"></h2>
      <p class="tp-short"></p>
      <div class="tp-body"></div>
      <div class="tp-see"></div>
      <div class="tp-nav"><button type="button" class="tp-prev" aria-keyshortcuts="ArrowLeft"></button><span class="tp-hint" aria-hidden="true">← → to browse</span><button type="button" class="tp-next" aria-keyshortcuts="ArrowRight"></button></div>`;
    document.body.append(backdrop, panel);
    panelBody = panel.querySelector('.tp-body');
    backdrop.addEventListener('click', closePanel);
    panel.querySelector('.tp-close').addEventListener('click', closePanel);
    panel.querySelector('.tp-prev').addEventListener('click', () => step(-1));
    panel.querySelector('.tp-next').addEventListener('click', () => step(1));
    panel.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); closePanel(); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        /* Browse concepts without closing the panel. The animation player binds the same
           two keys to step through a diagram, so defer whenever something nearer the
           target has already claimed them, or could reasonably want them. */
        if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const el = e.target;
        if (el.closest('.anim, .figure') || el.isContentEditable ||
            /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
        e.preventDefault();
        step(e.key === 'ArrowLeft' ? -1 : 1);
      }
      if (e.key === 'Tab') {                            // keep focus inside the dialog
        const f = [...panel.querySelectorAll('button, a[href], [tabindex="0"]')].filter(el => el.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === panel)) { e.preventDefault(); f.at(-1).focus(); }
        else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
      }
    });
  }

  const findTerm = name => terms.find(t => slugify(termName(t)) === slugify(name));
  function step(d) { const i = terms.indexOf(current); openTerm(terms[(i + d + terms.length) % terms.length]); }

  function openTerm(t) {
    if (!panel) buildPanel();
    if (panel.hidden) lastFocus = document.activeElement;
    if (current) current.classList.remove('active');
    current = t;
    t.classList.add('active');

    const tpl = t.querySelector(':scope > template.term-detail');
    panel.querySelector('#tp-title').textContent = termName(t);
    panel.querySelector('.tp-short').innerHTML = t.querySelector(':scope > span').innerHTML;
    panelBody.replaceChildren();
    if (tpl) panelBody.append(tpl.content.cloneNode(true));
    else panelBody.innerHTML = '<p class="note">No deep dive for this term yet.</p>';

    panelBody.querySelectorAll('.anim[data-steps]').forEach(a => {
      const steps = (window.TERM_ANIMS || {})[a.dataset.steps];
      if (steps && typeof window.createAnimation === 'function') window.createAnimation(a.id, steps);
    });
    // .figure pictures are injected here too, after the page-load fit pass has run
    if (typeof window.fitSvgText === 'function') panelBody.querySelectorAll('svg').forEach(window.fitSvgText);

    const see = (tpl?.dataset.see || '').split(',').map(s => s.trim()).filter(Boolean)
      .map(findTerm).filter(x => x && x !== t);
    const seeBox = panel.querySelector('.tp-see');
    seeBox.innerHTML = see.length ? '<h4>Related terms</h4><div class="tp-chips"></div>' : '';
    see.forEach(other => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tp-chip';
      b.textContent = termName(other);
      b.addEventListener('click', () => openTerm(other));
      seeBox.querySelector('.tp-chips').append(b);
    });

    const i = terms.indexOf(t);
    const prev = panel.querySelector('.tp-prev'), next = panel.querySelector('.tp-next');
    prev.textContent = '← ' + termName(terms[(i - 1 + terms.length) % terms.length]);
    next.textContent = termName(terms[(i + 1) % terms.length]) + ' →';
    prev.title = `Previous concept (←) · ${i + 1} of ${terms.length}`;
    next.title = `Next concept (→) · ${i + 1} of ${terms.length}`;

    linkMentions([panelBody]);
    backdrop.hidden = false;
    panel.hidden = false;
    document.body.classList.add('panel-open');
    panel.scrollTop = 0;
    panel.querySelector('.tp-close').focus({ preventScroll: true });
    history.replaceState(null, '', '#' + t.id);
  }

  function closePanel() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    backdrop.hidden = true;
    document.body.classList.remove('panel-open');
    if (current) current.classList.remove('active');
    history.replaceState(null, '', location.pathname + location.search);
    (lastFocus && document.contains(lastFocus) ? lastFocus : current)?.focus({ preventScroll: true });
    current = null;
  }

  terms.forEach(t => {
    t.tabIndex = 0;
    t.setAttribute('role', 'button');
    t.setAttribute('aria-haspopup', 'dialog');
    t.setAttribute('aria-label', `${termName(t)}: open details`);
    if (t.querySelector(':scope > template.term-detail')) t.classList.add('has-detail');
    t.addEventListener('click', e => { if (!e.target.closest('a')) openTerm(t); });
    t.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTerm(t); } });
  });

  /* ---------- Hash targets: scroll to them, and open the panel for glossary terms ----------
     Term ids are created by this script, after the browser already tried to follow the hash. */
  function jumpToHash() {
    const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!target) return;
    const offset = (bar.offsetHeight || 0) + 16;
    window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - offset, behavior: 'instant' });
    target.classList.remove('flash'); void target.offsetWidth; target.classList.add('flash');
    if (target.classList.contains('term')) openTerm(target);
  }
  if (location.hash) {
    if (document.readyState === 'complete') requestAnimationFrame(jumpToHash);
    else window.addEventListener('load', jumpToHash, { once: true });
  }
  window.addEventListener('hashchange', () => { closeResults(); jumpToHash(); });
})();

/* ---------------------------------------------------------------------------
   Code zoom modal.
   Clicking a highlighted block reopens it larger, with line numbers and copy.
   Click-to-open is skipped while the user is selecting text, so a block stays
   readable and copyable in place; Enter/Space on a focused block works too.
   --------------------------------------------------------------------------- */
(function () {
  const LANG_LABEL = {
    csharp: 'C#', bash: 'Shell', sql: 'SQL', python: 'Python', markup: 'XML',
    yaml: 'YAML', json: 'JSON', lua: 'Lua', docker: 'Dockerfile', bicep: 'Bicep',
    graphql: 'GraphQL', none: 'Text',
  };
  let modal = null, backdrop = null, lastFocus = null;

  const langOf = pre => (pre.className.match(/language-([\w-]+)/) || [, 'none'])[1];

  function build() {
    backdrop = document.createElement('div');
    backdrop.className = 'cm-backdrop';
    backdrop.hidden = true;

    modal = document.createElement('div');
    modal.className = 'code-modal';
    modal.hidden = true;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Code');
    modal.innerHTML =
      '<div class="cm-head"><span class="cm-lang"></span><span class="spacer"></span>' +
      '<button type="button" class="cm-copy">Copy</button>' +
      '<button type="button" class="cm-close">Close</button></div>' +
      '<div class="cm-body"></div>';

    document.body.append(backdrop, modal);
    backdrop.addEventListener('click', close);
    modal.querySelector('.cm-close').addEventListener('click', close);
    modal.querySelector('.cm-copy').addEventListener('click', copy);
    modal.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
  }

  function copy() {
    const btn = modal.querySelector('.cm-copy');
    const code = modal.querySelector('.cm-body code');
    const text = code?.textContent ?? '';
    const done = ok => {
      if (!ok) selectCode();            // leave it selected so Ctrl+C still works
      btn.textContent = ok ? 'Copied' : 'Selected — press Ctrl+C';
      btn.dataset.done = ok ? '1' : '';
      setTimeout(() => { btn.textContent = 'Copy'; btn.dataset.done = ''; }, 1800);
    };
    const selectCode = () => {
      if (!code) return;
      const r = document.createRange();
      r.selectNodeContents(code);
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(r);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
    else done(false);
  }

  function open(pre) {
    if (!modal) build();
    lastFocus = document.activeElement;
    const lang = langOf(pre);
    modal.querySelector('.cm-lang').textContent = LANG_LABEL[lang] || lang;

    // clone the already-highlighted markup rather than re-running Prism
    const body = modal.querySelector('.cm-body');
    body.innerHTML = '';
    const copyPre = pre.cloneNode(true);
    copyPre.removeAttribute('tabindex');
    copyPre.removeAttribute('role');
    copyPre.removeAttribute('aria-label');
    body.append(copyPre);

    backdrop.hidden = false;
    modal.hidden = false;
    document.body.classList.add('panel-open');
    modal.querySelector('.cm-close').focus();
  }

  function close() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    backdrop.hidden = true;
    document.body.classList.remove('panel-open');
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }

  function wire(pre) {
    if (pre.dataset.zoom) return;
    pre.dataset.zoom = '1';
    // Concept-panel code is cloned in from a <template> long after Prism's initial
    // pass, so it arrives untokenised. Highlight it the moment it appears.
    const code = pre.querySelector('code');
    if (window.Prism && code && !code.querySelector('.token')) {
      try { Prism.highlightElement(code); } catch (e) { /* language not loaded yet */ }
    }
    pre.tabIndex = 0;
    pre.setAttribute('role', 'button');
    pre.setAttribute('aria-label', 'Open this code larger');
    pre.addEventListener('click', () => {
      // let people select text in place without the modal hijacking the mouse-up
      if ((window.getSelection()?.toString() || '').length) return;
      open(pre);
    });
    pre.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(pre); }
    });
  }

  const wireAll = root => (root || document).querySelectorAll('pre[class*="language-"]').forEach(wire);

  wireAll();
  // blocks inside concept panels are cloned in from <template> after load
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
    if (n.nodeType === 1) { if (n.matches?.('pre[class*="language-"]')) wire(n); else wireAll(n); }
  }))).observe(document.body, { childList: true, subtree: true });

  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
})();
