// Isekai world art: smooth hi-res vector painting (canvas 2D), original drawings made for Pass or Cash, no licensed art.
// Replaces the old 16 px pixel tiles. The map data keeps its tile ids (gameplay and saves are unchanged); this file only decides how
// each id is drawn.
// window.IsekaiArt = {
//   R                         pixels per world pixel in the sprite atlas
//   atlas()                   -> { canvas, cells: { id: [col, row] }, CELL } one canvas with every character, monster and prop
//   bake(map, scale)          -> { canvas, lights: [{x,y,r,color}] } the whole zone (ground, paths, plaza, houses, trees, props) painted once
//   building(kind, wTiles)    -> canvas (at R) for player-built cabins / workshops
// }
(() => {
  const R = 8;           // atlas resolution (px per world px)
  // CPU-backed canvases: painted once, then uploaded as textures (no GPU read-back, no GPU-process raster work)
  const CTX = { willReadFrequently: true };
  const CELL = 24;       // atlas cell in world px: a 16x16 tile sits at (4, 8) so art can overflow up and sideways
  const OX = 4, OY = 8;

  // ---------- helpers ----------
  const TAU = Math.PI * 2;
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const hex = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const shade = (h, k) => { const c = hex(h).map((v) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)))); return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''); };
  const rgba = (h, a) => { const [r, g, b] = hex(h); return `rgba(${r},${g},${b},${a})`; };
  const INK = 'rgba(34,22,52,.9)';
  function lin(g, x0, y0, x1, y1, stops) { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach((c, i) => gr.addColorStop(Array.isArray(c) ? c[0] : i / (stops.length - 1), Array.isArray(c) ? c[1] : c)); return gr; }
  function rad(g, x, y, r0, r1, stops, fx, fy) { const gr = g.createRadialGradient(fx ?? x, fy ?? y, r0, x, y, r1); stops.forEach((c, i) => gr.addColorStop(Array.isArray(c) ? c[0] : i / (stops.length - 1), Array.isArray(c) ? c[1] : c)); return gr; }
  function ell(g, x, y, rx, ry, fill, stroke, lw = 0.45) { g.beginPath(); g.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), 0, 0, TAU); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } }
  function rr(g, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function fs(g, fill, stroke, lw = 0.45) { if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke(); } }
  function poly(g, pts) { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); }
  function line(g, pts, stroke, lw) { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.strokeStyle = stroke; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); }
  function glow(g, x, y, r, color, a = 1) { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = rad(g, x, y, 0, r, [[0, rgba(color, a)], [0.4, rgba(color, a * 0.35)], [1, rgba(color, 0)]]); g.fillRect(x - r, y - r, r * 2, r * 2); g.restore(); }
  function softShadow(g, x, y, rx, ry, a = 0.32) { g.save(); g.fillStyle = rad(g, 0, 0, 0, 1, [[0, `rgba(10,14,40,${a})`], [0.65, `rgba(10,14,40,${a * 0.55})`], [1, 'rgba(10,14,40,0)']]); g.translate(x, y); g.scale(rx, ry); g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore(); }

  // ================= CHARACTERS (chibi anime, drawn in a 16x16 box, feet at y=16) =================
  function eyes(g, x, y, iris, o = {}) {
    const sp = o.sp ?? 1.8, rx = o.rx ?? 0.78, ry = o.ry ?? 1.05;
    for (const s of [-1, 1]) {
      const ex = x + s * sp;
      ell(g, ex, y, rx + 0.12, ry + 0.12, '#1c1230');
      ell(g, ex, y + 0.08, rx, ry, lin(g, 0, y - ry, 0, y + ry, ['#1c1230', iris, shade(iris, 0.45)]));
      ell(g, ex - 0.25, y - 0.38, 0.3, 0.3, '#ffffff');
      ell(g, ex + 0.28, y + 0.42, 0.14, 0.14, 'rgba(255,255,255,.85)');
      if (o.lash) line(g, [ex - rx - 0.1, y - ry + 0.05, ex + rx, y - ry - 0.15], '#1c1230', 0.32);
    }
  }
  function head(g, o) {
    const cx = 8, cy = o.hy ?? 6.5, r = o.hr ?? 4.35;
    if (o.ears) { for (const s of [-1, 1]) { poly(g, [cx + s * 3.6, cy - 0.2, cx + s * 7.4, cy - 2.6, cx + s * 4.1, cy + 1.6]); fs(g, lin(g, cx, cy - 3, cx, cy + 2, [shade(o.skin, 0.15), shade(o.skin, -0.15)]), INK, 0.4); } }
    ell(g, cx, cy, r, r * 0.96, rad(g, cx - 1.2, cy - 1.4, 0.5, r * 1.15, [shade(o.skin, 0.22), o.skin, shade(o.skin, -0.16)]), INK, 0.5);
    ell(g, cx - 2.6, cy + 1.4, 0.9, 0.5, rgba('#ff6b8a', 0.38)); ell(g, cx + 2.6, cy + 1.4, 0.9, 0.5, rgba('#ff6b8a', 0.38));
    if (!o.noEyes) eyes(g, cx, cy + 0.45, o.eye || '#5a7bff', { lash: o.lash, sp: o.esp, rx: o.erx, ry: o.ery });
    if (o.mouth !== false) { g.beginPath(); if (o.grin) { g.moveTo(cx - 0.8, cy + 2.35); g.quadraticCurveTo(cx, cy + 3.1, cx + 0.8, cy + 2.35); g.closePath(); fs(g, '#7a2036'); } else { g.moveTo(cx - 0.55, cy + 2.4); g.quadraticCurveTo(cx, cy + 2.85, cx + 0.55, cy + 2.4); g.strokeStyle = '#6a2a3a'; g.lineWidth = 0.32; g.lineCap = 'round'; g.stroke(); } }
  }
  function body(g, o) {
    const top = o.by ?? 10.4;
    // legs + shoes
    for (const s of [-1, 1]) { rr(g, 8 + s * 1.25 - 0.8, 13.6, 1.6, 2.1, 0.6); fs(g, o.pants || shade(o.cloth, -0.35), INK, 0.35); ell(g, 8 + s * 1.35, 15.7, 1.15, 0.62, lin(g, 0, 15, 0, 16.3, [shade(o.shoe || '#5a3a2a', 0.2), o.shoe || '#5a3a2a']), INK, 0.35); }
    // torso / robe
    g.beginPath();
    if (o.robe) { g.moveTo(5.2, top); g.quadraticCurveTo(8, top - 1.1, 10.8, top); g.lineTo(12.1, 15.6); g.quadraticCurveTo(8, 16.4, 3.9, 15.6); g.closePath(); }
    else { g.moveTo(5.2, top); g.quadraticCurveTo(8, top - 1.1, 10.8, top); g.lineTo(11.4, 14.2); g.quadraticCurveTo(8, 14.9, 4.6, 14.2); g.closePath(); }
    fs(g, lin(g, 4, top, 12, 15, [shade(o.cloth, 0.28), o.cloth, shade(o.cloth, -0.25)]), INK, 0.45);
    if (o.trim) { g.save(); g.clip(); line(g, [8, top - 0.5, 8, 16], o.trim, 0.7); g.restore(); }
    if (o.belt) { rr(g, 4.9, 12.5, 6.2, 0.75, 0.3); fs(g, o.belt, INK, 0.25); ell(g, 8, 12.88, 0.5, 0.42, '#ffd36b'); }
    if (o.apron) { g.beginPath(); g.moveTo(6.1, 11.4); g.lineTo(9.9, 11.4); g.lineTo(10.3, 14.6); g.lineTo(5.7, 14.6); g.closePath(); fs(g, lin(g, 0, 11, 0, 15, [shade(o.apron, 0.2), o.apron]), INK, 0.35); }
    if (o.plate) { g.beginPath(); g.moveTo(5.4, top + 0.2); g.quadraticCurveTo(8, top - 0.6, 10.6, top + 0.2); g.lineTo(10.2, 12.4); g.quadraticCurveTo(8, 13.2, 5.8, 12.4); g.closePath(); fs(g, lin(g, 5, top, 11, 13, ['#ffffff', '#b9c6de', '#6d7c9c']), INK, 0.35); line(g, [6.6, top + 0.8, 7.6, 12], 'rgba(255,255,255,.7)', 0.3); }
    if (o.cape) { g.beginPath(); g.moveTo(5, top + 0.2); g.quadraticCurveTo(3.2, 13.5, 3.5, 15.8); g.lineTo(5.6, 15.2); g.lineTo(5.9, top + 0.8); g.closePath(); fs(g, shade(o.cape, -0.1), INK, 0.35); g.beginPath(); g.moveTo(11, top + 0.2); g.quadraticCurveTo(12.8, 13.5, 12.5, 15.8); g.lineTo(10.4, 15.2); g.lineTo(10.1, top + 0.8); g.closePath(); fs(g, o.cape, INK, 0.35); }
    // arms + hands
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(8 + s * 3.15, top + 1.9, 0.95, 1.9, s * -0.25, 0, TAU); fs(g, lin(g, 0, top, 0, top + 4, [shade(o.sleeve || o.cloth, 0.2), shade(o.sleeve || o.cloth, -0.2)]), INK, 0.35); ell(g, 8 + s * 3.5, top + 3.6, 0.75, 0.72, o.glove || o.skin, INK, 0.3); }
    // neck shadow + collar
    ell(g, 8, top + 0.1, 1.5, 0.5, rgba('#000000', 0.18));
    if (o.collar) { g.beginPath(); g.moveTo(6.2, top - 0.2); g.lineTo(8, top + 1.6); g.lineTo(9.8, top - 0.2); g.lineTo(9, top - 0.3); g.lineTo(8, top + 0.6); g.lineTo(7, top - 0.3); g.closePath(); fs(g, o.collar, INK, 0.25); }
  }
  // hair: back (behind the head) and front (bangs) layers
  function hairBack(g, o) {
    const c = o.hair; if (!c || o.hairStyle === 'bald') return;
    const f = lin(g, 0, 1, 0, 14, [shade(c, 0.25), c, shade(c, -0.3)]);
    if (o.hairStyle === 'long') { g.beginPath(); g.moveTo(3.3, 6); g.quadraticCurveTo(2.6, 11.5, 3.4, 14.2); g.quadraticCurveTo(8, 15.2, 12.6, 14.2); g.quadraticCurveTo(13.4, 11.5, 12.7, 6); g.closePath(); fs(g, f, INK, 0.45); }
    if (o.hairStyle === 'bun') { ell(g, 8, 1.4, 2.1, 1.8, f, INK, 0.45); }
    if (o.hairStyle === 'braid') { for (let i = 0; i < 4; i++) ell(g, 11.9 + i * 0.15, 8.6 + i * 1.35, 1.05, 0.85, f, INK, 0.35); }
  }
  function hairFront(g, o) {
    const c = o.hair; if (!c || o.hairStyle === 'bald') return;
    const f = lin(g, 0, 1.5, 0, 8, [shade(c, 0.35), c, shade(c, -0.25)]);
    g.beginPath();
    switch (o.hairStyle) {
      case 'spiky':
        g.moveTo(3.4, 7.4); g.lineTo(2.9, 4.4); g.lineTo(4.2, 4.8); g.lineTo(4.4, 2.2); g.lineTo(6.1, 3.2); g.lineTo(7.2, 0.9); g.lineTo(8.6, 2.8); g.lineTo(10.4, 1.3); g.lineTo(10.8, 3.6); g.lineTo(12.8, 3.4); g.lineTo(12.1, 5.2); g.lineTo(13, 7.2);
        g.quadraticCurveTo(11.2, 4.8, 9.6, 5.4); g.lineTo(8.6, 4.2); g.lineTo(7.4, 5.6); g.lineTo(6, 4.6); g.quadraticCurveTo(4.6, 5.6, 3.4, 7.4); break;
      case 'neat':
        g.moveTo(3.4, 7.2); g.quadraticCurveTo(3.2, 1.8, 8, 1.9); g.quadraticCurveTo(12.9, 1.8, 12.6, 7.2); g.quadraticCurveTo(11.6, 4.4, 9.4, 4.2); g.quadraticCurveTo(6.4, 4.6, 5.6, 3.8); g.quadraticCurveTo(4.5, 5, 3.4, 7.2); break;
      case 'short':
        g.moveTo(3.5, 7.6); g.quadraticCurveTo(3, 2, 8, 2); g.quadraticCurveTo(13, 2, 12.5, 7.6); g.lineTo(11.6, 5.2); g.lineTo(10.6, 6); g.lineTo(9.8, 4.6); g.lineTo(8.6, 5.8); g.lineTo(7.4, 4.5); g.lineTo(6.1, 5.9); g.lineTo(5.3, 4.8); g.lineTo(4.4, 6); g.closePath(); break;
      default: // long / bun / braid: side-swept bangs
        g.moveTo(3.3, 8.2); g.quadraticCurveTo(2.8, 2, 8, 2); g.quadraticCurveTo(13.2, 2, 12.7, 8.2); g.quadraticCurveTo(12, 5.2, 10.2, 4.6); g.quadraticCurveTo(9.4, 6, 7.2, 6.2); g.quadraticCurveTo(8.2, 5.2, 8, 4.4); g.quadraticCurveTo(6.2, 5.8, 4.6, 5.4); g.quadraticCurveTo(3.8, 6.4, 3.3, 8.2);
    }
    g.closePath(); fs(g, f, INK, 0.45);
    // shine
    g.save(); g.globalAlpha = 0.55; line(g, [5.2, 3.6, 6.6, 2.9], '#ffffff', 0.38); line(g, [9.6, 2.8, 10.4, 3.2], '#ffffff', 0.3); g.restore();
  }
  function hatWizard(g, c) { g.beginPath(); g.moveTo(2.3, 4.5); g.quadraticCurveTo(8, 2.6, 13.7, 4.5); g.quadraticCurveTo(8, 6.1, 2.3, 4.5); fs(g, shade(c, -0.15), INK, 0.4); g.beginPath(); g.moveTo(4.4, 4.2); g.quadraticCurveTo(7.6, -2.2, 11.6, -5.6); g.quadraticCurveTo(10.2, -1, 11.6, 4.2); g.closePath(); fs(g, lin(g, 4, -5, 12, 4, [shade(c, 0.35), c, shade(c, -0.2)]), INK, 0.45); line(g, [4.9, 3.3, 11.2, 3.3], '#ffd36b', 0.55); ell(g, 9.1, 0.6, 0.55, 0.55, '#fff2a8'); }
  function hatStraw(g) { ell(g, 8, 4.2, 6.2, 1.5, lin(g, 0, 3, 0, 5.6, ['#ffe9a8', '#d6a64a']), INK, 0.4); g.beginPath(); g.moveTo(4.6, 4); g.quadraticCurveTo(4.8, 0.6, 8, 0.6); g.quadraticCurveTo(11.2, 0.6, 11.4, 4); g.closePath(); fs(g, lin(g, 0, 0.5, 0, 4, ['#fff2c0', '#e0b458']), INK, 0.4); line(g, [4.8, 3.2, 11.2, 3.2], '#e8505b', 0.7); }
  function helmet(g, o) {
    const m = lin(g, 3, 1, 13, 9, ['#ffffff', '#c3cfe4', '#7685a6']);
    g.beginPath(); g.moveTo(3.3, 8.6); g.quadraticCurveTo(2.9, 1.5, 8, 1.4); g.quadraticCurveTo(13.1, 1.5, 12.7, 8.6); g.lineTo(11.2, 8.6); g.lineTo(11, 6.2); g.lineTo(5, 6.2); g.lineTo(4.8, 8.6); g.closePath(); fs(g, m, INK, 0.45);
    if (o.visor) { rr(g, 4.9, 5.2, 6.2, 1.2, 0.4); fs(g, '#2a2440', INK, 0.3); }
    line(g, [8, 1.6, 8, 5.8], 'rgba(255,255,255,.7)', 0.4);
    if (o.plume) { g.beginPath(); g.moveTo(8, 1.6); g.quadraticCurveTo(9, -2.6, 12.6, -1.8); g.quadraticCurveTo(10.6, -0.6, 10.2, 1.6); g.closePath(); fs(g, lin(g, 8, -2, 12, 2, [shade(o.plume, 0.3), o.plume]), INK, 0.4); }
    if (o.horns) { for (const s of [-1, 1]) { g.beginPath(); g.moveTo(8 + s * 3.6, 3.4); g.quadraticCurveTo(8 + s * 6.4, 2.6, 8 + s * 6.2, -0.6); g.quadraticCurveTo(8 + s * 5.2, 1.6, 8 + s * 3.2, 2); g.closePath(); fs(g, lin(g, 0, -1, 0, 4, ['#fff7e0', '#d8c39a']), INK, 0.35); } }
  }
  function hood(g, c, mask) {
    g.beginPath(); g.moveTo(2.8, 10); g.quadraticCurveTo(2, 1.2, 8, 0.8); g.quadraticCurveTo(14, 1.2, 13.2, 10); g.quadraticCurveTo(11.6, 6, 8, 5.4); g.quadraticCurveTo(4.4, 6, 2.8, 10); g.closePath();
    fs(g, lin(g, 0, 1, 0, 10, [shade(c, 0.25), c, shade(c, -0.35)]), INK, 0.45);
    if (mask) { g.beginPath(); g.moveTo(3.9, 7.9); g.quadraticCurveTo(8, 7, 12.1, 7.9); g.lineTo(11.4, 10.6); g.quadraticCurveTo(8, 11.6, 4.6, 10.6); g.closePath(); fs(g, lin(g, 0, 7, 0, 11, [shade(mask, 0.15), shade(mask, -0.2)]), INK, 0.35); }
  }
  function beard(g, c, long) { g.beginPath(); g.moveTo(4.4, 7.4); g.quadraticCurveTo(4.8, long ? 13.4 : 11.4, 8, long ? 14.2 : 11.9); g.quadraticCurveTo(11.2, long ? 13.4 : 11.4, 11.6, 7.4); g.quadraticCurveTo(10.2, 9.4, 8, 9.2); g.quadraticCurveTo(5.8, 9.4, 4.4, 7.4); fs(g, lin(g, 0, 7, 0, 14, [shade(c, 0.3), c, shade(c, -0.2)]), INK, 0.4); ell(g, 8, 9.9, 0.8, 0.35, '#7a2036'); }
  function weaponHeld(g, kind) {
    if (kind === 'dagger') { g.save(); g.translate(12, 12.6); g.rotate(-0.7); poly(g, [-0.35, 0, 0.35, 0, 0.25, -3.4, 0, -4, -0.25, -3.4]); fs(g, lin(g, -1, 0, 1, -4, ['#ffffff', '#9fb0cc']), INK, 0.3); rr(g, -1, -0.1, 2, 0.5, 0.2); fs(g, '#ffd36b', INK, 0.2); g.restore(); }
    if (kind === 'club') { g.save(); g.translate(12.6, 13.6); g.rotate(-0.5); rr(g, -0.5, -1, 1, 3, 0.4); fs(g, '#6b4226', INK, 0.3); g.beginPath(); g.ellipse(0, -3, 1.5, 2.6, 0, 0, TAU); fs(g, lin(g, -1.5, -5, 1.5, -1, ['#b48a5a', '#6b4226']), INK, 0.35); g.restore(); }
    if (kind === 'staff') { line(g, [12.4, 15.6, 12.9, 4.6], '#7a4a2a', 0.7); ell(g, 12.9, 4.1, 1.05, 1.05, rad(g, 12.6, 3.8, 0, 1.1, ['#ffffff', '#7fe3ff', '#8a5cff']), INK, 0.3); }
    if (kind === 'spear') { line(g, [12.6, 16, 12.6, 3.6], '#7a4a2a', 0.6); poly(g, [12.6, 1.2, 13.4, 3.8, 11.8, 3.8]); fs(g, lin(g, 11.8, 1, 13.4, 4, ['#ffffff', '#9fb0cc']), INK, 0.3); }
  }
  function person(g, o) {
    if (o.cape) { /* cape drawn by body */ }
    hairBack(g, o);
    body(g, o);
    head(g, o);
    if (o.beard) beard(g, o.beard, o.longBeard);
    if (o.hood) hood(g, o.hood, o.mask); else hairFront(g, o);
    if (o.helmet) helmet(g, o.helmet);
    if (o.wizard) hatWizard(g, o.wizard);
    if (o.straw) hatStraw(g);
    if (o.ribbon) { g.save(); g.translate(11.4, 2.8); g.rotate(0.4); poly(g, [0, 0, -1.6, -1.2, -1.6, 1.2]); fs(g, o.ribbon, INK, 0.3); poly(g, [0, 0, 1.6, -1.2, 1.6, 1.2]); fs(g, o.ribbon, INK, 0.3); ell(g, 0, 0, 0.5, 0.5, shade(o.ribbon, 0.3)); g.restore(); }
    if (o.glasses) { for (const s of [-1, 1]) ell(g, 8 + s * 1.8, 6.95, 1.15, 1.05, 'rgba(200,230,255,.18)', '#3a2a1a', 0.3); line(g, [7.1, 6.9, 8.9, 6.9], '#3a2a1a', 0.25); }
    if (o.mustache) { g.beginPath(); g.moveTo(8, 8.5); g.quadraticCurveTo(6.2, 8.1, 5.6, 9.2); g.quadraticCurveTo(6.8, 9.2, 8, 8.9); g.quadraticCurveTo(9.2, 9.2, 10.4, 9.2); g.quadraticCurveTo(9.8, 8.1, 8, 8.5); fs(g, o.mustache, INK, 0.25); }
    if (o.weapon) weaponHeld(g, o.weapon);
  }
  const SKIN = '#ffd9bf', SKIN2 = '#f3c29c', SKIN3 = '#d9a07a';
  const PEOPLE = {
    1084: { skin: SKIN, hair: '#eef2ff', hairStyle: 'long', eye: '#8a5cff', cloth: '#6a4bd6', sleeve: '#5a3fc0', robe: true, trim: '#ffd36b', wizard: '#5a3fc0', beard: '#f4f6ff', longBeard: true, mouth: false, weapon: 'staff', shoe: '#3a2a5a' },
    1085: { skin: SKIN2, hair: '#8a5a34', hairStyle: 'short', eye: '#4a9a5a', cloth: '#c8a06a', pants: '#6a5a4a', belt: '#5a3a22', shoe: '#5a3a22' },
    1086: { skin: SKIN2, hair: '#3a2a22', hairStyle: 'neat', eye: '#6a4a2a', cloth: '#3f8f6a', apron: '#f1e6cf', mustache: '#3a2a22', belt: '#5a3a22', grin: true },
    1087: { skin: SKIN3, hair: '#d2602e', hairStyle: 'bald', eye: '#3a6ad0', cloth: '#7a5a44', apron: '#4a3a30', helmet: { horns: true }, beard: '#e06a2e', mouth: false, glove: '#4a3a30' },
    1088: { skin: SKIN, hair: '#f08a3e', hairStyle: 'braid', eye: '#3fae6a', cloth: '#5fae5a', apron: '#4a72c8', straw: true, lash: true, shoe: '#7a4a2a' },
    1096: { skin: SKIN, hair: '#3a2a22', hairStyle: 'bald', eye: '#3a6ad0', cloth: '#3e6ad0', sleeve: '#a9b8d4', plate: true, helmet: { visor: true, plume: '#4aa3ff' }, glove: '#a9b8d4', shoe: '#4a5470', noEyes: true, mouth: false, weapon: 'spear' },
    1097: { skin: SKIN, hair: '#c93a4a', hairStyle: 'long', eye: '#d0364a', cloth: '#c8d4ea', sleeve: '#a9b8d4', plate: true, cape: '#d0364a', helmet: { plume: '#ff5a6a' }, glove: '#a9b8d4', shoe: '#4a5470', lash: true },
    1098: { skin: SKIN, hair: '#6a3e26', hairStyle: 'neat', eye: '#3a6ad0', cloth: '#2f4f9a', trim: '#ffd36b', collar: '#ffffff', glasses: true, shoe: '#2a2440' },
    1099: { skin: SKIN, hair: '#a0542e', hairStyle: 'long', eye: '#e0508a', cloth: '#f06aa8', sleeve: '#ffffff', robe: true, trim: '#ffffff', ribbon: '#ff5a8a', lash: true, shoe: '#a03a6a' },
    1100: { skin: SKIN2, hair: '#c9ccd8', hairStyle: 'bun', eye: '#6a5a4a', cloth: '#8a6a4a', robe: true, collar: '#e6d2b0', glasses: true, shoe: '#4a3a2a' },
    goblin: { skin: '#8fd45a', hair: '#2a3a1e', hairStyle: 'spiky', eye: '#ffd23a', cloth: '#8a5a34', belt: '#3a2a1a', ears: true, grin: true, pants: '#4a3a2a', shoe: '#3a2a1a', weapon: 'dagger' },
    1112: { skin: SKIN2, hair: '#3a2a22', hairStyle: 'short', eye: '#c93a3a', cloth: '#6a4a2e', hood: '#3f7a4a', mask: '#2f5a38', belt: '#2a1a12', mouth: false, weapon: 'dagger', shoe: '#2a1a12' },
    1111: { skin: SKIN3, eye: '#ff3a3a', cloth: '#7a1e2e', hood: '#9a2232', mask: '#2a1a22', cape: '#5a1020', belt: '#ffd36b', mouth: false, weapon: 'dagger', shoe: '#2a1a12', glowEyes: '#ff3a3a' },
  };

  // ================= MONSTERS =================
  function slime(g) {
    softShadow(g, 8, 15.6, 6, 1.4, 0.0);
    g.beginPath(); g.moveTo(1.6, 15.4); g.quadraticCurveTo(1.2, 8.2, 8, 6.2); g.quadraticCurveTo(14.8, 8.2, 14.4, 15.4); g.quadraticCurveTo(8, 16.6, 1.6, 15.4); g.closePath();
    fs(g, rad(g, 6, 9, 0.5, 9, ['#c8fff0', '#4fe0b6', '#1f9a8a', '#13606a'], 5.4, 8.4), 'rgba(12,60,70,.9)', 0.5);
    g.save(); g.globalAlpha = 0.85; ell(g, 5.2, 9.4, 1.6, 0.9, '#ffffff'); ell(g, 11.4, 10.6, 0.5, 0.35, '#ffffff'); g.restore();
    ell(g, 6.3, 11.8, 0.8, 1.05, '#0d2a30'); ell(g, 9.7, 11.8, 0.8, 1.05, '#0d2a30'); ell(g, 6.05, 11.45, 0.3, 0.3, '#fff'); ell(g, 9.45, 11.45, 0.3, 0.3, '#fff');
    g.beginPath(); g.moveTo(7.3, 13.4); g.quadraticCurveTo(8, 14, 8.7, 13.4); g.strokeStyle = '#0d2a30'; g.lineWidth = 0.35; g.stroke();
    ell(g, 5, 13, 0.9, 0.45, rgba('#ff7aa8', 0.45)); ell(g, 11, 13, 0.9, 0.45, rgba('#ff7aa8', 0.45));
  }
  function bat(g) {
    const wing = lin(g, 0, 4, 0, 13, ['#a98bff', '#5a3aa8', '#2a1a5a']);
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(8 + s * 1.6, 8.6); g.quadraticCurveTo(8 + s * 5.6, 3.6, 8 + s * 8, 5.2); g.quadraticCurveTo(8 + s * 7, 7.4, 8 + s * 7.6, 9.4); g.quadraticCurveTo(8 + s * 6, 9, 8 + s * 5.6, 11); g.quadraticCurveTo(8 + s * 4.2, 9.8, 8 + s * 3.6, 11.6); g.quadraticCurveTo(8 + s * 2.6, 10.6, 8 + s * 1.6, 11); g.closePath(); fs(g, wing, INK, 0.45); }
    for (const s of [-1, 1]) { poly(g, [8 + s * 1.2, 6.6, 8 + s * 2.8, 3.6, 8 + s * 2.8, 7.2]); fs(g, '#6a4ab8', INK, 0.35); }
    ell(g, 8, 8.8, 2.9, 2.8, rad(g, 7.2, 7.8, 0.3, 3.2, ['#b9a0ff', '#6a4ab8', '#3a2478']), INK, 0.45);
    ell(g, 7, 8.4, 0.62, 0.72, '#ffe24a'); ell(g, 9, 8.4, 0.62, 0.72, '#ffe24a'); ell(g, 7, 8.5, 0.25, 0.5, '#2a1040'); ell(g, 9, 8.5, 0.25, 0.5, '#2a1040');
    poly(g, [7.4, 10.1, 7.7, 10.9, 8, 10.1]); fs(g, '#fff'); poly(g, [8.3, 10.1, 8.6, 10.9, 8.9, 10.1]); fs(g, '#fff');
  }
  function crab(g) {
    const sh = rad(g, 6.6, 9.4, 0.4, 7, ['#ffd0a0', '#ff6a3a', '#b8301e', '#6a1410']);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) line(g, [8 + s * 3.4, 12.6 + i * 0.7, 8 + s * (5.6 + i * 0.5), 13.6 + i * 0.9, 8 + s * (6.2 + i * 0.4), 15.8], '#8a2416', 0.55);
    for (const s of [-1, 1]) { line(g, [8 + s * 4, 11, 8 + s * 5.6, 8.6], '#8a2416', 0.7); g.beginPath(); g.ellipse(8 + s * 5.9, 7.2, 1.9, 1.5, s * 0.5, 0, TAU); fs(g, sh, INK, 0.4); poly(g, [8 + s * 5.6, 6.6, 8 + s * 7.6, 5.4, 8 + s * 6.9, 7.2]); fs(g, '#2a0a0a'); }
    g.beginPath(); g.ellipse(8, 12, 5.2, 3.4, 0, 0, TAU); fs(g, sh, INK, 0.5);
    g.save(); g.globalCompositeOperation = 'lighter'; line(g, [5.6, 12.4, 7, 11.6, 8.2, 12.8], 'rgba(255,190,80,.75)', 0.35); line(g, [9.4, 11.2, 10.4, 12.4], 'rgba(255,190,80,.7)', 0.3); g.restore();
    for (const s of [-1, 1]) { line(g, [8 + s * 1.2, 9.4, 8 + s * 1.6, 7.6], '#8a2416', 0.45); ell(g, 8 + s * 1.6, 7.3, 0.8, 0.8, '#fff', INK, 0.3); ell(g, 8 + s * 1.7, 7.3, 0.38, 0.45, '#1a0a0a'); }
    ell(g, 6.4, 10.6, 1.2, 0.5, 'rgba(255,255,255,.45)');
  }
  function spider(g) {
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const a = -0.5 + i * 0.42; line(g, [8 + s * 2, 11.6, 8 + s * (4.2 + i * 0.5), 9.6 - i * 0.2 + a * 2, 8 + s * (6.4 + i * 0.3), 15.6 - (i === 0 ? 1.4 : 0)], '#2a1a3a', 0.62); }
    ell(g, 8, 9.2, 4.2, 3.6, rad(g, 7, 7.6, 0.4, 4.6, ['#a07ac8', '#5a3a7a', '#24163a']), INK, 0.45);
    g.save(); g.globalAlpha = 0.9; poly(g, [8, 6.8, 9, 8.6, 8, 10.6, 7, 8.6]); fs(g, '#ff4a6a'); g.restore();
    ell(g, 8, 12.6, 2.6, 2.1, rad(g, 7.4, 12, 0.2, 2.8, ['#8a68b0', '#3a2656']), INK, 0.45);
    for (const [x, y, r] of [[7, 12.2, 0.55], [9, 12.2, 0.55], [7.6, 13.2, 0.35], [8.4, 13.2, 0.35]]) { ell(g, x, y, r, r, '#ff3a4a'); ell(g, x - 0.15, y - 0.15, r * 0.35, r * 0.35, '#ffd0d8'); }
  }
  function beetle(g) {
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) line(g, [8 + s * 3, 11 + i * 1.4, 8 + s * 5.4, 11.6 + i * 1.6, 8 + s * 6, 15.4], '#2a3040', 0.6);
    ell(g, 8, 7.4, 2.4, 1.8, lin(g, 0, 5.6, 0, 9, ['#8a96b0', '#3a4258']), INK, 0.4);
    g.beginPath(); g.moveTo(8, 6); g.quadraticCurveTo(8.6, 3, 7.6, 1.6); g.quadraticCurveTo(9.8, 3.2, 9.2, 6.4); g.closePath(); fs(g, lin(g, 0, 1, 0, 6, ['#e6ecf8', '#6a7898']), INK, 0.35);
    g.beginPath(); g.ellipse(8, 11.8, 5, 4.2, 0, 0, TAU); fs(g, lin(g, 3, 8, 13, 16, ['#e8f0ff', '#8fa6d4', '#3e4f86', '#1e2446']), INK, 0.5);
    line(g, [8, 7.8, 8, 16], 'rgba(20,24,50,.8)', 0.4);
    g.save(); g.globalAlpha = 0.7; g.beginPath(); g.ellipse(6, 10.2, 1.4, 2.2, 0.3, 0, TAU); fs(g, '#ffffff'); g.restore();
    ell(g, 6.9, 7.4, 0.45, 0.45, '#7fe3ff'); ell(g, 9.1, 7.4, 0.45, 0.45, '#7fe3ff');
  }
  function wisp(g) {
    g.save(); g.globalCompositeOperation = 'lighter'; glow(g, 8, 9.4, 7, '#59d6ff', 0.55); g.restore();
    g.beginPath(); g.moveTo(8, 2.2); g.quadraticCurveTo(13.2, 5.8, 12.6, 10.4); g.quadraticCurveTo(12.4, 13.6, 10.6, 15.6); g.quadraticCurveTo(10, 13.8, 9, 15.2); g.quadraticCurveTo(8.2, 13.6, 7, 15.4); g.quadraticCurveTo(6, 13.6, 5.2, 15.2); g.quadraticCurveTo(3.4, 13, 3.4, 10.2); g.quadraticCurveTo(3, 5.8, 8, 2.2); g.closePath();
    fs(g, rad(g, 7.2, 8, 0.4, 8, ['rgba(255,255,255,.98)', 'rgba(190,240,255,.9)', 'rgba(120,200,255,.75)', 'rgba(90,120,255,.55)']), 'rgba(60,110,200,.7)', 0.45);
    ell(g, 6.5, 9.2, 0.85, 1.2, '#1a2a5a'); ell(g, 9.5, 9.2, 0.85, 1.2, '#1a2a5a'); ell(g, 6.3, 8.8, 0.3, 0.3, '#fff'); ell(g, 9.3, 8.8, 0.3, 0.3, '#fff');
    ell(g, 8, 11.6, 0.7, 0.8, '#1a2a5a');
  }
  function beastRat(g) {
    const fur = lin(g, 0, 6, 0, 15, ['#c8bcd0', '#8a7a92', '#4a3e58']);
    g.beginPath(); g.moveTo(1.2, 12.2); g.quadraticCurveTo(0.2, 9.6, 2.6, 10.6); g.quadraticCurveTo(2.2, 12.4, 3.6, 12.6); g.strokeStyle = '#6a5a72'; g.lineWidth = 0.8; g.lineCap = 'round'; g.stroke();
    g.beginPath(); g.moveTo(3, 13.6); g.quadraticCurveTo(2.6, 8.4, 7.4, 8); g.lineTo(11, 7.6); g.quadraticCurveTo(14.6, 8.6, 14.8, 11.6); g.quadraticCurveTo(14.4, 13, 12.6, 13.2); g.lineTo(12.6, 15.6); g.lineTo(11, 15.6); g.lineTo(10.6, 13.8); g.lineTo(6, 14); g.lineTo(5.6, 15.6); g.lineTo(4, 15.6); g.closePath(); fs(g, fur, INK, 0.45);
    for (let i = 0; i < 5; i++) { const x = 4.4 + i * 1.5; poly(g, [x, 9 - i * 0.1, x + 0.8, 5.6 + (i % 2) * 0.8, x + 1.4, 8.8]); fs(g, lin(g, 0, 5, 0, 9, ['#e6f0ff', '#5a8a6a']), INK, 0.3); }
    poly(g, [11.2, 8, 11.6, 5.6, 12.8, 7.8]); fs(g, '#8a7a92', INK, 0.35); poly(g, [11.6, 7.6, 11.8, 6.6, 12.4, 7.6]); fs(g, '#ff9ab8');
    ell(g, 12.8, 9.9, 0.7, 0.75, '#ffe24a'); ell(g, 12.9, 9.95, 0.28, 0.5, '#1a1020');
    ell(g, 14.7, 11.4, 0.55, 0.45, '#2a1a2a');
    poly(g, [13.6, 12.5, 13.9, 13.4, 14.2, 12.5]); fs(g, '#fff');
  }
  function ogre(g) {
    const sk = rad(g, 6.4, 6, 0.5, 10, ['#d8c0ff', '#9a78d0', '#5a3e8a', '#33224e']);
    for (const s of [-1, 1]) { rr(g, 8 + s * 2.2 - 1.2, 12.4, 2.4, 3.6, 0.9); fs(g, '#4a3a6a', INK, 0.4); }
    g.beginPath(); g.moveTo(2.6, 13.6); g.quadraticCurveTo(1.6, 6.6, 8, 5.4); g.quadraticCurveTo(14.4, 6.6, 13.4, 13.6); g.quadraticCurveTo(8, 15, 2.6, 13.6); fs(g, sk, INK, 0.5);
    rr(g, 3.4, 11.4, 9.2, 2.2, 0.8); fs(g, lin(g, 0, 11, 0, 14, ['#a0683a', '#5a3418']), INK, 0.35);
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(8 + s * 5.4, 10.4, 1.5, 2.8, s * -0.3, 0, TAU); fs(g, sk, INK, 0.45); }
    ell(g, 8, 4.8, 3.4, 3, sk, INK, 0.45);
    poly(g, [7.2, 2.4, 8, -0.8, 8.8, 2.4]); fs(g, lin(g, 0, -1, 0, 2.4, ['#fff7e0', '#c8b088']), INK, 0.3);
    ell(g, 8, 4.4, 1.5, 1.35, '#fff', INK, 0.35); ell(g, 8, 4.5, 0.75, 0.85, '#ff3a5a'); ell(g, 8, 4.5, 0.32, 0.5, '#1a0a12'); ell(g, 7.7, 4.1, 0.25, 0.25, '#fff');
    line(g, [6.2, 3, 7.4, 3.5], '#2a1440', 0.45); line(g, [9.8, 3, 8.6, 3.5], '#2a1440', 0.45);
    g.beginPath(); g.moveTo(6.4, 6.6); g.quadraticCurveTo(8, 7.6, 9.6, 6.6); g.strokeStyle = '#2a1440'; g.lineWidth = 0.4; g.stroke();
    poly(g, [6.6, 6.8, 6.9, 5.7, 7.2, 6.9]); fs(g, '#fff7e0'); poly(g, [8.8, 6.9, 9.1, 5.7, 9.4, 6.8]); fs(g, '#fff7e0');
    weaponHeld(g, 'club');
  }
  const MON = { 1108: slime, 1120: bat, 1110: crab, 1122: spider, 1124: beetle, 1121: wisp, 1123: beastRat, 1109: ogre };

  // ================= PROPS =================
  function tree(g, x, y, kind, s = 1, r = Math.random) {
    // x,y = trunk base (world px). kind: green | autumn | pine | bush | berry
    g.save(); g.translate(x, y); g.scale(s, s);
    softShadow(g, 1.5, 0.2, 9, 3.2, 0.34);
    if (kind === 'bush' || kind === 'berry') {
      const P = ['#b8f07a', '#5fbf4a', '#2f7a38', '#1c4a2a'];
      for (const [bx, by, br] of [[-3.6, -2.6, 3.4], [3.4, -2.8, 3.6], [0, -4.6, 4.2]]) ell(g, bx, by, br, br * 0.9, rad(g, bx - br * 0.4, by - br * 0.5, 0.2, br * 1.2, P), 'rgba(20,50,28,.55)', 0.4);
      if (kind === 'berry') for (const [bx, by] of [[-2, -3], [2.4, -4.4], [0.4, -1.8], [-3.6, -1.4]]) { ell(g, bx, by, 0.75, 0.75, '#ff4a7a', 'rgba(80,10,30,.6)', 0.25); ell(g, bx - 0.25, by - 0.25, 0.22, 0.22, '#fff'); }
      g.restore(); return;
    }
    rr(g, -1.3, -6.5, 2.6, 6.8, 1); fs(g, lin(g, -1.3, 0, 1.3, 0, ['#8a5a36', '#5a3418', '#3a2010']), 'rgba(40,20,10,.6)', 0.35);
    if (kind === 'pine') {
      const P = ['#9ee08a', '#3f9a5a', '#1f5a3e', '#123a2e'];
      for (let i = 0; i < 3; i++) { const w = 7.6 - i * 1.9, yb = -4.6 - i * 4.2; g.beginPath(); g.moveTo(-w, yb); g.quadraticCurveTo(0, yb + 1.6, w, yb); g.lineTo(0.3, yb - 7.4); g.closePath(); fs(g, lin(g, -w, yb - 7, w, yb, P), 'rgba(14,44,30,.6)', 0.4); }
      g.save(); g.globalAlpha = 0.35; line(g, [-1.5, -12, -3.2, -8.6], '#ffffff', 0.5); g.restore();
      g.restore(); return;
    }
    const P = kind === 'autumn' ? ['#ffe6a0', '#ffb84a', '#e0702e', '#8a3a1e'] : kind === 'teal' ? ['#c8ffd8', '#4fc08a', '#1f7a62', '#0f3e3a'] : ['#d8ff9a', '#7ad05a', '#2f8a44', '#174a2e'];
    const blobs = [[-4.4, -9, 4.6], [4.4, -9.4, 4.8], [0, -13, 5.6], [-2.2, -8.2, 4.4], [2.6, -7.6, 4.2]];
    for (const [bx, by, br] of blobs) { const jx = (r() - 0.5) * 0.8, jy = (r() - 0.5) * 0.8; ell(g, bx + jx, by + jy, br, br * 0.92, rad(g, bx - br * 0.45, by - br * 0.55, 0.3, br * 1.25, P), rgba(P[3], 0.55), 0.4); }
    g.save(); g.globalAlpha = 0.5; for (const [bx, by, br] of [[-2.6, -14.4, 1.6], [2.2, -11.4, 1.1], [-5.6, -10.6, 1]]) ell(g, bx, by, br, br * 0.7, rgba(P[0], 0.9)); g.restore();
    if (kind === 'autumn') for (let i = 0; i < 4; i++) ell(g, (r() - 0.5) * 10, -8 - r() * 6, 0.5, 0.5, '#fff2a8');
    g.restore();
  }
  function rock(g, ore) {
    softShadow(g, 8.6, 15.4, 7, 1.8, 0.3);
    g.beginPath(); g.moveTo(1.6, 15.4); g.lineTo(2.4, 11); g.quadraticCurveTo(4, 7, 7.6, 6.6); g.quadraticCurveTo(12.6, 6.4, 14, 10.6); g.lineTo(14.6, 15.4); g.closePath();
    fs(g, lin(g, 2, 6, 14, 16, ore ? ['#c8d0e8', '#7a86a8', '#3e4662'] : ['#eef0f6', '#a8acbc', '#5e6274']), INK, 0.45);
    g.beginPath(); g.moveTo(3.4, 11); g.quadraticCurveTo(5, 8, 7.6, 7.8); g.lineTo(6.6, 11.4); g.closePath(); fs(g, 'rgba(255,255,255,.4)');
    line(g, [7.6, 7.8, 8.8, 12.6, 12.6, 11.8], 'rgba(40,40,70,.35)', 0.35);
    if (ore) for (const [x, y, r] of [[5.4, 12.6, 1.1], [10.4, 9.6, 0.9], [11.6, 13.2, 0.8], [8, 10.6, 0.6]]) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, x, y, r * 3, '#ffb86b', 0.5); g.restore(); poly(g, [x, y - r, x + r, y, x, y + r, x - r, y]); fs(g, lin(g, x - r, y - r, x + r, y + r, ['#fff2c0', '#ff9a3a']), 'rgba(90,40,10,.7)', 0.25); }
  }
  function herb(g) {
    softShadow(g, 8, 15.4, 5, 1.3, 0.25);
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.36; g.save(); g.translate(8, 15.2); g.rotate(a + Math.PI / 2); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-1.5, -4, 0, -7 + Math.abs(i - 3) * 0.7); g.quadraticCurveTo(1.5, -4, 0, 0); fs(g, lin(g, 0, 0, 0, -7, ['#2f8a44', '#8fe07a', '#d8ffb0']), 'rgba(20,60,30,.6)', 0.3); g.restore(); }
    for (const [x, y] of [[6, 8.6], [10.2, 9.2], [8.2, 7.2]]) { ell(g, x, y, 0.9, 0.9, rad(g, x - 0.3, y - 0.3, 0, 1, ['#ffffff', '#c9a8ff', '#8a5cff']), 'rgba(60,30,110,.6)', 0.25); }
  }
  function sign(g) {
    softShadow(g, 8, 15.6, 4.6, 1.2, 0.3);
    rr(g, 7.2, 8, 1.6, 8, 0.5); fs(g, lin(g, 7, 0, 9, 0, ['#9a6a40', '#5a3418']), INK, 0.35);
    rr(g, 2.6, 3, 10.8, 6.6, 1.2); fs(g, lin(g, 0, 3, 0, 9.6, ['#f2c88a', '#c8904e', '#8a5a2e']), INK, 0.45);
    rr(g, 3.6, 4, 8.8, 4.6, 0.8); fs(g, null, 'rgba(255,240,210,.55)', 0.3);
    line(g, [4.8, 5.6, 11, 5.6], 'rgba(70,40,20,.65)', 0.5); line(g, [4.8, 7.2, 9.4, 7.2], 'rgba(70,40,20,.65)', 0.5);
    ell(g, 3.4, 3.6, 0.35, 0.35, '#ffd36b'); ell(g, 12.6, 3.6, 0.35, 0.35, '#ffd36b');
  }
  function stallBase(g) {
    softShadow(g, 8, 15.6, 7.6, 1.6, 0.32);
    rr(g, 1.2, 8.6, 13.6, 7, 1); fs(g, lin(g, 0, 8, 0, 16, ['#e0a868', '#a86a38', '#6a3c1c']), INK, 0.45);
    for (let x = 3.6; x < 14; x += 2.6) line(g, [x, 9.2, x, 15.2], 'rgba(80,40,16,.45)', 0.3);
    rr(g, 0.8, 7.8, 14.4, 1.6, 0.6); fs(g, lin(g, 0, 7.8, 0, 9.4, ['#ffe2b0', '#c8884a']), INK, 0.35);
    for (const [x, c] of [[3.4, '#ff6a5a'], [5.6, '#ffd23a'], [8, '#8fe07a'], [10.4, '#ff9a3a'], [12.6, '#c87aff']]) ell(g, x, 7.2, 1.05, 0.95, rad(g, x - 0.3, 6.9, 0, 1.1, ['#ffffff', c, shade(c, -0.35)]), 'rgba(40,20,20,.55)', 0.25);
  }
  function hive(g) {
    softShadow(g, 8, 15.6, 6.4, 1.6, 0.3);
    for (let i = 0; i < 4; i++) { const w = 6.4 - i * 1.2, y = 14.6 - i * 2.4; ell(g, 8, y, w, 1.8, lin(g, 0, y - 1.8, 0, y + 1.8, ['#ffe6a0', '#f0b44a', '#b8762a']), 'rgba(90,50,10,.7)', 0.4); }
    ell(g, 8, 13.6, 1, 0.8, '#4a2a10');
    for (const [x, y] of [[3.2, 6.6], [12.6, 8]]) { ell(g, x, y, 0.7, 0.5, '#ffd23a', 'rgba(40,20,0,.8)', 0.25); ell(g, x - 0.3, y - 0.6, 0.45, 0.3, 'rgba(255,255,255,.8)'); }
  }
  function anvil(g) {
    softShadow(g, 8, 15.6, 6, 1.4, 0.3);
    rr(g, 5.4, 11.6, 5.2, 4, 0.6); fs(g, lin(g, 0, 11, 0, 16, ['#6a7088', '#2a2e40']), INK, 0.4);
    g.beginPath(); g.moveTo(1.6, 8.2); g.quadraticCurveTo(4, 8.2, 5, 9.2); g.lineTo(13.6, 9.2); g.lineTo(14.4, 8.2); g.lineTo(14.4, 11.8); g.lineTo(4.6, 11.8); g.quadraticCurveTo(3.6, 9.8, 1.6, 8.2); fs(g, lin(g, 0, 8, 0, 12, ['#c8d0e4', '#6a7088', '#3a3e54']), INK, 0.45);
    line(g, [5, 9.4, 13.6, 9.4], 'rgba(255,255,255,.7)', 0.35);
  }
  function chest(g) {
    softShadow(g, 8, 15.6, 6.6, 1.5, 0.32);
    rr(g, 2, 8.6, 12, 7, 1); fs(g, lin(g, 0, 8, 0, 16, ['#d08a4a', '#8a4a22', '#5a2a12']), INK, 0.45);
    g.beginPath(); g.moveTo(2, 9.6); g.quadraticCurveTo(2, 4.6, 8, 4.6); g.quadraticCurveTo(14, 4.6, 14, 9.6); g.closePath(); fs(g, lin(g, 0, 4.6, 0, 9.6, ['#ffb870', '#c06a30']), INK, 0.45);
    for (const x of [4.2, 11.8]) { rr(g, x - 0.7, 4.8, 1.4, 10.8, 0.3); fs(g, lin(g, 0, 5, 0, 15, ['#fff2b0', '#e0a030', '#a06010']), 'rgba(80,40,0,.7)', 0.25); }
    rr(g, 6.6, 8.4, 2.8, 3, 0.5); fs(g, lin(g, 0, 8.4, 0, 11.4, ['#fff2b0', '#e0a030']), 'rgba(80,40,0,.8)', 0.3); ell(g, 8, 10, 0.4, 0.5, '#5a2a08');
  }
  function cart(g) {
    softShadow(g, 8, 15.6, 7.6, 1.5, 0.3);
    rr(g, 1, 6.4, 14, 6.6, 1); fs(g, lin(g, 0, 6, 0, 13, ['#e6b070', '#a86a38', '#6a3c1c']), INK, 0.45);
    g.beginPath(); g.moveTo(1.4, 6.6); g.quadraticCurveTo(8, -1, 14.6, 6.6); g.closePath(); fs(g, lin(g, 0, 1, 0, 7, ['#fff6e0', '#e6d2b0']), INK, 0.45);
    line(g, [4.4, 4, 4.4, 6.6], 'rgba(120,90,60,.5)', 0.3); line(g, [8, 2.6, 8, 6.6], 'rgba(120,90,60,.5)', 0.3); line(g, [11.6, 4, 11.6, 6.6], 'rgba(120,90,60,.5)', 0.3);
    for (const x of [4, 12]) { ell(g, x, 13.4, 2.3, 2.3, lin(g, 0, 11, 0, 16, ['#8a5a36', '#3a2010']), INK, 0.4); ell(g, x, 13.4, 0.6, 0.6, '#ffd36b'); }
  }
  function flowerSprite(g) { herb(g); }
  const PROPS = { 83: sign, 29: herb, 57: cart, 94: hive, 128: anvil, 1089: chest, rock: (g) => rock(g, false), ore: (g) => rock(g, true) };
  const TREE_IDS = { 3: 'autumn', 15: 'autumn', 27: 'teal', 4: 'pine', 16: 'green', 28: 'green', 5: 'berry' };

  // ---------- atlas ----------
  let ATLAS = null;
  function drawSprite(g, id) {
    if (PEOPLE[id]) { person(g, PEOPLE[id]); if (PEOPLE[id].glowEyes) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, 6.6, 9.2, 1.6, PEOPLE[id].glowEyes, 0.9); glow(g, 9.4, 9.2, 1.6, PEOPLE[id].glowEyes, 0.9); g.restore(); ell(g, 6.6, 9.2, 0.45, 0.3, '#ffe0e0'); ell(g, 9.4, 9.2, 0.45, 0.3, '#ffe0e0'); } return; }
    if (MON[id]) { MON[id](g); return; }
    if (PROPS[id]) { PROPS[id](g); return; }
    if (TREE_IDS[id]) { tree(g, 8, 15.6, TREE_IDS[id], 0.62, rng(+id || 7)); return; }
    // unknown id: a soft glowing orb so nothing ever renders as a missing texture
    ell(g, 8, 10, 4, 4, rad(g, 7, 9, 0.2, 4.4, ['#ffffff', '#9eeaff', '#8a5cff']), INK, 0.4);
  }
  const IDS = [1084, 1085, 1086, 1087, 1088, 1096, 1097, 1098, 1099, 1100, 'goblin', 1108, 1109, 1110, 1111, 1112, 1120, 1121, 1122, 1123, 1124,
    83, 29, 57, 94, 128, 1089, 'rock', 'ore', 3, 4, 5, 16, 28, 'x'];
  function atlas() {
    if (ATLAS) return ATLAS;
    const cols = 8, rows = Math.ceil(IDS.length / cols), px = CELL * R;
    const c = document.createElement('canvas'); c.width = cols * px; c.height = rows * px; const g = c.getContext('2d', CTX);
    const cells = {};
    IDS.forEach((id, i) => {
      const cx = i % cols, cy = Math.floor(i / cols); cells[id] = [cx, cy];
      g.save(); g.translate(cx * px, cy * px); g.scale(R, R); g.translate(OX, OY);
      g.beginPath(); g.rect(-OX + 0.05, -OY + 0.05, CELL - 0.1, CELL - 0.1); g.clip();
      drawSprite(g, id); g.restore();
    });
    ATLAS = { canvas: c, cells, CELL, OX, OY, R, has: (id) => id in cells };
    return ATLAS;
  }

  // ================= BUILDINGS =================
  // a cottage: x,y top-left in world px, w in px, 48 px tall (2 roof rows + 1 wall row, like the map data)
  function house(g, x, y, w, red, o = {}) {
    const H = o.h || 48, roofB = y + H * 0.62, wallT = y + H * 0.54;
    const rc = red ? ['#ff9a7a', '#e0563e', '#a82e2e', '#5e1420'] : ['#a9c2ff', '#6a86d6', '#3e4f9a', '#1e2552'];
    const wall = red ? ['#fff6e6', '#f2dcc0', '#d6b690'] : ['#f0f2fa', '#d6dcec', '#aab4cc'];
    softShadow(g, x + w / 2 + 3, y + H - 0.5, w * 0.62, 5.5, 0.38);
    // walls
    rr(g, x + 1.2, wallT, w - 2.4, y + H - wallT, 1.2); fs(g, lin(g, 0, wallT, 0, y + H, wall), INK, 0.6);
    g.save(); rr(g, x + 1.2, wallT, w - 2.4, y + H - wallT, 1.2); g.clip();
    const beam = red ? '#8a5a36' : '#6a7898';
    for (let bx = x + 1.2; bx <= x + w - 1.2; bx += 8) line(g, [bx, wallT, bx, y + H], beam, 1.1);
    line(g, [x, y + H - 0.8, x + w, y + H - 0.8], shade(beam, -0.2), 1.6);
    g.fillStyle = 'rgba(30,20,60,.18)'; g.fillRect(x, wallT, w, 3.2);
    g.restore();
    // windows
    for (const wx of o.windows || []) {
      const cx = x + wx * 16 + 8, cy = y + H - 9;
      rr(g, cx - 4, cy - 4, 8, 7, 1.6); fs(g, lin(g, 0, cy - 4, 0, cy + 3, ['#fff6c8', '#ffd36b', '#ff9a3a']), INK, 0.5);
      line(g, [cx, cy - 4, cx, cy + 3], beam, 0.8); line(g, [cx - 4, cy - 0.6, cx + 4, cy - 0.6], beam, 0.8);
      g.save(); g.globalCompositeOperation = 'lighter'; glow(g, cx, cy, 7, '#ffb85a', 0.28); g.restore();
      rr(g, cx - 5, cy + 3, 10, 2.2, 0.8); fs(g, lin(g, 0, cy + 3, 0, cy + 5.2, ['#b8763e', '#6a3c1c']), INK, 0.35);
      for (let i = 0; i < 4; i++) ell(g, cx - 3.6 + i * 2.4, cy + 2.8, 1, 0.9, ['#ff6a9a', '#ffd23a', '#ff8ad0', '#8fe07a'][i], 'rgba(60,20,30,.5)', 0.25);
    }
    // door
    if (o.door != null) {
      const cx = x + o.door * 16 + 8, by = y + H;
      g.beginPath(); g.moveTo(cx - 4, by); g.lineTo(cx - 4, by - 9); g.quadraticCurveTo(cx, by - 14.6, cx + 4, by - 9); g.lineTo(cx + 4, by); g.closePath();
      fs(g, lin(g, cx - 4, 0, cx + 4, 0, ['#a8683a', '#7a4222', '#5a2e16']), INK, 0.6);
      line(g, [cx, by - 12, cx, by], 'rgba(40,20,10,.5)', 0.4); ell(g, cx + 2.2, by - 5, 0.6, 0.6, '#ffd36b');
      rr(g, cx - 5.4, by - 1.2, 10.8, 1.8, 0.6); fs(g, '#c8c4d4', INK, 0.35);
      // porch lantern
      ell(g, cx + 6.4, by - 11, 1.2, 1.5, rad(g, cx + 6.4, by - 11, 0, 1.6, ['#ffffff', '#ffd36b', '#ff8a2a']), INK, 0.3);
      g.save(); g.globalCompositeOperation = 'lighter'; glow(g, cx + 6.4, by - 11, 6, '#ffc060', 0.45); g.restore();
    }
    // roof
    const inset = Math.min(6, w * 0.12), eave = 2.6;
    g.beginPath(); g.moveTo(x - eave, roofB); g.lineTo(x + inset, y + 3); g.quadraticCurveTo(x + w / 2, y + 0.6, x + w - inset, y + 3); g.lineTo(x + w + eave, roofB); g.quadraticCurveTo(x + w / 2, roofB + 2, x - eave, roofB); g.closePath();
    fs(g, lin(g, 0, y, 0, roofB, rc), INK, 0.7);
    g.save(); g.clip();
    for (let ry = y + 6; ry < roofB + 2; ry += 4.2) { g.beginPath(); for (let sx = x - eave - 4 + ((ry - y) / 4.2 % 2) * 2.5; sx < x + w + eave + 4; sx += 5) { g.moveTo(sx, ry); g.quadraticCurveTo(sx + 2.5, ry + 2.6, sx + 5, ry); } g.strokeStyle = rgba(rc[3], 0.45); g.lineWidth = 0.55; g.stroke(); }
    g.fillStyle = lin(g, x, 0, x + w, 0, ['rgba(255,255,255,.22)', 'rgba(255,255,255,0)', 'rgba(0,0,30,.22)']); g.fillRect(x - 10, y, w + 20, roofB - y + 4);
    g.restore();
    line(g, [x + inset, y + 3.2, x + w - inset, y + 3.2], 'rgba(255,255,255,.55)', 0.8);
    g.beginPath(); g.moveTo(x - eave, roofB); g.quadraticCurveTo(x + w / 2, roofB + 2, x + w + eave, roofB); g.strokeStyle = shade(rc[3], -0.2); g.lineWidth = 1.4; g.stroke();
    // chimney
    if (o.chimney != null) {
      const cx = x + o.chimney * 16 + 6;
      rr(g, cx - 2.6, y - 4, 5.2, 10, 0.6); fs(g, lin(g, cx - 3, 0, cx + 3, 0, ['#d8ccd8', '#8a7e92']), INK, 0.5);
      rr(g, cx - 3.2, y - 5, 6.4, 2, 0.5); fs(g, '#6a5e72', INK, 0.4);
      g.save(); g.globalAlpha = 0.35; for (let i = 0; i < 3; i++) ell(g, cx + i * 1.6, y - 7.6 - i * 3, 1.8 + i * 0.6, 1.5 + i * 0.5, '#f0f4ff'); g.restore();
    }
  }
  function building(kind, wt = 3) {
    const w = wt * 16, H = 48, pad = 10, s = R;
    const c = document.createElement('canvas'); c.width = (w + pad * 2) * s; c.height = (H + pad * 2) * s; const g = c.getContext('2d', CTX);
    g.scale(s, s); g.translate(pad, pad);
    house(g, 0, 0, w, kind === 'cabin', { door: 1, windows: kind === 'cabin' ? [0, 2] : [2], chimney: kind === 'cabin' ? 0 : 2 });
    if (kind === 'workshop') { g.save(); g.translate(w - 14, H - 16); anvil(g); g.restore(); }
    return { canvas: c, pad };
  }

  // ================= ZONE BAKE =================
  const DIRT = new Set([12, 13, 14, 24, 25, 26, 36, 37, 38]);
  const ROOF1 = { 48: 0, 49: 0, 50: 0, 51: 0, 52: 1, 53: 1, 54: 1, 55: 1 };
  // soft mask of a set of tiles: drawn small, blurred with a shadow, scaled up (works without canvas filters)
  function tileMask(map, test, color, blur, grow = 0.5) {
    const k = 4, c = document.createElement('canvas'); c.width = map.w * k + 40; c.height = map.h * k + 40; const g = c.getContext('2d', CTX);
    const off = 10000; g.shadowColor = color; g.shadowBlur = blur * k; g.shadowOffsetX = off; g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < map.w * map.h; i++) if (test(i)) { const x = i % map.w, y = Math.floor(i / map.w); g.rect(20 + (x - grow / 2) * k - off, 20 + (y - grow / 2) * k, (1 + grow) * k, (1 + grow) * k); }
    g.fill();
    return { c, k };
  }
  function drawMask(g, m, W, H) { g.drawImage(m.c, 20, 20, W / 16 * m.k, H / 16 * m.k, 0, 0, W, H); }

  // cached stamps: small canvases at the bake resolution, drawn with drawImage (fast even for 1,500 trees)
  function stamper(S) {
    const cache = new Map();
    return (key, w, h, ax, ay, draw) => {
      let c = cache.get(key);
      if (!c) { c = document.createElement('canvas'); c.width = Math.ceil(w * S); c.height = Math.ceil(h * S); const g = c.getContext('2d', CTX); g.scale(S, S); g.translate(ax, ay); draw(g); cache.set(key, c); }
      return { c, w, h, ax, ay };
    };
  }
  function put(g, st, x, y) { g.drawImage(st.c, x - st.ax, y - st.ay, st.w, st.h); }
  function bake(map, scale, opt = {}) {
    const W = map.w * 16, H = map.h * 16;
    const c = document.createElement('canvas'); c.width = Math.round(W * scale); c.height = Math.round(H * scale);
    const S = c.width / W;
    const g = c.getContext('2d', CTX); g.scale(S, S); g.imageSmoothingQuality = 'high';
    const r = rng(map.id === 'forest' ? 99 : 7);
    const forest = map.id === 'forest';
    const lights = [], trees = [], houses = [];
    const stamp = stamper(S);
    // ---- grass: base gradient, two octaves of soft colour variation, a tiled layer of painted blades ----
    const G0 = forest ? ['#4f9c58', '#3d8650', '#2f6e48'] : ['#7cc760', '#67b556', '#58a452'];
    g.fillStyle = lin(g, 0, 0, W, H, G0); g.fillRect(0, 0, W, H);
    for (const [cell, a] of [[48, forest ? 0.22 : 0.18], [14, 0.1]]) {
      const nw = Math.ceil(W / cell) + 2, nh = Math.ceil(H / cell) + 2, n = document.createElement('canvas'); n.width = nw; n.height = nh; const ng = n.getContext('2d', CTX);
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { const v = r(); ng.fillStyle = v < 0.5 ? (forest ? `rgba(8,40,40,${(0.5 - v) * 2 * a * 2})` : `rgba(30,90,50,${(0.5 - v) * 2 * a * 2})`) : (forest ? `rgba(150,225,120,${(v - 0.5) * 2 * a * 1.6})` : `rgba(215,255,150,${(v - 0.5) * 2 * a * 2})`); ng.fillRect(x, y, 1, 1); }
      g.save(); g.imageSmoothingEnabled = true; g.drawImage(n, 0, 0, nw, nh, -cell, -cell, nw * cell, nh * cell); g.restore();
    }
    {
      const T = 96, pc = document.createElement('canvas'); pc.width = pc.height = Math.round(T * S); const pg = pc.getContext('2d', CTX); pg.scale(S, S); pg.lineCap = 'round';
      const rb = rng(5);
      for (let i = 0; i < (T * T) / 55; i++) {
        const x = rb() * T, y = rb() * T, h = 1.6 + rb() * 2.2, lean = (rb() - 0.5) * 1.6;
        pg.strokeStyle = rb() < 0.5 ? (forest ? 'rgba(150,220,130,.35)' : 'rgba(210,255,160,.42)') : (forest ? 'rgba(10,50,40,.3)' : 'rgba(40,110,50,.3)');
        pg.lineWidth = 0.45;
        for (const [ox, oy] of [[0, 0], [-T, 0], [0, -T], [-T, -T], [T, 0], [0, T]]) { pg.beginPath(); pg.moveTo(x + ox, y + oy); pg.quadraticCurveTo(x + ox + lean * 0.3, y + oy - h * 0.6, x + ox + lean, y + oy - h); pg.stroke(); }
      }
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = g.createPattern(pc, 'repeat'); g.fillRect(0, 0, c.width, c.height); g.restore();
    }
    // ---- dirt paths (soft edged) ----
    const isDirt = (i) => DIRT.has(map.ground[i]);
    drawMask(g, tileMask(map, isDirt, forest ? 'rgba(90,62,40,.55)' : 'rgba(150,100,60,.5)', 1.4, 0.9), W, H);
    drawMask(g, tileMask(map, isDirt, forest ? '#a98058' : '#e2b57a', 0.7, 0.3), W, H);
    const pebble = [0, 1, 2].map((v) => stamp('peb' + v, 16, 16, 0, 0, (pg) => { const rp = rng(31 + v); for (let k = 0; k < 4; k++) { const px = rp() * 16, py = rp() * 16, pr = 0.5 + rp() * 1.1; ell(pg, px, py, pr, pr * 0.7, rp() < 0.5 ? (forest ? 'rgba(70,50,30,.35)' : 'rgba(170,110,60,.45)') : 'rgba(255,240,210,.35)'); } if (v === 2) { pg.strokeStyle = 'rgba(120,80,40,.25)'; pg.lineWidth = 0.5; pg.beginPath(); pg.moveTo(2, 12); pg.quadraticCurveTo(8, 8, 14, 11); pg.stroke(); } }));
    for (let i = 0; i < map.w * map.h; i++) if (isDirt(i)) put(g, pebble[Math.floor(r() * 3)], (i % map.w) * 16, Math.floor(i / map.w) * 16);
    // ---- plaza / stone ring (soft pavers) ----
    const isCob = (i) => map.ground[i] === 43;
    drawMask(g, tileMask(map, isCob, 'rgba(70,64,100,.45)', 1.2, 0.8), W, H);
    drawMask(g, tileMask(map, isCob, forest ? '#8d93a2' : '#c9bfb4', 0.6, 0.35), W, H);
    const cob = [0, 1, 2].map((v) => stamp('cob' + v, 18, 18, 1, 1, (pg) => {
      const rc = rng(71 + v);
      for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
        const cx = 2.7 + sx * 5.33 + (sy % 2 ? 1.3 : -0.4) + (rc() - 0.5) * 0.5, cy = 2.7 + sy * 5.33 + (rc() - 0.5) * 0.5, w = 2.2 + rc() * 0.35, h = 2.05 + rc() * 0.3;
        const tone = forest ? [['#aeb4c2', '#8e94a6'], ['#a6acbc', '#878da0']][Math.floor(rc() * 2)] : [['#e2d6c8', '#cdbfae'], ['#dccfc2', '#c6b7a8'], ['#e6dcd0', '#d2c4b4'], ['#d8cbbd', '#c2b2a2']][Math.floor(rc() * 4)];
        rr(pg, cx - w, cy - h, w * 2, h * 2, 1.5); fs(pg, lin(pg, 0, cy - h, 0, cy + h, tone), forest ? 'rgba(60,56,90,.28)' : 'rgba(120,96,80,.28)', 0.3);
        ell(pg, cx - w * 0.3, cy - h * 0.45, w * 0.42, h * 0.22, 'rgba(255,255,255,.22)');
      }
    }));
    for (let i = 0; i < map.w * map.h; i++) if (isCob(i)) put(g, cob[Math.floor(r() * 3)], (i % map.w) * 16, Math.floor(i / map.w) * 16);
    // ---- flowers ----
    const FC = forest ? ['#ffe27a', '#c9a8ff', '#9eeaff'] : ['#ffffff', '#ffd23a', '#ff8ad0', '#ff6a7a', '#c9a8ff'];
    const flower = FC.map((col, v) => stamp('fl' + v, 4, 5.4, 2, 2, (pg) => { line(pg, [0, 0, 0.2, 2.6], 'rgba(40,110,50,.7)', 0.35); for (let p = 0; p < 5; p++) { const a = p / 5 * TAU; ell(pg, Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0.75, 0.75, col, 'rgba(60,30,50,.25)', 0.15); } ell(pg, 0, 0, 0.5, 0.5, '#ffb03a'); }));
    for (let i = 0; i < map.w * map.h; i++) if (map.ground[i] === 2 && map.obj[i] < 0) {
      const x = (i % map.w) * 16, y = Math.floor(i / map.w) * 16, n = 2 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) put(g, flower[Math.floor(r() * FC.length)], x + 3 + r() * 10, y + 4 + r() * 9);
    }
    // ---- objects, in depth order ----
    const used = new Uint8Array(map.w * map.h);
    const items = [];
    const at = (x, y) => (x < 0 || y < 0 || x >= map.w || y >= map.h ? -1 : map.obj[y * map.w + x]);
    const treeSt = (kind, v) => stamp('t' + kind + v, 36, 38, 18, 31, (tg) => tree(tg, 0, 0, kind, 1, rng(v * 13 + kind.length)));
    const propSt = (t, fn) => stamp('p' + t, 24, 24, 4, 8, fn);
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      const i = y * map.w + x, t = map.obj[i]; if (t < 0 || used[i]) continue;
      if (t in ROOF1 && !(at(x - 1, y) in ROOF1 && ROOF1[at(x - 1, y)] === ROOF1[t])) {
        const red = ROOF1[t] === 1; let w = 0; while (at(x + w, y) in ROOF1 && ROOF1[at(x + w, y)] === ROOF1[t]) w++;
        const o = { windows: [], door: null, chimney: null };
        for (let k = 0; k < w; k++) { for (let j = 0; j < 3; j++) used[(y + j) * map.w + x + k] = 1; const a = at(x + k, y), b = at(x + k, y + 2); if (a === 51 || a === 55) o.chimney = k; if (b === 85 || b === 89) o.door = k; if (b === 84 || b === 88) o.windows.push(k); }
        if (!o.windows.length && w >= 3) o.windows.push(0);
        if (opt.sprites) houses.push({ x: x * 16, y: y * 16, w: w * 16, red, o, z: (y + 3) * 16 }); else items.push({ z: (y + 3) * 16, f: () => house(g, x * 16, y * 16, w * 16, red, o) });
        if (o.door != null) lights.push({ x: x + o.door + 0.9, y: y + 2.3, r: 3.4, color: 0xffc27a });
        for (const wx of o.windows) lights.push({ x: x + wx + 0.5, y: y + 2.4, r: 2.6, color: 0xffb85a });
        continue;
      }
      const px = x * 16, py = y * 16;
      if (TREE_IDS[t]) {
        const kind = TREE_IDS[t] === 'berry' ? 'bush' : TREE_IDS[t]; const sc = (kind === 'bush' ? 1.05 : 1.22) + r() * 0.22; const jx = (r() - 0.5) * 3, jy = (r() - 0.5) * 2; const v = Math.floor(r() * 4);
        if (opt.sprites) { trees.push({ kind, v, x: px + 8 + jx, y: py + 15 + jy, s: sc }); continue; }
        const st = treeSt(kind, v);
        items.push({ z: py + 15, f: () => g.drawImage(st.c, px + 8 + jx - st.ax * sc, py + 15 + jy - st.ay * sc, st.w * sc, st.h * sc) }); continue; }
      if (t === 44 || t === 45 || t === 46) { items.push({ z: py + 12, f: () => fence(g, px, py, t === 44 ? 'L' : t === 46 ? 'R' : 'M') }); continue; }
      if (t === 59) { items.push({ z: py + 12, f: () => fence(g, px, py, 'V', at(x, y - 1) === 59 || at(x, y - 1) === 44 || at(x, y - 1) === 46, at(x, y + 1) === 59 || at(x, y + 1) === 44 || at(x, y + 1) === 46) }); continue; }
      if (t === 92) { items.push({ z: py + 15, f: () => fountain(g, px, py) }); lights.push({ x: x + 0.5, y: y + 0.5, r: 4, color: 0x7fe3ff }); continue; }
      const fns = { 57: stallBase, 83: sign, 94: hay, 106: logs, 107: crates, 130: barrel, 131: (gg) => barrel(gg, true) };
      if (fns[t]) { const st = propSt(t, fns[t]); items.push({ z: py + 15, f: () => put(g, st, px, py) }); continue; }
    }
    items.sort((a, b) => a.z - b.z).forEach((it) => it.f());
    g.fillStyle = lin(g, 0, 0, 0, 24, ['rgba(8,10,30,.45)', 'rgba(8,10,30,0)']); g.fillRect(0, 0, W, 24);
    return { canvas: c, lights, trees, houses };
  }
  function mushrooms(g) {
    softShadow(g, 8, 15, 5, 1.2, 0.25);
    for (const [x, y, s, c] of [[6, 15, 1, '#ff5a6a'], [10.6, 15.2, 0.7, '#ff8a5a'], [8.6, 14.2, 0.55, '#c9a8ff']]) {
      rr(g, x - 0.9 * s, y - 4 * s, 1.8 * s, 4 * s, 0.6 * s); fs(g, '#fff6e6', 'rgba(60,30,30,.6)', 0.3);
      g.beginPath(); g.moveTo(x - 3 * s, y - 3.6 * s); g.quadraticCurveTo(x, y - 8 * s, x + 3 * s, y - 3.6 * s); g.closePath(); fs(g, lin(g, 0, y - 8 * s, 0, y - 3.4 * s, [shade(c, 0.3), c, shade(c, -0.3)]), 'rgba(60,20,30,.7)', 0.35);
      ell(g, x - 1 * s, y - 5.4 * s, 0.5 * s, 0.4 * s, '#fff'); ell(g, x + 1.2 * s, y - 4.6 * s, 0.4 * s, 0.35 * s, '#fff');
    }
  }
  function fence(g, x, y, kind, up, down) {
    const post = (px) => { softShadow(g, px + 1, y + 14.6, 2.2, 0.8, 0.3); rr(g, px - 1.1, y + 4, 2.2, 11, 0.8); fs(g, lin(g, px - 1, 0, px + 1, 0, ['#e6b07a', '#a86a38', '#6a3c1c']), INK, 0.4); ell(g, px, y + 4.2, 1.1, 0.6, '#f2c890'); };
    const rail = (x0, x1, yy) => { rr(g, x0, yy, x1 - x0, 1.6, 0.6); fs(g, lin(g, 0, yy, 0, yy + 1.6, ['#f2c890', '#9a5e30']), 'rgba(60,30,10,.65)', 0.3); };
    if (kind === 'V') { softShadow(g, x + 9, y + 8, 2, 8, 0.2); rr(g, x + 7.2, y + (up ? 0 : 5), 1.6, 16 - (up ? 0 : 5) - (down ? 0 : 3), 0.6); fs(g, lin(g, x + 7, 0, x + 9, 0, ['#f2c890', '#9a5e30']), 'rgba(60,30,10,.65)', 0.3); post(x + 8); return; }
    const x0 = kind === 'L' ? x + 8 : x, x1 = kind === 'R' ? x + 8 : x + 16;
    rail(x0, x1, y + 7); rail(x0, x1, y + 11); post(x + 8);
  }
  function fountain(g, x, y) {
    const cx = x + 8, cy = y + 11;
    softShadow(g, cx + 1, cy + 4, 12, 4, 0.35);
    ell(g, cx, cy + 1, 11, 5.4, lin(g, 0, cy - 4, 0, cy + 6, ['#f0eef8', '#b8b4cc', '#7a7694']), INK, 0.6);
    ell(g, cx, cy, 9, 3.8, lin(g, 0, cy - 4, 0, cy + 4, ['#bff4ff', '#59c8ff', '#2a7ad0']), 'rgba(20,60,110,.7)', 0.4);
    g.save(); g.globalAlpha = 0.6; ell(g, cx - 3, cy - 1, 3, 0.8, '#ffffff'); ell(g, cx + 4, cy + 0.8, 1.6, 0.5, '#ffffff'); g.restore();
    rr(g, cx - 1.6, cy - 9, 3.2, 9, 1); fs(g, lin(g, cx - 2, 0, cx + 2, 0, ['#ffffff', '#b8b4cc']), INK, 0.4);
    ell(g, cx, cy - 9, 3.4, 1.4, lin(g, 0, cy - 10, 0, cy - 8, ['#ffffff', '#b8b4cc']), INK, 0.4);
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx, cy - 10.4); g.quadraticCurveTo(cx + s * 4, cy - 14, cx + s * 6, cy - 1); g.strokeStyle = 'rgba(160,230,255,.7)'; g.lineWidth = 0.8; g.stroke(); }
    glow(g, cx, cy - 10.8, 3.4, '#bff4ff', 0.8); g.restore();
  }
  function hay(g) { hive(g); }
  function logs(g) { softShadow(g, 8, 15, 7, 1.5, 0.3); for (const [x, y] of [[3.4, 13], [9.4, 13], [6.4, 9.6]]) { rr(g, x - 3.2, y - 2.4, 6.4, 4.8, 2.2); fs(g, lin(g, 0, y - 2.4, 0, y + 2.4, ['#c8884a', '#6a3c1c']), INK, 0.4); ell(g, x + 2.6, y, 1.6, 2.2, lin(g, 0, y - 2, 0, y + 2, ['#ffe2b0', '#d8a068']), INK, 0.35); ell(g, x + 2.6, y, 0.6, 0.9, null, 'rgba(120,70,30,.6)', 0.25); } }
  function crates(g) {
    softShadow(g, 8.6, 15.4, 7, 1.6, 0.32);
    const box = (x, y, s) => { rr(g, x, y, s, s, 0.8); fs(g, lin(g, x, y, x + s, y + s, ['#f2c080', '#b8763e', '#7a4420']), INK, 0.45); g.save(); rr(g, x, y, s, s, 0.8); g.clip(); line(g, [x, y, x + s, y + s], 'rgba(90,50,20,.55)', 0.8); line(g, [x + s, y, x, y + s], 'rgba(90,50,20,.3)', 0.5); g.restore(); rr(g, x + 0.9, y + 0.9, s - 1.8, s - 1.8, 0.5); fs(g, null, 'rgba(255,230,190,.5)', 0.35); };
    box(1.6, 7.6, 8); box(8, 9.6, 6.4);
    for (const [x, y, c] of [[3.6, 7.2, '#ff5a5a'], [5.6, 6.8, '#8fe07a'], [7.4, 7.2, '#ffd23a']]) ell(g, x, y, 1.1, 1, rad(g, x - 0.3, y - 0.3, 0, 1.2, ['#ffffff', c, shade(c, -0.35)]), 'rgba(40,20,10,.5)', 0.25);
  }
  function barrel(g, water) {
    softShadow(g, 8.4, 15.4, 5.4, 1.5, 0.32);
    g.beginPath(); g.moveTo(3.8, 6.4); g.quadraticCurveTo(2.8, 10.8, 3.8, 15.2); g.lineTo(12.2, 15.2); g.quadraticCurveTo(13.2, 10.8, 12.2, 6.4); g.closePath(); fs(g, lin(g, 3, 0, 13, 0, ['#e0a060', '#a0602e', '#5a3010']), INK, 0.45);
    for (const y of [8, 13.4]) line(g, [3.6, y, 12.4, y], '#5a5e70', 0.9);
    ell(g, 8, 6.4, 4.2, 1.4, water ? lin(g, 0, 5, 0, 7.8, ['#bff4ff', '#3a9ae0']) : lin(g, 0, 5, 0, 7.8, ['#f2c890', '#a86a38']), INK, 0.4);
    if (water) ell(g, 7, 6.1, 1.4, 0.35, 'rgba(255,255,255,.7)');
  }

  // trees as crisp sprites: one atlas of every kind x 4 variants (cell 36x38 world px, trunk base at 18,31)
  const TREE_KINDS = ['green', 'autumn', 'teal', 'pine', 'bush'], TR = 5, TW = 36, TH = 38, TAX = 18, TAY = 31;
  let TREES = null;
  function treeAtlas() {
    if (TREES) return TREES;
    const c = document.createElement('canvas'); c.width = 4 * TW * TR; c.height = TREE_KINDS.length * TH * TR; const g = c.getContext('2d', CTX);
    const cells = {};
    TREE_KINDS.forEach((k, j) => { for (let v = 0; v < 4; v++) { g.save(); g.translate(v * TW * TR, j * TH * TR); g.scale(TR, TR); g.beginPath(); g.rect(0, 0, TW, TH); g.clip(); g.translate(TAX, TAY); tree(g, 0, 0, k, 1, rng(v * 13 + k.length)); g.restore(); cells[k + v] = [v * TW, j * TH]; } });
    TREES = { canvas: c, cells, R: TR, W: TW, H: TH, AX: TAX, AY: TAY };
    return TREES;
  }
  // one painted cottage as its own canvas (crisp sprite): returns { canvas, x0, y0, res } in world px
  function houseCanvas(h, res = 5) {
    const pad = 12, W = h.w + pad * 2, H = 48 + pad * 2;
    const c = document.createElement('canvas'); c.width = Math.ceil(W * res); c.height = Math.ceil(H * res); const g = c.getContext('2d', CTX);
    g.scale(res, res); g.translate(pad - h.x, pad - h.y); house(g, h.x, h.y, h.w, h.red, h.o);
    return { canvas: c, x0: h.x - pad, y0: h.y - pad, res };
  }
  window.IsekaiArt = { R, CELL, OX, OY, atlas, bake, building, treeAtlas, houseCanvas, _draw: { tree, house, person, PEOPLE } };
})();
