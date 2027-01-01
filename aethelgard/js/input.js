// Input: desktop (WASD + pointer-lock mouse look, LMB attack, RMB block, E interact, 1-3 skills, Tab menu) and touch
// (floating left joystick, right-side drag to look, action buttons). Multi-touch safe; /game-touch.js blocks page zoom.
export class Input {
  constructor(canvas, hud) {
    this.canvas = canvas; this.hud = hud;
    this.move = { x: 0, y: 0 }; this.lookDX = 0; this.lookDY = 0; this.block = false; this.sprint = false; this.keyboard = false;
    this.queue = []; this.keys = new Set(); this.enabled = true; this.attackHeld = false;
    this.bindKeys(); this.bindMouse(); this.bindTouch();
  }
  push(a) { if (this.enabled) this.queue.push(a); }
  take() { const q = this.queue; this.queue = []; return q; }
  bindKeys() {
    const map = { Space: 'jump', KeyE: 'interact', Digit1: 'skill0', Digit2: 'skill1', Digit3: 'skill2', Tab: 'menu', KeyM: 'map', KeyJ: 'journal', KeyI: 'inventory', KeyV: 'camera', F5: 'camera', KeyQ: 'dodge', KeyH: 'mount', Escape: 'escape', KeyF: 'attack' };
    addEventListener('keydown', (e) => {
      if (e.defaultPrevented || (e.target && e.target.closest && e.target.closest('input, textarea'))) return;
      this.keys.add(e.code); this.keyboard = true;
      if (map[e.code]) { if (e.code === 'Tab' || e.code === 'Space' || e.code === 'F5') e.preventDefault(); if (!e.repeat) this.push(map[e.code]); }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.sprintKey = true;
      if (e.code === 'KeyC') this.block = true;
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); if (e.code.startsWith('Shift')) this.sprintKey = false; if (e.code === 'KeyC') this.block = false; });
    addEventListener('blur', () => { this.keys.clear(); this.block = false; this.sprintKey = false; this.attackHeld = false; });
  }
  bindMouse() {
    const c = this.canvas;
    c.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement !== c && !this.touchish) { try { c.requestPointerLock(); } catch {} if (e.button !== 0) return; }
      if (e.button === 0) { this.push('attack'); this.attackHeld = true; }
      if (e.button === 2) this.block = true;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.attackHeld = false; if (e.button === 2) this.block = false; });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => { if (document.pointerLockElement === c) { this.lookDX += e.movementX; this.lookDY += e.movementY; } });
    c.addEventListener('wheel', (e) => { this.zoom = (this.zoom || 0) + Math.sign(e.deltaY); }, { passive: true });
  }
  bindTouch() {
    const joy = this.hud.querySelector('#joy'), knob = this.hud.querySelector('#joy-knob'), base = this.hud.querySelector('#joy-base'), look = this.hud.querySelector('#look');
    let joyId = null, jx = 0, jy = 0, lookId = null, lx = 0, ly = 0;
    const R = 52;
    joy.addEventListener('pointerdown', (e) => {
      if (!this.enabled || joyId !== null) return; this.touchish = true; this.keyboard = false;
      joyId = e.pointerId; joy.setPointerCapture?.(e.pointerId); const r = joy.getBoundingClientRect(); jx = e.clientX; jy = e.clientY;
      base.style.left = (jx - r.left) + 'px'; base.style.top = (jy - r.top) + 'px'; base.classList.add('on'); knob.style.transform = 'translate(-50%,-50%)';
      e.preventDefault();
    });
    joy.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyId) return; let dx = e.clientX - jx, dy = e.clientY - jy; const d = Math.hypot(dx, dy);
      if (d > R) { dx = dx / d * R; dy = dy / d * R; }
      this.move.x = dx / R; this.move.y = -dy / R; knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    });
    const endJoy = (e) => { if (e.pointerId !== joyId) return; joyId = null; this.move.x = 0; this.move.y = 0; base.classList.remove('on'); };
    joy.addEventListener('pointerup', endJoy); joy.addEventListener('pointercancel', endJoy); joy.addEventListener('lostpointercapture', endJoy);
    look.addEventListener('pointerdown', (e) => { if (!this.enabled || lookId !== null || e.pointerType === 'mouse') return; this.touchish = true; lookId = e.pointerId; look.setPointerCapture?.(e.pointerId); lx = e.clientX; ly = e.clientY; e.preventDefault(); });
    look.addEventListener('pointermove', (e) => { if (e.pointerId !== lookId) return; this.lookDX += (e.clientX - lx) * 1.6; this.lookDY += (e.clientY - ly) * 1.6; lx = e.clientX; ly = e.clientY; });
    const endLook = (e) => { if (e.pointerId === lookId) lookId = null; };
    look.addEventListener('pointerup', endLook); look.addEventListener('pointercancel', endLook); look.addEventListener('lostpointercapture', endLook);
    // action buttons
    for (const b of this.hud.querySelectorAll('[data-act]')) {
      const act = b.dataset.act; let t0 = 0, held = null;
      b.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return; e.preventDefault(); e.stopPropagation(); this.touchish = true; b.classList.add('down'); t0 = performance.now(); b.setPointerCapture?.(e.pointerId);
        if (act === 'guard') { held = setTimeout(() => { this.block = true; }, 200); return; }
        if (act === 'sprint') { this.sprint = !this.sprint; b.classList.toggle('on', this.sprint); return; }
        if (act === 'attack') this.attackHeld = true;
        this.push(act);
      });
      const up = (e) => {
        b.classList.remove('down');
        if (act === 'guard') { clearTimeout(held); if (this.block) this.block = false; else if (performance.now() - t0 < 260) this.push('dodge'); }
        if (act === 'attack') this.attackHeld = false;
      };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    }
  }
  poll() {
    if (this.keys.size) {
      const k = this.keys; const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0), y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      if (x || y) { const d = Math.hypot(x, y); this.move.x = x / d; this.move.y = y / d; this.kbMove = true; }
      else if (this.kbMove) { this.move.x = 0; this.move.y = 0; this.kbMove = false; }
    } else if (this.kbMove) { this.move.x = 0; this.move.y = 0; this.kbMove = false; }
    const out = { move: this.move, lookDX: this.lookDX, lookDY: this.lookDY, block: this.block, sprint: this.sprint || this.sprintKey, keyboard: this.kbMove, zoom: this.zoom || 0 };
    this.lookDX = 0; this.lookDY = 0; this.zoom = 0; return out;
  }
  releaseAll() { this.move.x = 0; this.move.y = 0; this.block = false; this.attackHeld = false; this.keys.clear(); if (document.pointerLockElement) document.exitPointerLock?.(); }
}
