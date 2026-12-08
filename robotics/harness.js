// Industrial dress pack: corrugated conduit held by clamps on the robot links.
// Physics model: each free span between two clamps is an elastic rod clamped in position AND direction
// (cubic Hermite = minimum-bending-energy approximation of the elastica) with a FIXED material length:
// the tangent strength is solved every frame so the arc length stays constant, so the conduit bulges when its
// clamps come together and straightens (and reports tension) when they separate. Gravity sag plus a
// damped spring on each span's inertia gives secondary motion. Samples are then pushed out of every
// collider (cylinders and boxes on the links) and out of the other conduits, and smoothed.
import * as THREE from 'three/webgpu';
import { DynamicTube } from './cables.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

// ribbed normal map for corrugated conduit (tangent space: v runs along the conduit)
let ribTex = null;
function ribNormalMap() {
  if (ribTex) return ribTex;
  const c = document.createElement('canvas'); c.width = 4; c.height = 64; const g = c.getContext('2d'), img = g.createImageData(4, 64);
  for (let y = 0; y < 64; y++) {
    const v = y / 64, dh = Math.sin(v * Math.PI * 2) * 0.85; // derivative of a smooth ridge profile
    const n = new THREE.Vector3(0, -dh, 1).normalize();
    for (let x = 0; x < 4; x++) { const k = (y * 4 + x) * 4; img.data[k] = (n.x * 0.5 + 0.5) * 255; img.data[k + 1] = (n.y * 0.5 + 0.5) * 255; img.data[k + 2] = (n.z * 0.5 + 0.5) * 255; img.data[k + 3] = 255; }
  }
  g.putImageData(img, 0, 0);
  ribTex = new THREE.CanvasTexture(c); ribTex.wrapS = ribTex.wrapT = THREE.RepeatWrapping; ribTex.colorSpace = THREE.NoColorSpace;
  return ribTex;
}
export function conduitMaterial(color = 0x121316, rough = 0.55) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.0, normalMap: ribNormalMap(), normalScale: new THREE.Vector2(1, 1) });
}

// colliders: { obj, kind:'cyl', axis:'y'|'z', r, y0, y1 } (axis segment in obj-local coords) or { obj, kind:'box', min:[..], max:[..] }
export class Harness {
  constructor(scene, { clamps, radius, material, pitch = 0.008, clampMat, samples = 34, colliders = [] }) {
    this.clamps = clamps; this.R = radius; this.pitch = pitch; this.colliders = colliders; this.samples = samples; this.others = [];
    scene.updateMatrixWorld(true);
    // clamp frames: Object3D on the link at p, local tangent t
    for (const c of clamps) {
      c.node = new THREE.Object3D(); c.node.position.fromArray(c.p); c.obj.add(c.node);
      c.tl = new THREE.Vector3().fromArray(c.t).normalize();
      c.tlIn = new THREE.Vector3().fromArray(c.tIn || c.t).normalize(); c.tlOut = new THREE.Vector3().fromArray(c.tOut || c.t).normalize();
      if (clampMat && c.mount !== false) c.obj.add(this.clampMesh(c, clampMat));
    }
    scene.updateMatrixWorld(true);
    this.spans = [];
    for (let i = 1; i < clamps.length; i++) {
      const a = clamps[i - 1], b = clamps[i], free = b.free !== false;
      const s = { a, b, free, n: free ? samples : 4, pts: [], k: 1, L0: 0, d: new THREE.Vector3(), dv: new THREE.Vector3(), mid: null, midV: new THREE.Vector3(), tension: 0 };
      for (let j = 0; j < s.n; j++) s.pts.push(new THREE.Vector3());
      if (free) { this.ends(s); s.L0 = this.hermite(s, 1, null) * (b.slack ?? 1.12); }
      this.spans.push(s);
    }
    this.total = this.spans.reduce((n, s) => n + s.n - 1, 1);
    this.pts = Array.from({ length: this.total }, () => new THREE.Vector3());
    this.tube = new DynamicTube(this.total, 14, radius, material);
    this.tube.withUV = true; this.tube.pitch = pitch;
    scene.add(this.tube.mesh);
    this.tension = 0;
  }
  clampMesh(c, mat) {
    // split ring around the conduit + a bracket down to the link surface
    const g = new THREE.Group(); g.position.fromArray(c.p);
    g.quaternion.setFromUnitVectors(Y, new THREE.Vector3().fromArray(c.t).normalize());
    const ring = new THREE.Mesh(new THREE.TorusGeometry(this.R + 0.0026, 0.0028, 10, 28).rotateX(Math.PI / 2), mat); g.add(ring);
    const ring2 = ring.clone(); ring2.position.y = 0.012; g.add(ring2);
    const so = c.standoff ?? 0.012, dir = new THREE.Vector3().fromArray(c.mount ?? [1, 0, 0]).normalize().applyQuaternion(g.quaternion.clone().invert());
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.024, so + this.R, 0.016), mat);
    bracket.quaternion.setFromUnitVectors(Y, dir); bracket.position.copy(dir).multiplyScalar((so + this.R) / 2 + this.R * 0.55); bracket.position.y += 0.006;
    g.add(bracket);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.024), mat);
    foot.quaternion.copy(bracket.quaternion); foot.position.copy(dir).multiplyScalar(so + this.R * 1.5); foot.position.y += 0.006; g.add(foot);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }
  ends(s) {
    s.p0 = s.a.node.getWorldPosition(s.p0 || new THREE.Vector3());
    s.p1 = s.b.node.getWorldPosition(s.p1 || new THREE.Vector3());
    s.t0 = (s.t0 || new THREE.Vector3()).copy(s.a.tlOut).transformDirection(s.a.obj.matrixWorld);
    s.t1 = (s.t1 || new THREE.Vector3()).copy(s.b.tlIn).transformDirection(s.b.obj.matrixWorld);
    s.chord = s.p0.distanceTo(s.p1);
  }
  // evaluate the Hermite curve with tangent strength k; writes into out (array) if given; returns length
  hermite(s, k, out) {
    const n = out ? s.n : 14, m = k * Math.max(s.chord, 0.02);
    let len = 0, px = 0, py = 0, pz = 0;
    for (let j = 0; j < n; j++) {
      const t = j / (n - 1), t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = (t3 - 2 * t2 + t) * m, h01 = -2 * t3 + 3 * t2, h11 = (t3 - t2) * m;
      const x = h00 * s.p0.x + h10 * s.t0.x + h01 * s.p1.x + h11 * s.t1.x;
      const y = h00 * s.p0.y + h10 * s.t0.y + h01 * s.p1.y + h11 * s.t1.y;
      const z = h00 * s.p0.z + h10 * s.t0.z + h01 * s.p1.z + h11 * s.t1.z;
      if (j) len += Math.hypot(x - px, y - py, z - pz);
      px = x; py = y; pz = z;
      if (out) out[j].set(x, y, z);
    }
    return len;
  }
  step(dt) {
    dt = Math.min(dt, 1 / 30);
    let tens = 0;
    for (const s of this.spans) {
      this.ends(s);
      if (!s.free) { for (let j = 0; j < s.n; j++) s.pts[j].copy(s.p0).lerp(s.p1, j / (s.n - 1)); continue; }
      // solve tangent strength so arc length == material length (bisection; length grows with k)
      const L = Math.max(s.L0, s.chord * 1.06); s.fed = L - s.L0;
      let lo = 0.05, hi = 3.2;
      if (this.hermite(s, lo, null) >= L) { s.k = lo; }
      else if (this.hermite(s, hi, null) <= L) { s.k = hi; }
      else { for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2; if (this.hermite(s, mid, null) < L) lo = mid; else hi = mid; } s.k = (lo + hi) / 2; }
      this.hermite(s, s.k, s.pts);
      s.tension = s.fed / s.L0; // fraction of the span pulled through the sliding clamp
      tens = Math.max(tens, s.tension);
      // secondary motion: the span's mass lags behind the acceleration of its midpoint
      const midNow = _v.copy(s.pts[s.n >> 1]);
      if (!s.mid) { s.mid = midNow.clone(); s.midVel = new THREE.Vector3(); }
      const vel = _w.copy(midNow).sub(s.mid).divideScalar(dt), acc = _q.copy(vel).sub(s.midVel).divideScalar(dt);
      s.midVel.copy(vel); s.mid.copy(midNow);
      acc.clampLength(0, 30);
      const om = 2 * Math.PI * 2.2, ze = 0.22, slackness = Math.max(0, 1 - s.chord / L);
      s.dv.addScaledVector(s.d, -om * om * dt).addScaledVector(s.dv, -2 * ze * om * dt).addScaledVector(acc, -dt * (0.25 + slackness));
      s.d.addScaledVector(s.dv, dt).clampLength(0, 0.05);
      const sag = 0.01 + 0.18 * slackness * s.L0;
      for (let j = 1; j < s.n - 1; j++) {
        const t = j / (s.n - 1), w = Math.sin(Math.PI * t), w2 = w * w;
        s.pts[j].addScaledVector(s.d, w2); s.pts[j].y -= sag * w2;
      }
    }
    this.tension = tens;
    this.resolve();
  }
  // collisions: links' solid volumes and other conduits; then smooth, twice
  resolve() {
    for (const c of this.colliders) { if (!c.inv) c.inv = new THREE.Matrix4(); c.inv.copy(c.obj.matrixWorld).invert(); }
    const R = this.R;
    for (let pass = 0; pass < 4; pass++) {
      for (const s of this.spans) {
        if (!s.free) continue;
        for (let j = 2; j < s.n - 2; j++) {
          const p = s.pts[j];
          for (const c of this.colliders) this.pushOut(p, c, R);
          for (const o of this.others) this.pushFrom(p, o, R);
        }
        if (pass < 3) for (let j = 2; j < s.n - 2; j++) { // Laplacian smoothing = bending stiffness
          const a = s.pts[j - 1], b = s.pts[j + 1];
          s.pts[j].lerp(_v.copy(a).add(b).multiplyScalar(0.5), 0.5);
        }
      }
    }
  }
  pushOut(p, c, R) {
    _v.copy(p).applyMatrix4(c.inv);
    if (c.kind === 'box') {
      const mn = c.min, mx = c.max;
      if (_v.x < mn[0] - R || _v.x > mx[0] + R || _v.y < mn[1] - R || _v.y > mx[1] + R || _v.z < mn[2] - R || _v.z > mx[2] + R) return;
      // push out through the nearest face
      const d = [_v.x - (mn[0] - R), (mx[0] + R) - _v.x, _v.y - (mn[1] - R), (mx[1] + R) - _v.y, _v.z - (mn[2] - R), (mx[2] + R) - _v.z];
      let k = 0; for (let i = 1; i < 6; i++) if (d[i] < d[k]) k = i;
      const ax = k >> 1, sign = k & 1 ? 1 : -1;
      _v.setComponent(ax, _v.getComponent(ax) + sign * d[k]);
    } else {
      const ax = c.axis === 'z' ? 'z' : 'y', o1 = ax === 'z' ? 'x' : 'x', o2 = ax === 'z' ? 'y' : 'z';
      if (_v[ax] < c.y0 - R || _v[ax] > c.y1 + R) return;
      const r = c.r + R, dist = Math.hypot(_v[o1], _v[o2]);
      if (dist >= r) return;
      // near an end cap and only slightly inside axially: push along the axis instead
      const capD = Math.min(_v[ax] - (c.y0 - R), (c.y1 + R) - _v[ax]);
      if (capD < r - dist) { _v[ax] = _v[ax] - (c.y0 - R) < (c.y1 + R) - _v[ax] ? c.y0 - R : c.y1 + R; }
      else if (dist < 1e-6) _v[o1] = r; else { _v[o1] *= r / dist; _v[o2] *= r / dist; }
    }
    p.copy(_v.applyMatrix4(c.obj.matrixWorld));
  }
  pushFrom(p, o, R) { // keep conduits from passing through each other
    const rr = R + o.R;
    for (let i = 0; i < o.pts.length; i += 1) {
      const q = o.pts[i], dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-12) continue;
      const d = Math.sqrt(d2), f = (rr - d) / d * 0.5;
      p.x += dx * f; p.y += dy * f; p.z += dz * f;
    }
  }
  render() {
    let k = 0;
    this.spans.forEach((s, i) => { for (let j = i ? 1 : 0; j < s.n; j++) this.pts[k++].copy(s.pts[j]); });
    this.tube.update(this.pts);
  }
}
