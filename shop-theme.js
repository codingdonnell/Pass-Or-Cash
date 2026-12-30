// Storefront themes. A theme is stored as JSON, but only whitelisted keys and values ever get in:
// colors are #rrggbb hex (presets or a custom picker) with a contrast check, every other option is one word from a fixed list,
// and the free-text fields (store name, tagline, announcement, "Now playing") are plain text that pages render with textContent.
// Nothing a seller types is ever placed into CSS, HTML attributes or scripts, so there is no CSS/HTML/JS injection path.
// Shared with the browser (shop-ui.js loads /shop-theme.js) so the editor's live preview uses exactly the same rules.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShopTheme = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const COLOR_PRESETS = {
    bg: { night: '#241438', midnight: '#0f172a', charcoal: '#1f2328', cream: '#fff8ec', white: '#ffffff', blush: '#fde7f0', mint: '#e8fbf3', ocean: '#0b2a3d' },
    accent: { pink: '#ff6fb5', gold: '#ffcf64', cyan: '#57d8ff', green: '#22c55e', violet: '#a78bfa', red: '#ef4444', orange: '#fb923c', black: '#111111' },
    text: { light: '#fffaf2', white: '#ffffff', dark: '#1b1325', black: '#000000', slate: '#334155', ink: '#0f172a' },
    button: { pink: '#ff6fb5', gold: '#ffcf64', cyan: '#57d8ff', green: '#16a34a', violet: '#7c3aed', red: '#dc2626', black: '#111111', white: '#ffffff' }
  };
  const BUTTON_SHAPES = ['rounded', 'pill', 'square', 'sharp'];
  // key -> CSS font stack. Google Fonts are loaded from one fixed URL per key (FONT_URLS); the seller only picks a key.
  const FONTS = {
    inter: { name: 'Inter (clean)', stack: 'Inter, ui-sans-serif, system-ui, sans-serif' },
    poppins: { name: 'Poppins (friendly)', stack: "'Poppins', ui-sans-serif, system-ui, sans-serif", google: 'Poppins:wght@400;600;800' },
    playfair: { name: 'Playfair (elegant)', stack: "'Playfair Display', Georgia, serif", google: 'Playfair+Display:wght@400;700;900' },
    spacemono: { name: 'Space Mono (techy)', stack: "'Space Mono', ui-monospace, monospace", google: 'Space+Mono:wght@400;700' },
    bangers: { name: 'Bangers (comic)', stack: "'Bangers', 'Comic Sans MS', cursive", google: 'Bangers' },
    nunito: { name: 'Nunito (rounded)', stack: "'Nunito', ui-rounded, system-ui, sans-serif", google: 'Nunito:wght@400;700;900' }
  };
  const BANNER_GRADIENTS = {
    sunset: 'linear-gradient(120deg, #ff6fb5, #ffb84d)',
    ocean: 'linear-gradient(120deg, #0ea5e9, #57d8ff 50%, #14b8a6)',
    neon: 'linear-gradient(120deg, #a855f7, #ff6fb5 50%, #57d8ff)',
    forest: 'linear-gradient(120deg, #14532d, #22c55e 60%, #bef264)',
    galaxy: 'radial-gradient(circle at 30% 40%, #7c3aed, transparent 40%), radial-gradient(circle at 70% 60%, #ec4899, transparent 45%), #1e1033',
    fire: 'linear-gradient(120deg, #7f1d1d, #ef4444 50%, #f59e0b)',
    candy: 'linear-gradient(120deg, #f9a8d4, #c4b5fd 50%, #93c5fd)',
    mono: 'linear-gradient(120deg, #111827, #4b5563)'
  };
  const LAYOUTS = ['grid', 'list', 'big'];
  const CARD_STYLES = ['shadow', 'outline', 'glass'];
  const PATTERNS = ['none', 'dots', 'stripes', 'confetti'];
  const LOGOS = ['avatar', 'upload', 'none'];
  const STICKERS = ['✨', '🔥', '💖', '🌈', '⭐', '🎉', '🛍️', '💎', '🌸', '🍀', '⚡', '🎧', '🎮', '📦', '🧸', '🕶️', '👟', '🎨', '🪩', '🍒', '🦋', '🌙', '☀️', '🚀'];
  const MAX_STICKERS = 3;
  const TEXT_LIMITS = { storeName: 40, tagline: 80, announcement: 120, vibe: 60 };
  const MIN_TEXT_CONTRAST = 4.5; // WCAG AA for normal text
  const MIN_ACCENT_CONTRAST = 3; // accent is used for headings/prices: AA large text

  const DEFAULT_THEME = Object.freeze({
    version: 1,
    colors: Object.freeze({ bg: '#241438', accent: '#ff6fb5', text: '#fffaf2', button: '#ff6fb5' }),
    buttonShape: 'rounded', font: 'inter',
    banner: Object.freeze({ type: 'gradient', preset: 'sunset' }),
    storeName: '', tagline: '', logo: 'avatar',
    layout: 'grid', cardStyle: 'shadow', featuredListingId: null,
    announcement: '', pattern: 'none', stickers: Object.freeze([]), entrance: true, vibe: '', showBadges: true
  });

  const HEX = /^#[0-9a-f]{6}$/;
  function hexOf(v) {
    if (typeof v !== 'string') return null;
    const s = v.trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(s)) return '#' + s.slice(1).split('').map((c) => c + c).join('');
    return HEX.test(s) ? s : null;
  }
  function luminance(hex) {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  // Text on a button: black or white, whichever reads better. Never a user value.
  function buttonTextColor(btn) { return contrast(btn, '#000000') >= contrast(btn, '#ffffff') ? '#000000' : '#ffffff'; }
  // Plain text: no control characters, no newlines, collapsed spaces, length-capped. Rendered with textContent only.
  function cleanText(v, max) {
    return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
      .replace(/\s+/g, ' ').trim().slice(0, max);
  }
  function fail(msg) { const e = new Error(msg); e.status = 400; throw e; }
  function color(slot, v) {
    if (v == null) return DEFAULT_THEME.colors[slot];
    const preset = COLOR_PRESETS[slot][v];
    const hex = preset || hexOf(v);
    if (!hex) fail(`Pick a ${slot === 'bg' ? 'background' : slot} color from the list or the color picker.`);
    return hex;
  }
  function pick(list, v, def, label) {
    if (v == null) return def;
    if (!list.includes(v)) fail(`Unknown ${label}.`);
    return v;
  }

  // Validate a theme from the editor. Unknown keys are dropped; a bad value is an error (the editor shows it).
  // opts.strict = false: used when reading stored JSON; bad values fall back to defaults instead of throwing.
  function validateTheme(input, opts = {}) {
    const strict = opts.strict !== false;
    if (input == null || typeof input !== 'object' || Array.isArray(input)) {
      if (strict) fail('Theme must be an object.');
      input = {};
    }
    const run = (fn, def) => { try { return fn(); } catch (e) { if (strict) throw e; return def; } };
    const c = input.colors && typeof input.colors === 'object' ? input.colors : {};
    const colors = {
      bg: run(() => color('bg', c.bg), DEFAULT_THEME.colors.bg),
      accent: run(() => color('accent', c.accent), DEFAULT_THEME.colors.accent),
      text: run(() => color('text', c.text), DEFAULT_THEME.colors.text),
      button: run(() => color('button', c.button), DEFAULT_THEME.colors.button)
    };
    const textC = contrast(colors.text, colors.bg);
    if (textC < MIN_TEXT_CONTRAST) {
      if (strict) fail(`Your text color is hard to read on that background (contrast ${textC.toFixed(1)}:1, needs ${MIN_TEXT_CONTRAST}:1). Pick a lighter or darker text color.`);
      colors.text = contrast('#ffffff', colors.bg) >= contrast('#000000', colors.bg) ? '#ffffff' : '#000000';
    }
    const accC = contrast(colors.accent, colors.bg);
    if (accC < MIN_ACCENT_CONTRAST) {
      if (strict) fail(`Your accent color blends into the background (contrast ${accC.toFixed(1)}:1, needs ${MIN_ACCENT_CONTRAST}:1). Pick a stronger accent.`);
      colors.accent = colors.text;
    }
    const b = input.banner && typeof input.banner === 'object' ? input.banner : {};
    const banner = run(() => {
      if (b.type == null) return { ...DEFAULT_THEME.banner };
      if (b.type === 'image') return { type: 'image' };
      if (b.type === 'gradient') { if (!BANNER_GRADIENTS[b.preset]) fail('Unknown banner gradient.'); return { type: 'gradient', preset: b.preset }; }
      return fail('Unknown banner type.');
    }, { ...DEFAULT_THEME.banner });
    const stickers = run(() => {
      if (input.stickers == null) return [];
      if (!Array.isArray(input.stickers)) fail('Stickers must be a list.');
      const out = [];
      for (const s of input.stickers) {
        if (!STICKERS.includes(s)) fail('Pick stickers from the sticker list.');
        if (!out.includes(s)) out.push(s);
      }
      if (out.length > MAX_STICKERS) fail(`Up to ${MAX_STICKERS} stickers.`);
      return out;
    }, []);
    let featured = null;
    if (input.featuredListingId != null && input.featuredListingId !== '') {
      const n = Number(input.featuredListingId);
      if (Number.isInteger(n) && n > 0) featured = n; else if (strict) fail('Pick one of your listings to feature.');
    }
    const t = (k) => cleanText(input[k], TEXT_LIMITS[k]);
    return {
      version: 1,
      colors,
      buttonShape: run(() => pick(BUTTON_SHAPES, input.buttonShape, DEFAULT_THEME.buttonShape, 'button shape'), DEFAULT_THEME.buttonShape),
      font: run(() => { const f = input.font == null ? DEFAULT_THEME.font : input.font; if (!Object.prototype.hasOwnProperty.call(FONTS, f)) fail('Unknown font.'); return f; }, DEFAULT_THEME.font),
      banner,
      storeName: t('storeName'), tagline: t('tagline'),
      logo: run(() => pick(LOGOS, input.logo, DEFAULT_THEME.logo, 'logo option'), DEFAULT_THEME.logo),
      layout: run(() => pick(LAYOUTS, input.layout, DEFAULT_THEME.layout, 'layout'), DEFAULT_THEME.layout),
      cardStyle: run(() => pick(CARD_STYLES, input.cardStyle, DEFAULT_THEME.cardStyle, 'card style'), DEFAULT_THEME.cardStyle),
      featuredListingId: featured,
      announcement: t('announcement'),
      pattern: run(() => pick(PATTERNS, input.pattern, DEFAULT_THEME.pattern, 'background pattern'), DEFAULT_THEME.pattern),
      stickers,
      entrance: input.entrance == null ? DEFAULT_THEME.entrance : input.entrance === true,
      vibe: t('vibe'),
      showBadges: input.showBadges == null ? true : input.showBadges === true
    };
  }
  function fromStored(json) {
    if (!json) return validateTheme({}, { strict: false });
    try { return validateTheme(JSON.parse(json), { strict: false }); } catch { return validateTheme({}, { strict: false }); }
  }
  function defaultTheme() { return JSON.parse(JSON.stringify(DEFAULT_THEME)); }
  const options = () => ({ colorPresets: COLOR_PRESETS, buttonShapes: BUTTON_SHAPES,
    fonts: Object.fromEntries(Object.entries(FONTS).map(([k, f]) => [k, { name: f.name, stack: f.stack, google: f.google || null }])),
    bannerGradients: BANNER_GRADIENTS, layouts: LAYOUTS, cardStyles: CARD_STYLES, patterns: PATTERNS, logos: LOGOS,
    stickers: STICKERS, maxStickers: MAX_STICKERS, textLimits: TEXT_LIMITS, minTextContrast: MIN_TEXT_CONTRAST, minAccentContrast: MIN_ACCENT_CONTRAST });
  return { validateTheme, fromStored, defaultTheme, options, contrast, buttonTextColor, hexOf, cleanText,
    COLOR_PRESETS, BUTTON_SHAPES, FONTS, BANNER_GRADIENTS, LAYOUTS, CARD_STYLES, PATTERNS, LOGOS, STICKERS, MAX_STICKERS, TEXT_LIMITS };
});
