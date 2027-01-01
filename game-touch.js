// Game pages: two thumbs on the on-screen controls (joystick + attack, gas + turn...) must never zoom or scroll the page.
// Android Chrome can ignore user-scalable=no (e.g. with "Force enable zoom" on), so this backs up the viewport meta and the
// CSS touch-action rules: it blocks pinch / double-tap / ctrl+wheel / Safari gesture zoom, and stops the browser's default
// touch handling on the pointer-driven controls listed in data-controls (their handlers use Pointer Events, not click,
// so cancelling touchstart there costs nothing). Click-driven buttons elsewhere keep their clicks.
(() => {
  if (window.__gameTouch) return;
  const me = document.currentScript;
  const CONTROLS = (me && me.dataset.controls) || '';
  const isCtrl = (t) => !!(CONTROLS && t && t.closest && t.closest(CONTROLS));
  const typing = (t) => !!(t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]'));
  const inScroller = (t) => { for (let n = t; n && n !== document.body && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if ((/auto|scroll/.test(cs.overflowY) && n.scrollHeight > n.clientHeight) || (/auto|scroll/.test(cs.overflowX) && n.scrollWidth > n.clientWidth)) return true; } return false; };
  const opt = { passive: false, capture: true };
  window.__gameTouch = { controls: CONTROLS, blocked: 0 };
  const block = (e) => { if (e.cancelable) { e.preventDefault(); window.__gameTouch.blocked++; } };

  // keep the viewport locked (some pages are opened from links that rewrote it)
  let vp = document.querySelector('meta[name="viewport"]');
  if (!vp) { vp = document.createElement('meta'); vp.name = 'viewport'; document.head.appendChild(vp); }
  const want = 'width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, viewport-fit=cover, user-scalable=no';
  if (vp.content !== want) vp.content = want;

  // touches: controls never start a browser gesture; two or more fingers never pan or pinch the page
  document.addEventListener('touchstart', (e) => { if (isCtrl(e.target)) block(e); }, opt);
  document.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1 || isCtrl(e.target)) return block(e);
    if (!typing(e.target) && !inScroller(e.target)) block(e); // one finger: only real scroll areas (sheets, lists) may scroll
  }, opt);
  document.addEventListener('touchend', (e) => { if (isCtrl(e.target)) block(e); }, opt); // no double-tap zoom, no ghost click
  // Safari pinch, double-click zoom, ctrl/cmd + wheel / + / - / 0 zoom
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, block, opt));
  document.addEventListener('dblclick', (e) => { if (!typing(e.target)) block(e); }, opt);
  window.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) block(e); }, { passive: false });
  window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) block(e); });
  // long-press on a control: no context menu / text callout
  document.addEventListener('contextmenu', (e) => { if (isCtrl(e.target)) block(e); }, opt);
})();
