// Midnight Ledger art: original vector drawings made for Pass or Cash (CC0-style, no third-party art).
//   LedgerArt.icon(name)         neon line icon (24x24 SVG, currentColor + a soft glow fill)
//   LedgerArt.portrait(look)     a glassy noir portrait SVG for a suspect or crew member
//   LedgerArt.scene(type)        a crime-scene room SVG (viewBox 0 0 400 240) + the 5 hotspot slots as % positions
//   new LedgerArt.CityMap(canvas) the shared city map: districts, river, lit blocks, rain, pulses
(() => {
  'use strict';
  let gid = 0;
  const uid = (p) => p + (gid++).toString(36);

  // ---------- icons ----------
  const I = {
    search: '<circle cx="10.5" cy="10.5" r="6" class="f"/><path d="M15 15l5.5 5.5"/>',
    badge: '<path d="M12 2.8l2.4 2 3.2-.3.6 3.1 2.7 1.8-1.3 2.9 1.3 2.9-2.7 1.8-.6 3.1-3.2-.3L12 21.2l-2.4-2-3.2.3-.6-3.1-2.7-1.8L4.4 12 3.1 9.1l2.7-1.8.6-3.1 3.2.3z" class="f"/><path d="M12 8.5l1.1 2.2 2.4.3-1.8 1.7.5 2.4-2.2-1.2-2.2 1.2.5-2.4-1.8-1.7 2.4-.3z"/>',
    hat: '<path d="M3 15.5c3 1.6 15 1.6 18 0" /><path d="M6 15c0-4 1-8 3-8.5 1.5-.3 2 1 3 1s1.5-1.3 3-1c2 .5 3 4.5 3 8.5" class="f"/><path d="M6.4 12.4c3.6 1 7.6 1 11.2 0"/>',
    file: '<path d="M6 3h8l4 4v14H6z" class="f"/><path d="M14 3v4h4M9 12h6M9 15.5h6M9 9h3"/>',
    board: '<rect x="3" y="4" width="18" height="15" rx="2" class="f"/><circle cx="8" cy="9" r="1.4"/><circle cx="16" cy="8" r="1.4"/><circle cx="12" cy="15" r="1.4"/><path d="M8 9l8-1-4 7z"/>',
    user: '<circle cx="12" cy="8" r="3.6" class="f"/><path d="M4.5 20c.8-4 3.8-6 7.5-6s6.7 2 7.5 6"/>',
    crew: '<circle cx="9" cy="8.5" r="3" class="f"/><circle cx="16.5" cy="9.5" r="2.4"/><path d="M3.5 19c.6-3.4 2.8-5.2 5.5-5.2s4.9 1.8 5.5 5.2M14.5 14.2c2.6-.5 5 .8 6 4.3"/>',
    key: '<circle cx="8" cy="12" r="4" class="f"/><path d="M12 12h9M18 12v3M21 12v2"/>',
    cash: '<rect x="2.5" y="6" width="19" height="12" rx="2.5" class="f"/><circle cx="12" cy="12" r="2.8"/><path d="M6 9.5v5M18 9.5v5"/>',
    crown: '<path d="M3.5 17l-1-9 5.5 4 4-6.5 4 6.5 5.5-4-1 9z" class="f"/><path d="M4 20h16"/>',
    flame: '<path d="M12 21c-4 0-6.5-2.7-6.5-6.2 0-3.6 3-5.5 3.6-9.3 2 1.2 3.3 3 3.5 4.9 1-.7 1.6-1.9 1.7-3.1 2.6 2 4.2 4.6 4.2 7.5 0 3.5-2.5 6.2-6.5 6.2z" class="f"/><path d="M12 21c-1.6 0-2.7-1.1-2.7-2.6 0-1.7 1.6-2.6 2.2-4.3 1.6 1 3.2 2.3 3.2 4.3 0 1.5-1.1 2.6-2.7 2.6z"/>',
    store: '<path d="M4 10v10h16V10" class="f"/><path d="M3 10l2-6h14l2 6c0 1.5-1.2 2.4-2.6 2.4S16 11.5 16 10c0 1.5-1.2 2.4-2.6 2.4S10.8 11.5 10.8 10c0 1.5-1.2 2.4-2.6 2.4S5.6 11.5 5.6 10c0 1.5-1.2 2.4-2.6 2.4"/><path d="M10 20v-5h4v5"/>',
    clock: '<circle cx="12" cy="12" r="8.5" class="f"/><path d="M12 7v5.2l3.2 2"/>',
    moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" class="f"/><path d="M17 4l.6 1.4L19 6l-1.4.6L17 8l-.6-1.4L15 6l1.4-.6z"/>',
    pin: '<path d="M12 21s-6.5-6.1-6.5-11A6.5 6.5 0 0 1 18.5 10c0 4.9-6.5 11-6.5 11z" class="f"/><circle cx="12" cy="10" r="2.4"/>',
    chat: '<path d="M4 5h16v10.5H10L5.5 19v-3.5H4z" class="f"/><path d="M8 9.2h8M8 12h5"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5" class="f"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2.5"/>',
    van: '<path d="M2.5 16V8.5a2 2 0 0 1 2-2H14v9.5M14 9.5h4l3.5 3.5v3H14" class="f"/><circle cx="7" cy="17" r="2"/><circle cx="17.5" cy="17" r="2"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" class="f"/><circle cx="12" cy="12" r="3"/>',
    map: '<path d="M3 6.5l5.5-2.5 7 2.5L21 4v13.5l-5.5 2.5-7-2.5L3 20z" class="f"/><path d="M8.5 4v13.5M15.5 6.5V20"/>',
    back: '<path d="M14.5 5l-7 7 7 7"/>',
    pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
    sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" class="f"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" class="f"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    check: '<path d="M4.5 12.5l4.5 4.5 10.5-10.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" class="f"/>',
    scale: '<path d="M12 4v16M7 20h10M5 7h14M5 7l-2.5 6h5zM19 7l-2.5 6h5z"/><path d="M2.5 13a2.5 2 0 0 0 5 0M16.5 13a2.5 2 0 0 0 5 0" class="f"/>',
    foot: '<path d="M8.5 3.5c2 0 3 2.2 3 5s-1 5.5-3 5.5-3-2.5-3-5.5 1-5 3-5zM15.5 10c2 0 3 2.2 3 5s-1 5.5-3 5.5-3-2.5-3-5.5 1-5 3-5z" class="f"/>',
    bolt: '<path d="M13 2.5L5 13.5h6l-1 8 8-11h-6z" class="f"/>',
    handshake: '<path d="M2.5 11l4-4 3.5 1.5L13 7l3 1 5.5 3M2.5 11l7 7 1.5-1.5M21.5 11L14 18.5l-1.5-1.5M9 13.5l3 3M11 11.5l3 3" />',
    brain: '<path d="M9.5 4.5A3 3 0 0 0 6.6 7 3 3 0 0 0 4.5 10a3 3 0 0 0 .8 4.9A3 3 0 0 0 9.5 19.5V4.5zM14.5 4.5A3 3 0 0 1 17.4 7 3 3 0 0 1 19.5 10a3 3 0 0 1-.8 4.9 3 3 0 0 1-4.2 4.6V4.5z" class="f"/>',
    shield: '<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z" class="f"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    mask: '<path d="M2.5 8.5c3-1.5 6.5-1.5 9.5.5 3-2 6.5-2 9.5-.5 0 5-2.5 8-5.5 8-2 0-3-1.5-4-1.5s-2 1.5-4 1.5c-3 0-5.5-3-5.5-8z" class="f"/><path d="M6.5 11.5c.8-.7 2.2-.7 3 0M14.5 11.5c.8-.7 2.2-.7 3 0"/>',
    help: '<circle cx="12" cy="12" r="8.5" class="f"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1.1.9-1.1 1.7v.5M12 17h.01"/>',
    swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
  };
  function icon(name, cls = '') {
    const body = I[name] || I.help;
    return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  }

  // ---------- portraits ----------
  function shade(hex, k) { const n = parseInt(hex.slice(1), 16); return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0')).join(''); }
  function portrait(L, opts = {}) {
    L = L || {};
    const a = uid('p'), acc = L.accent || '#ff6fb5', coat = L.coat || '#5a2d7a', skin = L.skin || '#e6b596', hair = L.hair || '#1c1424';
    const hairD = {
      short: 'M27 30c0-11 7-16 13-16s13 5 13 16c-2-5-6-8-13-8s-11 3-13 8z',
      bob: 'M25 40c-2-16 5-26 15-26s17 10 15 26c-2 1-3 0-3-3 0-8-4-13-12-13s-12 5-12 13c0 3-1 4-3 3z',
      bun: 'M27 30c0-11 7-16 13-16s13 5 13 16c-2-5-6-8-13-8s-11 3-13 8zM34 12a6 6 0 1 1 12 0 6 6 0 0 1-12 0z',
      curly: 'M25 33c-3-6 0-12 4-14 1-5 6-7 11-6 5-1 10 1 11 6 4 2 7 8 4 14-2-2-3-6-6-8-3 1-6 0-9-1-3 1-6 2-9 1-3 2-4 6-6 8z',
      long: 'M24 52c-3-22 2-38 16-38s19 16 16 38c-2 0-3-2-3-5 0-12-2-24-13-24s-13 12-13 24c0 3-1 5-3 5z',
      shaved: 'M28 28c1-8 6-12 12-12s11 4 12 12c-3-3-7-5-12-5s-9 2-12 5z',
    }[L.style || 'short'];
    const hat = {
      fedora: `<path d="M18 27c6 3 38 3 44 0-3 3-9 4-22 4s-19-1-22-4z" fill="${shade(coat, .55)}"/><path d="M27 27c0-8 3-14 13-14s13 6 13 14c-8 2-18 2-26 0z" fill="${shade(coat, .7)}"/><path d="M27 24c8 1.6 18 1.6 26 0v3c-8 2-18 2-26 0z" fill="${acc}" opacity=".85"/>`,
      beret: `<ellipse cx="42" cy="19" rx="16" ry="7" fill="${shade(acc, .6)}" transform="rotate(-8 42 19)"/><circle cx="44" cy="12" r="1.8" fill="${shade(acc, .5)}"/>`,
      cap: `<path d="M26 26c0-9 6-13 14-13s14 4 14 13z" fill="${shade(coat, .8)}"/><path d="M40 25c8 0 16 1 20 3-5 1-12 1-20 0z" fill="${shade(coat, .55)}"/>`,
      cloche: `<path d="M25 30c0-11 6-18 15-18s15 7 15 18c-10-3-20-3-30 0z" fill="${shade(acc, .55)}"/><path d="M26 27c9-2.5 19-2.5 28 0" stroke="${acc}" stroke-width="2" fill="none"/>`,
    }[L.hat] || '';
    const extra = {
      glasses: `<g fill="none" stroke="#1a1030" stroke-width="1.6"><circle cx="35" cy="35" r="4"/><circle cx="45" cy="35" r="4"/><path d="M39 35h2"/></g><g fill="#c9f3ff" opacity=".28"><circle cx="35" cy="35" r="3.4"/><circle cx="45" cy="35" r="3.4"/></g>`,
      scarf: `<path d="M29 51c6 4 16 4 22 0l2 5c-8 4-18 4-26 0z" fill="${acc}"/><path d="M45 55l3 10-5-1-1-8z" fill="${shade(acc, .75)}"/>`,
      earring: `<circle cx="27.5" cy="41" r="1.8" fill="#ffcf64"/>`,
      tie: `<path d="M38 53h4l1 3-2 11-2-11z" fill="${acc}"/>`,
    }[L.extra] || '';
    const sz = opts.size || 80;
    return `<svg class="portrait" viewBox="0 0 80 80" width="${sz}" height="${sz}" aria-hidden="true">
<defs><radialGradient id="${a}b" cx=".3" cy=".2" r="1"><stop offset="0" stop-color="${shade(acc, .9)}" stop-opacity=".75"/><stop offset=".55" stop-color="#2a1646"/><stop offset="1" stop-color="#120a24"/></radialGradient>
<linearGradient id="${a}c" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="${shade(coat, 1.25)}"/><stop offset="1" stop-color="${shade(coat, .55)}"/></linearGradient>
<linearGradient id="${a}s" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="${shade(skin, 1.08)}"/><stop offset="1" stop-color="${shade(skin, .78)}"/></linearGradient>
<linearGradient id="${a}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(hair, 1.4)}"/><stop offset="1" stop-color="${hair}"/></linearGradient>
<clipPath id="${a}k"><rect width="80" height="80" rx="18"/></clipPath></defs>
<g clip-path="url(#${a}k)"><rect width="80" height="80" fill="url(#${a}b)"/>
<path d="M0 64h80M0 70h80" stroke="#fff" stroke-opacity=".04"/>
<path d="M10 82c1-17 12-28 30-28s29 11 30 28z" fill="url(#${a}c)"/>
<path d="M31 53l9 10 9-10" fill="none" stroke="${shade(coat, .45)}" stroke-width="2.5"/>
<path d="M35 46h10v9c-3 2-7 2-10 0z" fill="${shade(skin, .8)}"/>
<ellipse cx="40" cy="35" rx="12.5" ry="14" fill="url(#${a}s)"/>
${L.style === 'long' || L.style === 'bob' ? `<path d="${hairD}" fill="url(#${a}h)"/>` : ''}
<ellipse cx="35.5" cy="35.5" rx="1.6" ry="2" fill="#1a1030"/><ellipse cx="44.5" cy="35.5" rx="1.6" ry="2" fill="#1a1030"/>
<path d="M36.5 43q3.5 2 7 0" fill="none" stroke="${shade(skin, .55)}" stroke-width="1.6" stroke-linecap="round"/>
${L.style === 'long' || L.style === 'bob' ? '' : `<path d="${hairD}" fill="url(#${a}h)"/>`}
${hat}${extra}
<path d="M28 30a13 14 0 0 1 8-9" stroke="#fff" stroke-opacity=".35" stroke-width="2" fill="none" stroke-linecap="round"/>
<path d="M52 30c1 5 1 10-2 15" stroke="${acc}" stroke-opacity=".8" stroke-width="1.6" fill="none" stroke-linecap="round"/>
<rect width="80" height="80" rx="18" fill="none" stroke="${acc}" stroke-opacity=".55" stroke-width="2"/></g></svg>`;
  }

  // ---------- crime scenes ----------
  // Five prop slots across the room; hotspots sit on props. Returned as % of the 400x240 view.
  const SLOTS = [[15, 62], [36, 74], [54, 52], [72, 70], [88, 56]];
  const PROPS = {
    case: (x, y) => `<g transform="translate(${x} ${y})"><rect x="-22" y="-6" width="44" height="40" rx="3" fill="url(#sWood)"/><rect x="-24" y="-40" width="48" height="36" rx="4" fill="#bfeaff" fill-opacity=".16" stroke="#9fe6ff" stroke-opacity=".6"/><rect x="-10" y="-22" width="20" height="16" rx="3" fill="url(#sGlow)" opacity=".5"/><path d="M-18 -36l10 0" stroke="#fff" stroke-opacity=".5" stroke-width="2"/></g>`,
    desk: (x, y) => `<g transform="translate(${x} ${y})"><path d="M-40 -10h80l6 8h-92z" fill="url(#sWood)"/><rect x="-36" y="-2" width="12" height="34" fill="url(#sWood2)"/><rect x="24" y="-2" width="12" height="34" fill="url(#sWood2)"/><rect x="-14" y="-28" width="26" height="18" rx="2" fill="#1a1030"/><rect x="-12" y="-26" width="22" height="13" rx="1" fill="url(#sGlow)" opacity=".7"/><circle cx="26" cy="-16" r="6" fill="#ffcf64" opacity=".9"/><path d="M26 -10v-0 M20 -10h12l-4 -14h-4z" fill="#ffcf64" opacity=".4"/></g>`,
    safe: (x, y) => `<g transform="translate(${x} ${y})"><rect x="-22" y="-34" width="44" height="50" rx="5" fill="url(#sMetal)"/><rect x="-17" y="-29" width="34" height="40" rx="3" fill="none" stroke="#fff" stroke-opacity=".2"/><circle cx="0" cy="-9" r="8" fill="#2a2040" stroke="#c0c8e0" stroke-width="2"/><path d="M0 -9l5 -4" stroke="#ffcf64" stroke-width="2"/></g>`,
    crates: (x, y) => `<g transform="translate(${x} ${y})"><rect x="-34" y="-20" width="32" height="32" rx="2" fill="url(#sWood)"/><rect x="0" y="-20" width="32" height="32" rx="2" fill="url(#sWood2)"/><rect x="-18" y="-50" width="32" height="30" rx="2" fill="url(#sWood)"/><path d="M-34 -20l32 32M0 -20l32 32M-18 -50l32 30" stroke="#2a1408" stroke-opacity=".4" stroke-width="2"/></g>`,
    shelf: (x, y) => `<g transform="translate(${x} ${y})"><rect x="-28" y="-70" width="56" height="84" rx="3" fill="url(#sWood2)"/>${[-58, -36, -14].map((yy, i) => `<rect x="-24" y="${yy}" width="48" height="3" fill="#2a1408" opacity=".5"/>${[0, 1, 2, 3, 4].map((k) => `<rect x="${-22 + k * 9}" y="${yy - 14}" width="7" height="14" rx="1" fill="${['#ff6fb5', '#57d8ff', '#ffcf64', '#a78bfa', '#5cf2b0'][(k + i) % 5]}" opacity=".75"/>`).join('')}`).join('')}</g>`,
    piano: (x, y) => `<g transform="translate(${x} ${y})"><path d="M-40 -26c0-14 12-22 30-22 22 0 40 6 48 22z" fill="#15101e" stroke="#ff6fb5" stroke-opacity=".5"/><rect x="-40" y="-26" width="78" height="10" fill="#1a1428"/><rect x="-38" y="-24" width="74" height="6" fill="#f4f0ff"/>${Array.from({ length: 12 }, (_, i) => `<rect x="${-36 + i * 6}" y="-24" width="3" height="4" fill="#15101e"/>`).join('')}<rect x="-34" y="-16" width="4" height="30" fill="#15101e"/><rect x="28" y="-16" width="4" height="30" fill="#15101e"/></g>`,
    cabinet: (x, y) => `<g transform="translate(${x} ${y})"><path d="M-18 14v-70l6-6h24l6 6v70z" fill="url(#sPurple)"/><rect x="-13" y="-52" width="26" height="22" rx="2" fill="url(#sGlow)"/><rect x="-14" y="-24" width="28" height="8" fill="#1a1030"/><circle cx="-6" cy="-20" r="2.4" fill="#ff6fb5"/><circle cx="4" cy="-20" r="2.4" fill="#57d8ff"/><path d="M-18 -60h36" stroke="#ff6fb5" stroke-width="2"/></g>`,
    frame: (x, y) => `<g transform="translate(${x} ${y})"><rect x="-26" y="-68" width="52" height="40" rx="2" fill="#ffcf64" fill-opacity=".9"/><rect x="-21" y="-63" width="42" height="30" fill="url(#sArt)"/><rect x="-3" y="-26" width="6" height="40" fill="#2a2040"/><rect x="-16" y="12" width="32" height="4" rx="2" fill="#2a2040"/></g>`,
    sofa: (x, y) => `<g transform="translate(${x} ${y})"><rect x="-44" y="-26" width="88" height="22" rx="10" fill="url(#sPurple)"/><rect x="-48" y="-8" width="96" height="20" rx="8" fill="url(#sPurple2)"/><rect x="-44" y="12" width="6" height="6" fill="#120a20"/><rect x="38" y="12" width="6" height="6" fill="#120a20"/></g>`,
    counter: (x, y) => `<g transform="translate(${x} ${y})"><rect x="-46" y="-14" width="92" height="30" rx="3" fill="url(#sPurple2)"/><rect x="-50" y="-20" width="100" height="8" rx="3" fill="#e8e0ff" fill-opacity=".8"/><rect x="-30" y="-40" width="14" height="20" rx="3" fill="#57d8ff" fill-opacity=".35"/><circle cx="20" cy="-27" r="8" fill="#ffcf64" fill-opacity=".7"/></g>`,
    lockers: (x, y) => `<g transform="translate(${x} ${y})">${[0, 1, 2].map((i) => `<rect x="${-33 + i * 22}" y="-64" width="20" height="78" rx="2" fill="url(#sMetal)"/><path d="M${-28 + i * 22} -56h10M${-28 + i * 22} -52h10" stroke="#1a1030" stroke-opacity=".5"/><circle cx="${-19 + i * 22}" cy="-24" r="1.6" fill="#1a1030"/>`).join('')}</g>`,
  };
  const ROOMS = {
    shop: { wall: ['#3a2350', '#1e1230'], props: ['case', 'shelf', 'desk', 'frame', 'case'] },
    archive: { wall: ['#2e2650', '#15122c'], props: ['shelf', 'desk', 'shelf', 'safe', 'lockers'] },
    gallery: { wall: ['#3e2a5e', '#1c1434'], props: ['frame', 'case', 'frame', 'sofa', 'frame'] },
    penthouse: { wall: ['#2c2a5e', '#12102e'], props: ['sofa', 'frame', 'case', 'piano', 'safe'] },
    club: { wall: ['#4a1a48', '#1e0c26'], props: ['piano', 'sofa', 'counter', 'frame', 'sofa'] },
    arcade: { wall: ['#341a5e', '#140a2e'], props: ['cabinet', 'cabinet', 'counter', 'cabinet', 'case'] },
    warehouse: { wall: ['#1e2e48', '#0e1628'], props: ['crates', 'lockers', 'crates', 'desk', 'crates'] },
    market: { wall: ['#1e3448', '#0e1a28'], props: ['counter', 'crates', 'case', 'crates', 'lockers'] },
    bank: { wall: ['#243a3e', '#0e1c22'], props: ['counter', 'desk', 'safe', 'sofa', 'safe'] },
    diner: { wall: ['#4a1e3a', '#1e0c1a'], props: ['counter', 'sofa', 'sofa', 'case', 'frame'] },
    depot: { wall: ['#3a2a1e', '#1a120c'], props: ['lockers', 'desk', 'crates', 'sofa', 'lockers'] },
    office: { wall: ['#2a2a3e', '#121220'], props: ['desk', 'lockers', 'shelf', 'safe', 'desk'] },
  };
  function scene(type) {
    const R = ROOMS[type] || ROOMS.shop;
    const props = R.props.map((k, i) => PROPS[k](SLOTS[i][0] * 4, SLOTS[i][1] * 2.4 + 20)).join('');
    const win = Array.from({ length: 3 }, (_, i) => {
      const x = 70 + i * 110;
      return `<g><rect x="${x}" y="18" width="70" height="66" rx="4" fill="url(#sSky)" stroke="#ffffff" stroke-opacity=".16"/>${Array.from({ length: 5 }, (_, k) => `<rect x="${x + 4 + k * 13}" y="${40 + ((k * 7 + i * 5) % 18)}" width="10" height="${44 - ((k * 7 + i * 5) % 18)}" fill="#130a26"/><rect x="${x + 6 + k * 13}" y="${46 + ((k * 7 + i * 5) % 18)}" width="2" height="2" fill="#ffcf64" opacity=".8"/>`).join('')}<path d="M${x + 35} 18v66M${x} 51h70" stroke="#1a1030" stroke-width="3"/></g>`;
    }).join('');
    return {
      svg: `<svg class="scene-svg" viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>
<linearGradient id="sWall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${R.wall[0]}"/><stop offset="1" stop-color="${R.wall[1]}"/></linearGradient>
<linearGradient id="sFloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a1030"/><stop offset="1" stop-color="#0a0616"/></linearGradient>
<linearGradient id="sSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a1a5e"/><stop offset=".6" stop-color="#ff6fb5" stop-opacity=".55"/><stop offset="1" stop-color="#57d8ff" stop-opacity=".5"/></linearGradient>
<linearGradient id="sWood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a5a3a"/><stop offset="1" stop-color="#4a2a1a"/></linearGradient>
<linearGradient id="sWood2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6a4a3a"/><stop offset="1" stop-color="#3a2218"/></linearGradient>
<linearGradient id="sMetal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8a90b0"/><stop offset="1" stop-color="#3a3e5a"/></linearGradient>
<linearGradient id="sPurple" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a3aa0"/><stop offset="1" stop-color="#3a1a5a"/></linearGradient>
<linearGradient id="sPurple2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a2a80"/><stop offset="1" stop-color="#2a1040"/></linearGradient>
<linearGradient id="sArt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#57d8ff"/><stop offset=".5" stop-color="#a78bfa"/><stop offset="1" stop-color="#ff6fb5"/></linearGradient>
<radialGradient id="sGlow"><stop offset="0" stop-color="#c9f3ff"/><stop offset="1" stop-color="#57d8ff" stop-opacity=".2"/></radialGradient>
<radialGradient id="sLamp" cx=".5" cy="0" r="1"><stop offset="0" stop-color="#ffcf64" stop-opacity=".28"/><stop offset="1" stop-color="#ffcf64" stop-opacity="0"/></radialGradient>
<radialGradient id="sVig" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#05020c" stop-opacity=".75"/></radialGradient>
</defs>
<rect width="400" height="150" fill="url(#sWall)"/>${win}
<path d="M0 150h400v90H0z" fill="url(#sFloor)"/>
${Array.from({ length: 9 }, (_, i) => `<path d="M${200 + (i - 4) * 18} 150L${200 + (i - 4) * 90} 240" stroke="#ffffff" stroke-opacity=".05"/>`).join('')}
<path d="M0 150h400" stroke="#ff6fb5" stroke-opacity=".5" stroke-width="1.5"/>
<path d="M120 0L60 240h280L280 0z" fill="url(#sLamp)"/>
${props}
<path d="M40 200l30 14-6 6-30-12z" fill="#ffcf64" fill-opacity=".8"/><path d="M330 196l34 10" stroke="#ffcf64" stroke-width="5" stroke-dasharray="10 6" stroke-opacity=".85"/>
<rect width="400" height="240" fill="url(#sVig)"/></svg>`,
      slots: SLOTS,
    };
  }

  // ---------- the city map ----------
  class CityMap {
    constructor(canvas, G) {
      this.c = canvas; this.G = G; this.ctx = canvas.getContext('2d');
      this.tint = {}; this.sel = null; this.pulses = []; this.rain = [];
      this.reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.resize(); this.t0 = performance.now();
      const loop = (t) => { this.frame(t); this.raf = requestAnimationFrame(loop); };
      this.raf = requestAnimationFrame(loop);
    }
    // map space (100x100) -> css px, "contain" fit with a margin
    resize() {
      const r = this.c.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      this.w = Math.max(1, r.width); this.h = Math.max(1, r.height); this.dpr = dpr;
      this.c.width = Math.round(this.w * dpr); this.c.height = Math.round(this.h * dpr);
      const m = 10, s = Math.min((this.w - m * 2) / 100, (this.h - m * 2) / 100);
      this.s = s; this.ox = (this.w - s * 100) / 2; this.oy = (this.h - s * 100) / 2;
      this.cache = null; this.rain = Array.from({ length: Math.round(this.w * this.h / 5200) }, () => ({ x: Math.random() * this.w, y: Math.random() * this.h, v: 6 + Math.random() * 6, l: 8 + Math.random() * 10 }));
    }
    toPx(x, y) { return { x: this.ox + x * this.s, y: this.oy + y * this.s }; }
    setTints(t) { const k = JSON.stringify(t); if (k !== this._tk) { this._tk = k; this.tint = t; this.cache = null; } }
    pulse(x, y, col) { this.pulses.push({ x, y, col: col || '#ff6fb5', t: performance.now() }); }
    build() {
      const cv = document.createElement('canvas'); cv.width = this.c.width; cv.height = this.c.height;
      const g = cv.getContext('2d'); g.scale(this.dpr, this.dpr);
      const { w, h, s } = this, P = (x, y) => this.toPx(x, y);
      const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#1a0f33'); bg.addColorStop(1, '#0c0720'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
      // faint grid beyond the city
      g.strokeStyle = 'rgba(167,139,250,.06)'; g.lineWidth = 1;
      for (let x = (this.ox % (s * 5)); x < w; x += s * 5) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (let y = (this.oy % (s * 5)); y < h; y += s * 5) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      // river
      const rv = g.createLinearGradient(0, P(0, 46).y, 0, P(0, 54).y); rv.addColorStop(0, 'rgba(87,216,255,.15)'); rv.addColorStop(.5, 'rgba(87,216,255,.38)'); rv.addColorStop(1, 'rgba(167,139,250,.15)');
      g.fillStyle = rv; g.beginPath();
      for (let i = 0; i <= 40; i++) { const x = -6 + i * 2.8, y = 47.4 + Math.sin(i * 0.55) * 1.1; const p = P(x, y); i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); }
      for (let i = 40; i >= 0; i--) { const x = -6 + i * 2.8, y = 52.6 + Math.sin(i * 0.55 + 1) * 1.1; const p = P(x, y); g.lineTo(p.x, p.y); }
      g.closePath(); g.fill();
      // bridges
      g.strokeStyle = 'rgba(255,207,100,.45)'; g.lineWidth = Math.max(2, s * 1.2);
      for (const bx of [20, 50, 81]) { const a = P(bx, 45.5), b = P(bx, 54.5); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
      // districts
      for (const d of this.G.DISTRICTS) {
        const col = this.tint[d.id] || d.tint;
        const pts = d.poly.map(([x, y]) => P(x, y));
        const path = () => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); };
        const cx = pts.reduce((a, p) => a + p.x, 0) / 4, cy = pts.reduce((a, p) => a + p.y, 0) / 4;
        const fg = g.createRadialGradient(cx, cy - s * 10, s * 2, cx, cy, s * 30);
        fg.addColorStop(0, hexA(col, .28)); fg.addColorStop(1, hexA(col, .07));
        path(); g.fillStyle = fg; g.fill();
        // blocks + lit windows (deterministic)
        g.save(); path(); g.clip();
        const xs = d.poly.map((p) => p[0]), ys = d.poly.map((p) => p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        let k = this.G.hash(d.id);
        const rnd = () => { k = (k * 1103515245 + 12345) & 0x7fffffff; return k / 0x7fffffff; };
        const nx = Math.floor((x1 - x0 - 3) / 7.2), ny = Math.floor((y1 - y0 - 8) / 7.2);
        const sx = x0 + (x1 - x0 - (nx * 7.2 - 1.4)) / 2, sy = y0 + 7.5 + (y1 - y0 - 7.5 - (ny * 7.2 - 1.4)) / 2;
        for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
          const bx = sx + ix * 7.2, by = sy + iy * 7.2;
          const roll = rnd();
          if (roll < 0.1) { const p = P(bx, by); g.fillStyle = 'rgba(92,242,176,.10)'; roundRect(g, p.x, p.y, 5.6 * s, 5.6 * s, s * 2); g.fill(); g.fillStyle = 'rgba(92,242,176,.35)'; for (let t = 0; t < 3; t++) { g.beginPath(); g.arc(p.x + (1.4 + rnd() * 2.8) * s, p.y + (1.4 + rnd() * 2.8) * s, s * 0.9, 0, 7); g.fill(); } continue; }
          const tall = roll > 0.8, bw = tall ? 3.6 : 4.2 + rnd() * 1.6, bh = tall ? 5.8 : 3.8 + rnd() * 1.8, p = P(bx + (5.8 - bw) / 2, by + (5.8 - bh) / 2);
          const bgc = g.createLinearGradient(p.x, p.y, p.x + bw * s, p.y + bh * s); bgc.addColorStop(0, tall ? 'rgba(84,52,140,.95)' : 'rgba(62,38,104,.95)'); bgc.addColorStop(1, 'rgba(22,12,44,.95)');
          g.fillStyle = 'rgba(0,0,0,.35)'; roundRect(g, p.x + s * 0.5, p.y + s * 0.6, bw * s, bh * s, s * 0.7); g.fill();
          g.fillStyle = bgc; roundRect(g, p.x, p.y, bw * s, bh * s, s * 0.7); g.fill();
          g.strokeStyle = hexA(col, tall ? .45 : .2); g.lineWidth = 1; g.stroke();
          g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(p.x + s * 0.4, p.y + s * 0.4, bw * s - s * 0.8, s * 0.5);
          const lit = rnd();
          if (lit < 0.55) { g.fillStyle = lit < 0.3 ? 'rgba(255,207,100,.7)' : hexA(col, .65); const n = 1 + Math.floor(rnd() * 3); for (let q = 0; q < n; q++) g.fillRect(p.x + (0.8 + rnd() * (bw - 2)) * s, p.y + (1.4 + rnd() * (bh - 2.4)) * s, s * 0.55, s * 0.55); }
          if (tall && rnd() < 0.6) { g.fillStyle = hexA(col, .9); g.shadowColor = col; g.shadowBlur = 6; g.fillRect(p.x + s * 0.6, p.y + s * 1.2, bw * s - s * 1.2, s * 0.35); g.shadowBlur = 0; }
        }
        g.restore();
        // neon edge
        path(); g.lineWidth = Math.max(1.5, s * 0.45); g.strokeStyle = hexA(col, .9); g.shadowColor = col; g.shadowBlur = 12; g.stroke(); g.shadowBlur = 0;
        // label
        const lp = P((d.poly[0][0] + d.poly[1][0]) / 2, Math.min(d.poly[0][1], d.poly[1][1]) - (d.poly[0][1] > 30 ? 3.6 : 1.6));
        g.font = `800 ${Math.max(9, Math.min(13, s * 2.6))}px Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        const txt = d.name.toUpperCase(); const tw = g.measureText(txt).width + 14;
        g.fillStyle = 'rgba(14,8,30,.72)'; roundRect(g, lp.x - tw / 2, lp.y - 9, tw, 18, 9); g.fill();
        g.fillStyle = hexA(col, 1); g.fillText(txt, lp.x, lp.y + 0.5);
      }
      this.cache = cv;
    }
    frame(t) {
      const g = this.ctx;
      if (!this.cache) this.build();
      g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.cache, 0, 0);
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (this.sel) { // selected district glow
        const d = this.G.district(this.sel); if (d) { const pts = d.poly.map(([x, y]) => this.toPx(x, y)); g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.globalAlpha = 0.55 + 0.35 * Math.sin(t / 300); g.stroke(); g.globalAlpha = 1; }
      }
      if (!this.reduced) {
        // river shimmer
        const y = this.toPx(0, 50).y; g.strokeStyle = 'rgba(201,243,255,.35)'; g.lineWidth = 1.2; g.beginPath();
        for (let i = 0; i < 8; i++) { const x = this.ox + ((i * 13 + t / 60) % 100) * this.s; g.moveTo(x, y + Math.sin(i) * 2); g.lineTo(x + this.s * 3, y + Math.sin(i) * 2); } g.stroke();
        // rain
        g.strokeStyle = 'rgba(201,225,255,.16)'; g.lineWidth = 1; g.beginPath();
        for (const d of this.rain) { d.y += d.v; d.x -= d.v * 0.18; if (d.y > this.h) { d.y = -d.l; d.x = Math.random() * (this.w + 40); } g.moveTo(d.x, d.y); g.lineTo(d.x - d.l * 0.18, d.y + d.l); }
        g.stroke();
      }
      // pulses
      this.pulses = this.pulses.filter((p) => t - p.t < 1400);
      for (const p of this.pulses) { const k = (t - p.t) / 1400, q = this.toPx(p.x, p.y); g.beginPath(); g.arc(q.x, q.y, 6 + k * 40, 0, Math.PI * 2); g.strokeStyle = hexA(p.col, 1 - k); g.lineWidth = 2; g.stroke(); }
    }
  }
  function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
  function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  window.LedgerArt = { icon, portrait, scene, CityMap, hexA };
})();
