import * as THREE from 'three';

const zee = new THREE.Vector3(0, 0, 1);
const yAxis = new THREE.Vector3(0, 1, 0);
const euler = new THREE.Euler();
const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -90deg about X
const yawQ = new THREE.Quaternion();
const fwd = new THREE.Vector3();

// Turns the phone's orientation sensor into the camera's look direction.
export class Gyro {
  constructor() { this.active = false; this.ev = null; this.offset = 0; this.needCenter = true; this.q = new THREE.Quaternion(); }

  async enable() {
    try {
      if (typeof DeviceOrientationEvent === 'undefined') return false;
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') return false;
      }
      window.addEventListener('deviceorientation', (e) => {
        if (e.alpha == null || e.beta == null) return;
        this.ev = e; this.active = true;
      });
      return true;
    } catch { return false; }
  }

  recenter() { this.needCenter = true; }

  apply(camera) {
    if (!this.active) return false;
    const d = Math.PI / 180, e = this.ev;
    const orient = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * d;
    euler.set(e.beta * d, e.alpha * d, -e.gamma * d, 'YXZ');
    this.q.setFromEuler(euler).multiply(q1).multiply(q0.setFromAxisAngle(zee, -orient));
    if (this.needCenter) {
      fwd.set(0, 0, -1).applyQuaternion(this.q);
      this.offset = -Math.atan2(-fwd.x, -fwd.z);
      this.needCenter = false;
    }
    camera.quaternion.copy(yawQ.setFromAxisAngle(yAxis, this.offset)).multiply(this.q);
    return true;
  }
}
