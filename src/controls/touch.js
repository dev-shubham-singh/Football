import { settings } from '../core/store.js';
import { clamp } from '../core/math.js';

export const canVibrate = () => typeof navigator.vibrate === 'function';
export function buzz(ms) { if (settings.vibration && canVibrate()) navigator.vibrate(ms); }

const DEAD = 0.14;
// id, centre from the right edge, centre from the bottom, diameter: all in button units (76px at default size).
const BUTTONS = [
  ['shoot', 0.87, 2.21, 1.04], ['through', 1.97, 1.84, 1.02], ['pass', 2.29, 0.68, 1.04], ['sprint', 0.84, 0.86, 1.36],
  ['lob', 0.62, 3.32, 0.78], ['finesse', 2.0, 3.05, 0.78], ['switch', 3.2, 1.75, 0.78],
];
const EXTRA = ['lob', 'finesse', 'switch'];
const SWIPE = 26;   // pixels of upward travel that turn PASS into a lob, SHOOT into a finesse shot
const LABELS = {
  attack:  { shoot: 'SHOOT', pass: 'PASS', lob: 'LOB', through: 'THROUGH', finesse: 'FINESSE', switch: 'SHIELD', sprint: 'SPRINT' },
  defend:  { shoot: 'TACKLE', pass: 'PRESS', lob: 'SLIDE', through: 'SWITCH', finesse: '', switch: '', sprint: 'SPRINT' },
  setpiece: { shoot: 'SHOOT', pass: 'PASS', lob: 'LOB', through: '', finesse: 'CURL', switch: '', sprint: 'SPRINT' },
  keeper:  { shoot: '', pass: '', lob: '', through: '', finesse: '', switch: '', sprint: '' },
};

/** Virtual joystick plus action buttons, with keyboard fallback for desktop testing. */
export class Controls {
  constructor(root, headless = null) {
    this.root = root;
    this.stick = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
    this.held = {}; this.released = {};
    this.queue = [];
    this.keys = new Set();
    this.mode = 'attack';
    this.sprintHeld = false;
    this.padStick = null;
    this.keyboard = true;
    if (headless) { this.power = headless(); this.knob = headless(); this.base = { style: {}, classList: { remove() {} } }; this.buttons = {}; return; }
    root.innerHTML = `<div class="stick-zone"><div class="stick"><div class="knob"></div></div></div>
      <div class="pad">${BUTTONS.map(([id]) => `<button class="btn" data-b="${id}"></button>`).join('')}</div>
      <div class="power"><i></i></div>`;
    this.zone = root.querySelector('.stick-zone');
    this.base = root.querySelector('.stick'); this.knob = root.querySelector('.knob');
    this.power = root.querySelector('.power');
    this.buttons = Object.fromEntries([...root.querySelectorAll('.btn')].map((b) => [b.dataset.b, b]));
    this.layout();
    this.setMode('attack');
    this.bind();
  }
  layout() {
    const unit = Math.min(76, innerHeight * 0.195) * settings.size;
    this.root.style.setProperty('--op', settings.opacity);
    this.root.style.setProperty('--u', unit + 'px');
    for (const [id, cx, cy, size] of BUTTONS) {
      const b = this.buttons[id];
      b.style.width = b.style.height = unit * size + 'px';
      b.style.right = (cx - size / 2) * unit + 'px';
      b.style.bottom = (cy - size / 2) * unit + 'px';
    }
    this.labelled = false;
    this.setMode(this.mode);
  }
  setMode(mode) {
    if (mode === this.mode && this.labelled) return;
    this.mode = mode; this.labelled = true;
    for (const [id, text] of Object.entries(LABELS[mode])) {
      const b = this.buttons[id];
      if (!b) continue;
      b.textContent = text; b.classList.toggle('hidden', !text || EXTRA.includes(id) && !settings.extraButtons);
    }
  }
  bind() {
    const r = this.root;
    const down = (e) => {
      e.preventDefault();
      const btn = e.target.closest('.btn');
      try { e.target.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      if (btn) { if (this.press(btn.dataset.b, e.pointerId, e.clientY)) { btn.classList.add('on'); buzz(12); } return; }
      if (e.target.closest('.stick-zone') && this.stick.id === null) {
        // Floating stick: it appears where the thumb lands.
        this.stick.id = e.pointerId; this.stick.ox = e.clientX; this.stick.oy = e.clientY;
        this.base.style.left = e.clientX + 'px'; this.base.style.top = e.clientY + 'px';
        this.base.classList.add('on');
      }
    };
    const move = (e) => {
      e.preventDefault();
      for (const h of Object.values(this.held)) if (h.id === e.pointerId && h.y - e.clientY > SWIPE) h.swiped = true;
      const s = this.stick;
      if (e.pointerId !== s.id) return;
      const radius = 52 * settings.size;
      let dx = e.clientX - s.ox, dy = e.clientY - s.oy;
      const d = Math.hypot(dx, dy);
      if (d > radius) { dx *= radius / d; dy *= radius / d; }
      // Radial dead zone, rescaled so movement starts from a walk; same range in every direction.
      const m = Math.min(1, d / radius), live = m < DEAD ? 0 : (m - DEAD) / (1 - DEAD);
      s.x = m > 0 ? dx / Math.min(d, radius) * live : 0; s.y = m > 0 ? dy / Math.min(d, radius) * live : 0;
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    const up = (e) => {
      if (e.pointerId === this.stick.id) this.resetStick();
      for (const [name, h] of Object.entries(this.held)) if (h.id === e.pointerId) this.release(name);
    };
    r.addEventListener('pointerdown', down);
    r.addEventListener('pointermove', move);
    r.addEventListener('pointerup', up);
    r.addEventListener('pointercancel', up);
    r.addEventListener('lostpointercapture', up);
    // Stop Safari gestures (scroll, zoom, callout) over the game.
    for (const t of ['touchstart', 'touchmove', 'touchend', 'contextmenu', 'dblclick']) r.addEventListener(t, (e) => e.preventDefault(), { passive: false });
    for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => { if (this.active) e.preventDefault(); }, { passive: false });

    const map = { KeyJ: 'pass', KeyK: 'shoot', KeyL: 'lob', KeyI: 'through', KeyU: 'finesse', Space: 'switch', ShiftLeft: 'sprint' };
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (map[e.code] && this.active && this.keyboard) { e.preventDefault(); this.press(map[e.code], e.code); }
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); if (map[e.code]) this.release(map[e.code]); });
    addEventListener('blur', () => this.reset());
  }
  resetStick() {
    Object.assign(this.stick, { x: 0, y: 0, id: null });
    this.knob.style.transform = ''; this.base.classList.remove('on'); this.base.style.left = this.base.style.top = '';
  }
  reset() { this.resetStick(); this.held = {}; this.queue = []; this.keys.clear(); this.padStick = null; for (const b of Object.values(this.buttons)) b.classList.remove('on'); }

  press(name, id, y = 0) {
    // One finger per button, and no accidental double taps.
    const now = performance.now();
    if (this.held[name] || now - (this.released[name] || -1e9) < 90) return false;
    this.held[name] = { id, y, at: now, mode: this.mode };
    if (this.mode === 'defend') {
      if (name === 'lob') this.queue.push({ type: 'slide', power: 0 });
      else if (name === 'through') this.queue.push({ type: 'switch', power: 0 });
    } else if (this.mode === 'keeper' && name === 'shoot') this.queue.push({ type: 'tackle', power: 0 });
    return true;
  }
  release(name) {
    const h = this.held[name];
    if (!h) return;
    delete this.held[name];
    this.released[name] = performance.now();
    this.buttons[name]?.classList.remove('on');
    if (h.mode === 'defend' && name === 'shoot') this.queue.push({ type: h.swiped ? 'slide' : 'tackle', power: 0 });
    // Kicks fire on release so that hold time sets power.
    if ((h.mode === 'attack' || h.mode === 'setpiece') && ['shoot', 'pass', 'lob', 'through', 'finesse'].includes(name)) {
      const type = h.swiped && name === 'pass' ? 'lob' : h.swiped && name === 'shoot' ? 'finesse' : name;
      this.queue.push({ type, power: clamp((performance.now() - h.at) / 800, 0, 1) });
    }
  }

  /** Read this frame's input in screen space and clear one-shot actions. */
  read() {
    let x = this.stick.x, y = this.stick.y;
    const k = this.keys;
    const kx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const ky = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    if (kx || ky) { const n = Math.hypot(kx, ky); x = kx / n; y = ky / n; }
    if (this.padStick) ({ x, y } = this.padStick);
    const charging = ['shoot', 'finesse', 'lob', 'pass', 'through'].find((n) => this.held[n] && this.held[n].mode !== 'defend' && this.held[n].mode !== 'keeper');
    const amount = charging ? clamp((performance.now() - this.held[charging].at) / 800, 0, 1) : 0;
    this.power.style.display = amount > 0.08 ? 'block' : 'none';
    this.power.firstElementChild.style.width = amount * 100 + '%';
    const actions = this.queue; this.queue = [];
    return { x, y, sprint: !!this.held.sprint, shield: this.mode === 'attack' && !!this.held.switch, press: this.mode === 'defend' && !!this.held.pass, actions };
  }
}

/** Input for a second person on the same PC: the button rules above without any on-screen buttons. */
export class PadInput extends Controls {
  constructor() {
    const stub = () => ({ style: {}, firstElementChild: { style: {} } });
    super(null, stub);
  }
}
