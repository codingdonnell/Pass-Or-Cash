// Pass or Cash tycoon games (Civic Hall, Glossy Tips, Crown & Curl): one self-drawn vector icon set. Original art made
// for Pass or Cash, dedicated to the public domain (CC0). No emoji fonts, no third-party art. Every icon is a 64x64 SVG in
// one glossy style: gradient fills, a soft dark rim, a white sheen.
//   TIcons.svg(name, cls)  -> inline SVG markup ('' when unknown)
//   TIcons.img(name)       -> cached HTMLImageElement of the icon (for canvas drawImage; check .complete)
(() => {
  'use strict';
  const O = ' stroke="#2a0f45" stroke-opacity=".35" stroke-width="2.2" stroke-linejoin="round"';
  let defs = [], gid = 0, cur = '';
  const G = (a, b, x2 = 0.3, y2 = 1) => { const id = `ti-${cur}-${gid++}`; defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`); return `url(#${id})`; };
  const RG = (a, b) => { const id = `ti-${cur}-${gid++}`; defs.push(`<radialGradient id="${id}" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient>`); return `url(#${id})`; };
  const c = (x, y, r, f, o = O) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"${o}/>`;
  const e = (x, y, rx, ry, f, o = O, rot = 0) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${f}"${o}${rot ? ` transform="rotate(${rot} ${x} ${y})"` : ''}/>`;
  const p = (d, f, o = O) => `<path d="${d}" fill="${f}"${o}/>`;
  const r = (x, y, w, h, rr, f, o = O) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rr}" fill="${f}"${o}/>`;
  const s = (d, col, w = 3) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const hl = (x, y, rx, ry, rot = -30, op = 0.45) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#fff" fill-opacity="${op}" transform="rotate(${rot} ${x} ${y})"/>`;
  const N = '';
  const star5 = (x, y, R, rr) => { let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? rr : R; d += (i ? 'L' : 'M') + (x + Math.cos(a) * q).toFixed(1) + ' ' + (y + Math.sin(a) * q).toFixed(1); } return d + 'Z'; };
  const PINK = ['#ff9bd0', '#e0408f'], CYAN = ['#a8f0ff', '#2fa8d8'], GOLD = ['#fff1a8', '#f0a830'], VIO = ['#d9c8ff', '#7c5ce0'], MINT = ['#b8ffe0', '#2fbf86'], WHITE = ['#ffffff', '#cfd3ee'];
  const person = (shirt, hairCol, extra = '') => `${p('M10 60c0-13 10-20 22-20s22 7 22 20z', G(...shirt))}${c(32, 26, 13, RG('#ffd9bf', '#d9996f'))}${p('M19 25c0-10 6-15 13-15s13 5 13 15c-4-5-9-6-13-6s-9 1-13 6z', G(hairCol, '#2a1436'))}${c(27, 28, 1.7, '#2a0f45', N)}${c(37, 28, 1.7, '#2a0f45', N)}${s('M28.5 33q3.5 2.4 7 0', '#8a2f4a', 2)}${extra}${hl(24, 46, 5, 2)}`;
  const bottle = (f, cap, label) => `${r(26, 5, 12, 9, 3, G(...cap))}${p('M24 14h16v7c6 3 8 8 8 14v20a5 5 0 0 1-5 5H21a5 5 0 0 1-5-5V35c0-6 2-11 8-14z', G(...f))}${label ? r(20, 34, 24, 13, 3, label, N) : ''}${hl(22, 36, 2.5, 9, 0, 0.5)}`;
  const nail = (shape, col) => {
    const tips = { round: 'M22 34V20a10 10 0 0 1 20 0v14z', square: 'M22 34V12h20v22z', almond: 'M22 34V22q0-14 10-16 10 2 10 16v12z', coffin: 'M22 34l2-22 4-6h8l4 6 2 22z', stiletto: 'M22 34V24L32 2l10 22v10z' };
    return `${p('M18 62V38a14 14 0 0 1 28 0v24z', G('#ffd9bf', '#d9996f'))}${p(tips[shape] || tips.round, G(...col))}${hl(28, 20, 2.5, 7, 0, 0.6)}`;
  };

  const ART = {
    // ---------- shared UI ----------
    cash: () => `${r(6, 16, 52, 32, 7, G('#9dffc9', '#22a86a'))}${c(32, 32, 9, G('#e8fff2', '#7fe0aa'), N)}${s('M32 26v12M29 29q3-3 6 0M29 35q3 3 6 0', '#1a7a4a', 2.4)}${c(14, 32, 2.5, '#e8fff2', N)}${c(50, 32, 2.5, '#e8fff2', N)}${hl(18, 22, 8, 2, 0, 0.5)}`,
    star: () => `${p(star5(32, 34, 26, 11), G(...GOLD))}${hl(26, 24, 5, 3)}`,
    clock: () => `${c(32, 32, 26, RG('#f1e9ff', '#8e7ad8'))}${c(32, 32, 20, '#fff', N)}${s('M32 18v14l9 6', '#5a2a8a', 4)}${c(32, 32, 3, '#ff6fb5', N)}${hl(22, 18, 6, 3)}`,
    staff: () => person(VIO, '#4a2a6a'),
    hire: () => `${person(CYAN, '#3a2250')}${c(50, 48, 11, G(...MINT))}${s('M50 42v12M44 48h12', '#fff', 4)}`,
    up: () => `${c(32, 32, 26, RG('#b8f7ff', '#3a8fd8'))}${p('M32 14l14 16h-8v16H26V30h-8z', G('#ffffff', '#d8f4ff'), N)}${hl(22, 18, 7, 3)}`,
    decor: () => `${p('M20 40h24l-3 18a3 3 0 0 1-3 2H26a3 3 0 0 1-3-2z', G('#ffb3d8', '#d9508f'))}${p('M32 40c-2-12-10-20-18-22 2 10 8 18 18 22zM32 40c2-14 8-24 16-28-1 12-6 22-16 28zM32 40c0-10-2-20-6-28', G('#8dffb8', '#27a86a'))}${hl(24, 46, 3, 6, 0)}`,
    expand: () => `${r(8, 20, 48, 38, 6, G('#e3d6ff', '#8a6ae0'))}${p('M4 24L32 6l28 18z', G(...PINK))}${r(26, 38, 12, 20, 2, G('#5a3a9a', '#2a1650'), N)}${c(50, 14, 10, G(...MINT))}${s('M50 9v10M45 14h10', '#fff', 3.5)}${hl(18, 30, 6, 2, 0)}`,
    goal: () => `${c(32, 32, 26, RG('#ffd1ea', '#e0408f'))}${c(32, 32, 18, '#fff', N)}${c(32, 32, 11, G(...PINK), N)}${c(32, 32, 5, '#fff', N)}${p('M34 30L54 10M48 8l6 2 2 6', 'none')}${s('M34 30L54 10', '#57d8ff', 4)}${s('M47 9l7 1 1 7', '#57d8ff', 3)}`,
    review: () => `${p('M8 14a6 6 0 0 1 6-6h36a6 6 0 0 1 6 6v24a6 6 0 0 1-6 6H26l-12 10v-10h0a6 6 0 0 1-6-6z', G('#e3d6ff', '#8a6ae0'))}${p(star5(32, 26, 11, 5), G(...GOLD), N)}${hl(18, 14, 7, 2, 0)}`,
    lock: () => `${s('M22 30v-8a10 10 0 0 1 20 0v8', '#c6b3e0', 6)}${r(14, 28, 36, 30, 7, G('#ffe58a', '#d99a2a'))}${c(32, 41, 4, '#6a3a10', N)}${r(30.5, 43, 3, 8, 1.5, '#6a3a10', N)}${hl(22, 34, 6, 2, 0)}`,
    check: () => `${c(32, 32, 26, RG('#b8ffe0', '#1fa870'))}${s('M19 33l9 9 17-19', '#fff', 6)}`,
    heart: () => `${p('M32 56C12 42 6 32 6 22a13 13 0 0 1 26-5 13 13 0 0 1 26 5c0 10-6 20-26 34z', G('#ffb3d8', '#e0306f'))}${hl(18, 20, 6, 3)}`,
    sparkle: () => `${p('M32 4q3 22 24 28-21 4-24 28-3-24-24-28 21-6 24-28z', G('#ffffff', '#ffcf64'))}${p('M50 6q1 7 8 8-7 1-8 8-1-7-8-8 7-1 8-8z', '#57d8ff', N)}`,
    calendar: () => `${r(8, 12, 48, 44, 7, G('#ffffff', '#d7ccf4'))}${p('M8 19a7 7 0 0 1 7-7h34a7 7 0 0 1 7 7v7H8z', G(...PINK), N)}${r(18, 6, 5, 12, 2.5, '#5a2a8a', N)}${r(41, 6, 5, 12, 2.5, '#5a2a8a', N)}${[0, 1, 2].map((i) => r(15 + i * 13, 32, 9, 8, 2, i === 1 ? '#57d8ff' : '#c6b3e0', N) + r(15 + i * 13, 43, 9, 8, 2, '#c6b3e0', N)).join('')}`,
    queue: () => `${[0, 1, 2].map((i) => c(14 + i * 18, 24, 7, RG('#ffd9bf', '#d9996f')) + p(`M${5 + i * 18} 52c0-10 4-16 9-16s9 6 9 16z`, G(...[PINK, CYAN, VIO][i]))).join('')}`,
    door: () => `${r(14, 6, 36, 54, 5, G('#8a6ae0', '#3a2270'))}${r(19, 11, 26, 44, 3, G('#ff9bd0', '#a03a8a'), N)}${c(39, 34, 2.6, '#ffcf64', N)}${hl(24, 18, 3, 8, 0, 0.35)}`,
    moon: () => `${p('M40 8a24 24 0 1 0 16 38A20 20 0 0 1 40 8z', G('#fff1a8', '#f0a830'))}${hl(22, 24, 4, 7, 20)}`,
    sun: () => `${[...Array(8)].map((_, i) => { const a = i * Math.PI / 4; return s(`M${32 + Math.cos(a) * 20} ${32 + Math.sin(a) * 20}L${32 + Math.cos(a) * 28} ${32 + Math.sin(a) * 28}`, '#ffcf64', 4); }).join('')}${c(32, 32, 15, RG('#fff6c8', '#f0a030'))}`,
    bolt: () => `${p('M36 4L12 36h16l-4 24 24-34H32z', G(...GOLD))}${hl(30, 18, 2, 6, 20)}`,
    chart: () => `${r(8, 8, 48, 48, 8, G('#2e1f55', '#1a1030'))}${r(16, 36, 7, 14, 2, G(...CYAN), N)}${r(28, 28, 7, 22, 2, G(...VIO), N)}${r(40, 18, 7, 32, 2, G(...PINK), N)}${s('M14 30l12-8 10 4 14-12', '#ffcf64', 3)}`,
    // ---------- Civic Hall (courthouse) ----------
    court: () => `${p('M6 22L32 6l26 16z', G('#ffffff', '#c6b3e0'))}${r(8, 22, 48, 5, 1, '#d8cdf4')}${[12, 22, 32, 42].map((x) => r(x + 1, 28, 6, 22, 2, G('#ffffff', '#b8acd8'))).join('')}${r(6, 50, 52, 8, 2, G('#e3d6ff', '#8a6ae0'))}${c(32, 16, 3.5, '#ff6fb5', N)}`,
    gavel: () => `${r(8, 48, 30, 8, 3, G('#d9a070', '#7a4a2a'))}${p('M26 36l18-18 6 6-18 18z', G('#e7b386', '#8a5230'))}${r(30, 8, 30, 14, 5, G('#f0c08a', '#9a5a2a'), O)}${s('M36 11v8M54 11v8', '#ffcf64', 3)}${hl(38, 12, 7, 2, 0)}`,
    scales: () => `${s('M32 8v46M14 18h36', '#ffcf64', 4)}${r(22, 52, 20, 6, 3, G(...GOLD))}${s('M14 18l-8 18M14 18l8 18M50 18l-8 18M50 18l8 18', '#e8c070', 2)}${p('M4 36h20a10 10 0 0 1-20 0z', G(...CYAN))}${p('M40 36h20a10 10 0 0 1-20 0z', G(...PINK))}${c(32, 8, 4, G(...GOLD))}`,
    window: () => `${r(6, 8, 52, 48, 7, G('#e3d6ff', '#8a6ae0'))}${r(12, 14, 40, 24, 4, G('#c9f3ff', '#5bb9e6'), N)}${r(8, 42, 48, 6, 2, G('#fff', '#c6b3e0'), N)}${c(32, 28, 6, RG('#ffd9bf', '#d9996f'), N)}${p('M23 38c0-6 4-9 9-9s9 3 9 9z', G(...PINK), N)}${hl(18, 18, 6, 2, 0, 0.5)}`,
    car: () => `${p('M6 44v-8c0-3 2-5 5-6l7-10c2-2 4-3 7-3h14c3 0 5 1 7 3l7 10c3 1 5 3 5 6v8a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z', G(...CYAN))}${p('M20 21h9v9H15zM35 21h9l5 9H35z', G('#ffffff', '#c9f3ff'), N)}${c(18, 47, 6.5, G('#4a4560', '#1c1830'))}${c(46, 47, 6.5, G('#4a4560', '#1c1830'))}${hl(22, 34, 8, 1.6, 0, 0.35)}`,
    receipt: () => `${p('M14 4h36v56l-6-4-6 4-6-4-6 4-6-4-6 4z', G('#ffffff', '#d7ccf4'))}${s('M21 16h22M21 25h22M21 34h14', '#8a6ae0', 3)}${c(42, 44, 7, G(...MINT), N)}${s('M42 40v8', '#fff', 2.4)}`,
    folder: () => `${p('M6 16a4 4 0 0 1 4-4h14l6 6h24a4 4 0 0 1 4 4v30a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z', G(...GOLD))}${r(12, 24, 40, 24, 3, G('#ffffff', '#f4e8c8'), N)}${s('M18 32h26M18 40h18', '#c99a3a', 2.6)}${hl(16, 18, 6, 2, 0)}`,
    handshake: () => `${p('M4 30l12-10 10 4 8-4 12 0 14 10-8 14-10 6-14-2-14-8z', G('#ffd9bf', '#c98a5f'))}${s('M24 30l8 6M30 26l10 10M36 24l8 8', '#8a4a2a', 2.2)}${p('M2 26l10-6 6 16-10 6z', G(...PINK))}${p('M62 26l-10-6-6 16 10 6z', G(...CYAN))}`,
    stamp: () => `${r(24, 6, 16, 22, 7, G('#ff9bd0', '#c0306f'))}${r(14, 28, 36, 10, 3, G('#d9a070', '#7a4a2a'))}${r(10, 40, 44, 8, 2, G(...VIO))}${r(12, 52, 40, 6, 2, '#ff6fb5', N)}${hl(28, 12, 2, 5, 0)}`,
    shield: () => `${p('M32 4l22 8v16c0 16-10 26-22 32C20 54 10 44 10 28V12z', G(...CYAN))}${p(star5(32, 30, 11, 5), G(...GOLD), N)}${hl(22, 16, 6, 2.5)}`,
    judge: () => person(['#5a4a7a', '#1a1030'], '#f2f2f2', `${p('M22 44l10 10 10-10', '#fff', N)}`),
    clerk: () => person(PINK, '#3a2250', `${r(38, 46, 12, 10, 2, '#fff', N)}`),
    bailiff: () => person(CYAN, '#2a1436', `${p('M20 14h24l-2 6H22z', G('#2a3a7a', '#101a40'), N)}${c(32, 48, 4, G(...GOLD), N)}`),
    mediator: () => person(MINT, '#5a3a2a', `${c(46, 50, 6, G(...GOLD), N)}`),
    kiosk: () => `${r(18, 6, 28, 40, 6, G('#e3d6ff', '#6a4ac0'))}${r(22, 10, 20, 24, 3, G('#c9f3ff', '#2fa8d8'), N)}${r(28, 46, 8, 10, 2, '#8a6ae0', N)}${r(16, 56, 32, 4, 2, '#5a3a9a', N)}${s('M26 18h12M26 24h8', '#fff', 2.4)}`,
    bench: () => `${r(6, 24, 52, 10, 4, G('#d9a070', '#8a5230'))}${r(6, 36, 52, 8, 3, G('#e7b386', '#9a5a2a'))}${r(10, 44, 5, 14, 2, '#5a3a2a', N)}${r(49, 44, 5, 14, 2, '#5a3a2a', N)}${hl(20, 27, 8, 1.5, 0)}`,
    coffee: () => `${p('M12 24h32v18a12 12 0 0 1-12 12h-8a12 12 0 0 1-12-12z', G('#ffffff', '#d7ccf4'))}${p('M44 28h4a7 7 0 0 1 0 14h-4', 'none', ' stroke="#c6b3e0" stroke-width="4"')}${e(28, 26, 15, 3.5, G('#c48a5a', '#6a3a1e'), N)}${s('M22 8q4 4 0 8M30 6q4 4 0 8M38 8q4 4 0 8', '#ff9bd0', 2.6)}${r(8, 54, 40, 5, 2.5, '#8a6ae0', N)}`,
    book: () => `${p('M8 12c8-4 16-4 24 2v42c-8-6-16-6-24-2z', G(...VIO))}${p('M56 12c-8-4-16-4-24 2v42c8-6 16-6 24-2z', G(...PINK))}${s('M14 22q7-2 13 2M14 30q7-2 13 2M37 24q6-4 13-2M37 32q6-4 13-2', '#fff', 2)}`,
    // ---------- Glossy Tips (nail salon) ----------
    nailpolish: () => bottle(PINK, ['#444058', '#15121f'], 'rgba(255,255,255,.55)'),
    manicure: () => nail('almond', PINK),
    gel: () => `${nail('round', CYAN)}${p('M4 8h22l-4 8H8z', G('#e3d6ff', '#8a6ae0'))}${s('M10 20l-2 6M15 20v6M20 20l2 6', '#a8f0ff', 2.4)}`,
    acrylic: () => nail('coffin', ['#fff3ff', '#c6a8ff']),
    nailart: () => `${nail('stiletto', VIO)}${c(32, 22, 2.5, '#ffcf64', N)}${c(29, 28, 1.8, '#fff', N)}${c(35, 28, 1.8, '#57d8ff', N)}`,
    pedicure: () => `${p('M14 10c4-4 14-4 18 4l4 14c2 8 12 10 16 16 4 6 0 14-8 14H22c-8 0-12-6-10-14l4-12c-6-6-6-16-2-22z', G('#ffd9bf', '#d9996f'))}${[0, 1, 2, 3, 4].map((i) => e(38 + i * 4.2 - i * i * 0.3, 45 - i * 1.8, 2.4, 2, G(...PINK), N)).join('')}${p('M4 56h56v6H4z', G(...CYAN), N)}`,
    brush: () => `${r(28, 4, 8, 30, 3, G('#ff9bd0', '#c0306f'))}${r(27, 32, 10, 6, 2, '#c6b3e0')}${p('M27 38h10l-2 16q-3 6-6 0z', G('#fff1a8', '#f0a830'))}${c(50, 50, 7, '#57d8ff', N)}${c(14, 46, 5, '#a78bfa', N)}`,
    lamp: () => `${p('M8 30q24-30 48 0z', G('#e3d6ff', '#6a4ac0'))}${r(6, 30, 52, 6, 3, '#5a3a9a', N)}${s('M14 42l-3 8M24 42l-1 10M32 42v10M40 42l1 10M50 42l3 8', '#a8f0ff', 3)}${hl(24, 20, 7, 2, -10)}`,
    chair: () => `${r(14, 8, 36, 30, 10, G('#ff9bd0', '#c0306f'))}${r(8, 30, 48, 14, 7, G('#ffb3d8', '#d9508f'))}${r(18, 44, 5, 14, 2, '#5a3a9a', N)}${r(41, 44, 5, 14, 2, '#5a3a9a', N)}${hl(24, 14, 6, 3, 0)}`,
    sofa: () => `${r(10, 14, 44, 22, 8, G(...VIO))}${r(4, 26, 14, 24, 6, G('#c8b8ff', '#6a4ac0'))}${r(46, 26, 14, 24, 6, G('#c8b8ff', '#6a4ac0'))}${r(14, 32, 36, 16, 5, G('#e3d6ff', '#8a6ae0'))}${r(8, 50, 4, 8, 2, '#3a2270', N)}${r(52, 50, 4, 8, 2, '#3a2270', N)}`,
    mirror: () => `${e(32, 28, 18, 22, G('#d9a0ff', '#8a4ae0'))}${e(32, 28, 13, 17, G('#e0fbff', '#7fcbe8'), N)}${r(28, 50, 8, 10, 2, '#8a6ae0', N)}${hl(26, 20, 3, 8, 20, 0.7)}`,
    palette: () => `${p('M32 6C16 6 6 18 6 32s10 26 24 26c6 0 6-6 2-9-3-3-1-8 4-8h8c10 0 14-6 14-13C58 16 46 6 32 6z', G('#ffffff', '#d7ccf4'))}${c(20, 24, 5, '#ff6fb5', N)}${c(32, 16, 5, '#57d8ff', N)}${c(44, 22, 5, '#ffcf64', N)}${c(18, 38, 5, '#a78bfa', N)}`,
    sign: () => `${r(4, 14, 56, 36, 10, G('#2e1f55', '#1a1030'))}${s('M14 38c4-12 8-12 10 0s6 0 8-10M38 26v12M38 30q6-6 10 0v8', '#ff6fb5', 3.2)}${s('M12 20h40', '#57d8ff', 2)}`,
    tech: () => person(PINK, '#2a1436', `${r(40, 44, 6, 12, 2, G(...CYAN), N)}`),
    greeter: () => person(GOLD, '#5a3a2a', `${c(32, 48, 3, '#fff', N)}`),
    // ---------- Crown & Curl (beauty supply) ----------
    haircare: () => bottle(MINT, ['#fff', '#c6b3e0'], 'rgba(255,255,255,.6)'),
    wig: () => `${p('M12 44C8 20 20 6 32 6s24 14 20 38c-2 10-6 14-8 14V30c-4-6-20-6-24 0v28c-2 0-6-4-8-14z', G('#b07050', '#4a2418'))}${e(32, 34, 12, 14, RG('#e8d6ff', '#a890d8'), N)}${s('M22 14q10-4 20 0', '#e0a080', 2)}`,
    braid: () => `${[0, 1, 2, 3, 4].map((i) => e(32 + (i % 2 ? 5 : -5), 12 + i * 10, 8, 6, G('#c080ff', '#6a2ab0'))).join('')}${p('M28 60h8l-4 4z', '#ff6fb5', N)}`,
    skincare: () => `${r(12, 22, 40, 34, 8, G('#ffe6f2', '#e0a0c8'))}${r(10, 12, 44, 14, 5, G(...VIO))}${c(32, 40, 8, G('#ffffff', '#ffd1ea'), N)}${hl(20, 30, 3, 8, 0)}`,
    accessory: () => `${c(22, 38, 12, 'none', ' stroke="#ffcf64" stroke-width="4"')}${c(44, 38, 12, 'none', ' stroke="#ff6fb5" stroke-width="4"')}${p('M26 10q6 8 0 14-6-6 0-14zM38 10q-6 8 0 14 6-6 0-14z', G(...PINK))}${c(32, 17, 4, G(...GOLD))}`,
    nailkit: () => `${r(6, 20, 52, 34, 7, G(...VIO))}${r(10, 24, 44, 26, 4, '#2a1650', N)}${[0, 1, 2, 3].map((i) => r(14 + i * 10, 28, 6, 18, 3, ['#ff6fb5', '#57d8ff', '#ffcf64', '#5cf2b0'][i], N)).join('')}${r(24, 14, 16, 8, 3, '#8a6ae0', N)}`,
    register: () => `${r(8, 28, 48, 28, 6, G('#e3d6ff', '#6a4ac0'))}${r(14, 8, 36, 18, 4, G('#2e1f55', '#140c26'))}${s('M20 17h24', '#5cf2b0', 3)}${[0, 1, 2].map((i) => r(16 + i * 12, 34, 8, 5, 1.5, '#fff', N) + r(16 + i * 12, 42, 8, 5, 1.5, '#fff', N)).join('')}${r(4, 52, 56, 6, 3, '#5a3a9a', N)}`,
    box: () => `${p('M6 20l26-12 26 12v28L32 60 6 48z', G('#e7b386', '#9a5a2a'))}${p('M6 20l26 12 26-12M32 32v28', 'none', ' stroke="#6a3a1a" stroke-opacity=".5" stroke-width="2"')}${p('M19 14l26 12v8l-6-3v-7L13 17z', '#fff1d8', N)}`,
    truck: () => `${r(4, 16, 36, 28, 4, G(...PINK))}${p('M40 24h10l8 10v10H40z', G(...CYAN))}${r(44, 27, 7, 6, 1.5, '#fff', N)}${c(16, 46, 6, G('#4a4560', '#1c1830'))}${c(48, 46, 6, G('#4a4560', '#1c1830'))}${s('M10 26h18M10 32h12', '#fff', 2.6)}`,
    tag: () => `${p('M34 6h20a4 4 0 0 1 4 4v20L30 58 6 34z', G(...GOLD))}${c(46, 18, 4, '#fff', N)}${s('M24 32l10 10M30 28l6 6', '#a06a10', 2.6)}`,
    shelf: () => `${r(6, 6, 52, 52, 5, G('#e3d6ff', '#6a4ac0'))}${[18, 36].map((y) => r(8, y, 48, 3, 1, '#3a2270', N)).join('')}${[10, 20, 30, 40].map((x, i) => r(x, 8, 7, 10, 2, ['#ff6fb5', '#57d8ff', '#ffcf64', '#5cf2b0'][i], N) + r(x + 2, 24, 7, 12, 2, ['#a78bfa', '#ff6fb5', '#57d8ff', '#ffcf64'][i], N) + r(x, 42, 8, 14, 2, ['#5cf2b0', '#a78bfa', '#ff6fb5', '#57d8ff'][i], N)).join('')}`,
    snow: () => `${[0, 1, 2].map((i) => s(`M${32 + Math.cos(i * Math.PI / 3) * 24} ${32 + Math.sin(i * Math.PI / 3) * 24}L${32 - Math.cos(i * Math.PI / 3) * 24} ${32 - Math.sin(i * Math.PI / 3) * 24}`, '#a8f0ff', 5)).join('')}${c(32, 32, 6, '#fff', N)}`,
    flower: () => `${[0, 1, 2, 3, 4].map((i) => e(32 + Math.cos(i * 1.2566) * 12, 30 + Math.sin(i * 1.2566) * 12, 9, 7, G(...PINK), O, i * 72)).join('')}${c(32, 30, 7, G(...GOLD))}${s('M32 40v20', '#2fbf86', 3)}`,
    backpack: () => `${r(14, 14, 36, 44, 10, G(...CYAN))}${s('M24 14v-4a8 8 0 0 1 16 0v4', '#2a5a8a', 4)}${r(20, 36, 24, 14, 4, G('#ffffff', '#c9f3ff'), N)}${r(30, 36, 4, 5, 1, '#ff6fb5', N)}`,
    cashier: () => person(GOLD, '#2a1436', `${r(24, 44, 16, 12, 3, '#fff', N)}${s('M28 50h8', '#ff6fb5', 2)}`),
    stocker: () => person(MINT, '#3a2250', `${r(36, 44, 14, 12, 2, G('#e7b386', '#9a5a2a'), N)}`),
    advisor: () => person(VIO, '#6a3a2a', `${c(44, 46, 4, G(...PINK), N)}`),
  };
  const mk = (k, cls) => { if (!ART[k]) return ''; defs = []; gid = 0; cur = k; const body = ART[k](); return `<svg class="${cls || 'ti'}" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><defs>${defs.join('')}</defs>${body}</svg>`; };
  const cache = {}, imgs = {};
  const svg = (k, cls) => { const key = k + '|' + (cls || ''); if (!(key in cache)) cache[key] = mk(k, cls); return cache[key]; };
  const img = (k) => {
    if (imgs[k]) return imgs[k];
    const m = svg(k); if (!m) return null;
    const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(m.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" '));
    imgs[k] = im; return im;
  };
  window.TIcons = { svg, img, has: (k) => !!ART[k], names: () => Object.keys(ART) };
})();
