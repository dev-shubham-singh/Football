// Xbox (standard layout) controller support through the Gamepad API.
const DEAD = 0.18;
export const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, up: 12, down: 13, left: 14, right: 15 };
// Which on-screen action each button stands for while playing.
const PLAY = {
  attack:   { a: 'pass', b: 'shoot', x: 'lob', y: 'through', rb: 'finesse', lt: 'switch', rt: 'sprint' },
  setpiece: { a: 'pass', b: 'shoot', x: 'lob', rb: 'finesse', rt: 'sprint' },
  defend:   { a: 'pass', b: 'shoot', x: 'lob', y: 'through', lb: 'through', rt: 'sprint' },
  keeper:   { b: 'shoot' },
};

export const pads = () => [...(navigator.getGamepads?.() || [])].filter((p) => p && p.connected);

/** Edge-detected view of one controller, refreshed once per frame. */
export class Pad {
  constructor() { this.was = {}; this.mine = {}; this.x = 0; this.y = 0; this.down = {}; this.hit = {}; this.up = {}; this.index = null; this.used = false; }
  poll(gp) {
    this.hit = {}; this.up = {}; this.down = {}; this.x = this.y = 0;
    if (!gp) { this.index = null; this.was = {}; return; }
    this.index = gp.index;
    for (const [name, i] of Object.entries(B)) {
      const down = !!gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.4);
      this.down[name] = down;
      if (down && !this.was[name]) this.hit[name] = true;
      if (!down && this.was[name]) this.up[name] = true;
      this.was[name] = down;
    }
    const [ax = 0, ay = 0] = gp.axes;
    const m = Math.hypot(ax, ay);
    if (m > DEAD) { const k = Math.min(1, (m - DEAD) / (0.95 - DEAD)) / m; this.x = ax * k; this.y = ay * k; }
    else {
      const dx = (this.down.right ? 1 : 0) - (this.down.left ? 1 : 0), dy = (this.down.down ? 1 : 0) - (this.down.up ? 1 : 0);
      if (dx || dy) { const n = Math.hypot(dx, dy); this.x = dx / n; this.y = dy / n; }
    }
    this.used = m > 0.5 || Object.keys(this.hit).length > 0;
  }
  /** Feed this controller into a player's input, using the same rules as the touch buttons. */
  apply(input) {
    const map = PLAY[input.mode];
    for (const name of Object.keys(B)) {
      if (this.hit[name] && map[name] && input.press(map[name], 'pad:' + name)) this.mine[name] = map[name];
      if (this.mine[name] && !this.down[name]) {
        if (input.held[this.mine[name]]?.id === 'pad:' + name) input.release(this.mine[name]);
        delete this.mine[name];
      }
    }
    input.padStick = this.x || this.y ? { x: this.x, y: this.y } : null;
  }
}

/** Move around the menus with a controller: stick or d-pad to choose, A to press, B to go back. */
export class PadMenu {
  constructor(root) { this.root = root; this.wait = 0; this.el = null; }
  items() { return [...this.root.querySelectorAll('button, input')].filter((e) => !e.disabled && e.offsetParent !== null && e.getClientRects().length); }
  focus(el) {
    this.el?.classList.remove('padfocus');
    this.el = el;
    el?.classList.add('padfocus');
    el?.scrollIntoView({ block: 'nearest' });
  }
  update(pad, dt, back) {
    const items = this.items();
    if (!items.length) return this.focus(null);
    if (!items.includes(this.el) && (pad.used || this.el)) this.focus(items.find((e) => e.matches('.primary, .sel')) || items[0]);
    if (!this.el) return;
    this.wait -= dt;
    const dx = Math.abs(pad.x) > 0.55 ? Math.sign(pad.x) : 0, dy = Math.abs(pad.y) > 0.55 ? Math.sign(pad.y) : 0;
    if (!dx && !dy) this.wait = 0;
    else if (this.wait <= 0) {
      this.wait = 0.22;
      if (this.el.type === 'range' && dx) {
        dx > 0 ? this.el.stepUp() : this.el.stepDown();
        this.el.dispatchEvent(new Event('input', { bubbles: true }));
      } else this.move(items, dx && Math.abs(pad.x) >= Math.abs(pad.y) ? dx : 0, dy && Math.abs(pad.y) > Math.abs(pad.x) ? dy : 0);
    }
    if (pad.hit.a) this.el.click();
    else if (pad.hit.b) back();
  }
  move(items, dx, dy) {
    const mid = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const [x, y] = mid(this.el);
    let best = null, bs = 1e9;
    for (const e of items) {
      if (e === this.el) continue;
      const [a, b] = mid(e), along = (a - x) * dx + (b - y) * dy, across = Math.abs((a - x) * dy) + Math.abs((b - y) * dx);
      const s = along + across * 2.5;
      if (along > 4 && s < bs) { bs = s; best = e; }
    }
    if (best) this.focus(best);
  }
}
