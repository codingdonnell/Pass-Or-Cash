// Pass or Cash Pets: vector art. Every creature is drawn from parts (ears, tails, wings, horns, gills, shells...) as an
// inline SVG, so there are no image files and no licensed assets. Stage (baby/teen/adult) changes proportions and parts
// (kitsune tails 1→3→9, dragon wings and horns grow, unicorn mane, phoenix crest, robot antennas...). Mood changes the face.
// CSS in pets.css animates the classed groups (breathing, blinking, tail wag, wing flap, ear twitch).
(function (root) {
  'use strict';
  const Sim = root.PetSim;
  let uid = 0;
  const f = (n) => Math.round(n * 10) / 10;

  // Wardrobe: slot, price (in-game coins), and how to draw it on a head at (x, y) with radius R.
  const WARDROBE = [
    { id: 'partyhat', name: 'Party hat', emoji: '🥳', slot: 'head', price: 40 },
    { id: 'beanie', name: 'Cozy beanie', emoji: '🧶', slot: 'head', price: 60 },
    { id: 'bow', name: 'Big bow', emoji: '🎀', slot: 'head', price: 45 },
    { id: 'flowers', name: 'Flower crown', emoji: '🌸', slot: 'head', price: 80 },
    { id: 'tophat', name: 'Tiny top hat', emoji: '🎩', slot: 'head', price: 120 },
    { id: 'wizard', name: 'Wizard hat', emoji: '🧙', slot: 'head', price: 150 },
    { id: 'headphones', name: 'Neon headphones', emoji: '🎧', slot: 'head', price: 140 },
    { id: 'crown', name: 'Royal crown', emoji: '👑', slot: 'head', price: 300 },
    { id: 'halo', name: 'Halo', emoji: '😇', slot: 'head', price: 220 },
    { id: 'shades', name: 'Cool shades', emoji: '😎', slot: 'face', price: 70 },
    { id: 'hearts', name: 'Heart glasses', emoji: '😍', slot: 'face', price: 90 },
    { id: 'specs', name: 'Round specs', emoji: '🤓', slot: 'face', price: 60 },
    { id: 'scarf', name: 'Red scarf', emoji: '🧣', slot: 'neck', price: 55 },
    { id: 'bowtie', name: 'Bow tie', emoji: '🎀', slot: 'neck', price: 50 },
    { id: 'bell', name: 'Bell collar', emoji: '🔔', slot: 'neck', price: 65 },
    { id: 'pearls', name: 'Pearl necklace', emoji: '📿', slot: 'neck', price: 160 },
    { id: 'bandana', name: 'Neon bandana', emoji: '🩵', slot: 'neck', price: 75 },
  ];
  const WARDROBE_BY_ID = Object.fromEntries(WARDROBE.map((w) => [w.id, w]));

  function wear(id, x, y, R, neckY, c) {
    switch (id) {
      case 'partyhat': return `<g class="pa-acc"><path d="M${f(x - R * .32)} ${f(y - R * .78)} L${f(x + R * .05)} ${f(y - R * 1.6)} L${f(x + R * .38)} ${f(y - R * .72)} Z" fill="#ff6fb5"/><path d="M${f(x - R * .2)} ${f(y - R * .98)} L${f(x + R * .28)} ${f(y - R * .92)} M${f(x - R * .08)} ${f(y - R * 1.2)} L${f(x + R * .18)} ${f(y - R * 1.16)}" stroke="#ffcf64" stroke-width="${f(R * .08)}" stroke-linecap="round"/><circle cx="${f(x + R * .05)}" cy="${f(y - R * 1.62)}" r="${f(R * .12)}" fill="#57d8ff"/></g>`;
      case 'beanie': return `<g class="pa-acc"><path d="M${f(x - R * .86)} ${f(y - R * .45)} Q${f(x)} ${f(y - R * 1.55)} ${f(x + R * .86)} ${f(y - R * .45)} Z" fill="#a78bfa"/><rect x="${f(x - R * .92)}" y="${f(y - R * .58)}" width="${f(R * 1.84)}" height="${f(R * .26)}" rx="${f(R * .12)}" fill="#7c5cf0"/><circle cx="${f(x)}" cy="${f(y - R * 1.08)}" r="${f(R * .17)}" fill="#fff4fb"/></g>`;
      case 'bow': return `<g class="pa-acc" transform="translate(${f(x + R * .45)} ${f(y - R * .82)}) rotate(18)"><path d="M0 0 L${f(-R * .42)} ${f(-R * .26)} L${f(-R * .42)} ${f(R * .26)} Z M0 0 L${f(R * .42)} ${f(-R * .26)} L${f(R * .42)} ${f(R * .26)} Z" fill="#ff4d8d" stroke="#ff8fbd" stroke-width="2" stroke-linejoin="round"/><circle r="${f(R * .1)}" fill="#ffcf64"/></g>`;
      case 'flowers': return `<g class="pa-acc">${[-.7, -.35, 0, .35, .7].map((k, i) => { const px = x + R * k, py = y - R * (.86 - Math.abs(k) * .28); const col = ['#ff6fb5', '#ffcf64', '#57d8ff', '#ffcf64', '#ff6fb5'][i]; return `<g transform="translate(${f(px)} ${f(py)})">${[0, 72, 144, 216, 288].map((a) => `<ellipse rx="${f(R * .07)}" ry="${f(R * .12)}" transform="rotate(${a}) translate(0 ${f(-R * .09)})" fill="${col}"/>`).join('')}<circle r="${f(R * .06)}" fill="#fff"/></g>`; }).join('')}</g>`;
      case 'tophat': return `<g class="pa-acc"><ellipse cx="${f(x + R * .1)}" cy="${f(y - R * .86)}" rx="${f(R * .6)}" ry="${f(R * .13)}" fill="#1c1430"/><rect x="${f(x - R * .28)}" y="${f(y - R * 1.5)}" width="${f(R * .76)}" height="${f(R * .66)}" rx="${f(R * .08)}" fill="#1c1430"/><rect x="${f(x - R * .28)}" y="${f(y - R * 1.02)}" width="${f(R * .76)}" height="${f(R * .14)}" fill="#ff6fb5"/></g>`;
      case 'wizard': return `<g class="pa-acc"><path d="M${f(x - R * .8)} ${f(y - R * .7)} Q${f(x)} ${f(y - R * .5)} ${f(x + R * .8)} ${f(y - R * .7)} L${f(x + R * .2)} ${f(y - R * 1.9)} Q${f(x + R * .5)} ${f(y - R * 2.05)} ${f(x + R * .62)} ${f(y - R * 1.78)} L${f(x + R * .02)} ${f(y - R * 1.86)} Z" fill="#4b3bb5"/><text x="${f(x - R * .12)}" y="${f(y - R * 1.02)}" font-size="${f(R * .34)}" fill="#ffcf64">★</text><text x="${f(x + R * .2)}" y="${f(y - R * 1.36)}" font-size="${f(R * .22)}" fill="#57d8ff">✦</text></g>`;
      case 'headphones': return `<g class="pa-acc"><path d="M${f(x - R * .96)} ${f(y - R * .05)} Q${f(x - R * .9)} ${f(y - R * 1.2)} ${f(x)} ${f(y - R * 1.14)} Q${f(x + R * .9)} ${f(y - R * 1.2)} ${f(x + R * .96)} ${f(y - R * .05)}" fill="none" stroke="#2a1e44" stroke-width="${f(R * .13)}" stroke-linecap="round"/><rect x="${f(x - R * 1.1)}" y="${f(y - R * .3)}" width="${f(R * .3)}" height="${f(R * .5)}" rx="${f(R * .12)}" fill="#57d8ff"/><rect x="${f(x + R * .8)}" y="${f(y - R * .3)}" width="${f(R * .3)}" height="${f(R * .5)}" rx="${f(R * .12)}" fill="#ff6fb5"/></g>`;
      case 'crown': return `<g class="pa-acc"><path d="M${f(x - R * .5)} ${f(y - R * .78)} L${f(x - R * .56)} ${f(y - R * 1.28)} L${f(x - R * .26)} ${f(y - R * 1.02)} L${f(x)} ${f(y - R * 1.42)} L${f(x + R * .26)} ${f(y - R * 1.02)} L${f(x + R * .56)} ${f(y - R * 1.28)} L${f(x + R * .5)} ${f(y - R * .78)} Z" fill="#ffcf64" stroke="#ffb02e" stroke-width="2" stroke-linejoin="round"/><circle cx="${f(x)}" cy="${f(y - R * .94)}" r="${f(R * .08)}" fill="#ff4d8d"/><circle cx="${f(x - R * .3)}" cy="${f(y - R * .9)}" r="${f(R * .06)}" fill="#57d8ff"/><circle cx="${f(x + R * .3)}" cy="${f(y - R * .9)}" r="${f(R * .06)}" fill="#5cf2b0"/></g>`;
      case 'halo': return `<g class="pa-acc pa-halo"><ellipse cx="${f(x)}" cy="${f(y - R * 1.3)}" rx="${f(R * .55)}" ry="${f(R * .14)}" fill="none" stroke="#ffe48a" stroke-width="${f(R * .1)}"/></g>`;
      case 'shades': return `<g class="pa-acc"><rect x="${f(x - R * .72)}" y="${f(y - R * .12)}" width="${f(R * .6)}" height="${f(R * .34)}" rx="${f(R * .12)}" fill="#120c22"/><rect x="${f(x + R * .12)}" y="${f(y - R * .12)}" width="${f(R * .6)}" height="${f(R * .34)}" rx="${f(R * .12)}" fill="#120c22"/><path d="M${f(x - R * .12)} ${f(y - R * .02)} H${f(x + R * .12)}" stroke="#120c22" stroke-width="3"/><path d="M${f(x - R * .6)} ${f(y - R * .04)} l${f(R * .16)} 0" stroke="#57d8ff" stroke-width="2.5" stroke-linecap="round"/></g>`;
      case 'hearts': return `<g class="pa-acc">${[-.42, .42].map((k) => `<path transform="translate(${f(x + R * k)} ${f(y + R * .02)}) scale(${f(R / 40)})" d="M0 9 C-14 -2 -10 -13 0 -6 C10 -13 14 -2 0 9 Z" fill="#ff4d8d" stroke="#ff9cc4" stroke-width="2"/>`).join('')}<path d="M${f(x - R * .16)} ${f(y - R * .04)} H${f(x + R * .16)}" stroke="#ff4d8d" stroke-width="3"/></g>`;
      case 'specs': return `<g class="pa-acc" fill="none" stroke="#2a1e44" stroke-width="${f(R * .06)}"><circle cx="${f(x - R * .4)}" cy="${f(y + R * .04)}" r="${f(R * .24)}"/><circle cx="${f(x + R * .4)}" cy="${f(y + R * .04)}" r="${f(R * .24)}"/><path d="M${f(x - R * .16)} ${f(y)} H${f(x + R * .16)}"/></g>`;
      case 'scarf': return `<g class="pa-acc"><rect x="${f(x - R * .78)}" y="${f(neckY - R * .14)}" width="${f(R * 1.56)}" height="${f(R * .3)}" rx="${f(R * .15)}" fill="#ff4d6d"/><rect x="${f(x + R * .25)}" y="${f(neckY)}" width="${f(R * .26)}" height="${f(R * .6)}" rx="${f(R * .1)}" fill="#e63a5a" transform="rotate(-12 ${f(x + R * .3)} ${f(neckY)})"/></g>`;
      case 'bowtie': return `<g class="pa-acc" transform="translate(${f(x)} ${f(neckY + R * .04)})"><path d="M0 0 L${f(-R * .34)} ${f(-R * .2)} L${f(-R * .34)} ${f(R * .2)} Z M0 0 L${f(R * .34)} ${f(-R * .2)} L${f(R * .34)} ${f(R * .2)} Z" fill="#57d8ff"/><circle r="${f(R * .08)}" fill="#2a9fcf"/></g>`;
      case 'bell': return `<g class="pa-acc"><rect x="${f(x - R * .7)}" y="${f(neckY - R * .08)}" width="${f(R * 1.4)}" height="${f(R * .16)}" rx="${f(R * .08)}" fill="#ff4d6d"/><circle cx="${f(x)}" cy="${f(neckY + R * .16)}" r="${f(R * .14)}" fill="#ffcf64" stroke="#e0a43a" stroke-width="1.5"/></g>`;
      case 'pearls': return `<g class="pa-acc">${[-.6, -.4, -.2, 0, .2, .4, .6].map((k) => `<circle cx="${f(x + R * k)}" cy="${f(neckY + Math.abs(k) * -R * .12 + R * .06)}" r="${f(R * .085)}" fill="#fff8ff" stroke="#e5d6f5" stroke-width="1"/>`).join('')}</g>`;
      case 'bandana': return `<g class="pa-acc"><path d="M${f(x - R * .72)} ${f(neckY - R * .1)} H${f(x + R * .72)} L${f(x)} ${f(neckY + R * .52)} Z" fill="#57d8ff"/><circle cx="${f(x - R * .18)}" cy="${f(neckY + R * .08)}" r="${f(R * .05)}" fill="#fff"/><circle cx="${f(x + R * .16)}" cy="${f(neckY + R * .14)}" r="${f(R * .05)}" fill="#fff"/></g>`;
    }
    return '';
  }

  const GEOM = {
    baby: { s: .84, R: 48, hy: 92, brx: 36, bry: 30, by: 148, eye: .2 },
    teen: { s: .93, R: 45, hy: 84, brx: 42, bry: 37, by: 144, eye: .18 },
    adult: { s: 1, R: 44, hy: 76, brx: 48, bry: 44, by: 140, eye: .16 },
  };

  // Face: eyes + mouth for a mood. (x, y) = head center, R = head radius.
  function face(x, y, R, mood, c, a, er) {
    const ex = R * .4, ey = y + R * .06, eyeCol = a.shape === 'robot' ? c[2] : c[3];
    const glow = a.shape === 'robot' ? ` filter="url(#glow${uid})"` : '';
    let eyes = '', mouth = '', extra = '';
    const beak = a.beak;
    const open = (k) => `<g class="pa-eye"><ellipse cx="${f(x + k)}" cy="${f(ey)}" rx="${f(er * .92)}" ry="${f(er * 1.08)}" fill="${eyeCol}"${glow}/><circle cx="${f(x + k + er * .32)}" cy="${f(ey - er * .4)}" r="${f(er * .36)}" fill="#fff"/><circle cx="${f(x + k - er * .3)}" cy="${f(ey + er * .35)}" r="${f(er * .16)}" fill="#fff" opacity=".8"/></g>`;
    const arc = (k, up) => `<path d="M${f(x + k - er)} ${f(ey + (up ? er * .3 : -er * .1))} Q${f(x + k)} ${f(ey + (up ? -er * 1.1 : er * 1))} ${f(x + k + er)} ${f(ey + (up ? er * .3 : -er * .1))}" fill="none" stroke="${eyeCol}" stroke-width="${f(er * .5)}" stroke-linecap="round"${glow}/>`;
    const heart = (k) => `<path transform="translate(${f(x + k)} ${f(ey)}) scale(${f(er / 8)})" d="M0 7 C-11 -1 -8 -10 0 -5 C8 -10 11 -1 0 7 Z" fill="#ff4d8d"/>`;
    const smile = (w, d) => `<path d="M${f(x - w)} ${f(y + R * .42)} Q${f(x)} ${f(y + R * .42 + d)} ${f(x + w)} ${f(y + R * .42)}" fill="none" stroke="${c[3]}" stroke-width="${f(R * .06)}" stroke-linecap="round"/>`;
    switch (mood) {
      case 'ecstatic': eyes = arc(-ex, true) + arc(ex, true); mouth = `<path d="M${f(x - R * .2)} ${f(y + R * .38)} Q${f(x)} ${f(y + R * .72)} ${f(x + R * .2)} ${f(y + R * .38)} Z" fill="#ff6f91" stroke="${c[3]}" stroke-width="${f(R * .05)}" stroke-linejoin="round"/>`; break;
      case 'love': eyes = heart(-ex) + heart(ex); mouth = smile(R * .16, R * .14); break;
      case 'sleeping': eyes = arc(-ex, false) + arc(ex, false); mouth = `<ellipse cx="${f(x)}" cy="${f(y + R * .46)}" rx="${f(R * .06)}" ry="${f(R * .05)}" fill="${c[3]}" opacity=".7"/>`; break;
      case 'sad': eyes = open(-ex) + open(ex) + `<path d="M${f(x - ex - er)} ${f(ey - er * 1.7)} L${f(x - ex + er)} ${f(ey - er * 2.2)} M${f(x + ex + er)} ${f(ey - er * 1.7)} L${f(x + ex - er)} ${f(ey - er * 2.2)}" stroke="${c[3]}" stroke-width="${f(R * .05)}" stroke-linecap="round"/>`;
        mouth = smile(R * .14, -R * .12); extra = `<path class="pa-tear" d="M${f(x - ex + er * .2)} ${f(ey + er * 1.2)} q${f(-er * .5)} ${f(er * .9)} 0 ${f(er * 1.2)} q${f(er * .5)} ${f(-er * .3)} 0 ${f(-er * 1.2)} Z" fill="#8fd8ff"/>`; break;
      case 'tired': case 'sick': {
        const lid = (k) => `<path d="M${f(x + k - er * 1.1)} ${f(ey)} A${f(er * 1.1)} ${f(er * 1.1)} 0 0 1 ${f(x + k + er * 1.1)} ${f(ey)} Z" fill="${a.shape === 'robot' ? '#1b2238' : c[0]}"/>`;
        eyes = open(-ex) + open(ex) + lid(-ex) + lid(ex);
        mouth = mood === 'sick' ? `<path d="M${f(x - R * .14)} ${f(y + R * .46)} q${f(R * .07)} ${f(-R * .06)} ${f(R * .14)} 0 t${f(R * .14)} 0" fill="none" stroke="${c[3]}" stroke-width="${f(R * .05)}" stroke-linecap="round"/><g transform="translate(${f(x + R * .12)} ${f(y + R * .46)}) rotate(-28)"><rect width="${f(R * .46)}" height="${f(R * .08)}" rx="${f(R * .04)}" fill="#fff"/><circle cx="${f(R * .46)}" cy="${f(R * .04)}" r="${f(R * .06)}" fill="#ff5a7a"/></g>` : `<path d="M${f(x - R * .1)} ${f(y + R * .46)} H${f(x + R * .1)}" stroke="${c[3]}" stroke-width="${f(R * .05)}" stroke-linecap="round"/>`; break;
      }
      case 'hungry': eyes = open(-ex) + open(ex); mouth = `<ellipse cx="${f(x)}" cy="${f(y + R * .48)}" rx="${f(R * .1)}" ry="${f(R * .12)}" fill="#ff6f91" stroke="${c[3]}" stroke-width="${f(R * .04)}"/><path class="pa-drool" d="M${f(x + R * .08)} ${f(y + R * .58)} q${f(-R * .04)} ${f(R * .1)} 0 ${f(R * .14)} q${f(R * .04)} ${f(-R * .04)} 0 ${f(-R * .14)}" fill="#bfeaff"/>`; break;
      case 'dirty': eyes = open(-ex) + open(ex); mouth = `<path d="M${f(x - R * .16)} ${f(y + R * .46)} q${f(R * .08)} ${f(-R * .08)} ${f(R * .16)} 0 t${f(R * .16)} 0" fill="none" stroke="${c[3]}" stroke-width="${f(R * .05)}" stroke-linecap="round"/>`; break;
      case 'eating': eyes = arc(-ex, true) + arc(ex, true); mouth = `<ellipse class="pa-chomp" cx="${f(x)}" cy="${f(y + R * .48)}" rx="${f(R * .14)}" ry="${f(R * .12)}" fill="#7a2446"/>`; break;
      case 'meh': eyes = open(-ex) + open(ex); mouth = smile(R * .1, R * .03); break;
      default: eyes = open(-ex) + open(ex); mouth = smile(R * .15, R * .13);
    }
    if (beak) mouth = `<path d="M${f(x - R * .16)} ${f(y + R * .28)} Q${f(x)} ${f(y + R * .18)} ${f(x + R * .16)} ${f(y + R * .28)} L${f(x)} ${f(y + R * (mood === 'eating' || mood === 'ecstatic' || mood === 'hungry' ? .62 : .52))} Z" fill="${c[2] === '#ffcf64' || a.tux ? '#ffb02e' : '#ffb02e'}" stroke="#d98a1c" stroke-width="1.5" stroke-linejoin="round"/>`;
    if (a.shape === 'robot') mouth = mood === 'sad' ? `<path d="M${f(x - R * .14)} ${f(y + R * .5)} Q${f(x)} ${f(y + R * .38)} ${f(x + R * .14)} ${f(y + R * .5)}" fill="none" stroke="${c[2]}" stroke-width="3" stroke-linecap="round"${glow}/>` : mood === 'sleeping' ? '' : `<path d="M${f(x - R * .16)} ${f(y + R * .4)} Q${f(x)} ${f(y + R * .56)} ${f(x + R * .16)} ${f(y + R * .4)}" fill="none" stroke="${c[2]}" stroke-width="3" stroke-linecap="round"${glow}/>`;
    const blush = mood === 'sick' ? '#9be37a' : '#ff8fb8';
    const cheeks = a.cheeks === 'big'
      ? `<ellipse cx="${f(x - R * .66)}" cy="${f(y + R * .4)}" rx="${f(R * .3)}" ry="${f(R * .24)}" fill="${c[1]}"/><ellipse cx="${f(x + R * .66)}" cy="${f(y + R * .4)}" rx="${f(R * .3)}" ry="${f(R * .24)}" fill="${c[1]}"/>` : '';
    const blushes = `<ellipse cx="${f(x - R * .62)}" cy="${f(y + R * .36)}" rx="${f(R * .14)}" ry="${f(R * .08)}" fill="${blush}" opacity="${mood === 'love' || mood === 'ecstatic' ? .85 : .5}"/><ellipse cx="${f(x + R * .62)}" cy="${f(y + R * .36)}" rx="${f(R * .14)}" ry="${f(R * .08)}" fill="${blush}" opacity="${mood === 'love' || mood === 'ecstatic' ? .85 : .5}"/>`;
    let nose = '';
    if (a.nose) nose = `<ellipse cx="${f(x)}" cy="${f(y + R * .3)}" rx="${f(R * .1)}" ry="${f(R * .07)}" fill="${c[3]}"/>`;
    else if (!beak && a.shape !== 'robot' && a.shape !== 'blob' && a.shape !== 'ghost') nose = `<path d="M${f(x - R * .06)} ${f(y + R * .28)} L${f(x + R * .06)} ${f(y + R * .28)} L${f(x)} ${f(y + R * .34)} Z" fill="${a.ears === 'bunny' || a.ears === 'cat' ? '#ff8fb8' : c[3]}"/>`;
    const teeth = a.teeth && !['sleeping', 'sad'].includes(mood) ? `<rect x="${f(x - R * .07)}" y="${f(y + R * .44)}" width="${f(R * .14)}" height="${f(R * .12)}" rx="2" fill="#fff" stroke="${c[3]}" stroke-width="1"/>` : '';
    const whisk = a.whiskers ? `<g stroke="${c[3]}" stroke-width="1.6" stroke-linecap="round" opacity=".55"><path d="M${f(x - R * .34)} ${f(y + R * .34)} l${f(-R * .46)} ${f(-R * .08)} M${f(x - R * .34)} ${f(y + R * .42)} l${f(-R * .46)} ${f(R * .06)} M${f(x + R * .34)} ${f(y + R * .34)} l${f(R * .46)} ${f(-R * .08)} M${f(x + R * .34)} ${f(y + R * .42)} l${f(R * .46)} ${f(R * .06)}"/></g>` : '';
    return `<g class="pa-face">${cheeks}${blushes}<g class="pa-eyes">${eyes}</g>${nose}${mouth}${teeth}${whisk}${extra}</g>`;
  }

  function ears(a, x, y, R, c, st) {
    const L = (k) => x - R * k, Rr = (k) => x + R * k;
    switch (a.ears) {
      case 'floppy': return `<g class="pa-ear pa-ear-l"><ellipse cx="${f(L(.86))}" cy="${f(y - R * .05)}" rx="${f(R * .26)}" ry="${f(R * .56)}" fill="${c[2]}" transform="rotate(18 ${f(L(.86))} ${f(y - R * .5)})"/></g><g class="pa-ear pa-ear-r"><ellipse cx="${f(Rr(.86))}" cy="${f(y - R * .05)}" rx="${f(R * .26)}" ry="${f(R * .56)}" fill="${c[2]}" transform="rotate(-18 ${f(Rr(.86))} ${f(y - R * .5)})"/></g>`;
      case 'cat': case 'pointy': case 'small': {
        const h = a.ears === 'pointy' ? 1.02 : a.ears === 'small' ? .62 : .8, w = a.ears === 'small' ? .24 : .34;
        const one = (s, cls) => { const bx = x + s * R * .58; return `<g class="pa-ear ${cls}"><path d="M${f(bx - R * w)} ${f(y - R * .56)} L${f(bx + s * R * .06)} ${f(y - R * (.56 + h))} L${f(bx + R * w)} ${f(y - R * .5)} Z" fill="${c[0]}" stroke="${c[0]}" stroke-width="3" stroke-linejoin="round"/><path d="M${f(bx - R * w * .5)} ${f(y - R * .62)} L${f(bx + s * R * .05)} ${f(y - R * (.56 + h * .72))} L${f(bx + R * w * .5)} ${f(y - R * .58)} Z" fill="${a.tip ? c[2] : '#ff9cc4'}" opacity=".9"/></g>`; };
        return one(-1, 'pa-ear-l') + one(1, 'pa-ear-r');
      }
      case 'bunny': { const h = st === 'baby' ? 1.05 : 1.35; const one = (s, cls, rot) => `<g class="pa-ear ${cls}"><ellipse cx="${f(x + s * R * .36)}" cy="${f(y - R * (.5 + h / 2))}" rx="${f(R * .2)}" ry="${f(R * h / 2)}" fill="${c[0]}" transform="rotate(${rot} ${f(x + s * R * .36)} ${f(y - R * .6)})"/><ellipse cx="${f(x + s * R * .36)}" cy="${f(y - R * (.5 + h / 2))}" rx="${f(R * .1)}" ry="${f(R * h / 2.6)}" fill="${c[2]}" transform="rotate(${rot} ${f(x + s * R * .36)} ${f(y - R * .6)})"/></g>`; return one(-1, 'pa-ear-l', -10) + one(1, 'pa-ear-r', st === 'adult' ? 38 : 10); }
      case 'round': case 'panda': { const col = a.ears === 'panda' ? c[2] : c[0]; const one = (s, cls) => `<g class="pa-ear ${cls}"><circle cx="${f(x + s * R * .66)}" cy="${f(y - R * .7)}" r="${f(R * .28)}" fill="${col}"/>${a.ears === 'round' ? `<circle cx="${f(x + s * R * .66)}" cy="${f(y - R * .7)}" r="${f(R * .15)}" fill="#ff9cc4"/>` : ''}</g>`; return one(-1, 'pa-ear-l') + one(1, 'pa-ear-r'); }
      case 'tufts': { const one = (s, cls) => `<g class="pa-ear ${cls}"><path d="M${f(x + s * R * .3)} ${f(y - R * .8)} Q${f(x + s * R * .7)} ${f(y - R * 1.5)} ${f(x + s * R * .9)} ${f(y - R * 1.2)} Q${f(x + s * R * .8)} ${f(y - R * .9)} ${f(x + s * R * .62)} ${f(y - R * .58)} Z" fill="${c[2]}"/></g>`; return one(-1, 'pa-ear-l') + one(1, 'pa-ear-r'); }
      case 'antenna': { const one = (dx, h) => `<g class="pa-ear pa-antenna"><path d="M${f(x + dx)} ${f(y - R * .78)} L${f(x + dx * 1.3)} ${f(y - R * h)}" stroke="${c[3]}" stroke-width="3" stroke-linecap="round"/><circle cx="${f(x + dx * 1.3)}" cy="${f(y - R * h)}" r="${f(R * .12)}" fill="${c[2]}" filter="url(#glow${uid})"/></g>`; return st === 'adult' ? one(-R * .34, 1.32) + one(R * .34, 1.32) : one(0, st === 'teen' ? 1.34 : 1.2); }
    }
    return '';
  }

  function tail(a, g, c, st) {
    const tx = 100 + g.brx * .82, ty = g.by + g.bry * .2;
    switch (a.tail) {
      case 'wag': return `<g class="pa-tail"><path d="M${f(tx - 6)} ${f(ty)} Q${f(tx + 26)} ${f(ty - 8)} ${f(tx + 22)} ${f(ty - 34)}" fill="none" stroke="${c[0]}" stroke-width="12" stroke-linecap="round"/></g>`;
      case 'cat': return `<g class="pa-tail"><path d="M${f(tx - 6)} ${f(ty + 6)} Q${f(tx + 40)} ${f(ty)} ${f(tx + 26)} ${f(ty - 46)} Q${f(tx + 20)} ${f(ty - 60)} ${f(tx + 32)} ${f(ty - 62)}" fill="none" stroke="${c[0]}" stroke-width="10" stroke-linecap="round"/></g>`;
      case 'puff': return `<g class="pa-tail"><circle cx="${f(tx + 6)}" cy="${f(ty + 4)}" r="13" fill="#fff"/><circle cx="${f(tx + 2)}" cy="${f(ty)}" r="8" fill="#fff"/></g>`;
      case 'nub': return `<g class="pa-tail"><ellipse cx="${f(tx + 4)}" cy="${f(ty + 6)}" rx="10" ry="7" fill="${c[0]}"/></g>`;
      case 'feather': return `<g class="pa-tail">${[-22, 0, 22].map((r, i) => `<ellipse cx="${f(tx + 8)}" cy="${f(ty + 14)}" rx="8" ry="${st === 'baby' ? 18 : 26}" fill="${i === 1 ? c[2] : c[0]}" transform="rotate(${r + 60} ${f(tx)} ${f(ty + 4)})"/>`).join('')}</g>`;
      case 'fluffy': return `<g class="pa-tail"><path d="M${f(tx - 8)} ${f(ty + 8)} Q${f(tx + 46)} ${f(ty + 10)} ${f(tx + 40)} ${f(ty - 40)} Q${f(tx + 18)} ${f(ty - 22)} ${f(tx - 8)} ${f(ty + 8)} Z" fill="${c[0]}"/>${a.tip ? `<path d="M${f(tx + 42)} ${f(ty - 40)} Q${f(tx + 44)} ${f(ty - 20)} ${f(tx + 32)} ${f(ty - 14)} Q${f(tx + 30)} ${f(ty - 30)} ${f(tx + 42)} ${f(ty - 40)} Z" fill="#fff"/>` : ''}</g>`;
      case 'dragon': { const L = st === 'adult' ? 52 : st === 'teen' ? 44 : 34; return `<g class="pa-tail"><path d="M${f(tx - 10)} ${f(ty - 4)} Q${f(tx + L)} ${f(ty + 18)} ${f(tx + L * .9)} ${f(ty - L * .6)}" fill="none" stroke="${c[0]}" stroke-width="12" stroke-linecap="round"/><path d="M${f(tx + L * .9)} ${f(ty - L * .6 - 14)} l10 14 l-10 8 l-10 -8 Z" fill="${c[2]}"/></g>`; }
      case 'rainbow': return `<g class="pa-tail">${['#ff6fb5', '#ffcf64', '#5cf2b0', '#57d8ff', '#a78bfa'].map((col, i) => `<path d="M${f(tx - 6)} ${f(ty - 6 + i * 3)} Q${f(tx + 34)} ${f(ty - 4 + i * 5)} ${f(tx + 28 + i * 2)} ${f(ty + 30 + i * 4)}" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round"/>`).join('')}</g>`;
      case 'flame': return `<g class="pa-tail"><path d="M${f(tx - 8)} ${f(ty + 4)} Q${f(tx + 30)} ${f(ty + 30)} ${f(tx + 50)} ${f(ty + 6)} Q${f(tx + 34)} ${f(ty + 10)} ${f(tx + 40)} ${f(ty - 20)} Q${f(tx + 20)} ${f(ty - 2)} ${f(tx - 8)} ${f(ty + 4)} Z" fill="url(#flame${uid})"/></g>`;
      case 'kitsune': { const n = st === 'adult' ? 9 : st === 'teen' ? 3 : 1; const spread = n === 1 ? [0] : Array.from({ length: n }, (_, i) => -50 + (100 / (n - 1)) * i);
        return `<g class="pa-tail">${spread.map((r) => `<g transform="rotate(${r} 100 ${f(ty)})"><path d="M100 ${f(ty)} Q${f(100 + 20)} ${f(ty - 40)} 100 ${f(ty - 86)} Q${f(100 - 20)} ${f(ty - 40)} 100 ${f(ty)} Z" fill="${c[0]}" stroke="${c[1]}" stroke-width="1.5"/><path d="M100 ${f(ty - 86)} Q${f(110)} ${f(ty - 70)} 100 ${f(ty - 60)} Q${f(90)} ${f(ty - 70)} 100 ${f(ty - 86)} Z" fill="${c[2]}"/></g>`).join('')}</g>`; }
      case 'fin': return `<g class="pa-tail"><path d="M${f(tx - 10)} ${f(ty)} Q${f(tx + 40)} ${f(ty - 20)} ${f(tx + 44)} ${f(ty + 12)} Q${f(tx + 20)} ${f(ty + 20)} ${f(tx - 10)} ${f(ty + 12)} Z" fill="${c[2]}" opacity=".75"/><path d="M${f(tx - 10)} ${f(ty + 6)} Q${f(tx + 20)} ${f(ty)} ${f(tx + 40)} ${f(ty + 4)}" stroke="${c[0]}" stroke-width="8" stroke-linecap="round" fill="none"/></g>`;
    }
    return '';
  }

  function wings(a, g, c, st) {
    if (!a.wings) return '';
    const k = st === 'adult' ? 1.25 : st === 'teen' ? 1 : .72;
    const y = g.by - g.bry * .5;
    const one = (s) => {
      const x = 100 + s * g.brx * .7;
      if (a.wings === 'bat') return `<g class="pa-wing pa-wing-${s < 0 ? 'l' : 'r'}"><path d="M${f(x)} ${f(y)} L${f(x + s * 52 * k)} ${f(y - 40 * k)} Q${f(x + s * 46 * k)} ${f(y - 10 * k)} ${f(x + s * 56 * k)} ${f(y + 6 * k)} Q${f(x + s * 36 * k)} ${f(y - 2 * k)} ${f(x + s * 34 * k)} ${f(y + 18 * k)} Q${f(x + s * 20 * k)} ${f(y + 4 * k)} ${f(x)} ${f(y + 18)} Z" fill="${c[2]}" stroke="${c[3]}" stroke-width="2" stroke-linejoin="round" opacity=".95"/></g>`;
      if (a.wings === 'flame') return `<g class="pa-wing pa-wing-${s < 0 ? 'l' : 'r'}"><path d="M${f(x)} ${f(y + 10)} Q${f(x + s * 30 * k)} ${f(y - 44 * k)} ${f(x + s * 62 * k)} ${f(y - 36 * k)} Q${f(x + s * 44 * k)} ${f(y - 20 * k)} ${f(x + s * 56 * k)} ${f(y - 6 * k)} Q${f(x + s * 36 * k)} ${f(y - 4 * k)} ${f(x + s * 44 * k)} ${f(y + 14 * k)} Q${f(x + s * 20 * k)} ${f(y + 8)} ${f(x)} ${f(y + 24)} Z" fill="url(#flame${uid})"/></g>`;
      return `<g class="pa-wing pa-wing-${s < 0 ? 'l' : 'r'}"><ellipse cx="${f(x + s * 14 * k)}" cy="${f(y + 16)}" rx="${f(14 * k)}" ry="${f(28 * k)}" fill="${c[0]}" stroke="${c[3]}" stroke-opacity=".25" stroke-width="2" transform="rotate(${s * 28} ${f(x)} ${f(y)})"/><ellipse cx="${f(x + s * 16 * k)}" cy="${f(y + 26)}" rx="${f(8 * k)}" ry="${f(16 * k)}" fill="${c[2]}" transform="rotate(${s * 28} ${f(x)} ${f(y)})"/></g>`;
    };
    return one(-1) + one(1);
  }

  // Main draw. pet: { species, palette, stage } (or a full pet). opts: { mood, outfit, size, cls }.
  function svg(pet, opts = {}) {
    uid++;
    const sp = Sim.SPECIES_BY_ID[pet.species] || Sim.SPECIES[0];
    const a = sp.art, c = sp.palettes[pet.palette || 0] || sp.palettes[0];
    const st = pet.stage || 'baby', g = GEOM[st] || GEOM.baby;
    const mood = opts.mood || 'happy', outfit = opts.outfit || pet.outfit || {};
    const R = g.R, hx = 100, hy = g.hy, er = R * g.eye;
    const defs = `<defs><radialGradient id="sh${uid}" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <linearGradient id="flame${uid}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${c[0]}"/><stop offset=".6" stop-color="${c[2]}"/><stop offset="1" stop-color="#fff6c8"/></linearGradient>
      <radialGradient id="sheen${uid}" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <linearGradient id="rb${uid}" x1="0" x2="1"><stop offset="0" stop-color="#ff6fb5"/><stop offset=".33" stop-color="#ffcf64"/><stop offset=".66" stop-color="#5cf2b0"/><stop offset="1" stop-color="#57d8ff"/></linearGradient>
      <filter id="glow${uid}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
    let back = '', bodyPart = '', head = '', front = '', aura = '';
    const shadow = `<ellipse class="pa-shadow" cx="100" cy="191" rx="${f(g.brx * 1.05)}" ry="7" fill="url(#sh${uid})"/>`;
    if (a.glow) aura = `<circle class="pa-aura" cx="100" cy="${f((hy + g.by) / 2)}" r="${f(R * 1.9)}" fill="${c[2]}" opacity=".16" filter="url(#glow${uid})"/>`;
    const neckY = hy + R * .86;

    if (a.shape === 'blob' || a.shape === 'ghost') {
      const top = st === 'baby' ? 92 : st === 'teen' ? 78 : 64, w = st === 'baby' ? 56 : st === 'teen' ? 62 : 70;
      const body = a.shape === 'blob'
        ? `<path class="pa-jelly" d="M${100 - w} 186 Q${100 - w - 8} ${top + 30} 100 ${top} Q${100 + w + 8} ${top + 30} ${100 + w} 186 Q100 194 ${100 - w} 186 Z" fill="${c[0]}" fill-opacity=".9" stroke="${c[2]}" stroke-width="3"/>`
        : `<path class="pa-jelly" d="M${100 - w} 178 Q${100 - w - 4} ${top + 10} 100 ${top} Q${100 + w + 4} ${top + 10} ${100 + w} 178 q-${f(w / 3)} 14 -${f(w / 3)} 0 q-${f(w / 3)} 14 -${f(w / 3)} 0 q-${f(w / 3)} 14 -${f(w / 3)} 0 q-${f(w / 3)} 14 -${f(w / 3)} 0 q-${f(w / 3)} 14 -${f(w / 3)} 0 q-${f(w / 3)} 14 -${f(w / 3)} 0 Z" fill="${c[0]}" fill-opacity=".92" stroke="${c[2]}" stroke-width="2.5"/>`;
      const bub = a.bubbles ? [[-.4, .7, 6], [.35, .55, 4], [.1, .82, 3], [-.15, .5, 3]].map(([kx, ky, r]) => `<circle class="pa-bub" cx="${f(100 + w * kx)}" cy="${f(top + (186 - top) * ky)}" r="${r}" fill="#fff" opacity=".45"/>`).join('') : '';
      const crown = a.shape === 'blob' && st === 'adult' && !outfit.head ? `<path d="M84 ${top - 2} l4 -14 l8 9 l4 -14 l4 14 l8 -9 l4 14 Z" fill="#ffcf64" stroke="#ffb02e" stroke-width="1.5"/>` : '';
      const shine = `<ellipse cx="${f(100 - w * .45)}" cy="${f(top + 26)}" rx="10" ry="16" fill="#fff" opacity=".35" transform="rotate(25 ${f(100 - w * .45)} ${f(top + 26)})"/>`;
      const arms = a.shape === 'ghost' ? `<ellipse class="pa-arm pa-arm-l" cx="${100 - w - 4}" cy="${f(top + 64)}" rx="10" ry="7" fill="${c[0]}"/><ellipse class="pa-arm pa-arm-r" cx="${100 + w + 4}" cy="${f(top + 64)}" rx="10" ry="7" fill="${c[0]}"/>` : '';
      const faceY = top + (a.shape === 'ghost' ? 44 : 48);
      bodyPart = `<g class="pa-body ${a.shape === 'ghost' ? 'pa-float' : ''}">${arms}${body}${bub}${shine}${crown}${face(100, faceY, R * (st === 'baby' ? 1.05 : .95), mood, c, a, er)}${outfit.head ? wear(outfit.head, 100, faceY, R * .9, 0, c) : ''}${outfit.face ? wear(outfit.face, 100, faceY + R * .06, R * .9, 0, c) : ''}${outfit.neck ? wear(outfit.neck, 100, 0, R * .9, faceY + R * 1.2, c) : ''}</g>`;
      return wrap(defs + shadow + aura + bodyPart, opts, sp, st, mood);
    }

    const isRobot = a.shape === 'robot';
    back += tail(a, g, c, st) + wings(a, g, c, st);
    // Body
    const belly = a.tux ? `<ellipse cx="100" cy="${f(g.by + 4)}" rx="${f(g.brx * .74)}" ry="${f(g.bry * .86)}" fill="${c[1]}"/>` : `<ellipse cx="100" cy="${f(g.by + g.bry * .18)}" rx="${f(g.brx * .6)}" ry="${f(g.bry * .66)}" fill="${c[1]}"/>`;
    const stars = a.stars ? [[-.5, -.1], [.45, .2], [-.2, .5], [.3, -.4]].map(([kx, ky]) => `<text x="${f(100 + g.brx * kx)}" y="${f(g.by + g.bry * ky)}" font-size="9" fill="${c[2]}" text-anchor="middle">✦</text>`).join('') : '';
    const feet = `<ellipse cx="${f(100 - g.brx * .5)}" cy="${f(g.by + g.bry * .9)}" rx="${f(g.brx * .3)}" ry="${f(g.bry * .24)}" fill="${a.tux || a.beak ? '#ffb02e' : a.patches ? c[2] : isRobot ? c[3] : c[0]}"/><ellipse cx="${f(100 + g.brx * .5)}" cy="${f(g.by + g.bry * .9)}" rx="${f(g.brx * .3)}" ry="${f(g.bry * .24)}" fill="${a.tux || a.beak ? '#ffb02e' : a.patches ? c[2] : isRobot ? c[3] : c[0]}"/>`;
    const armCol = a.patches ? c[2] : a.flippers ? c[0] : isRobot ? c[3] : c[0];
    const arms = a.wings === 'bird' || a.wings === 'flame' ? '' : `<ellipse class="pa-arm pa-arm-l" cx="${f(100 - g.brx * .84)}" cy="${f(g.by)}" rx="${f(a.flippers ? 9 : 10)}" ry="${f(a.flippers ? 22 : 14)}" fill="${armCol}" transform="rotate(${a.flippers ? 24 : 18} ${f(100 - g.brx * .84)} ${f(g.by - 10)})"/><ellipse class="pa-arm pa-arm-r" cx="${f(100 + g.brx * .84)}" cy="${f(g.by)}" rx="${f(a.flippers ? 9 : 10)}" ry="${f(a.flippers ? 22 : 14)}" fill="${armCol}" transform="rotate(${a.flippers ? -24 : -18} ${f(100 + g.brx * .84)} ${f(g.by - 10)})"/>`;
    let shell = '';
    if (a.shell) { const sy = g.by + g.bry * .3, sx = g.brx * 1.12; shell = `<g class="pa-shell"><path d="M${f(100 - sx)} ${f(sy)} Q${f(100 - sx)} ${f(g.by - g.bry * 1.25)} 100 ${f(g.by - g.bry * 1.25)} Q${f(100 + sx)} ${f(g.by - g.bry * 1.25)} ${f(100 + sx)} ${f(sy)} Z" fill="${c[2]}" stroke="${c[3]}" stroke-opacity=".4" stroke-width="3"/><path d="M${f(100 - sx)} ${f(sy)} H${f(100 + sx)}" stroke="${c[1]}" stroke-width="5" stroke-linecap="round"/>${[[-.5, -.15], [0, -.55], [.5, -.15], [-.22, .05], [.22, .05]].map(([kx, ky]) => `<path transform="translate(${f(100 + g.brx * kx)} ${f(g.by + g.bry * ky)})" d="M-8 0 L-4 -7 L4 -7 L8 0 L4 7 L-4 7 Z" fill="${st === 'adult' ? '#ffcf64' : c[1]}" opacity="${st === 'baby' ? .3 : st === 'adult' ? .6 : .45}"/>`).join('')}</g>`; }
    const body = isRobot
      ? `<rect x="${f(100 - g.brx)}" y="${f(g.by - g.bry)}" width="${f(g.brx * 2)}" height="${f(g.bry * 1.9)}" rx="${f(g.brx * .38)}" fill="${c[0]}" stroke="${c[3]}" stroke-opacity=".3" stroke-width="3"/><rect x="${f(100 - g.brx * .5)}" y="${f(g.by - g.bry * .5)}" width="${f(g.brx)}" height="${f(g.bry * .9)}" rx="8" fill="${c[1]}"/><circle cx="100" cy="${f(g.by - 2)}" r="${f(g.brx * .18)}" fill="#ff4d8d" class="pa-heartlight" filter="url(#glow${uid})"/>`
      : `<ellipse cx="100" cy="${f(g.by)}" rx="${f(g.brx)}" ry="${f(g.bry)}" fill="${c[0]}"/>`;
    const spikes = a.spikes ? `<g>${[0, 1, 2].map((i) => `<path d="M${f(100 + g.brx * .2 + i * 10)} ${f(g.by - g.bry - 2 + i * 8)} l6 -12 l5 13 Z" fill="${c[2]}"/>`).join('')}</g>` : '';
    bodyPart = `<g class="pa-body">${body}${a.shell ? '' : belly}${stars}${spikes}${arms}${feet}${shell}</g>`;
    // Head
    const headShape = isRobot
      ? `<rect x="${f(hx - R)}" y="${f(hy - R * .86)}" width="${f(R * 2)}" height="${f(R * 1.76)}" rx="${f(R * .5)}" fill="${c[0]}" stroke="${c[3]}" stroke-opacity=".3" stroke-width="3"/><rect x="${f(hx - R * .78)}" y="${f(hy - R * .54)}" width="${f(R * 1.56)}" height="${f(R * 1.2)}" rx="${f(R * .34)}" fill="#1b2238"/><circle cx="${f(hx - R * .98)}" cy="${f(hy)}" r="${f(R * .12)}" fill="${c[3]}"/><circle cx="${f(hx + R * .98)}" cy="${f(hy)}" r="${f(R * .12)}" fill="${c[3]}"/>`
      : `<ellipse cx="${hx}" cy="${hy}" rx="${f(R * (a.cheeks === 'big' ? 1.08 : 1))}" ry="${f(R * .94)}" fill="${c[0]}"/>`;
    let headExtra = '';
    if (a.patches) headExtra += `<ellipse cx="${f(hx - R * .4)}" cy="${f(hy + R * .08)}" rx="${f(R * .26)}" ry="${f(R * .32)}" fill="${c[2]}" transform="rotate(25 ${f(hx - R * .4)} ${f(hy)})"/><ellipse cx="${f(hx + R * .4)}" cy="${f(hy + R * .08)}" rx="${f(R * .26)}" ry="${f(R * .32)}" fill="${c[2]}" transform="rotate(-25 ${f(hx + R * .4)} ${f(hy)})"/>`;
    if (a.tux) headExtra += `<path d="M${f(hx - R * .7)} ${f(hy + R * .1)} Q${f(hx - R * .4)} ${f(hy - R * .5)} ${f(hx)} ${f(hy - R * .2)} Q${f(hx + R * .4)} ${f(hy - R * .5)} ${f(hx + R * .7)} ${f(hy + R * .1)} Q${f(hx + R * .6)} ${f(hy + R * .8)} ${f(hx)} ${f(hy + R * .86)} Q${f(hx - R * .6)} ${f(hy + R * .8)} ${f(hx - R * .7)} ${f(hy + R * .1)} Z" fill="${c[1]}"/>`;
    else if (!isRobot && (a.nose || a.ears === 'pointy' || a.tip)) headExtra += `<ellipse cx="${hx}" cy="${f(hy + R * .36)}" rx="${f(R * .42)}" ry="${f(R * .32)}" fill="${c[1]}"/>`;
    if (a.spots && st !== 'baby') headExtra += `<ellipse cx="${f(hx + R * .42)}" cy="${f(hy - R * .02)}" rx="${f(R * .3)}" ry="${f(R * .28)}" fill="${c[2]}" opacity=".6"/>`;
    if (a.stripes) headExtra += `<path d="M${f(hx - R * .18)} ${f(hy - R * .9)} l${f(R * .04)} ${f(R * .3)} M${hx} ${f(hy - R * .94)} v${f(R * .34)} M${f(hx + R * .18)} ${f(hy - R * .9)} l${f(-R * .04)} ${f(R * .3)}" stroke="${c[2]}" stroke-width="${f(R * .08)}" stroke-linecap="round"/>`;
    if (a.marks) headExtra += `<path d="M${f(hx - R * .06)} ${f(hy - R * .7)} q${f(R * .06)} ${f(R * .16)} 0 ${f(R * .3)} M${f(hx + R * .06)} ${f(hy - R * .7)} q${f(-R * .06)} ${f(R * .16)} 0 ${f(R * .3)}" stroke="${c[2]}" stroke-width="${f(R * .06)}" stroke-linecap="round" fill="none"/>`;
    let top = '';
    if (a.horns) { const h = st === 'adult' ? .62 : st === 'teen' ? .46 : .3; top += `<path d="M${f(hx - R * .5)} ${f(hy - R * .7)} Q${f(hx - R * .62)} ${f(hy - R * (.8 + h))} ${f(hx - R * .3)} ${f(hy - R * (.86 + h))} Q${f(hx - R * .4)} ${f(hy - R * .9)} ${f(hx - R * .26)} ${f(hy - R * .78)} Z M${f(hx + R * .5)} ${f(hy - R * .7)} Q${f(hx + R * .62)} ${f(hy - R * (.8 + h))} ${f(hx + R * .3)} ${f(hy - R * (.86 + h))} Q${f(hx + R * .4)} ${f(hy - R * .9)} ${f(hx + R * .26)} ${f(hy - R * .78)} Z" fill="${c[1]}" stroke="${c[3]}" stroke-opacity=".3" stroke-width="1.5"/>`; }
    if (a.horn) { const h = st === 'adult' ? .8 : st === 'teen' ? .6 : .4; top += `<path class="pa-horn" d="M${f(hx - R * .13)} ${f(hy - R * .82)} L${hx} ${f(hy - R * (.86 + h))} L${f(hx + R * .13)} ${f(hy - R * .82)} Z" fill="${c[2]}" stroke="#fff7d6" stroke-width="1.5" filter="url(#glow${uid})"/><path d="M${f(hx - R * .08)} ${f(hy - R * .95)} L${f(hx + R * .09)} ${f(hy - R * 1.02)} M${f(hx - R * .05)} ${f(hy - R * 1.1)} L${f(hx + R * .06)} ${f(hy - R * 1.15)}" stroke="#fff" stroke-width="1.5" opacity=".8"/>`; }
    if (a.mane) { const n = st === 'adult' ? 6 : st === 'teen' ? 4 : 3; top += `<g class="pa-mane">${Array.from({ length: n }, (_, i) => `<circle cx="${f(hx + R * (-.2 + i * .2))}" cy="${f(hy - R * (.82 - i * .1))}" r="${f(R * (.2 + (st === 'adult' ? .04 : 0)))}" fill="${['#ff6fb5', '#ffcf64', '#5cf2b0', '#57d8ff', '#a78bfa', '#ff6fb5'][i]}"/>`).join('')}${st !== 'baby' ? `<path d="M${f(hx + R * .9)} ${f(hy - R * .3)} Q${f(hx + R * 1.3)} ${f(hy + R * .4)} ${f(hx + R * 1.0)} ${f(hy + R * (st === 'adult' ? 1.3 : .9))}" stroke="url(#rb${uid})" stroke-width="${f(R * .22)}" fill="none" stroke-linecap="round"/>` : ''}</g>`; }
    if (a.crest === true) { const n = st === 'adult' ? 4 : st === 'teen' ? 3 : 2; top += `<g>${Array.from({ length: n }, (_, i) => `<ellipse cx="${f(hx + R * (i * .12 - .06))}" cy="${f(hy - R * 1.08)}" rx="${f(R * .08)}" ry="${f(R * (.24 + i * .05))}" fill="${i % 2 ? c[2] : c[0]}" transform="rotate(${-20 + i * 14} ${f(hx)} ${f(hy - R * .86)})"/>`).join('')}</g>`; }
    if (a.crest === 'flame') { const s = st === 'adult' ? 1.5 : st === 'teen' ? 1.15 : .8; top += `<path class="pa-flame" d="M${f(hx - R * .3)} ${f(hy - R * .8)} Q${f(hx - R * .4)} ${f(hy - R * (1 + .5 * s))} ${f(hx - R * .05)} ${f(hy - R * (1.1 + .6 * s))} Q${f(hx - R * .05)} ${f(hy - R * (1 + .2 * s))} ${f(hx + R * .14)} ${f(hy - R * (1.05 + .5 * s))} Q${f(hx + R * .2)} ${f(hy - R * (1 + .1 * s))} ${f(hx + R * .36)} ${f(hy - R * (1 + .3 * s))} Q${f(hx + R * .44)} ${f(hy - R * .9)} ${f(hx + R * .3)} ${f(hy - R * .8)} Z" fill="url(#flame${uid})"/>`; }
    if (a.gills) { const n = st === 'baby' ? 2 : 3, L = st === 'adult' ? .58 : .46; for (const s of [-1, 1]) top += `<g class="pa-gills">${Array.from({ length: n }, (_, i) => { const ang = (-40 + i * 34) * s; const bx = hx + s * R * .8, by = hy - R * .2 + i * R * .22; return `<g transform="rotate(${ang} ${f(bx)} ${f(by)})"><path d="M${f(bx)} ${f(by)} l${f(s * R * L)} 0" stroke="${c[2]}" stroke-width="${f(R * .12)}" stroke-linecap="round"/>${[.3, .6, .9].map((t) => `<circle cx="${f(bx + s * R * L * t)}" cy="${f(by - R * .06)}" r="${f(R * .07)}" fill="${c[2]}"/>`).join('')}</g>`; }).join('')}</g>`; }
    const earsSvg = ears(a, hx, hy, R, c, st);
    head = `<g class="pa-head">${earsSvg}${top && (a.gills) ? top : ''}${headShape}${headExtra}${top && !a.gills ? top : ''}${face(hx, hy, R, mood, c, a, er)}${outfit.face ? wear(outfit.face, hx, hy + R * .06, R, neckY, c) : ''}${outfit.head ? wear(outfit.head, hx, hy, R, neckY, c) : ''}<ellipse cx="${f(hx - R * .4)}" cy="${f(hy - R * .5)}" rx="${f(R * .35)}" ry="${f(R * .2)}" fill="url(#sheen${uid})" opacity=".8"/></g>`;
    front = outfit.neck ? wear(outfit.neck, hx, hy, R, neckY, c) : '';
    return wrap(defs + shadow + aura + `<g class="pa-back">${back}</g>` + bodyPart + front + head, opts, sp, st, mood);
  }
  function wrap(inner, opts, sp, st, mood) {
    const g = GEOM[st] || GEOM.baby;
    const size = opts.size ? ` width="${opts.size}" height="${opts.size}"` : '';
    return `<svg class="pet-svg ${opts.cls || ''} m-${mood} sp-${sp.id} st-${st}" viewBox="0 0 200 200"${size} role="img" aria-label="${sp.name}, ${mood}"><g class="pa-root" transform="translate(100 191) scale(${g.s}) translate(-100 -191)">${inner}</g></svg>`;
  }

  root.PetArt = { svg, WARDROBE, WARDROBE_BY_ID };
})(typeof self !== 'undefined' ? self : this);
