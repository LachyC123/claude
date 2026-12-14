// Device-agnostic input. Each device produces the same button set; edges are computed per frame.
const BTN = ['sprint', 'pass', 'shoot', 'lob', 'tackle', 'cmd', 'start', 'back', 'left', 'right', 'up', 'down'];

const KB_A = {
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  ShiftLeft: 'sprint', KeyJ: 'pass', KeyK: 'shoot', KeyI: 'lob', KeyL: 'tackle', Space: 'sprint', KeyU: 'cmd', KeyH: 'cmd',
  Enter: 'start', Escape: 'back', KeyP: 'start',
};
const KB_B = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  ControlRight: 'sprint', NumpadAdd: 'sprint', ShiftRight: 'sprint',
  Numpad1: 'pass', Comma: 'pass', Numpad2: 'shoot', Period: 'shoot', Numpad5: 'lob', Semicolon: 'lob',
  Numpad3: 'tackle', Slash: 'tackle', Numpad0: 'sprint', Quote: 'sprint', NumpadEnter: 'start', Numpad6: 'cmd', KeyM: 'cmd',
};

function blank() { const o = { mx: 0, mz: 0 }; for (const b of BTN) o[b] = false; return o; }

class Device {
  constructor(id, label) { this.id = id; this.label = label; this.cur = blank(); this.prev = blank(); this.connected = true; }
  pressed(b) { return this.cur[b] && !this.prev[b]; }
  released(b) { return !this.cur[b] && this.prev[b]; }
  held(b) { return this.cur[b]; }
  anyAction() { return ['pass', 'shoot', 'lob', 'tackle'].some((b) => this.pressed(b)); }
}

export class Input {
  constructor() {
    this.keys = new Set(); this.tapped = new Set();
    this.devices = new Map();
    this.devices.set('kbA', new Device('kbA', 'Keyboard A'));
    this.devices.set('kbB', new Device('kbB', 'Keyboard B'));
    this.touch = new Device('touch', 'Touch');
    this.touch.connected = false;
    this.devices.set('touch', this.touch);
    this.touchState = { mx: 0, mz: 0, btn: {} };
    addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Quote'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code); this.tapped.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  update() {
    for (const d of this.devices.values()) { d.prev = d.cur; d.cur = blank(); }
    this._kb(this.devices.get('kbA'), KB_A);
    this._kb(this.devices.get('kbB'), KB_B);
    this.tapped.clear();
    // gamepads
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < 4; i++) {
      const p = pads[i];
      const id = 'pad' + i;
      if (!p || !p.connected) { if (this.devices.has(id)) this.devices.get(id).connected = false; continue; }
      let d = this.devices.get(id);
      if (!d) { d = new Device(id, 'Pad ' + (i + 1)); this.devices.set(id, d); }
      d.connected = true;
      const b = (n) => !!(p.buttons[n] && (p.buttons[n].pressed || p.buttons[n].value > 0.4));
      let ax = p.axes[0] || 0, ay = p.axes[1] || 0;
      const mag = Math.hypot(ax, ay);
      if (mag < 0.18) { ax = 0; ay = 0; } else { const k = Math.min(1, (mag - 0.18) / 0.72) / mag; ax *= k; ay *= k; }
      if (b(14)) ax = -1; if (b(15)) ax = 1; if (b(12)) ay = -1; if (b(13)) ay = 1;
      const c = d.cur;
      c.mx = ax; c.mz = ay;
      c.pass = b(0); c.tackle = b(1); c.shoot = b(2); c.lob = b(3);
      c.sprint = b(7) || b(5) || b(10); c.cmd = b(4) || b(6);
      c.start = b(9); c.back = b(8);
      c.left = ax < -0.6; c.right = ax > 0.6; c.up = ay < -0.6; c.down = ay > 0.6;
    }
    // touch
    const t = this.touch, ts = this.touchState;
    t.cur.mx = ts.mx; t.cur.mz = ts.mz;
    for (const k in ts.btn) t.cur[k] = ts.btn[k];
  }

  _kb(d, map) {
    const c = d.cur;
    for (const code of this.keys) { const b = map[code]; if (b) c[b] = true; }
    for (const code of this.tapped) { const b = map[code]; if (b) c[b] = true; }
    let x = (c.right ? 1 : 0) - (c.left ? 1 : 0);
    let z = (c.down ? 1 : 0) - (c.up ? 1 : 0);
    if (x && z) { x *= Math.SQRT1_2; z *= Math.SQRT1_2; }
    c.mx = x; c.mz = z;
  }

  get(id) { return this.devices.get(id); }
  list() { return [...this.devices.values()].filter((d) => d.connected); }

  // menus: true if any device pressed b
  any(b) { for (const d of this.devices.values()) if (d.connected && d.pressed(b)) return d; return null; }

  bindTouch(root, stickEl) {
    this.touch.connected = true;
    const ts = this.touchState;
    const knob = stickEl.querySelector('i');
    let sid = null, cx = 0, cy = 0;
    const R = 60;
    stickEl.addEventListener('pointerdown', (e) => {
      sid = e.pointerId; const r = stickEl.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      stickEl.setPointerCapture(e.pointerId); move(e);
    });
    const move = (e) => {
      if (e.pointerId !== sid) return;
      let dx = e.clientX - cx, dy = e.clientY - cy; const m = Math.hypot(dx, dy);
      if (m > R) { dx *= R / m; dy *= R / m; }
      knob.style.transform = `translate(${dx}px,${dy}px)`;
      const n = Math.min(1, m / R);
      ts.mx = m > 8 ? (dx / (m || 1)) * n : 0; ts.mz = m > 8 ? (dy / (m || 1)) * n : 0;
    };
    const end = (e) => { if (e.pointerId !== sid) return; sid = null; ts.mx = ts.mz = 0; knob.style.transform = ''; };
    stickEl.addEventListener('pointermove', move);
    stickEl.addEventListener('pointerup', end); stickEl.addEventListener('pointercancel', end);
    for (const b of root.querySelectorAll('button[data-b]')) {
      const k = b.dataset.b;
      const on = (e) => { e.preventDefault(); if (k === 'sprint') { ts.btn.sprint = !ts.btn.sprint; b.classList.toggle('on', ts.btn.sprint); } else ts.btn[k] = true; };
      const off = (e) => { e.preventDefault(); if (k !== 'sprint') ts.btn[k] = false; };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off);
      b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
    }
  }
}
