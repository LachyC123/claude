import * as THREE from 'three';

// The in-game hand: 21 joints, each bone re-posed every frame from the player's real fingers.
const F = (a, b, r) => ({ a, b, r: r * 0.9 });
const BONES = [
  F(0, 1, 0.0125), F(1, 2, 0.0115), F(2, 3, 0.0105), F(3, 4, 0.0092),
  F(5, 6, 0.0095), F(6, 7, 0.0086), F(7, 8, 0.0078),
  F(9, 10, 0.0098), F(10, 11, 0.0089), F(11, 12, 0.008),
  F(13, 14, 0.0092), F(14, 15, 0.0084), F(15, 16, 0.0076),
  F(17, 18, 0.0082), F(18, 19, 0.0074), F(19, 20, 0.0068),
  F(0, 5, 0.0115), F(0, 9, 0.0115), F(0, 13, 0.011), F(0, 17, 0.0115),
  F(5, 9, 0.0105), F(9, 13, 0.0105), F(13, 17, 0.01), F(1, 5, 0.0085),
];
const TIPS = [4, 8, 12, 16, 20];
const POSE_COL = { gun: 0x22e8ff, palm: 0x4d86ff, fist: 0xff9a22, none: 0x8fb4cc };
const QX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const Y = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), c = new THREE.Vector3(), col = new THREE.Color();

export class HandRig {
  constructor(camera, glowTex) {
    this.group = new THREE.Group(); camera.add(this.group);
    this.kick = 0; this.shield = 0; this.charge = 0;
    this.palmPos = new THREE.Vector3();

    this.armor = new THREE.MeshStandardMaterial({ color: 0x2a3350, metalness: 0.35, roughness: 0.4 });
    this.glow = new THREE.MeshStandardMaterial({ color: 0x05080c, emissive: 0x22e8ff, emissiveIntensity: 1.7, roughness: 0.5 });
    this.skin = new THREE.MeshStandardMaterial({ color: 0x161c30, metalness: 0.2, roughness: 0.6, side: THREE.DoubleSide });

    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), sph = new THREE.SphereGeometry(1, 12, 8);
    this.bones = BONES.map((b) => {
      const m = new THREE.Mesh(cyl, this.armor); m.frustumCulled = false; this.group.add(m); return m;
    });
    const radius = new Array(21).fill(0);
    for (const b of BONES) { radius[b.a] = Math.max(radius[b.a], b.r); radius[b.b] = Math.max(radius[b.b], b.r); }
    radius[0] = 0.017;
    this.joints = radius.map((r, i) => {
      const tip = TIPS.includes(i);
      const m = new THREE.Mesh(sph, tip ? this.armor : this.glow);
      m.scale.setScalar(r * (tip ? 1.0 : 1.14)); m.frustumCulled = false; this.group.add(m); return m;
    });

    // Palm plate, rebuilt from the knuckles each frame.
    this.palmGeo = new THREE.BufferGeometry();
    this.palmGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18), 3));
    this.palmGeo.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5]);
    this.palm = new THREE.Mesh(this.palmGeo, this.skin); this.palm.frustumCulled = false; this.group.add(this.palm);

    this.forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.036, 1, 12), this.armor);
    this.forearm.frustumCulled = false; this.group.add(this.forearm);
    this.cuff = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.004, 6, 20), this.glow);
    this.cuff.frustumCulled = false; this.group.add(this.cuff);

    const sprite = (color) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }));
      s.renderOrder = 5; this.group.add(s); return s;
    };
    this.muzzle = sprite(0x66f4ff);
    this.orb = sprite(0xffa030);

    this.shieldG = new THREE.Group(); this.group.add(this.shieldG);
    const hex = new THREE.CircleGeometry(0.17, 6);
    this.shieldMat = new THREE.MeshBasicMaterial({ color: 0x3f8cff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.shieldG.add(new THREE.Mesh(hex, this.shieldMat));
    this.shieldLine = new THREE.LineBasicMaterial({ color: 0x9fd0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.shieldG.add(new THREE.LineSegments(new THREE.EdgesGeometry(hex), this.shieldLine));
    const inner = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CircleGeometry(0.1, 6)), this.shieldLine);
    inner.rotation.z = Math.PI / 6; this.shieldG.add(inner);
    this.shieldFlash = 0;

    this.light = new THREE.PointLight(0x66f4ff, 0, 6, 2); this.group.add(this.light);
    this.group.visible = false;
  }

  update(hand, dt, charge) {
    const g = this.group, J = hand.joints;
    g.visible = hand.visible;
    if (!hand.visible) return;
    this.kick = Math.max(0, this.kick - dt * 9);
    g.position.set(0, this.kick * 0.012, this.kick * 0.03);
    g.rotation.x = this.kick * 0.06;

    for (let i = 0; i < BONES.length; i++) {
      const b = BONES[i], m = this.bones[i], A = J[b.a], B = J[b.b];
      dir.subVectors(B, A); const len = dir.length() || 1e-5;
      m.position.addVectors(A, B).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(Y, dir.divideScalar(len));
      m.scale.set(b.r, len, b.r);
    }
    for (let i = 0; i < 21; i++) this.joints[i].position.copy(J[i]);

    const p = this.palmGeo.attributes.position, order = [0, 1, 5, 9, 13, 17];
    for (let i = 0; i < 6; i++) p.setXYZ(i, J[order[i]].x, J[order[i]].y, J[order[i]].z);
    p.needsUpdate = true; this.palmGeo.computeVertexNormals();

    dir.subVectors(J[0], J[9]).normalize();
    this.forearm.position.copy(J[0]).addScaledVector(dir, 0.16);
    this.forearm.quaternion.setFromUnitVectors(Y, dir); this.forearm.scale.set(1, 0.3, 1);
    this.cuff.position.copy(J[0]).addScaledVector(dir, 0.025);
    this.cuff.quaternion.setFromUnitVectors(Y, dir).multiply(QX);

    col.setHex(POSE_COL[hand.pose] || POSE_COL.none);
    this.glow.emissive.lerp(col, 1 - Math.exp(-dt * 12));
    this.glow.emissiveIntensity = 1.5 + this.kick * 2 + charge * 2.5;

    const gun = hand.pose === 'gun';
    this.muzzle.position.copy(J[8]);
    this.muzzle.scale.setScalar(gun ? 0.035 + this.kick * 0.16 : 0.0001);
    this.light.position.copy(J[8]); this.light.intensity = this.kick * 3;

    c.copy(J[0]).add(J[5]).add(J[9]).add(J[17]).multiplyScalar(0.25);
    this.palmPos.copy(c);
    this.orb.position.copy(c);
    this.orb.scale.setScalar(charge > 0.01 ? 0.08 + charge * 0.3 + Math.sin(performance.now() * 0.03) * 0.012 * charge : 0.0001);

    this.shield += ((hand.pose === 'palm' ? 1 : 0) - this.shield) * (1 - Math.exp(-dt * 14));
    this.shieldFlash = Math.max(0, this.shieldFlash - dt * 4);
    this.shieldG.visible = this.shield > 0.02;
    this.shieldG.position.set(c.x, c.y + 0.03, c.z - 0.05);
    this.shieldG.scale.setScalar(this.shield * (1 + this.shieldFlash * 0.4));
    this.shieldG.rotation.z += dt * 0.6;
    this.shieldMat.opacity = 0.2 + this.shieldFlash * 0.6; this.shieldLine.opacity = 0.7 + this.shieldFlash * 0.3;
  }
}
