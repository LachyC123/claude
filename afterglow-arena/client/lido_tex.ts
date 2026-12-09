// Seeded, hand-painted-looking canvas textures for THE LAST LIDO. Everything is deterministic.
import * as THREE from 'three';
import { PAL, canvasTex, css, rng } from './style';

type G = CanvasRenderingContext2D;
export const FONT = 'Impact, "Arial Black", "Helvetica Neue", Arial, sans-serif';

export function mixc(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255, br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
}
const sh = (c: number, f: number) => css(f <= 1 ? mixc(0x000000, c, f) : mixc(c, 0xffffff, f - 1));

function speckle(g: G, w: number, h: number, r: () => number, n: number, col: string, a = 0.08, s = 2) {
  g.fillStyle = col;
  for (let i = 0; i < n; i++) { g.globalAlpha = a * r(); g.fillRect(r() * w, r() * h, 1 + r() * s, 1 + r() * s); }
  g.globalAlpha = 1;
}
function stain(g: G, x: number, y: number, rad: number, col: string, a: number) {
  const gr = g.createRadialGradient(x, y, 0, x, y, rad);
  gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = a; g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.globalAlpha = 1;
}
function tiles(g: G, x0: number, y0: number, nx: number, ny: number, ts: number, base: number, r: () => number, chip = 0.03, grout = PAL.tealDark) {
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = r();
    let c = mixc(base, v < 0.5 ? PAL.tealPale : PAL.tealDark, Math.abs(v - 0.5) * 0.35);
    if (r() < chip) c = mixc(PAL.concrete, PAL.burgundyDeep, 0.25 + r() * 0.2);
    g.fillStyle = css(c);
    g.fillRect(x0 + i * ts, y0 + j * ts, ts, ts);
    // painted highlight on the upper-left of each tile
    g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x0 + i * ts + 1, y0 + j * ts + 1, ts - 2, Math.max(1, ts * 0.18));
  }
  g.strokeStyle = sh(grout, 0.75); g.lineWidth = 1; g.globalAlpha = 0.7;
  g.beginPath();
  for (let i = 0; i <= nx; i++) { g.moveTo(x0 + i * ts + 0.5, y0); g.lineTo(x0 + i * ts + 0.5, y0 + ny * ts); }
  for (let j = 0; j <= ny; j++) { g.moveTo(x0, y0 + j * ts + 0.5); g.lineTo(x0 + nx * ts, y0 + j * ts + 0.5); }
  g.stroke(); g.globalAlpha = 1;
}

/** Whole pool floor in plan (north at top): weathered pale-teal painted concrete with stains and patch repairs. */
export function texPoolFloor(wM: number, lM: number, rampV: number): THREE.CanvasTexture {
  const ppm = 36, W = Math.round(wM * ppm), H = Math.round(lM * ppm);
  return canvasTex(W, H, (g) => {
    const r = rng(77);
    g.fillStyle = css(0x6fb0ad); g.fillRect(0, 0, W, H);
    // broad brushy value variation
    for (let i = 0; i < 90; i++) stain(g, r() * W, r() * H, 60 + r() * 160, i % 3 === 0 ? '#9fd0c8' : i % 3 === 1 ? '#3f7f86' : '#57979a', 0.16);
    // poured-slab joints
    g.strokeStyle = 'rgba(20,40,60,0.35)'; g.lineWidth = 2; g.beginPath();
    for (let x = 3; x < wM; x += 3) { g.moveTo(x * ppm, 0); g.lineTo(x * ppm, H); }
    for (let y = 3; y < lM; y += 3) { g.moveTo(0, y * ppm); g.lineTo(W, y * ppm); }
    g.stroke();
    // faded lane lines
    for (let i = 1; i < 6; i++) { g.fillStyle = 'rgba(30,70,90,0.28)'; g.fillRect((i * W) / 6 - 5, ppm * 1.2, 10, H - ppm * 2.4); }
    // worn-through paint showing concrete, and squarer patch repairs
    for (let i = 0; i < 34; i++) {
      const x = r() * W, y = r() * H, n = 7 + ((r() * 5) | 0), rad = 14 + r() * 46;
      g.fillStyle = css(mixc(0x8f9aa0, 0x6f7f88, r())); g.globalAlpha = 0.75; g.beginPath();
      for (let k = 0; k < n; k++) { const a = (k / n) * 6.283, rr = rad * (0.55 + r() * 0.6); g.lineTo(x + Math.cos(a) * rr * 1.4, y + Math.sin(a) * rr); }
      g.closePath(); g.fill(); g.globalAlpha = 1;
    }
    for (let i = 0; i < 12; i++) { const x = r() * W, y = r() * H, pw = 30 + r() * 70, ph = 24 + r() * 50; g.fillStyle = css(mixc(0x86bdb6, 0x9aa7a6, r())); g.globalAlpha = 0.85; g.fillRect(x, y, pw, ph); g.globalAlpha = 1; g.strokeStyle = 'rgba(20,26,58,0.35)'; g.lineWidth = 1.5; g.strokeRect(x, y, pw, ph); }
    // rust / algae stains
    for (let i = 0; i < 22; i++) stain(g, r() * W, r() * H, 20 + r() * 60, i % 2 ? '#7a4a30' : '#2f5f50', 0.22);
    // cracks
    g.strokeStyle = 'rgba(20,26,58,0.5)'; g.lineWidth = 1.5;
    for (let i = 0; i < 16; i++) { g.beginPath(); let x = r() * W, y = r() * H; g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += (r() - 0.5) * 60; y += (r() - 0.3) * 50; g.lineTo(x, y); } g.stroke(); }
    // break line where the ramp begins + depth markings
    g.fillStyle = 'rgba(243,230,196,0.5)'; g.fillRect(0, rampV * H - 5, W, 10);
    g.save(); g.fillStyle = css(PAL.cream); g.globalAlpha = 0.42; g.textAlign = 'center'; g.font = `${ppm * 1.2}px ${FONT}`;
    g.fillText('2.4m', W * 0.2, H * 0.14); g.fillText('2.4m', W * 0.8, H * 0.14);
    g.fillText('1.2m', W * 0.2, rampV * H + (H - rampV * H) * 0.52); g.fillText('1.2m', W * 0.8, rampV * H + (H - rampV * H) * 0.52);
    g.font = `${ppm * 0.8}px ${FONT}`; g.fillText('SHALLOW', W * 0.5, H - ppm * 1.3);
    g.restore();
    // floor drains
    for (const [dx, dy] of [[0.5, 0.05], [0.14, 0.3], [0.86, 0.3], [0.5, rampV - 0.02]]) {
      const x = dx * W, y = dy * H;
      stain(g, x, y + 26, 80, '#3a2a22', 0.4);
      g.fillStyle = '#1b2233'; g.fillRect(x - 16, y - 10, 32, 20);
      g.fillStyle = '#7d868c'; for (let k = -12; k <= 12; k += 6) g.fillRect(x + k - 1, y - 8, 2, 16);
      g.strokeStyle = css(PAL.navy); g.lineWidth = 2; g.strokeRect(x - 16, y - 10, 32, 20);
    }
    // damp dark deep end, sand blown down the ramp
    for (let i = 0; i < 14; i++) stain(g, r() * W, H - r() * H * 0.22, 30 + r() * 70, '#d9c79c', 0.16);
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(20,26,58,0.3)'); gr.addColorStop(rampV, 'rgba(20,26,58,0.1)'); gr.addColorStop(1, 'rgba(20,26,58,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    speckle(g, W, H, r, 3000, '#0c1028', 0.18, 3);
  });
}

/** 2.4 m square of pool wall: small tile band at the waterline, painted concrete below. Repeats horizontally. */
export function texWallTile(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g, w, h) => {
    const r = rng(5);
    g.fillStyle = css(0x62a3a2); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) stain(g, r() * w, r() * h, 30 + r() * 60, i % 2 ? '#9fd0c8' : '#3f7f86', 0.2);
    for (let i = 0; i < 7; i++) { const x = r() * w, y = 40 + r() * 200, n = 8, rad = 8 + r() * 22; g.fillStyle = '#84929a'; g.globalAlpha = 0.7; g.beginPath(); for (let k = 0; k < n; k++) { const a = (k / n) * 6.283, rr = rad * (0.6 + r() * 0.6); g.lineTo(x + Math.cos(a) * rr * 1.5, y + Math.sin(a) * rr); } g.fill(); g.globalAlpha = 1; }
    tiles(g, 0, 0, 16, 2, 16, 0x4f8f92, r, 0.1, PAL.navy);
    for (let i = 0; i < 16; i++) if (i % 2) { g.fillStyle = 'rgba(243,230,196,0.55)'; g.fillRect(i * 16 + 1, 1, 14, 14); }
    g.fillStyle = 'rgba(20,26,58,0.5)'; g.fillRect(0, 32, w, 2);
    for (let i = 0; i < 10; i++) { const x = r() * w; const gr = g.createLinearGradient(0, 32, 0, 120 + r() * 120); gr.addColorStop(0, 'rgba(90,50,40,0.4)'); gr.addColorStop(1, 'rgba(90,50,40,0)'); g.fillStyle = gr; g.fillRect(x, 32, 3 + r() * 8, 220); }
    const gr = g.createLinearGradient(0, h * 0.5, 0, h); gr.addColorStop(0, 'rgba(12,16,40,0)'); gr.addColorStop(1, 'rgba(12,16,40,0.42)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 500, '#0c1028', 0.22);
  }, true);
}

/** small square mosaic (8 per metre) in creams and pale teals, with lost tesserae */
export function texMosaicSmall(): THREE.CanvasTexture {
  return canvasTex(128, 128, (g, w, h) => {
    const r = rng(15);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const v = r();
      g.fillStyle = css(v < 0.06 ? 0x8a9496 : v < 0.55 ? mixc(0xcfc6a8, 0xb9b294, r()) : mixc(0x86b8ae, 0x6aa39c, r()));
      g.fillRect(i * 16, j * 16, 16, 16); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(i * 16 + 1, j * 16 + 1, 14, 3);
    }
    g.strokeStyle = 'rgba(20,26,58,0.5)'; g.lineWidth = 1.5; g.beginPath();
    for (let i = 0; i <= 8; i++) { g.moveTo(i * 16, 0); g.lineTo(i * 16, h); g.moveTo(0, i * 16); g.lineTo(w, i * 16); }
    g.stroke();
    for (let i = 0; i < 4; i++) stain(g, r() * w, r() * h, 20 + r() * 30, '#3a2a22', 0.2);
  }, true);
}

export function texSlate(): THREE.CanvasTexture {
  return canvasTex(128, 128, (g, w, h) => {
    const r = rng(17);
    g.fillStyle = '#2a3048'; g.fillRect(0, 0, w, h);
    for (let j = 0; j < 8; j++) for (let i = -1; i < 8; i++) { g.fillStyle = css(mixc(0x3a4260, 0x555a70, r())); g.fillRect(i * 16 + (j % 2) * 8 + 1, j * 16 + 1, 14, 14); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(i * 16 + (j % 2) * 8 + 1, j * 16 + 12, 14, 2); }
    speckle(g, w, h, r, 200, '#8fcabd', 0.2);
  }, true);
}

/** chipped bullnose coping, repeats along u (4 stones) */
export function texCoping(): THREE.CanvasTexture {
  return canvasTex(256, 64, (g, w, h) => {
    const r = rng(9);
    for (let i = 0; i < 4; i++) {
      g.fillStyle = css(mixc(PAL.creamDark, PAL.concrete, 0.25 + r() * 0.25)); g.fillRect(i * 64, 0, 64, h);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(i * 64 + 2, 3, 60, 8);
      g.fillStyle = css(PAL.tealDark); g.fillRect(i * 64 + 4, h - 14, 56, 8);
      for (let k = 0; k < 4; k++) { g.fillStyle = css(k % 2 ? PAL.teal : PAL.creamDark); g.fillRect(i * 64 + 4 + k * 14, h - 14, 14, 8); }
      // chips bitten out of the pool edge
      if (r() < 0.75) { g.fillStyle = '#4a4c5c'; g.beginPath(); const cx = i * 64 + 10 + r() * 44, cw = 5 + r() * 12; g.moveTo(cx - cw, 0); g.lineTo(cx - cw * 0.3, 5 + r() * 9); g.lineTo(cx + cw * 0.5, 3 + r() * 6); g.lineTo(cx + cw, 0); g.fill(); }
      if (r() < 0.5) { g.strokeStyle = 'rgba(20,26,58,0.5)'; g.lineWidth = 1; g.beginPath(); let x = i * 64 + r() * 64, y = 0; g.moveTo(x, y); while (y < h) { x += (r() - 0.5) * 12; y += 8 + r() * 10; g.lineTo(x, y); } g.stroke(); }
      g.fillStyle = 'rgba(20,26,58,0.55)'; g.fillRect(i * 64, 0, 2, h);
    }
    speckle(g, w, h, r, 300, '#141a3a', 0.2);
  }, true);
}

export function texPaving(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g, w, h) => {
    const r = rng(21);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      g.fillStyle = css(mixc(0xc9bc9f, 0xa89f90, r() * 0.7)); g.fillRect(i * 128, j * 128, 128, 128);
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(i * 128 + 3, j * 128 + 3, 122, 10);
    }
    speckle(g, w, h, r, 1600, '#141a3a', 0.13, 3); speckle(g, w, h, r, 700, '#f3e6c4', 0.1, 2);
    for (let i = 0; i < 5; i++) stain(g, r() * w, r() * h, 20 + r() * 40, '#451628', 0.1);
    g.strokeStyle = 'rgba(20,26,58,0.45)'; g.lineWidth = 3; g.strokeRect(0, 0, 128, 128); g.strokeRect(128, 0, 128, 128); g.strokeRect(0, 128, 128, 128); g.strokeRect(128, 128, 128, 128);
  }, true);
}

export function texPlanks(seed = 31, base = 0x8d7460): THREE.CanvasTexture {
  return canvasTex(256, 256, (g, w, h) => {
    const r = rng(seed);
    for (let i = 0; i < 6; i++) {
      const x = (i * w) / 6;
      g.fillStyle = css(mixc(base, 0x5d5560, r() * 0.45)); g.fillRect(x, 0, w / 6 + 1, h);
      g.strokeStyle = 'rgba(20,26,58,0.16)'; g.lineWidth = 1;
      for (let k = 0; k < 5; k++) { const gx = x + 4 + r() * 34; g.beginPath(); g.moveTo(gx, 0); g.bezierCurveTo(gx + r() * 6 - 3, h * 0.3, gx + r() * 6 - 3, h * 0.6, gx, h); g.stroke(); }
      g.fillStyle = 'rgba(12,16,40,0.6)'; g.fillRect(x, 0, 2, h);
      g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(x + 2, 0, 3, h);
      const jy = r() * h; g.fillStyle = 'rgba(12,16,40,0.5)'; g.fillRect(x, jy, w / 6, 2);
      g.fillStyle = '#2a2d45'; g.fillRect(x + 8, jy + 6, 3, 3); g.fillRect(x + 30, jy + 6, 3, 3);
    }
    speckle(g, w, h, r, 500, '#0c1028', 0.2);
  }, true);
}

/** worn 90s arcade carpet, deliberately low contrast so characters pop */
export function texCarpet(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g, w, h) => {
    const r = rng(41);
    g.fillStyle = '#6b3a34'; g.fillRect(0, 0, w, h);
    const cols = [PAL.teal, PAL.mustard, PAL.coral, PAL.verdigris, PAL.sky];
    g.lineWidth = 3; g.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const x = r() * w, y = r() * h, c = css(cols[(r() * cols.length) | 0]), k = r();
      g.globalAlpha = 0.26; g.strokeStyle = c; g.fillStyle = c;
      for (const [ox, oy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
        g.save(); g.translate(x + ox, y + oy); g.rotate(r() * 6.3 * 0 + k * 6.3);
        if (k < 0.35) { g.beginPath(); g.moveTo(-8, 0); g.quadraticCurveTo(-3, -8, 2, 0); g.quadraticCurveTo(6, 7, 10, 0); g.stroke(); }
        else if (k < 0.65) { g.beginPath(); g.moveTo(0, -6); g.lineTo(6, 5); g.lineTo(-6, 5); g.closePath(); g.fill(); }
        else if (k < 0.85) { g.beginPath(); g.arc(0, 0, 4, 0, 6.3); g.fill(); }
        else { g.fillRect(-7, -2, 14, 4); }
        g.restore();
      }
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 8; i++) stain(g, r() * w, r() * h, 30 + r() * 40, '#141a3a', 0.25);
    speckle(g, w, h, r, 2500, '#0c1028', 0.3, 1);
  }, true);
}

/** interior/exterior painted wall: v=0 floor, v=1 top. Teal wainscot, copper dado, cream above. */
export function texPlaster(seed = 51, upper: number = PAL.creamDark, lower: number = PAL.tealDark): THREE.CanvasTexture {
  return canvasTex(256, 256, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = css(mixc(upper, 0x9a8f96, 0.25)); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 30; i++) stain(g, r() * w, r() * h * 0.7, 20 + r() * 60, i % 2 ? '#f3e6c4' : '#6a2337', 0.06);
    const wy = h * 0.7;
    g.fillStyle = css(mixc(lower, 0x30405a, 0.2)); g.fillRect(0, wy, w, h - wy);
    for (let i = 0; i < 8; i++) { g.fillStyle = 'rgba(12,16,40,0.3)'; g.fillRect(i * 32, wy, 2, h - wy); g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(i * 32 + 2, wy + 3, 28, 4); }
    g.fillStyle = css(mixc(PAL.copper, PAL.verdigris, 0.35)); g.fillRect(0, wy - 7, w, 7);
    g.fillStyle = 'rgba(12,16,40,0.55)'; g.fillRect(0, wy, w, 2); g.fillRect(0, wy - 8, w, 1.5);
    g.fillStyle = css(mixc(PAL.copper, PAL.verdigris, 0.5)); g.fillRect(0, 0, w, 9); g.fillStyle = 'rgba(12,16,40,0.5)'; g.fillRect(0, 9, w, 2);
    // drips under the top trim and scuffs along the skirting
    for (let i = 0; i < 7; i++) { const x = r() * w, gr = g.createLinearGradient(0, 10, 0, 60 + r() * 70); gr.addColorStop(0, 'rgba(95,174,154,0.35)'); gr.addColorStop(1, 'rgba(95,174,154,0)'); g.fillStyle = gr; g.fillRect(x, 10, 2 + r() * 5, 130); }
    const gr = g.createLinearGradient(0, h - 40, 0, h); gr.addColorStop(0, 'rgba(12,16,40,0)'); gr.addColorStop(1, 'rgba(12,16,40,0.45)'); g.fillStyle = gr; g.fillRect(0, h - 40, w, 40);
    g.strokeStyle = 'rgba(20,26,58,0.3)'; g.lineWidth = 1;
    for (let i = 0; i < 3; i++) { g.beginPath(); let x = r() * w, y = 12; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 22; y += 10 + r() * 18; g.lineTo(x, y); } g.stroke(); }
    speckle(g, w, h, r, 700, '#0c1028', 0.14);
  }, true);
}

export function texBrick(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g, w, h) => {
    const r = rng(61);
    g.fillStyle = '#2c2a44'; g.fillRect(0, 0, w, h);
    for (let j = 0; j < 16; j++) for (let i = -1; i < 8; i++) {
      const x = i * 32 + (j % 2) * 16, y = j * 16;
      g.fillStyle = css(mixc(0x6d4a58, r() < 0.5 ? 0x53466a : 0x7a5a52, r() * 0.6)); g.fillRect(x + 1, y + 1, 30, 14);
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x + 2, y + 2, 28, 3);
    }
    for (let i = 0; i < 12; i++) stain(g, r() * w, r() * h, 30 + r() * 50, i % 3 ? '#141a3a' : '#d9c79c', 0.12);
    speckle(g, w, h, r, 600, '#0c1028', 0.2);
  }, true);
}

export function texStripes(a: number, b: number, seed = 1): THREE.CanvasTexture {
  return canvasTex(128, 128, (g, w, h) => {
    const r = rng(seed * 7 + 3);
    for (let i = 0; i < 4; i++) { g.fillStyle = css(i % 2 ? a : b); g.fillRect(i * 32, 0, 32, h); g.fillStyle = 'rgba(12,16,40,0.35)'; g.fillRect(i * 32, 0, 1.5, h); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(i * 32 + 2, 0, 3, h); }
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(110,100,110,${0.15 + r() * 0.3})`; g.fillRect(r() * w, r() * h, 2 + r() * 5, 3 + r() * 14); }
    speckle(g, w, h, r, 400, '#0c1028', 0.18);
  }, true);
}

export function texFence(): THREE.CanvasTexture {
  return canvasTex(128, 256, (g, w, h) => {
    const r = rng(71);
    for (let i = 0; i < 4; i++) {
      g.fillStyle = css(mixc(0x55777d, 0x7a8288, r() * 0.7)); g.fillRect(i * 32, 0, 32, h);
      for (let k = 0; k < 9; k++) { g.fillStyle = `rgba(140,120,100,${0.2 + r() * 0.3})`; g.fillRect(i * 32 + 3 + r() * 24, r() * h, 2 + r() * 4, 6 + r() * 30); }
      g.fillStyle = 'rgba(12,16,40,0.75)'; g.fillRect(i * 32, 0, 3, h);
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(i * 32 + 3, 0, 3, h);
    }
    g.fillStyle = 'rgba(12,16,40,0.4)'; g.fillRect(0, 38, w, 7); g.fillRect(0, h - 50, w, 7);
    const gr = g.createLinearGradient(0, h - 50, 0, h); gr.addColorStop(0, 'rgba(12,16,40,0)'); gr.addColorStop(1, 'rgba(12,16,40,0.4)'); g.fillStyle = gr; g.fillRect(0, h - 50, w, 50);
  }, true);
}

export function texClapboard(tint: number, seed: number): THREE.CanvasTexture {
  return canvasTex(128, 128, (g, w, h) => {
    const r = rng(seed);
    for (let j = 0; j < 4; j++) {
      g.fillStyle = css(mixc(tint, 0x8a8490, 0.1 + r() * 0.2)); g.fillRect(0, j * 32, w, 32);
      g.fillStyle = 'rgba(12,16,40,0.45)'; g.fillRect(0, j * 32 + 29, w, 3); g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(0, j * 32, w, 3);
      for (let k = 0; k < 5; k++) { g.fillStyle = `rgba(200,190,170,${0.1 + r() * 0.2})`; g.fillRect(r() * w, j * 32 + 4 + r() * 20, 6 + r() * 20, 2 + r() * 3); }
    }
    speckle(g, w, h, r, 300, '#0c1028', 0.15);
  }, true);
}

export function texLockers(): THREE.CanvasTexture {
  return canvasTex(128, 256, (g, w, h) => {
    const r = rng(81);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const x = i * 64, y = j * 128;
      g.fillStyle = css(mixc(j ? 0x5c8a8c : 0x6a7f96, 0x8a7a70, r() * 0.3)); g.fillRect(x, y, 64, 128);
      g.strokeStyle = css(PAL.navy); g.lineWidth = 3; g.strokeRect(x + 2, y + 2, 60, 124);
      g.fillStyle = 'rgba(12,16,40,0.6)'; for (let k = 0; k < 4; k++) g.fillRect(x + 16, y + 16 + k * 7, 32, 3);
      g.fillStyle = css(PAL.brass); g.fillRect(x + 48, y + 66, 6, 10);
      g.fillStyle = css(PAL.cream); g.fillRect(x + 22, y + 50, 20, 11);
      g.fillStyle = css(PAL.navy); g.font = `10px ${FONT}`; g.textAlign = 'center'; g.fillText(String(11 + i + j * 2 + ((r() * 20) | 0)), x + 32, y + 59);
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x + 5, y + 5, 6, 118);
      if (r() < 0.6) stain(g, x + r() * 64, y + r() * 128, 14 + r() * 20, '#6a2337', 0.25);
    }
  }, true);
}

export function texConcrete(seed = 91, base = 0x8d8f9c): THREE.CanvasTexture {
  return canvasTex(128, 128, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = css(base); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) stain(g, r() * w, r() * h, 16 + r() * 40, i % 2 ? '#141a3a' : '#f3e6c4', 0.1);
    speckle(g, w, h, r, 900, '#0c1028', 0.18, 2);
  }, true);
}

export function texCopper(): THREE.CanvasTexture {
  return canvasTex(128, 128, (g, w, h) => {
    const r = rng(101);
    g.fillStyle = css(mixc(PAL.copper, 0x6b4a3a, 0.3)); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { const x = r() * w, gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(95,174,154,0.75)'); gr.addColorStop(0.4 + r() * 0.6, 'rgba(95,174,154,0)'); g.fillStyle = gr; g.fillRect(x, 0, 3 + r() * 10, h); }
    for (let i = 0; i < 10; i++) stain(g, r() * w, r() * h, 10 + r() * 22, '#8fcabd', 0.3);
    speckle(g, w, h, r, 500, '#0c1028', 0.2);
  }, true);
}

/** mosaic for the island top: a compass-sun readable from the balcony */
export function texMosaic(): THREE.CanvasTexture {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rng(111);
    g.fillStyle = css(0x6aa39c); g.fillRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    g.fillStyle = css(PAL.tealDark); g.beginPath(); g.arc(cx, cy, 225, 0, 6.3); g.fill();
    g.fillStyle = css(PAL.creamDark); g.beginPath(); g.arc(cx, cy, 205, 0, 6.3); g.fill();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, long = i % 2 === 0;
      g.fillStyle = css(long ? mixc(PAL.coral, 0x8a6a70, 0.35) : PAL.tealDark);
      g.beginPath(); g.moveTo(cx + Math.cos(a - 0.17) * 70, cy + Math.sin(a - 0.17) * 70); g.lineTo(cx + Math.cos(a) * (long ? 198 : 140), cy + Math.sin(a) * (long ? 198 : 140)); g.lineTo(cx + Math.cos(a + 0.17) * 70, cy + Math.sin(a + 0.17) * 70); g.closePath(); g.fill();
    }
    g.fillStyle = css(mixc(PAL.mustard, 0x9a8a70, 0.3)); g.beginPath(); g.arc(cx, cy, 72, 0, 6.3); g.fill();
    g.strokeStyle = css(PAL.navy); g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, 72, 0, 6.3); g.stroke(); g.beginPath(); g.arc(cx, cy, 205, 0, 6.3); g.stroke();
    // tessera grid + lost pieces
    g.strokeStyle = 'rgba(20,26,58,0.35)'; g.lineWidth = 1; g.beginPath();
    for (let i = 0; i <= 32; i++) { g.moveTo(i * 16, 0); g.lineTo(i * 16, h); g.moveTo(0, i * 16); g.lineTo(w, i * 16); }
    g.stroke();
    for (let i = 0; i < 60; i++) { g.fillStyle = r() < 0.5 ? '#585a68' : 'rgba(243,230,196,0.25)'; g.fillRect(((r() * 32) | 0) * 16, ((r() * 32) | 0) * 16, 16, 16); }
    for (let i = 0; i < 10; i++) stain(g, r() * w, r() * h, 30 + r() * 60, '#141a3a', 0.16);
  });
}

/** illustrated arcade cabinet side panels; three designs */
export function texSideArt(i: number): THREE.CanvasTexture {
  return canvasTex(128, 256, (g, w, h) => {
    const r = rng(200 + i * 13);
    const ink = css(PAL.navy);
    const bg = [0x35508a, 0x6a2337, 0x2f6f73][i % 3];
    g.fillStyle = css(bg); g.fillRect(0, 0, w, h);
    g.lineJoin = 'round';
    if (i % 3 === 0) { // SURF: sun rays + curling wave
      for (let k = 0; k < 9; k++) { g.fillStyle = css(k % 2 ? 0xd9a441 : 0xc97a4a); g.beginPath(); g.moveTo(64, 120); g.arc(64, 120, 200, Math.PI + (k * Math.PI) / 9, Math.PI + ((k + 1) * Math.PI) / 9); g.fill(); }
      g.fillStyle = css(PAL.cream); g.strokeStyle = ink; g.lineWidth = 4; g.beginPath(); g.arc(64, 120, 30, 0, 6.3); g.fill(); g.stroke();
      g.fillStyle = css(PAL.teal); g.beginPath(); g.moveTo(0, 256); g.lineTo(0, 170); g.bezierCurveTo(30, 120, 90, 110, 100, 150); g.bezierCurveTo(104, 175, 70, 175, 76, 155); g.bezierCurveTo(50, 165, 60, 200, 128, 196); g.lineTo(128, 256); g.fill(); g.stroke();
      g.fillStyle = css(PAL.cream); for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(20 + k * 14, 176 - Math.sin(k) * 30 + 30, 5, 0, 6.3); g.fill(); }
    } else if (i % 3 === 1) { // ASTRO: rocket + stars
      for (let k = 0; k < 30; k++) { g.fillStyle = css(PAL.cream); g.globalAlpha = 0.4 + r() * 0.5; g.fillRect(r() * w, r() * h, 2, 2); } g.globalAlpha = 1;
      g.fillStyle = css(PAL.mustard); g.strokeStyle = ink; g.lineWidth = 4; g.beginPath(); g.arc(96, 56, 22, 0, 6.3); g.fill(); g.stroke();
      g.save(); g.translate(56, 150); g.rotate(-0.5);
      g.fillStyle = css(PAL.coral); g.beginPath(); g.moveTo(-16, 40); g.lineTo(-34, 62); g.lineTo(-12, 56); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.moveTo(16, 40); g.lineTo(34, 62); g.lineTo(12, 56); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = css(PAL.cream); g.beginPath(); g.moveTo(0, -60); g.bezierCurveTo(26, -30, 22, 30, 16, 52); g.lineTo(-16, 52); g.bezierCurveTo(-22, 30, -26, -30, 0, -60); g.fill(); g.stroke();
      g.fillStyle = css(PAL.teal); g.beginPath(); g.arc(0, -8, 10, 0, 6.3); g.fill(); g.stroke();
      g.fillStyle = css(PAL.mustard); g.beginPath(); g.moveTo(-10, 54); g.lineTo(0, 92); g.lineTo(10, 54); g.closePath(); g.fill(); g.stroke();
      g.restore();
    } else { // ZAP: lightning + pinball
      for (let k = 0; k < 6; k++) { g.strokeStyle = css(k % 2 ? 0x3f8f8c : 0x285f66); g.lineWidth = 14; g.beginPath(); g.arc(64, 256, 40 + k * 40, Math.PI, 0); g.stroke(); }
      g.fillStyle = css(PAL.mustard); g.strokeStyle = ink; g.lineWidth = 4; g.beginPath(); g.moveTo(78, 14); g.lineTo(30, 110); g.lineTo(60, 110); g.lineTo(38, 190); g.lineTo(104, 84); g.lineTo(72, 84); g.lineTo(98, 14); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = css(0xb8bcc8); g.beginPath(); g.arc(88, 214, 24, 0, 6.3); g.fill(); g.stroke(); g.fillStyle = css(PAL.cream); g.beginPath(); g.arc(80, 206, 7, 0, 6.3); g.fill();
    }
    g.strokeStyle = css(PAL.cream); g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10); g.strokeStyle = ink; g.lineWidth = 2; g.strokeRect(9, 9, w - 18, h - 18);
    // wear: kicked lower edge, scratches; knock the saturation back so the room stays calm
    const gr = g.createLinearGradient(0, h - 70, 0, h); gr.addColorStop(0, 'rgba(12,16,40,0)'); gr.addColorStop(1, 'rgba(12,16,40,0.6)'); g.fillStyle = gr; g.fillRect(0, h - 70, w, 70);
    g.strokeStyle = 'rgba(243,230,196,0.25)'; g.lineWidth = 1; for (let k = 0; k < 12; k++) { const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r() * 26 - 13, y + r() * 26); g.stroke(); }
    g.fillStyle = 'rgba(60,62,90,0.28)'; g.fillRect(0, 0, w, h);
  });
}

/** split-flap digit cards 0-9 in one row */
export function texDigits(): THREE.CanvasTexture {
  return canvasTex(960, 160, (g, w, h) => {
    for (let i = 0; i < 10; i++) {
      const x = i * 96;
      g.fillStyle = '#10142c'; g.fillRect(x, 0, 96, h);
      g.fillStyle = '#1c2244'; g.fillRect(x + 4, 4, 88, h - 8);
      g.fillStyle = '#fff6dc'; g.font = `150px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(i), x + 48, h / 2 + 8);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 4, h / 2, 88, h / 2 - 4);
      g.fillStyle = '#0a0d20'; g.fillRect(x, h / 2 - 2, 96, 4);
      g.fillStyle = '#b5713c'; g.fillRect(x + 2, h / 2 - 7, 6, 14); g.fillRect(x + 88, h / 2 - 7, 6, 14);
    }
  });
}

export function texGlow(): THREE.CanvasTexture {
  return canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
}

// ------------------------------------------------------------------ sign atlas
export interface UV { u0: number; v0: number; u1: number; v1: number }
export class Atlas {
  readonly canvas: HTMLCanvasElement; readonly g: G; readonly tex: THREE.CanvasTexture;
  private x = 0; private y = 0; private rowH = 0;
  constructor(public w = 2048, public h = 1024) {
    this.canvas = document.createElement('canvas'); this.canvas.width = w; this.canvas.height = h;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
  }
  add(w: number, h: number, draw: (g: G, w: number, h: number) => void): UV {
    const pad = 2;
    if (this.x + w + pad > this.w) { this.x = 0; this.y += this.rowH + pad; this.rowH = 0; }
    if (this.y + h > this.h) { console.warn('lido atlas full'); return { u0: 0, v0: 0, u1: 0.01, v1: 0.01 }; }
    const g = this.g; g.save(); g.translate(this.x, this.y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); draw(g, w, h); g.restore();
    const uv = { u0: (this.x + 0.5) / this.w, u1: (this.x + w - 0.5) / this.w, v0: 1 - (this.y + h - 0.5) / this.h, v1: 1 - (this.y + 0.5) / this.h };
    this.x += w + pad; this.rowH = Math.max(this.rowH, h); this.tex.needsUpdate = true;
    return uv;
  }
}

/** painted sign board with ink border */
export function drawSign(g: G, w: number, h: number, text: string, bg: number, fg: number, o: { border?: number; worn?: number; sub?: string; size?: number } = {}) {
  const r = rng(text.length * 31 + w);
  g.fillStyle = css(bg); g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, 0, w, h * 0.3);
  g.strokeStyle = css(o.border ?? PAL.navy); g.lineWidth = Math.max(3, h * 0.07); g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth);
  let size = o.size ?? h * (o.sub ? 0.5 : 0.66);
  g.font = `${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const tw = g.measureText(text).width; if (tw > w * 0.84) { size *= (w * 0.84) / tw; g.font = `${size}px ${FONT}`; }
  const cy = o.sub ? h * 0.42 : h * 0.54;
  g.fillStyle = css(PAL.navy); g.fillText(text, w / 2 + size * 0.05, cy + size * 0.06);
  g.fillStyle = css(fg); g.fillText(text, w / 2, cy);
  if (o.sub) { g.font = `${h * 0.2}px ${FONT}`; g.fillStyle = css(fg); g.globalAlpha = 0.85; g.fillText(o.sub, w / 2, h * 0.8); g.globalAlpha = 1; }
  const worn = o.worn ?? 0.5;
  for (let i = 0; i < 40 * worn; i++) { g.fillStyle = `rgba(20,26,58,${0.1 + r() * 0.2})`; g.fillRect(r() * w, r() * h, 2 + r() * 8, 1 + r() * 3); }
  for (let i = 0; i < 4 * worn; i++) stain(g, r() * w, r() * h, h * (0.2 + r() * 0.4), '#451628', 0.18);
}

/** tiny attract-mode screens for the cabinets (drawn bright; the material dims them) */
export function drawScreen(g: G, w: number, h: number, i: number) {
  const r = rng(300 + i * 7);
  g.fillStyle = ['#0c1a3a', '#1a0c2a', '#06262a', '#20140c'][i % 4]; g.fillRect(0, 0, w, h);
  const cols = ['#7fe0d8', '#ffb07a', '#f3e6c4', '#e8755a', '#d9a441'];
  if (i % 4 === 0) { for (let k = 0; k < 5; k++) for (let j = 0; j < 3; j++) { g.fillStyle = cols[j]; g.fillRect(10 + k * 12, 8 + j * 9, 8, 5); } g.fillStyle = cols[2]; g.fillRect(w / 2 - 6, h - 10, 12, 4); g.fillRect(w / 2 - 1, h - 22, 2, 6); }
  else if (i % 4 === 1) { g.strokeStyle = cols[0]; g.lineWidth = 2; g.beginPath(); for (let k = 0; k <= 8; k++) { const y = h * 0.55 + k * k * 0.5; g.moveTo(0, y); g.lineTo(w, y); } for (let k = -6; k <= 6; k++) { g.moveTo(w / 2 + k * 4, h * 0.55); g.lineTo(w / 2 + k * 22, h); } g.stroke(); g.fillStyle = cols[1]; g.beginPath(); g.arc(w / 2, h * 0.5, 14, Math.PI, 0); g.fill(); }
  else if (i % 4 === 2) { g.fillStyle = cols[4]; for (let k = 0; k < 14; k++) g.fillRect(6 + r() * (w - 12), 6 + r() * (h - 12), 3, 3); g.fillStyle = cols[3]; g.beginPath(); g.arc(w * 0.4, h * 0.5, 9, 0.5, 5.8); g.lineTo(w * 0.4, h * 0.5); g.fill(); }
  else { g.fillStyle = cols[2]; g.font = `${h * 0.3}px ${FONT}`; g.textAlign = 'center'; g.fillText('INSERT', w / 2, h * 0.45); g.fillStyle = cols[1]; g.fillText('COIN', w / 2, h * 0.8); }
  g.fillStyle = 'rgba(0,0,0,0.22)'; for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
}
