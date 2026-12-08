import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const v = new THREE.Vector3();

export class Hud {
  constructor(camera) {
    this.camera = camera;
    this.el = { hud: $('hud'), hp: $('hpfill'), score: $('score'), combo: $('combo'), wave: $('wave'), cross: $('cross'),
      banner: $('banner'), bMain: $('bannerMain'), bSub: $('bannerSub'), hint: $('hint'), vig: $('vignette'),
      cd: $('blastcd'), pops: $('popups'), arrows: $('arrows'), debug: $('debug') };
    this.chips = [...document.querySelectorAll('.chip')];
    this.arrows = Array.from({ length: 6 }, () => { const a = document.createElement('div'); a.className = 'arrow'; this.el.arrows.appendChild(a); return a; });
    this.bannerT = 0; this.lastPose = ''; this.lastCombo = 0;
  }

  show(on) { this.el.hud.classList.toggle('hidden', !on); }
  hp(v01) { this.el.hp.style.width = `${Math.max(0, v01) * 100}%`; this.el.vig.classList.toggle('low', v01 < 0.3 && v01 > 0); }
  score(n) { this.el.score.textContent = n.toLocaleString(); }
  wave(t) { this.el.wave.textContent = t; }
  hint(t) { if (this.el.hint.textContent !== t) this.el.hint.textContent = t; }

  combo(n, mult) {
    this.el.combo.textContent = n >= 2 ? `${n} COMBO  ×${mult}` : '';
    if (n > this.lastCombo) { this.el.combo.classList.remove('bump'); void this.el.combo.offsetWidth; this.el.combo.classList.add('bump'); }
    this.lastCombo = n;
  }

  banner(main, sub = '', dur = 2.2) { this.el.bMain.textContent = main; this.el.bSub.textContent = sub; this.el.banner.classList.add('on'); this.bannerT = dur; }

  damage() { const e = this.el.vig; e.classList.add('hit'); requestAnimationFrame(() => requestAnimationFrame(() => e.classList.remove('hit'))); }

  pose(p, cd01) {
    if (p !== this.lastPose) { this.lastPose = p; for (const c of this.chips) c.classList.toggle('on', c.dataset.pose === p); }
    this.el.cd.style.height = `${cd01 * 100}%`;
  }

  cross(aim, on, hot) {
    const c = this.el.cross;
    c.classList.toggle('on', on); c.classList.toggle('hot', hot);
    if (on) c.style.transform = `translate(${(aim.x + 1) / 2 * innerWidth}px,${(1 - aim.y) / 2 * innerHeight}px)`;
  }
  crossKick() { const c = this.el.cross; c.classList.remove('fire'); void c.offsetWidth; c.classList.add('fire'); }

  popup(world, text, color = '#fd4') {
    v.copy(world).project(this.camera);
    if (v.z > 1) return;
    const d = document.createElement('div'); d.className = 'pop'; d.textContent = text; d.style.color = color;
    d.style.transform = `translate(${(v.x + 1) / 2 * innerWidth}px,${(1 - v.y) / 2 * innerHeight}px) translate(-50%,-50%)`;
    this.el.pops.appendChild(d); setTimeout(() => d.remove(), 800);
  }

  // Red arrows at the screen edge for threats the player cannot see.
  threats(list) {
    let n = 0; const W = innerWidth, H = innerHeight;
    for (const e of list) {
      if (n >= this.arrows.length) break;
      v.copy(e.pos).applyMatrix4(this.camera.matrixWorldInverse);
      const behind = v.z > 0; const cx = v.x, cy = v.y;
      v.copy(e.pos).project(this.camera);
      if (!behind && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) continue;
      const ang = Math.atan2(cy, cx), co = Math.cos(ang), si = Math.sin(ang);
      const k = Math.min((W / 2 - 26) / Math.max(1e-3, Math.abs(co)), (H / 2 - 60) / Math.max(1e-3, Math.abs(si)));
      const a = this.arrows[n++];
      a.style.display = 'block';
      a.style.transform = `translate(${W / 2 + co * k}px,${H / 2 - si * k}px) rotate(${-ang}rad)`;
    }
    for (; n < this.arrows.length; n++) this.arrows[n].style.display = 'none';
  }

  update(dt) {
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.el.banner.classList.remove('on'); }
  }
}
