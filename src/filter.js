// One Euro filter: heavy smoothing when still, light smoothing when moving fast.
export class OneEuro {
  constructor(minCutoff = 1.5, beta = 0.05, dCutoff = 1) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    this.x = null; this.dx = 0;
  }
  reset() { this.x = null; this.dx = 0; }
  filter(x, dt) {
    if (this.x === null || dt <= 0) { this.x = x; return x; }
    const aD = alpha(this.dCutoff, dt);
    this.dx += aD * ((x - this.x) / dt - this.dx);
    const a = alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt);
    this.x += a * (x - this.x);
    return this.x;
  }
}
function alpha(cutoff, dt) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}
