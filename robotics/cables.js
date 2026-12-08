// Elastic cables: position-based (Verlet) rope simulation with stretch, bending and collision,
// rendered as tubes updated in place every frame. Anchors follow any Object3D (e.g. robot links).
import * as THREE from 'three/webgpu';

const _a = new THREE.Vector3(), _b = new THREE.Vector3();

// A tube mesh whose centreline can be updated in place (parallel-transport frames, no reallocation).
export class DynamicTube {
  constructor(nPts, radial, radius, material) {
    this.n = nPts; this.r = radial; this.radius = radius;
    const pos = new Float32Array(nPts * (radial + 1) * 3), nor = new Float32Array(pos.length), uv = new Float32Array(nPts * (radial + 1) * 2), idx = [];
    for (let i = 0; i < nPts - 1; i++) for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.T = new THREE.Vector3(); this.Nm = new THREE.Vector3(1, 0, 0); this.B = new THREE.Vector3(); this.tmp = new THREE.Vector3();
  }
  update(pts) { // pts: array of Vector3 (length n)
    const { n, r, radius } = this, pos = this.mesh.geometry.attributes.position.array, nor = this.mesh.geometry.attributes.normal.array;
    const T = this.T, Nm = this.Nm, B = this.B, uv = this.mesh.geometry.attributes.uv.array; let arc = 0;
    for (let i = 0; i < n; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(n - 1, i + 1)];
      T.subVectors(p1, p0); if (T.lengthSq() < 1e-12) T.set(0, 1, 0); T.normalize();
      if (i === 0) { Nm.set(0, 1, 0); if (Math.abs(T.dot(Nm)) > 0.9) Nm.set(1, 0, 0); }
      Nm.addScaledVector(T, -Nm.dot(T)).normalize(); // transport previous normal onto the new tangent plane
      B.crossVectors(T, Nm);
      if (i) arc += pts[i].distanceTo(pts[i - 1]);
      for (let j = 0; j <= r; j++) {
        const a = j / r * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = (i * (r + 1) + j) * 3;
        const nx = Nm.x * c + B.x * s, ny = Nm.y * c + B.y * s, nz = Nm.z * c + B.z * s;
        nor[k] = nx; nor[k + 1] = ny; nor[k + 2] = nz;
        const ku = (i * (r + 1) + j) * 2; uv[ku] = j / r; uv[ku + 1] = arc / (this.pitch || 0.01);
        pos[k] = pts[i].x + nx * radius; pos[k + 1] = pts[i].y + ny * radius; pos[k + 2] = pts[i].z + nz * radius;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.normal.needsUpdate = true; this.mesh.geometry.attributes.uv.needsUpdate = true;
  }
}

// Rope between two anchors. slack > 1 gives a hanging loop; stiffness < 1 makes it stretch like rubber.
export class Cable {
  constructor(scene, { from, to, fromOffset = new THREE.Vector3(), toOffset = new THREE.Vector3(), segments = 24, slack = 1.12,
    radius = 0.008, material, stiffness = 0.85, bend = 0.12, coil = 0, coilRadius = 0.012, damping = 0.985 }) {
    Object.assign(this, { from, to, fromOffset, toOffset, segments, slack, stiffness, bend, coil, coilRadius, damping });
    this.p = []; this.prev = [];
    this.anchorA(_a); this.anchorB(_b);
    for (let i = 0; i <= segments; i++) { const v = _a.clone().lerp(_b, i / segments); this.p.push(v); this.prev.push(v.clone()); }
    this.rest = _a.distanceTo(_b) * slack / segments;
    this.restLength = this.rest * segments;
    const drawN = coil ? segments * 8 : segments + 1;
    this.draw = Array.from({ length: drawN }, () => new THREE.Vector3());
    this.tube = new DynamicTube(drawN, coil ? 6 : 8, radius, material);
    scene.add(this.tube.mesh);
    this.colliders = []; // { obj, inv: Matrix4 (world->local, updated by caller), r, h }
    this.tension = 0;
  }
  anchorA(out) { return this.from.localToWorld(out.copy(this.fromOffset)); }
  anchorB(out) { return this.to.localToWorld(out.copy(this.toOffset)); }
  step(dt, gravity = -9.81) {
    const { p, prev, segments } = this, g = gravity * dt * dt;
    this.anchorA(p[0]); this.anchorB(p[segments]);
    for (let i = 1; i < segments; i++) {
      const v = p[i], o = prev[i];
      const vx = (v.x - o.x) * this.damping, vy = (v.y - o.y) * this.damping, vz = (v.z - o.z) * this.damping;
      o.copy(v); v.x += vx; v.y += vy + g; v.z += vz;
    }
    for (let it = 0; it < 14; it++) {
      for (let i = 0; i < segments; i++) this.constrain(i, i + 1, this.rest, this.stiffness);
      for (let i = 0; i < segments - 1; i++) this.constrain(i, i + 2, this.rest * 2 * 0.985, this.bend);
      for (let i = 1; i < segments; i++) {
        const v = p[i];
        if (v.y < 0.01) v.y = 0.01;
        if (it < 10) continue; // collide on the last iterations only
        for (const c of this.colliders) {
          _b.copy(v).applyMatrix4(c.inv); // into the housing's frame (axis = local Z)
          if (Math.abs(_b.z) > c.h) continue;
          const d = Math.hypot(_b.x, _b.y);
          if (d >= c.r || d < 1e-6) continue;
          _b.x *= c.r / d; _b.y *= c.r / d; v.copy(_b.applyMatrix4(c.obj.matrixWorld));
        }
      }
    }
    let len = 0; for (let i = 0; i < segments; i++) len += p[i].distanceTo(p[i + 1]);
    this.tension = Math.max(0, len / this.restLength - 1); // > 0 means the rubber is stretched
  }
  constrain(i, j, rest, k) {
    const a = this.p[i], b = this.p[j];
    _a.subVectors(b, a); const d = _a.length(); if (d < 1e-9) return;
    const diff = (d - rest) / d * k;
    const pinA = i === 0, pinB = j === this.segments;
    if (pinA && pinB) return;
    if (pinA) b.addScaledVector(_a, -diff);
    else if (pinB) a.addScaledVector(_a, diff);
    else { a.addScaledVector(_a, diff * 0.5); b.addScaledVector(_a, -diff * 0.5); }
  }
  render() {
    const { p, draw, segments } = this;
    if (!this.coil) { for (let i = 0; i <= segments; i++) draw[i].copy(p[i]); this.tube.update(draw); return; }
    // coiled hose: a helix wound around the simulated centreline
    const n = draw.length, T = new THREE.Vector3(), Nm = new THREE.Vector3(0, 1, 0), B = new THREE.Vector3(), c = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      const u = k / (n - 1) * segments, i = Math.min(segments - 1, Math.floor(u)), f = u - i;
      c.copy(p[i]).lerp(p[i + 1], f);
      T.subVectors(p[i + 1], p[i]).normalize();
      if (k === 0 && Math.abs(T.dot(Nm)) > 0.9) Nm.set(1, 0, 0);
      Nm.addScaledVector(T, -Nm.dot(T)).normalize(); B.crossVectors(T, Nm);
      const ends = Math.min(1, Math.min(k, n - 1 - k) / 6); // straight tails at both ends
      const a = k / (n - 1) * this.coil * Math.PI * 2, r = this.coilRadius * ends;
      draw[k].copy(c).addScaledVector(Nm, Math.cos(a) * r).addScaledVector(B, Math.sin(a) * r);
    }
    this.tube.update(draw);
  }
}
