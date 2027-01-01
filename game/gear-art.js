// Isekai — vector art for the Armory: item icons and the anime "paper doll" (canvas 2D, original drawings, no licensed art).
// window.ISEKAI_ART = { icon(id, size) -> dataURL, doll(canvas, opts), weaponCanvas(cls, rarity, size) }
(() => {
  const GR = window.ISEKAI_GEAR;
  const RC = (r) => (GR.RARITY[r] || GR.RARITY.common).color;
  const shade = (hex, k) => { // k<0 darker, k>0 lighter
    const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const f = (c) => Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k);
    return '#' + [f(r), f(g), f(b)].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('');
  };
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
  const grad = (c, x0, y0, x1, y1, a, b) => { const g = c.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; };
  function fillStroke(c, fill, line = 'rgba(10,12,24,.85)', w = 1.6) { c.fillStyle = fill; c.fill(); c.lineWidth = w; c.strokeStyle = line; c.stroke(); }

  // ================= weapons (drawn pointing up-right in a 100x100 box) =================
  function weapon(c, cls, [m, t]) {
    c.save(); c.lineJoin = 'round'; c.lineCap = 'round';
    const metal = grad(c, 30, 70, 70, 30, shade(m, -0.15), shade(m, 0.45));
    switch (cls) {
      case 'sword': case 'katana': {
        c.translate(50, 50); c.rotate(Math.PI / 4);
        const L = cls === 'katana' ? 74 : 66, w = cls === 'katana' ? 7 : 11;
        c.beginPath();
        if (cls === 'katana') { c.moveTo(-w / 2, 14); c.quadraticCurveTo(-w / 2 - 4, -L / 2, 2, -L + 10); c.quadraticCurveTo(w / 2 + 2, -L / 2, w / 2, 14); }
        else { c.moveTo(-w / 2, 14); c.lineTo(-w / 2, -L + 22); c.lineTo(0, -L + 8); c.lineTo(w / 2, -L + 22); c.lineTo(w / 2, 14); }
        c.closePath(); fillStroke(c, metal);
        c.beginPath(); c.moveTo(0, 10); c.lineTo(0, -L + 20); c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1.5; c.stroke();
        if (cls === 'katana') { c.beginPath(); c.ellipse(0, 16, 9, 3.5, 0, 0, 7); fillStroke(c, shade(t, -0.2)); }
        else { rr(c, -17, 13, 34, 6, 3); fillStroke(c, t); c.beginPath(); c.arc(0, 16, 3.2, 0, 7); fillStroke(c, shade(t, 0.5), 'rgba(10,12,24,.8)', 1); }
        rr(c, -3.5, 19, 7, 20, 3); fillStroke(c, cls === 'katana' ? t : '#3a2a22');
        if (cls === 'katana') for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(-3.5, 22 + i * 4.5); c.lineTo(3.5, 24 + i * 4.5); c.strokeStyle = shade(t, 0.5); c.lineWidth = 1.2; c.stroke(); }
        c.beginPath(); c.arc(0, 41, 4, 0, 7); fillStroke(c, t); break;
      }
      case 'spear': {
        c.translate(50, 50); c.rotate(Math.PI / 4);
        rr(c, -2.5, -26, 5, 70, 2.5); fillStroke(c, '#7a5a3a');
        c.beginPath(); c.moveTo(0, -46); c.lineTo(8, -26); c.lineTo(0, -20); c.lineTo(-8, -26); c.closePath(); fillStroke(c, metal);
        c.beginPath(); c.moveTo(-9, -22); c.quadraticCurveTo(0, -14, 9, -22); c.lineWidth = 3; c.strokeStyle = t; c.stroke();
        c.beginPath(); c.moveTo(0, -20); c.quadraticCurveTo(-7, -8, -3, 2); c.strokeStyle = t; c.lineWidth = 2.5; c.stroke(); break;
      }
      case 'bow': {
        c.translate(52, 50); c.rotate(Math.PI / 4);
        c.beginPath(); c.moveTo(-4, -40); c.quadraticCurveTo(26, 0, -4, 40); c.lineWidth = 7; c.strokeStyle = 'rgba(10,12,24,.85)'; c.stroke(); c.lineWidth = 4.5; c.strokeStyle = metal; c.stroke();
        c.beginPath(); c.moveTo(-4, -40); c.lineTo(-4, 40); c.lineWidth = 1.2; c.strokeStyle = '#f4f6fb'; c.stroke();
        c.beginPath(); c.moveTo(-24, 0); c.lineTo(20, 0); c.lineWidth = 2; c.strokeStyle = '#d9c3a0'; c.stroke();
        c.beginPath(); c.moveTo(24, 0); c.lineTo(17, -4); c.lineTo(17, 4); c.closePath(); fillStroke(c, t, 'rgba(10,12,24,.8)', 1);
        rr(c, 7, -5, 6, 10, 2); fillStroke(c, t); break;
      }
      case 'staff': {
        c.translate(50, 50); c.rotate(Math.PI / 4);
        rr(c, -2.6, -22, 5.2, 64, 2.5); fillStroke(c, grad(c, 0, -20, 0, 40, shade(m, 0.2), shade(m, -0.3)));
        c.beginPath(); c.moveTo(0, -22); c.bezierCurveTo(-14, -28, -12, -44, 0, -46); c.bezierCurveTo(12, -44, 14, -28, 0, -22); c.lineWidth = 2.5; c.strokeStyle = shade(m, -0.1); c.stroke();
        const og = c.createRadialGradient(-2, -36, 1, 0, -34, 9); og.addColorStop(0, '#ffffff'); og.addColorStop(0.35, t); og.addColorStop(1, shade(t, -0.5));
        c.beginPath(); c.arc(0, -34, 7.5, 0, 7); fillStroke(c, og);
        c.globalAlpha = 0.35; c.beginPath(); c.arc(0, -34, 13, 0, 7); c.fillStyle = t; c.fill(); c.globalAlpha = 1; break;
      }
      case 'dagger': {
        const one = (dx, rot) => { c.save(); c.translate(50 + dx, 52); c.rotate(rot);
          c.beginPath(); c.moveTo(-5, 4); c.quadraticCurveTo(-6, -20, 0, -32); c.quadraticCurveTo(6, -20, 5, 4); c.closePath(); fillStroke(c, metal);
          rr(c, -10, 3, 20, 5, 2.5); fillStroke(c, t); rr(c, -3, 8, 6, 14, 2.5); fillStroke(c, '#2b2230'); c.restore(); };
        one(-8, Math.PI / 5); one(8, -Math.PI / 5 + Math.PI / 2.2); break;
      }
      case 'gunblade': {
        c.translate(50, 52); c.rotate(-Math.PI / 7);
        c.beginPath(); c.moveTo(-6, -4); c.lineTo(40, -8); c.lineTo(44, -3); c.lineTo(-6, 4); c.closePath(); fillStroke(c, metal);
        rr(c, -22, -8, 24, 13, 3); fillStroke(c, shade(m, -0.35));
        rr(c, -12, -12, 14, 5, 2); fillStroke(c, t);
        c.beginPath(); c.moveTo(-18, 4); c.lineTo(-24, 20); c.lineTo(-14, 21); c.lineTo(-8, 5); c.closePath(); fillStroke(c, '#3a2a22');
        c.beginPath(); c.arc(-8, 8, 4.5, 0, Math.PI); c.lineWidth = 1.6; c.strokeStyle = 'rgba(10,12,24,.85)'; c.stroke();
        c.beginPath(); c.arc(-15, -2, 2.2, 0, 7); c.fillStyle = t; c.fill(); break;
      }
      case 'gauntlet': {
        c.translate(50, 54);
        rr(c, -22, -6, 44, 30, 9); fillStroke(c, grad(c, 0, -6, 0, 24, shade(m, 0.3), shade(m, -0.3)));
        for (let i = 0; i < 4; i++) { rr(c, -20 + i * 10.5, -22, 9.5, 18, 4.5); fillStroke(c, grad(c, 0, -22, 0, -4, shade(m, 0.45), m)); }
        rr(c, -24, 18, 48, 12, 4); fillStroke(c, t);
        c.beginPath(); c.moveTo(-10, 4); c.lineTo(0, 12); c.lineTo(10, 4); c.lineWidth = 2; c.strokeStyle = shade(t, 0.4); c.stroke(); break;
      }
    }
    c.restore();
  }

  // ================= the doll: 100 x 140 frame =================
  const SKIN = '#ffe0c8', SKIN_SH = '#f2bfa4';
  const ORIGIN_LOOK = { noble: { hair: '#f4d27a' }, orphan: { hair: '#6b4a33' }, merchant: { hair: '#b5532b' }, goblin: { hair: '#2b3a22', skin: '#8fd16b', sh: '#6fae4f' },
    slime: { hair: '#59d6ff', skin: '#aef2ff', sh: '#7fd8ee' }, knight: { hair: '#c9d2e0' }, sage: { hair: '#f4f6fb' }, farmer: { hair: '#8a5a33' } };

  function legs(c, style, [m, t]) {
    const lg = grad(c, 0, 88, 0, 122, shade(m, 0.15), shade(m, -0.25));
    switch (style) {
      case 'skirt': case 'frill': {
        c.beginPath(); c.moveTo(36, 86); c.lineTo(64, 86); c.lineTo(72, 108); c.lineTo(28, 108); c.closePath(); fillStroke(c, lg);
        if (style === 'skirt') for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(40 + i * 5, 88); c.lineTo(34 + i * 8, 107); c.strokeStyle = shade(m, -0.35); c.lineWidth = 1; c.stroke(); }
        c.beginPath(); c.moveTo(28, 106); c.lineTo(72, 106); c.lineWidth = 3; c.strokeStyle = t; c.stroke();
        if (style === 'frill') for (let i = 0; i < 9; i++) { c.beginPath(); c.arc(30 + i * 5, 109, 3, 0, Math.PI); c.fillStyle = t; c.fill(); }
        c.fillStyle = SKIN; rr(c, 40, 108, 7, 14, 3); c.fill(); rr(c, 53, 108, 7, 14, 3); c.fill(); break;
      }
      case 'hakama': {
        c.beginPath(); c.moveTo(34, 86); c.lineTo(66, 86); c.lineTo(74, 124); c.lineTo(52, 124); c.lineTo(50, 104); c.lineTo(48, 124); c.lineTo(26, 124); c.closePath(); fillStroke(c, lg);
        for (const x of [40, 60]) { c.beginPath(); c.moveTo(x, 90); c.lineTo(x + (x < 50 ? -5 : 5), 122); c.strokeStyle = shade(m, -0.35); c.lineWidth = 1; c.stroke(); }
        rr(c, 34, 85, 32, 5, 2); fillStroke(c, t, 'rgba(10,12,24,.6)', 1); break;
      }
      case 'greaves': case 'mechlegs': {
        for (const x of [37, 52]) { rr(c, x, 88, 11, 34, 4); fillStroke(c, lg);
          c.beginPath(); c.moveTo(x + 1, 100); c.lineTo(x + 10, 100); c.moveTo(x + 1, 110); c.lineTo(x + 10, 110); c.strokeStyle = t; c.lineWidth = 2; c.stroke();
          if (style === 'mechlegs') { c.beginPath(); c.arc(x + 5.5, 96, 3, 0, 7); c.fillStyle = t; c.fill(); } }
        rr(c, 35, 85, 30, 6, 3); fillStroke(c, shade(m, -0.3)); break;
      }
      default: { // pants
        for (const x of [37, 51]) { rr(c, x, 88, 12, 35, 4); fillStroke(c, lg); }
        rr(c, 36, 85, 28, 7, 3); fillStroke(c, lg); c.beginPath(); c.moveTo(36, 90); c.lineTo(64, 90); c.strokeStyle = t; c.lineWidth = 2; c.stroke();
      }
    }
  }
  function feet(c, style, [m, t]) {
    for (const [x, dir] of [[43, -1], [57, 1]]) {
      c.save(); c.translate(x, 124);
      switch (style) {
        case 'sandals': c.fillStyle = SKIN; rr(c, -5, -3, 10, 6, 3); c.fill(); rr(c, -6 + dir, 3, 12, 3, 1.5); fillStroke(c, m, 'rgba(10,12,24,.7)', 1); c.beginPath(); c.moveTo(0, 3); c.lineTo(0, -1); c.strokeStyle = t; c.lineWidth = 2; c.stroke(); break;
        case 'heels': rr(c, -5, -3, 11, 8, 3); fillStroke(c, m); c.beginPath(); c.moveTo(-dir * 4, 5); c.lineTo(-dir * 4, 9); c.lineWidth = 2; c.strokeStyle = t; c.stroke(); c.beginPath(); c.arc(0, 0, 1.8, 0, 7); c.fillStyle = t; c.fill(); break;
        case 'jet': rr(c, -7, -8, 14, 14, 4); fillStroke(c, grad(c, 0, -8, 0, 6, shade(m, 0.3), shade(m, -0.3))); c.beginPath(); c.moveTo(-4, 7); c.lineTo(0, 14); c.lineTo(4, 7); c.fillStyle = t; c.fill(); c.beginPath(); c.moveTo(-6, -2); c.lineTo(6, -2); c.strokeStyle = '#59d6ff'; c.lineWidth = 1.5; c.stroke(); break;
        case 'shoes': rr(c, -6 + dir, -3, 13, 8, 4); fillStroke(c, grad(c, 0, -3, 0, 5, shade(m, 0.25), m)); c.beginPath(); c.moveTo(-4, -1); c.lineTo(4, -1); c.strokeStyle = t; c.lineWidth = 1.2; c.stroke(); break;
        default: rr(c, -6 + dir, -9, 13, 14, 4); fillStroke(c, grad(c, 0, -9, 0, 5, shade(m, 0.2), shade(m, -0.2))); rr(c, -6 + dir, -10, 13, 3.5, 1.5); fillStroke(c, t, 'rgba(10,12,24,.6)', 1);
      }
      c.restore();
    }
  }
  function torso(c, style, [m, t]) {
    const bg = grad(c, 0, 52, 0, 92, shade(m, 0.2), shade(m, -0.2));
    const shirt = (flare = 0) => { c.beginPath(); c.moveTo(38, 54); c.quadraticCurveTo(50, 50, 62, 54); c.lineTo(66 + flare, 90); c.lineTo(34 - flare, 90); c.closePath(); fillStroke(c, bg); };
    const arms = (col) => { for (const [x, s] of [[31, -1], [69, 1]]) { c.save(); c.translate(x, 58); c.rotate(s * 0.22); rr(c, -5, 0, 10, 26, 5); fillStroke(c, col || bg); c.fillStyle = SKIN; c.beginPath(); c.arc(0, 28, 4.2, 0, 7); c.fill(); c.restore(); } };
    switch (style) {
      case 'sailor': arms(); shirt(); c.beginPath(); c.moveTo(38, 54); c.lineTo(50, 70); c.lineTo(62, 54); c.lineTo(66, 62); c.lineTo(50, 74); c.lineTo(34, 62); c.closePath(); fillStroke(c, '#ffffff', 'rgba(10,12,24,.6)', 1);
        c.beginPath(); c.moveTo(36, 61); c.lineTo(50, 72); c.lineTo(64, 61); c.strokeStyle = m; c.lineWidth = 1.2; c.stroke(); c.beginPath(); c.moveTo(50, 70); c.lineTo(44, 80); c.lineTo(50, 76); c.lineTo(56, 80); c.closePath(); c.fillStyle = '#e0314f'; c.fill(); break;
      case 'gi': case 'haori': case 'yukata': arms(style === 'haori' ? '#ffffff' : null); shirt(style === 'yukata' ? 2 : 0);
        c.beginPath(); c.moveTo(40, 54); c.lineTo(56, 80); c.moveTo(60, 54); c.lineTo(48, 70); c.strokeStyle = t; c.lineWidth = 3; c.stroke();
        rr(c, 35, 78, 30, 7, 2); fillStroke(c, style === 'haori' ? t : shade(t, -0.1), 'rgba(10,12,24,.6)', 1);
        if (style === 'yukata') for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(38 + (i % 3) * 10 + (i > 2 ? 5 : 0), 62 + (i > 2 ? 10 : 0), 2.2, 0, 7); c.fillStyle = t; c.fill(); }
        break;
      case 'robe': case 'coat': arms(); c.beginPath(); c.moveTo(38, 54); c.quadraticCurveTo(50, 50, 62, 54); c.lineTo(70, 104); c.lineTo(30, 104); c.closePath(); fillStroke(c, bg);
        c.beginPath(); c.moveTo(50, 56); c.lineTo(50, 104); c.strokeStyle = t; c.lineWidth = 2.5; c.stroke();
        c.beginPath(); c.moveTo(38, 54); c.lineTo(50, 68); c.lineTo(62, 54); c.strokeStyle = t; c.lineWidth = 2; c.stroke();
        if (style === 'coat') { c.beginPath(); c.moveTo(34, 52); c.lineTo(28, 44); c.lineTo(40, 53); c.moveTo(66, 52); c.lineTo(72, 44); c.lineTo(60, 53); c.fillStyle = shade(m, -0.3); c.fill(); }
        else for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(50, 76 + i * 9, 1.8, 0, 7); c.fillStyle = t; c.fill(); }
        break;
      case 'plate': case 'mech': arms(shade(m, -0.15)); shirt();
        rr(c, 38, 58, 24, 22, 6); fillStroke(c, grad(c, 0, 58, 0, 80, shade(m, 0.35), shade(m, -0.1)));
        for (const x of [30, 70]) { c.beginPath(); c.ellipse(x, 57, 8, 6, 0, 0, 7); fillStroke(c, grad(c, 0, 51, 0, 63, shade(m, 0.3), shade(t, -0.2))); }
        if (style === 'mech') { c.beginPath(); c.arc(50, 68, 5, 0, 7); const g = c.createRadialGradient(50, 68, 0, 50, 68, 5); g.addColorStop(0, '#ffffff'); g.addColorStop(1, t); c.fillStyle = g; c.fill(); }
        else for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(39, 64 + i * 6); c.lineTo(61, 64 + i * 6); c.strokeStyle = t; c.lineWidth = 1.5; c.stroke(); }
        break;
      case 'dress': case 'maid': case 'magical': arms(); c.beginPath(); c.moveTo(40, 54); c.quadraticCurveTo(50, 51, 60, 54); c.lineTo(63, 80); c.lineTo(37, 80); c.closePath(); fillStroke(c, bg);
        c.beginPath(); c.moveTo(37, 78); c.lineTo(63, 78); c.lineTo(76, 104); c.lineTo(24, 104); c.closePath(); fillStroke(c, grad(c, 0, 78, 0, 104, shade(m, 0.1), shade(m, -0.25)));
        if (style === 'maid') { c.beginPath(); c.moveTo(42, 66); c.lineTo(58, 66); c.lineTo(62, 100); c.lineTo(38, 100); c.closePath(); fillStroke(c, '#ffffff', 'rgba(10,12,24,.5)', 1); }
        for (let i = 0; i < 10; i++) { c.beginPath(); c.arc(26 + i * 5.4, 104, 2.6, 0, Math.PI); c.fillStyle = t; c.fill(); }
        c.beginPath(); c.moveTo(44, 56); c.lineTo(50, 61); c.lineTo(56, 56); c.lineTo(56, 64); c.lineTo(50, 61); c.lineTo(44, 64); c.closePath(); c.fillStyle = t; c.fill();
        if (style === 'magical') { c.beginPath(); c.arc(50, 61, 3, 0, 7); c.fillStyle = '#ffd36b'; c.fill(); }
        break;
      default: arms(); shirt(); c.beginPath(); c.moveTo(42, 54); c.lineTo(50, 62); c.lineTo(58, 54); c.strokeStyle = t; c.lineWidth = 2; c.stroke(); rr(c, 35, 80, 30, 5, 2); fillStroke(c, '#5a3f2a', 'rgba(10,12,24,.6)', 1); c.beginPath(); c.rect(48, 80, 4, 5); c.fillStyle = '#ffd36b'; c.fill();
    }
  }
  function head(c, L) {
    c.beginPath(); c.moveTo(47, 48); c.lineTo(53, 48); c.lineTo(53, 55); c.lineTo(47, 55); c.fillStyle = L.sh; c.fill();
    // back hair
    c.beginPath(); c.ellipse(50, 33, 23, 23, 0, 0, 7); c.fillStyle = shade(L.hair, -0.2); c.fill();
    c.beginPath(); c.moveTo(28, 34); c.quadraticCurveTo(26, 52, 33, 56); c.lineTo(36, 38); c.moveTo(72, 34); c.quadraticCurveTo(74, 52, 67, 56); c.lineTo(64, 38); c.fill();
    // face
    c.beginPath(); c.ellipse(50, 36, 18.5, 17.5, 0, 0, 7); fillStroke(c, grad(c, 0, 20, 0, 54, L.skin, L.sh), 'rgba(10,12,24,.7)', 1.2);
    // eyes
    for (const x of [42, 58]) {
      c.beginPath(); c.ellipse(x, 39, 4.2, 5.4, 0, 0, 7); c.fillStyle = '#1b1530'; c.fill();
      const ig = c.createLinearGradient(0, 35, 0, 44); ig.addColorStop(0, L.eye || '#59b6ff'); ig.addColorStop(1, shade(L.eye || '#59b6ff', -0.5));
      c.beginPath(); c.ellipse(x, 40, 3.2, 4.2, 0, 0, 7); c.fillStyle = ig; c.fill();
      c.beginPath(); c.arc(x - 1.2, 37.6, 1.5, 0, 7); c.fillStyle = '#fff'; c.fill(); c.beginPath(); c.arc(x + 1.3, 42, 0.8, 0, 7); c.fill();
    }
    c.beginPath(); c.arc(50, 47, 2, 0.15 * Math.PI, 0.85 * Math.PI); c.strokeStyle = '#8a4a4a'; c.lineWidth = 1.2; c.stroke();
    c.globalAlpha = 0.35; c.fillStyle = '#ff8aa0'; c.beginPath(); c.ellipse(37, 45, 3.5, 2, 0, 0, 7); c.ellipse(63, 45, 3.5, 2, 0, 0, 7); c.fill(); c.globalAlpha = 1;
    // bangs
    c.beginPath(); c.moveTo(30, 34); c.quadraticCurveTo(32, 14, 50, 14); c.quadraticCurveTo(68, 14, 70, 34); c.lineTo(64, 28); c.lineTo(60, 34); c.lineTo(55, 25); c.lineTo(50, 33); c.lineTo(45, 25); c.lineTo(40, 34); c.lineTo(36, 28); c.closePath();
    fillStroke(c, grad(c, 0, 14, 0, 34, shade(L.hair, 0.25), L.hair), 'rgba(10,12,24,.6)', 1);
    c.beginPath(); c.moveTo(40, 20); c.quadraticCurveTo(46, 17, 52, 19); c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1.5; c.stroke();
  }
  function hat(c, style, [m, t]) {
    const mg = grad(c, 0, 0, 0, 30, shade(m, 0.25), shade(m, -0.15));
    switch (style) {
      case 'cap': c.beginPath(); c.ellipse(50, 20, 21, 10, 0, Math.PI, 0); fillStroke(c, mg); c.beginPath(); c.ellipse(56, 21, 18, 3.5, 0.1, 0, 7); fillStroke(c, t); break;
      case 'ribbon': for (const s of [-1, 1]) { c.beginPath(); c.moveTo(62, 16); c.lineTo(62 + s * 10, 9); c.lineTo(62 + s * 9, 22); c.closePath(); fillStroke(c, m); } c.beginPath(); c.arc(62, 16, 3, 0, 7); fillStroke(c, t); break;
      case 'hood': c.beginPath(); c.moveTo(26, 44); c.quadraticCurveTo(24, 8, 50, 8); c.quadraticCurveTo(76, 8, 74, 44); c.lineTo(68, 44); c.quadraticCurveTo(68, 18, 50, 18); c.quadraticCurveTo(32, 18, 32, 44); c.closePath(); fillStroke(c, mg);
        rr(c, 32, 42, 36, 9, 4); fillStroke(c, shade(m, -0.1)); c.beginPath(); c.moveTo(70, 18); c.lineTo(84, 24); c.lineTo(72, 26); c.fillStyle = t; c.fill(); break;
      case 'witch': c.beginPath(); c.ellipse(50, 20, 30, 6, 0, 0, 7); fillStroke(c, mg); c.beginPath(); c.moveTo(34, 19); c.lineTo(50, -12); c.quadraticCurveTo(58, -14, 66, -6); c.lineTo(58, -4); c.lineTo(66, 19); c.closePath(); fillStroke(c, mg);
        rr(c, 35, 13, 30, 5, 2); fillStroke(c, t, 'rgba(10,12,24,.6)', 1); star(c, 50, 4, 4, '#fff2b8'); break;
      case 'kanzashi': c.beginPath(); c.moveTo(60, 20); c.lineTo(76, 8); c.strokeStyle = '#d9c3a0'; c.lineWidth = 2; c.stroke(); flower(c, 63, 17, 5, t); flower(c, 70, 22, 3.5, m); break;
      case 'kabuto': c.beginPath(); c.ellipse(50, 24, 24, 17, 0, Math.PI, 0); fillStroke(c, mg); rr(c, 24, 22, 52, 7, 3); fillStroke(c, shade(m, -0.2));
        c.beginPath(); c.moveTo(50, 12); c.lineTo(36, -6); c.lineTo(44, 12); c.moveTo(50, 12); c.lineTo(64, -6); c.lineTo(56, 12); fillStroke(c, t, 'rgba(10,12,24,.7)', 1.2); break;
      case 'tiara': c.beginPath(); c.moveTo(38, 18); c.lineTo(41, 8); c.lineTo(45, 15); c.lineTo(50, 4); c.lineTo(55, 15); c.lineTo(59, 8); c.lineTo(62, 18); c.closePath(); fillStroke(c, grad(c, 0, 4, 0, 18, '#fff7c8', m));
        c.beginPath(); c.arc(50, 12, 2.4, 0, 7); c.fillStyle = t; c.fill(); break;
      case 'visor': rr(c, 28, 30, 44, 12, 6); fillStroke(c, grad(c, 28, 30, 72, 42, shade(t, 0.5), t)); c.beginPath(); c.ellipse(50, 22, 23, 12, 0, Math.PI, 0); fillStroke(c, mg); c.beginPath(); c.moveTo(50, 10); c.lineTo(50, 0); c.strokeStyle = t; c.lineWidth = 2; c.stroke(); c.beginPath(); c.arc(50, 0, 2.5, 0, 7); c.fillStyle = t; c.fill(); break;
      case 'horns': for (const s of [-1, 1]) { c.beginPath(); c.moveTo(50 + s * 12, 18); c.quadraticCurveTo(50 + s * 28, 12, 50 + s * 24, -6); c.quadraticCurveTo(50 + s * 20, 8, 50 + s * 6, 14); c.closePath(); fillStroke(c, grad(c, 0, -6, 0, 18, t, m)); }
        c.beginPath(); c.moveTo(40, 18); c.lineTo(50, 10); c.lineTo(60, 18); c.strokeStyle = t; c.lineWidth = 2; c.stroke(); break;
    }
  }
  function star(c, x, y, r, col) { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr2 = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); } c.closePath(); c.fillStyle = col; c.fill(); }
  function flower(c, x, y, r, col) { for (let i = 0; i < 5; i++) { const a = i * 2 * Math.PI / 5; c.beginPath(); c.arc(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.55, 0, 7); c.fillStyle = col; c.fill(); } c.beginPath(); c.arc(x, y, r * 0.35, 0, 7); c.fillStyle = '#ffd36b'; c.fill(); }
  function accessory(c, style, [m, t], front) {
    switch (style) {
      case 'wings': if (front) return; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(50 + s * 10, 64); c.quadraticCurveTo(50 + s * 44, 38, 50 + s * 40, 76); c.quadraticCurveTo(50 + s * 30, 70, 50 + s * 12, 76); c.closePath(); fillStroke(c, grad(c, 0, 40, 0, 80, '#ffffff', t), 'rgba(120,160,220,.6)', 1); } return;
      case 'halo': if (front) return; c.beginPath(); c.ellipse(50, 8, 16, 4.5, 0, 0, 7); c.lineWidth = 3.5; c.strokeStyle = m; c.shadowColor = t; c.shadowBlur = 10; c.stroke(); c.shadowBlur = 0; return;
      case 'headphones': if (!front) return; c.beginPath(); c.arc(50, 34, 22, Math.PI * 1.05, Math.PI * 1.95); c.lineWidth = 3.5; c.strokeStyle = m; c.stroke(); for (const x of [28, 72]) { rr(c, x - 4.5, 30, 9, 14, 4); fillStroke(c, m); c.beginPath(); c.arc(x, 37, 2.2, 0, 7); c.fillStyle = t; c.fill(); } return;
      case 'mask': if (!front) return; c.save(); c.translate(70, 24); c.rotate(0.35); c.beginPath(); c.moveTo(-8, -6); c.lineTo(-6, -14); c.lineTo(-2, -7); c.lineTo(2, -7); c.lineTo(6, -14); c.lineTo(8, -6); c.quadraticCurveTo(8, 8, 0, 10); c.quadraticCurveTo(-8, 8, -8, -6); fillStroke(c, m, 'rgba(10,12,24,.6)', 1); c.strokeStyle = t; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-5, -1); c.lineTo(-2, 0); c.moveTo(5, -1); c.lineTo(2, 0); c.stroke(); c.restore(); return;
      case 'feather': if (!front) return; c.beginPath(); c.moveTo(66, 20); c.quadraticCurveTo(84, 4, 80, -4); c.quadraticCurveTo(70, 6, 66, 20); fillStroke(c, grad(c, 66, 20, 80, -4, m, t), 'rgba(10,12,24,.5)', 1); return;
      default: if (!front) return; { // neck pieces: charm, bell, magatama, pendant, amulet, ring
        c.beginPath(); c.arc(50, 52, 8, 0.15 * Math.PI, 0.85 * Math.PI); c.strokeStyle = style === 'bell' ? m : '#d9c3a0'; c.lineWidth = style === 'bell' ? 3 : 1.2; c.stroke();
        if (style === 'magatama') { c.beginPath(); c.arc(50, 61, 3.2, 0, 7); c.arc(48, 64, 1.5, 0, 7); fillStroke(c, m, 'rgba(10,12,24,.6)', 1); }
        else if (style === 'bell') { c.beginPath(); c.arc(50, 61, 3, 0, 7); fillStroke(c, t, 'rgba(10,12,24,.6)', 1); }
        else { c.beginPath(); c.moveTo(50, 57); c.lineTo(54, 61); c.lineTo(50, 66); c.lineTo(46, 61); c.closePath(); fillStroke(c, grad(c, 46, 57, 54, 66, shade(m, 0.4), t), 'rgba(10,12,24,.6)', 1); }
      }
    }
  }
  // cosmetic skins: full-body looks (body/legs/feet/head styles + palette)
  const SKIN_PARTS = {
    yukata: { body: 'yukata', legs: 'hakama', feet: 'sandals', head: 'kanzashi' }, beach: { body: 'tunic', legs: 'pants', feet: 'sandals', head: 'cap' },
    maid: { body: 'maid', legs: 'frill', feet: 'shoes', head: 'ribbon' }, pirate: { body: 'coat', legs: 'pants', feet: 'boots', head: 'pirate' },
    hacker: { body: 'coat', legs: 'pants', feet: 'shoes', head: 'visor' }, magical: { body: 'magical', legs: 'frill', feet: 'heels', head: 'tiara' },
    space: { body: 'mech', legs: 'mechlegs', feet: 'jet', head: 'visor' }, monarch: { body: 'coat', legs: 'greaves', feet: 'boots', head: 'horns', aura: true },
    royal: { body: 'coat', legs: 'pants', feet: 'boots', head: 'tiara', cape: true }
  };
  function doll(canvas, o = {}) {
    const c = canvas.getContext('2d'); const W = canvas.width, H = canvas.height;
    c.clearRect(0, 0, W, H);
    const s = Math.min(W / 100, H / 146); c.save(); c.translate((W - 100 * s) / 2, (H - 146 * s) / 2 + 4 * s); c.scale(s, s);
    const L = { ...{ hair: '#6b4a33', skin: SKIN, sh: SKIN_SH }, ...(ORIGIN_LOOK[o.origin] || {}) };
    const lk = o.look || {};
    let parts = { head: lk.head, body: lk.body, legs: lk.legs, feet: lk.feet };
    const skin = lk.skin;
    if (skin) { const P = SKIN_PARTS[skin[0]] || {}; const col = [skin[1], skin[2]]; parts = { head: P.head ? [P.head, ...col] : null, body: [P.body, ...col], legs: [P.legs, skin[1], skin[2]], feet: [P.feet, shade(skin[1], -0.2), skin[2]], aura: P.aura, cape: P.cape }; }
    const rar = lk.weapon ? lk.weapon[1] : null;
    // aura / floor glow
    const fg = c.createRadialGradient(50, 130, 2, 50, 130, 40); fg.addColorStop(0, parts.aura ? 'rgba(122,76,255,.6)' : 'rgba(89,214,255,.28)'); fg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = fg; c.beginPath(); c.ellipse(50, 130, 40, 11, 0, 0, 7); c.fill();
    if (parts.aura) { const ag = c.createRadialGradient(50, 70, 10, 50, 70, 60); ag.addColorStop(0, 'rgba(122,76,255,.45)'); ag.addColorStop(1, 'rgba(122,76,255,0)'); c.fillStyle = ag; c.fillRect(-10, 0, 120, 146); }
    if (parts.cape) { c.beginPath(); c.moveTo(34, 54); c.lineTo(66, 54); c.lineTo(80, 124); c.lineTo(20, 124); c.closePath(); fillStroke(c, grad(c, 0, 54, 0, 124, '#d62a3a', '#6b0f1a')); }
    if (lk.acc) accessory(c, lk.acc[0], [lk.acc[1], lk.acc[2]], false);
    // weapon behind for long weapons
    if (lk.weapon && ['spear', 'staff', 'bow'].includes(lk.weapon[0])) { c.save(); c.translate(56, 38); c.scale(0.72, 0.72); weapon(c, lk.weapon[0], weaponColors(lk.weapon)); c.restore(); }
    const P = (x, d) => (x ? [x[0], [x[1], x[2]]] : [d[0], d[1]]);
    let [ls, lc] = P(parts.legs, ['pants', ['#4a4f66', '#2b2f3a']]); legs(c, ls, lc);
    let [fs, fc] = P(parts.feet, ['boots', ['#3a2a22', '#5a3f2a']]); feet(c, fs, fc);
    let [bs, bc] = P(parts.body, ['tunic', ['#6b7389', '#c3cbe0']]); torso(c, bs, bc);
    head(c, L);
    if (parts.head) { const [hs, hc] = P(parts.head); if (hs === 'pirate') { c.beginPath(); c.moveTo(24, 20); c.quadraticCurveTo(50, -4, 76, 20); c.quadraticCurveTo(50, 12, 24, 20); fillStroke(c, hc[0]); c.beginPath(); c.moveTo(27, 19); c.quadraticCurveTo(50, 10, 73, 19); c.strokeStyle = hc[1]; c.lineWidth = 2; c.stroke(); } else hat(c, hs, hc); }
    if (lk.acc) accessory(c, lk.acc[0], [lk.acc[1], lk.acc[2]], true);
    if (lk.weapon && !['spear', 'staff', 'bow'].includes(lk.weapon[0])) { c.save(); c.translate(54, 58); c.scale(0.62, 0.62); weapon(c, lk.weapon[0], weaponColors(lk.weapon)); c.restore(); }
    if (rar === 'legendary' || rar === 'epic') { c.globalCompositeOperation = 'lighter'; const g = c.createRadialGradient(80, 70, 0, 80, 70, 26); g.addColorStop(0, rar === 'legendary' ? 'rgba(255,177,59,.35)' : 'rgba(199,125,255,.3)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(50, 40, 60, 60); c.globalCompositeOperation = 'source-over'; }
    c.restore();
  }
  function weaponColors(w) { const id = `w_${w[0]}_${GR.RARITIES.indexOf(w[1]) + 1}`; return (GR.GEAR[id] || {}).colors || ['#c3cbe0', '#59d6ff']; }

  // ================= icons =================
  const cache = new Map();
  function drawIcon(c, g) {
    c.save();
    if (g.slot === 'weapon') weapon(c, g.cls, g.colors);
    else if (g.slot === 'head') { c.translate(50, 58); c.scale(1.5, 1.5); c.translate(-50, -28); c.globalAlpha = 0.18; head(c, { hair: '#9fb0d6', skin: '#9fb0d6', sh: '#7f90b6', eye: '#9fb0d6' }); c.globalAlpha = 1; if (g.style === 'ribbon' || g.style === 'kanzashi') { c.translate(-12, 8); } hat(c, g.style, g.colors); }
    else if (g.slot === 'body') { const tall = ['robe', 'coat', 'dress', 'maid', 'magical'].includes(g.style); c.translate(50, 52); c.scale(tall ? 1.5 : 1.75, tall ? 1.5 : 1.75); c.translate(-50, tall ? -78 : -72); torso(c, g.style, g.colors); }
    else if (g.slot === 'legs') { c.translate(50, 50); c.scale(2, 2); c.translate(-50, -104); legs(c, g.style, g.colors); }
    else if (g.slot === 'feet') { c.translate(50, 54); c.scale(2.9, 2.9); c.translate(-50, -122); feet(c, g.style, g.colors); }
    else if (g.slot === 'acc') { c.translate(50, 50); c.scale(1.9, 1.9);
      if (['wings', 'halo'].includes(g.style)) { c.translate(-50, g.style === 'halo' ? -8 : -60); accessory(c, g.style, g.colors, false); }
      else if (g.style === 'headphones') { c.translate(-50, -34); accessory(c, g.style, g.colors, true); }
      else if (g.style === 'mask') { c.translate(-70, -18); accessory(c, g.style, g.colors, true); }
      else if (g.style === 'feather') { c.translate(-74, -8); accessory(c, g.style, g.colors, true); }
      else if (g.style === 'ring') { c.beginPath(); c.arc(0, 4, 11, 0, 7); c.lineWidth = 4.5; c.strokeStyle = g.colors[0]; c.stroke(); c.beginPath(); c.moveTo(0, -12); c.lineTo(6, -6); c.lineTo(0, 0); c.lineTo(-6, -6); c.closePath(); fillStroke(c, grad(c, -6, -12, 6, 0, '#ffffff', g.colors[1]), 'rgba(10,12,24,.6)', 1); }
      else if (g.style === 'charm') { for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; c.beginPath(); c.arc(Math.cos(a) * 6, Math.sin(a) * 6, 6, 0, 7); c.fillStyle = g.colors[0]; c.fill(); } c.beginPath(); c.arc(0, 0, 3, 0, 7); c.fillStyle = g.colors[1]; c.fill(); }
      else { c.translate(-50, -58); accessory(c, g.style, g.colors, true); } }
    else if (g.slot === 'skin') { c.translate(50, 52); c.scale(0.62, 0.62); c.translate(-50, -70); const cv = document.createElement('canvas'); cv.width = 100; cv.height = 146; doll(cv, { look: { skin: [g.style, g.colors[0], g.colors[1], g.rarity] } }); c.drawImage(cv, 0, 0); }
    c.restore();
  }
  function icon(id, size = 96) {
    const k = id + ':' + size; if (cache.has(k)) return cache.get(k);
    const g = GR.GEAR[id]; if (!g) return '';
    const cv = document.createElement('canvas'); cv.width = cv.height = size; const c = cv.getContext('2d');
    c.scale(size / 100, size / 100);
    c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 6; c.shadowOffsetY = 2;
    drawIcon(c, g);
    const url = cv.toDataURL(); cache.set(k, url); return url;
  }
  function weaponCanvas(cls, rarity, size = 48) {
    const cv = document.createElement('canvas'); cv.width = cv.height = size; const c = cv.getContext('2d'); c.scale(size / 100, size / 100);
    weapon(c, cls, weaponColors([cls, rarity])); return cv;
  }
  window.ISEKAI_ART = { icon, doll, weaponCanvas, shade, RC };
})();
