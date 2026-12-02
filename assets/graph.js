/* The Map page: a graph of the cheatsheets, built from search-index.json.
   Two views over the same canvas:
     - every page, linked to the pages it is related to (the default)
     - one concept, linked to the concepts it points at and the pages that cover it
   A node is an <a>, so clicking it opens the page it stands for, and ctrl-click,
   middle-click and the keyboard all behave as links are supposed to. */
(() => {
  const svg = document.getElementById('graph');
  if (!svg) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const root = document.body.dataset.root || '.';
  const statusLine = document.getElementById('graph-status');
  const input = document.getElementById('graph-search');
  const suggest = document.getElementById('graph-suggest');
  const resetBtn = document.getElementById('graph-reset');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const norm = s => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
  const el = (name, attrs = {}) => {
    const n = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };

  /* ---------- model ---------- */
  let pages = [], bySlug = new Map(), pageByName = new Map();
  let conceptByKey = new Map(), conceptsByName = new Map(), pageEdges = [];

  function build(index) {
    pages = index.pages;
    bySlug = new Map(pages.map(p => [p.slug, p]));
    for (const p of pages) {
      pageByName.set(norm(p.title), p.slug);
      for (const a of p.aliases || []) pageByName.set(norm(a), p.slug);
      for (const t of p.terms) {
        const c = { page: p, term: t.term, def: t.def, see: t.see || [], id: t.id, key: p.slug + '\u0000' + norm(t.term) };
        conceptByKey.set(c.key, c);
        const list = conceptsByName.get(norm(t.term)) || [];
        list.push(c);
        conceptsByName.set(norm(t.term), list);
      }
    }
    // One edge per pair: relatedness is stated from both sides more often than not.
    const seen = new Set();
    for (const p of pages) for (const r of p.related || []) {
      const other = typeof r === 'string' ? r : r.slug;
      if (!bySlug.has(other)) continue;
      const key = [p.slug, other].sort().join('\u0000');
      if (seen.has(key)) continue;
      seen.add(key);
      pageEdges.push({ a: p.slug, b: other, why: (typeof r === 'string' ? '' : r.why) || '' });
    }
  }

  // What a concept's "see also" points at: another concept on the same page, or a page.
  function resolveSee(page, name) {
    const n = norm(name);
    const c = conceptByKey.get(page.slug + '\u0000' + n);
    if (c) return { kind: 'concept', concept: c };
    const slug = pageByName.get(n);
    if (slug && slug !== page.slug) return { kind: 'page', page: bySlug.get(slug) };
    return null;                                    // names a term the page does not define
  }

  /* ---------- force layout ---------- */
  function layout(nodes, links, { ticks = 360, spring = 86, charge = 4200 } = {}) {
    const w = svg.clientWidth || 900, h = svg.clientHeight || 560;
    const cx = w / 2, cy = h / 2;
    const byId = new Map(nodes.map(n => [n.id, n]));
    nodes.forEach((n, i) => {
      if (n.x === undefined) {
        const a = (i / nodes.length) * Math.PI * 2;
        const ring = n.pinned ? 0 : Math.min(w, h) * 0.34;
        n.x = cx + Math.cos(a) * ring;
        n.y = cy + Math.sin(a) * ring;
      }
      n.vx = n.vy = 0;
    });
    const edges = links.map(l => ({ s: byId.get(l.a), t: byId.get(l.b) })).filter(e => e.s && e.t);

    for (let step = 0; step < ticks; step++) {
      const cool = 1 - step / ticks;
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          let d2 = dx * dx + dy * dy;
          if (d2 < 1) { dx = (Math.random() - 0.5); dy = (Math.random() - 0.5); d2 = 1; }
          const f = charge / d2;
          const d = Math.sqrt(d2);
          const fx = (dx / d) * f, fy = (dy / d) * f;
          a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
        }
      }
      for (const e of edges) {
        const dx = e.t.x - e.s.x, dy = e.t.y - e.s.y;
        const d = Math.hypot(dx, dy) || 1;
        const f = (d - spring) * 0.06;
        const fx = (dx / d) * f, fy = (dy / d) * f;
        e.s.vx += fx; e.s.vy += fy; e.t.vx -= fx; e.t.vy -= fy;
      }
      for (const n of nodes) {
        n.vx += (cx - n.x) * 0.012;
        n.vy += (cy - n.y) * 0.012;
        if (n.pinned) { n.x = cx; n.y = cy; n.vx = n.vy = 0; continue; }
        n.x += Math.max(-24, Math.min(24, n.vx * cool));
        n.y += Math.max(-24, Math.min(24, n.vy * cool));
        n.vx *= 0.82; n.vy *= 0.82;
        const m = 26;
        n.x = Math.max(m, Math.min(w - m, n.x));
        n.y = Math.max(m, Math.min(h - m, n.y));
      }
    }
    fit(nodes, w, h);
  }

  /* The simulation settles into a blob and leaves the canvas half empty. Stretch it to
     fill both axes — a graph carries no distances worth preserving, and the extra width
     is what keeps the labels, which are wide and short, from piling up. The ratio is
     clamped so the result still reads as the same shape. */
  function fit(nodes, w, h, pad = 52) {
    if (nodes.length < 2) { nodes.forEach(n => { n.x = w / 2; n.y = h / 2; }); return; }
    const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    let kx = (w - pad * 2) / Math.max(1, x1 - x0);
    let ky = (h - pad * 2) / Math.max(1, y1 - y0);
    const ratio = Math.max(0.6, Math.min(1.7, kx / ky));
    kx = ky * ratio;
    const ox = (w - (x1 - x0) * kx) / 2 - x0 * kx;
    const oy = (h - (y1 - y0) * ky) / 2 - y0 * ky;
    for (const n of nodes) { n.x = n.x * kx + ox; n.y = n.y * ky + oy; }
  }

  /* ---------- rendering ---------- */
  let view = { x: 0, y: 0, k: 1 };
  let scene = null;                                  // { nodes, links, canvas, byId }
  let current = { kind: 'all' };                     // the view on screen, to re-draw on resize

  function applyView() {
    if (scene) scene.canvas.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
  }

  function draw(nodes, links, { focus } = {}) {
    svg.textContent = '';
    const w = svg.clientWidth || 900, h = svg.clientHeight || 560;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const canvas = el('g', { class: 'graph-canvas' });
    const gLinks = el('g', { class: 'graph-links' });
    const gNodes = el('g', { class: 'graph-nodes' });
    canvas.append(gLinks, gNodes);
    svg.append(canvas);

    const byId = new Map(nodes.map(n => [n.id, n]));
    for (const l of links) {
      const s = byId.get(l.a), t = byId.get(l.b);
      if (!s || !t) continue;
      const line = el('line', { class: 'graph-link', x1: s.x, y1: s.y, x2: t.x, y2: t.y });
      if (l.why) line.append(Object.assign(document.createElementNS(SVG_NS, 'title'), { textContent: l.why }));
      gLinks.append(line);
    }

    // On a phone there is no room for 62 labels. Mark the smaller ones so the stylesheet
    // can keep only the landmarks, and bring each name back on hover, focus or search.
    const minor = nodes.length > 24
      ? new Set([...nodes].sort((a, b) => b.r - a.r).slice(12).map(n => n.id))
      : new Set();

    for (const n of nodes) {
      /* Two things to do with a node, so two targets: the body re-centres the map on it,
         and the ↗ badge opens the page it stands for. The badge is a real link, so it
         also answers middle-click, ctrl-click and the keyboard. */
      const g = el('g', {
        class: `graph-node graph-node-${n.kind}${n.id === focus ? ' is-focus' : ''}${minor.has(n.id) ? ' is-minor' : ''}`,
        transform: `translate(${n.x} ${n.y})`, role: 'button', tabindex: '0',
      });
      g.dataset.id = n.id;
      g.setAttribute('aria-label', `${n.aria || n.label}. Focus the map on this.`);
      g.append(el('circle', { r: n.r, class: 'graph-dot' }));

      // Near an edge, anchor the label inwards so it is not clipped by the frame.
      const anchor = n.x < 80 ? 'start' : n.x > w - 80 ? 'end' : 'middle';
      const label = el('text', { class: 'graph-label', y: n.r + 13, 'text-anchor': anchor });
      label.textContent = n.label;
      g.append(label);
      if (n.tip) g.append(Object.assign(document.createElementNS(SVG_NS, 'title'), { textContent: n.tip }));

      const open = el('a', { class: 'graph-open', href: n.href, transform: `translate(${n.r * 0.8 + 4} ${-n.r * 0.8 - 4})` });
      open.setAttribute('aria-label', n.openLabel || `Open ${n.label}`);
      open.append(el('circle', { r: 8.5, class: 'graph-open-dot' }));
      const arrow = el('text', { class: 'graph-open-arrow', y: 3.5 });
      arrow.textContent = '↗';
      open.append(arrow);
      open.append(Object.assign(document.createElementNS(SVG_NS, 'title'), { textContent: n.openLabel || `Open ${n.label}` }));
      g.append(open);

      g.addEventListener('click', e => {
        if (e.target.closest('.graph-open')) return;      // that one is a link
        if (dragMoved) return;
        e.preventDefault();
        focusNode(n);
      });
      g.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.target.closest('.graph-open')) return;
        e.preventDefault();
        focusNode(n);
      });
      gNodes.append(g);
    }

    scene = { nodes, links, canvas, byId };
    applyView();
    wireNeighbourHighlight();
    wireDrag();
  }

  /* Hovering or focusing a node dims everything it is not connected to. */
  function wireNeighbourHighlight() {
    const near = new Map(scene.nodes.map(n => [n.id, new Set([n.id])]));
    for (const l of scene.links) { near.get(l.a)?.add(l.b); near.get(l.b)?.add(l.a); }
    const on = id => {
      const keep = near.get(id) || new Set([id]);
      svg.classList.add('is-highlighting');
      for (const a of scene.canvas.querySelectorAll('.graph-node'))
        a.classList.toggle('is-dim', !keep.has(a.dataset.id));
      for (const line of scene.canvas.querySelectorAll('.graph-link'))
        line.classList.toggle('is-lit', false);
      scene.links.forEach((l, i) => {
        if (l.a === id || l.b === id) scene.canvas.querySelectorAll('.graph-link')[i]?.classList.add('is-lit');
      });
    };
    const off = () => {
      svg.classList.remove('is-highlighting');
      for (const n of scene.canvas.querySelectorAll('.is-dim')) n.classList.remove('is-dim');
      for (const n of scene.canvas.querySelectorAll('.is-lit')) n.classList.remove('is-lit');
    };
    for (const a of scene.canvas.querySelectorAll('.graph-node')) {
      a.addEventListener('pointerenter', () => on(a.dataset.id));
      a.addEventListener('pointerleave', off);
      a.addEventListener('focus', () => on(a.dataset.id));
      a.addEventListener('blur', off);
    }
  }

  /* Drag a node to pull it out of the tangle; drag the background to pan.
     Deliberately no setPointerCapture on the <svg>: capturing there retargets the
     pointer events to the root, and the click that follows is then dispatched to the
     <svg> rather than to the node under the cursor — which silently breaks every node.
     Tracking the gesture on window keeps dragging working past the edge anyway. */
  let dragMoved = false;                              // a drag must not read as a click
  let dragWired = false;
  let gesture = null;

  function wireDrag() {
    if (dragWired) return;                            // listeners live on window, wire once
    dragWired = true;

    const at = e => {
      const r = svg.getBoundingClientRect();
      return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k };
    };

    svg.addEventListener('pointerdown', e => {
      if (e.button !== undefined && e.button !== 0) return;
      if (e.target.closest('.graph-open')) return;    // leave the link alone
      const node = e.target.closest('.graph-node');
      dragMoved = false;
      gesture = node
        ? { kind: 'node', el: node, n: scene?.byId.get(node.dataset.id), grab: at(e), moved: false }
        : { kind: 'pan', x: e.clientX - view.x, y: e.clientY - view.y, moved: false };
    });

    addEventListener('pointermove', e => {
      if (!gesture || !scene) return;
      if (gesture.kind === 'node') {
        if (!gesture.n) return;
        const p = at(e);
        if (!gesture.moved && Math.hypot(p.x - gesture.grab.x, p.y - gesture.grab.y) <= 3) return;
        gesture.moved = true;
        e.preventDefault();
        gesture.n.x = p.x; gesture.n.y = p.y;
        gesture.el.setAttribute('transform', `translate(${p.x} ${p.y})`);
        const lines = scene.canvas.querySelectorAll('.graph-link');
        scene.links.forEach((l, i) => {
          if (l.a !== gesture.n.id && l.b !== gesture.n.id) return;
          const line = lines[i];
          if (!line) return;
          if (l.a === gesture.n.id) { line.setAttribute('x1', p.x); line.setAttribute('y1', p.y); }
          else { line.setAttribute('x2', p.x); line.setAttribute('y2', p.y); }
        });
      } else {
        gesture.moved = true;
        view.x = e.clientX - gesture.x; view.y = e.clientY - gesture.y;
        applyView();
      }
    }, { passive: false });

    const end = () => {
      if (!gesture) return;
      dragMoved = gesture.moved;                      // read by the node's click handler
      gesture = null;
      setTimeout(() => { dragMoved = false; }, 0);    // only the click that follows
    };
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);

    svg.addEventListener('wheel', e => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const k = Math.max(0.35, Math.min(3, view.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      view.x = mx - (mx - view.x) * (k / view.k);
      view.y = my - (my - view.y) * (k / view.k);
      view.k = k;
      applyView();
    }, { passive: false });
  }

  /* ---------- views ---------- */
  function pageHref(p) { return `${root}/${p.url}`; }
  function conceptHref(c) { return `${root}/${c.page.url}#${c.id}`; }
  const conceptParam = c => `${c.page.slug}/${norm(c.term)}`;

  /* Selecting any node makes it the one the map is about. */
  function focusNode(n, opts) {
    if (!n.ref) return;
    if (n.kind === 'page') showPage(n.ref, opts); else showConcept(n.ref, opts);
  }

  /* The view lives in the URL, so Back steps out of a node the way readers expect. */
  function remember(params, push) {
    if (push === false) return;
    const url = params ? `${location.pathname}?${params}` : location.pathname;
    if (url !== location.pathname + location.search) history.pushState(params || '', '', url);
  }

  function showAllPages({ push = true } = {}) {
    current = { kind: 'all' };
    view = { x: 0, y: 0, k: 1 };
    const nodes = pages.map(p => ({
      id: p.slug, kind: 'page', ref: p, label: p.title, href: pageHref(p),
      r: 5 + Math.min(9, p.terms.length / 3),
      tip: p.tagline, aria: `${p.title}: ${p.tagline}`, openLabel: `Open the ${p.title} page`,
    }));
    layout(nodes, pageEdges);
    draw(nodes, pageEdges);
    say(`${nodes.length} pages, ${pageEdges.length} links between them. Click one to centre the map on it.`);
    setInput('');
    showFocusCard(null);
    resetBtn.hidden = true;
    remember('', push);
  }

  function showPage(p, { push = true } = {}) {
    current = { kind: 'page', ref: p };
    view = { x: 0, y: 0, k: 1 };
    const links = pageEdges.filter(e => e.a === p.slug || e.b === p.slug);
    const ids = new Set([p.slug, ...links.map(e => (e.a === p.slug ? e.b : e.a))]);
    const nodes = [...ids].map(slug => {
      const q = bySlug.get(slug);
      return {
        id: slug, kind: 'page', ref: q, label: q.title, href: pageHref(q),
        r: slug === p.slug ? 15 : 9, pinned: slug === p.slug,
        tip: q.tagline, aria: `${q.title}: ${q.tagline}`, openLabel: `Open the ${q.title} page`,
      };
    });
    layout(nodes, links, { spring: 150 });
    draw(nodes, links, { focus: p.slug });
    say(`${p.title} links to ${links.length} other page${links.length === 1 ? '' : 's'}. Click one to centre on it instead.`);
    setInput(p.title);
    showFocusCard({ title: p.title, kind: 'page', desc: p.tagline, href: pageHref(p), open: `Open the ${p.title} page` });
    resetBtn.hidden = false;
    remember(`page=${encodeURIComponent(p.slug)}`, push);
  }

  function showConcept(c, { push = true } = {}) {
    current = { kind: 'concept', ref: c };
    view = { x: 0, y: 0, k: 1 };
    const nodes = [{
      id: 'c:' + c.key, kind: 'concept', ref: c, label: c.term, href: conceptHref(c),
      r: 15, pinned: true, tip: c.def, aria: `${c.term}, on ${c.page.title}: ${c.def}`,
      openLabel: `Open ${c.term} on the ${c.page.title} page`,
    }];
    const links = [];
    const add = (node, why) => {
      if (!nodes.some(n => n.id === node.id)) nodes.push(node);
      if (!links.some(l => l.a === 'c:' + c.key && l.b === node.id)) links.push({ a: 'c:' + c.key, b: node.id, why });
    };

    // the page that defines it
    add({ id: c.page.slug, kind: 'page', ref: c.page, label: c.page.title, href: pageHref(c.page), r: 11,
          tip: c.page.tagline, aria: `${c.page.title}: ${c.page.tagline}`,
          openLabel: `Open the ${c.page.title} page` }, `${c.term} is defined on ${c.page.title}`);

    // what it points at, and what points back at it
    const siblings = c.page.terms.map(t => conceptByKey.get(c.page.slug + '\u0000' + norm(t.term))).filter(Boolean);
    const outgoing = c.see.map(name => [name, resolveSee(c.page, name)]);
    for (const [name, hit] of outgoing) {
      if (!hit) continue;
      if (hit.kind === 'concept') {
        add({ id: 'c:' + hit.concept.key, kind: 'concept', ref: hit.concept, label: hit.concept.term,
              href: conceptHref(hit.concept), r: 9, tip: hit.concept.def,
              aria: `${hit.concept.term}: ${hit.concept.def}`,
              openLabel: `Open ${hit.concept.term} on the ${hit.concept.page.title} page` },
            `${c.term} points at ${hit.concept.term}`);
      } else {
        add({ id: hit.page.slug, kind: 'page', ref: hit.page, label: hit.page.title, href: pageHref(hit.page),
              r: 10, tip: hit.page.tagline, aria: `${hit.page.title}: ${hit.page.tagline}`,
              openLabel: `Open the ${hit.page.title} page` },
            `${c.term} points at the ${hit.page.title} page`);
      }
    }
    for (const s of siblings) {
      if (s.key === c.key) continue;
      if (!s.see.some(name => norm(name) === norm(c.term))) continue;
      add({ id: 'c:' + s.key, kind: 'concept', ref: s, label: s.term, href: conceptHref(s), r: 9,
            tip: s.def, aria: `${s.term}: ${s.def}`,
            openLabel: `Open ${s.term} on the ${s.page.title} page` }, `${s.term} points back at ${c.term}`);
    }
    // the same concept, covered by another page
    for (const twin of conceptsByName.get(norm(c.term)) || []) {
      if (twin.key === c.key) continue;
      add({ id: 'c:' + twin.key, kind: 'concept', ref: twin, label: `${twin.term} · ${twin.page.title}`,
            href: conceptHref(twin), r: 9, tip: twin.def,
            aria: `${twin.term} on ${twin.page.title}: ${twin.def}`,
            openLabel: `Open ${twin.term} on the ${twin.page.title} page` },
          `${twin.page.title} covers ${twin.term} too`);
    }

    layout(nodes, links, { spring: 150, charge: 3400 });
    draw(nodes, links, { focus: 'c:' + c.key });
    const others = nodes.length - 2;
    say(others > 0
      ? `${c.term}, from ${c.page.title}, connects to ${others} other ${others === 1 ? 'thing' : 'things'}. Click one to centre on it instead.`
      : `${c.term}, from ${c.page.title}. This one names nothing else on its page.`);
    setInput(c.term);
    showFocusCard({ title: c.term, kind: 'concept', desc: c.def, href: conceptHref(c),
                    open: `Open ${c.term} on the ${c.page.title} page`, on: c.page.title });
    resetBtn.hidden = false;
    remember(`concept=${encodeURIComponent(conceptParam(c))}`, push);
  }

  const say = text => { if (statusLine) statusLine.textContent = text; };
  // The box names the current centre, whether it was typed or clicked.
  const setInput = text => { if (input && document.activeElement !== input) input.value = text; };

  /* The card names what the map is centred on and carries the plain link out of it,
     for the one node whose ↗ badge is easiest to miss: the big one in the middle. */
  const card = document.getElementById('graph-focus');
  function showFocusCard(focus) {
    if (!card) return;
    if (!focus) { card.hidden = true; card.textContent = ''; return; }
    card.hidden = false;
    card.textContent = '';
    const kind = document.createElement('span');
    kind.className = `graph-focus-kind graph-focus-${focus.kind}`;
    kind.textContent = focus.kind === 'page' ? 'page' : `concept · ${focus.on}`;
    const name = document.createElement('b');
    name.textContent = focus.title;
    const desc = document.createElement('span');
    desc.className = 'graph-focus-desc';
    desc.textContent = focus.desc || '';
    const link = document.createElement('a');
    link.className = 'graph-focus-open';
    link.href = focus.href;
    link.textContent = focus.kind === 'page' ? 'Open the page ↗' : 'Open it on its page ↗';
    link.setAttribute('aria-label', focus.open);
    card.append(kind, name, desc, link);
  }

  /* ---------- search ---------- */
  function matches(q) {
    const n = norm(q);
    if (!n) return [];
    const out = [];
    for (const p of pages) {
      const hay = norm([p.title, ...(p.aliases || []), ...(p.tags || [])].join(' '));
      if (hay.includes(n)) out.push({ kind: 'page', page: p, rank: hay.startsWith(n) ? 0 : 1, label: p.title, sub: p.tagline });
    }
    for (const [name, list] of conceptsByName) {
      if (!name.includes(n)) continue;
      for (const c of list)
        out.push({ kind: 'concept', concept: c, rank: name.startsWith(n) ? 2 : 3,
                   label: c.term, sub: `${c.page.title} · ${c.def}` });
    }
    return out.sort((a, b) => a.rank - b.rank || a.label.length - b.label.length).slice(0, 12);
  }

  let hits = [], cursor = -1;
  function renderSuggest(list) {
    hits = list; cursor = -1;
    suggest.textContent = '';
    suggest.hidden = !list.length;
    input.setAttribute('aria-expanded', String(!!list.length));
    list.forEach((m, i) => {
      const li = document.createElement('li');
      li.role = 'option';
      li.className = `graph-hit graph-hit-${m.kind}`;
      li.innerHTML = `<b></b><span></span>`;
      li.querySelector('b').textContent = m.label;
      li.querySelector('span').textContent = m.sub || '';
      li.addEventListener('mousedown', e => { e.preventDefault(); pick(i); });
      suggest.append(li);
    });
  }
  function pick(i) {
    const m = hits[i];
    if (!m) return;
    suggest.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.value = m.label;
    if (m.kind === 'page') showPage(m.page); else showConcept(m.concept);
  }

  input?.addEventListener('input', () => renderSuggest(matches(input.value)));
  input?.addEventListener('keydown', e => {
    if (suggest.hidden) return;
    const items = [...suggest.children];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      cursor = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((li, i) => li.classList.toggle('is-on', i === cursor));
      items[cursor]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(cursor === -1 ? 0 : cursor);
    } else if (e.key === 'Escape') {
      suggest.hidden = true;
      input.setAttribute('aria-expanded', 'false');
    }
  });
  input?.addEventListener('blur', () => setTimeout(() => { suggest.hidden = true; }, 120));
  resetBtn?.addEventListener('click', () => { input.value = ''; showAllPages(); });

  /* The positions only make sense against the box they were computed for. That box can
     be 0 while the stylesheet is still settling, and it changes when the window does, so
     watch the element rather than trusting its size at startup. */
  function rerender() {
    if (current.kind === 'page') showPage(current.ref, { push: false });
    else if (current.kind === 'concept') showConcept(current.ref, { push: false });
    else showAllPages({ push: false });
  }

  function watchSize() {
    let last = { w: svg.clientWidth, h: svg.clientHeight }, timer;
    const check = () => {
      const w = svg.clientWidth, h = svg.clientHeight;
      if (!w || !h) return;                                   // not laid out yet
      if (Math.abs(w - last.w) < 24 && Math.abs(h - last.h) < 24) return;
      last = { w, h };
      clearTimeout(timer);
      timer = setTimeout(rerender, 120);
    };
    if (typeof ResizeObserver === 'function') new ResizeObserver(check).observe(svg);
    else addEventListener('resize', check);
    check();
  }

  /* ---------- go ---------- */
  // ?page=<slug> and ?concept=<slug>/<term> name a view, for Back and for sharing a link.
  function showFromSearch(search, { push = false } = {}) {
    const q = new URLSearchParams(search);
    const slug = q.get('page');
    if (slug && bySlug.has(slug)) return showPage(bySlug.get(slug), { push });
    const c = q.get('concept');
    if (c) {
      const cut = c.indexOf('/');
      const key = cut < 0 ? null : c.slice(0, cut) + '\u0000' + norm(c.slice(cut + 1));
      if (key && conceptByKey.has(key)) return showConcept(conceptByKey.get(key), { push });
    }
    return showAllPages({ push });
  }

  fetch(`${root}/search-index.json`)
    .then(r => r.json())
    .then(index => {
      build(index);
      showFromSearch(location.search);
      addEventListener('popstate', () => { input.value = ''; showFromSearch(location.search, { push: false }); });
      watchSize();
    })
    .catch(() => say('The map could not load search-index.json. Serve the site over HTTP rather than opening the file directly.'));

  if (calm) svg.classList.add('is-calm');
})();
