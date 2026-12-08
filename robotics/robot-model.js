// AXIS-6 industrial arm: procedural, engineering-faithful geometry.
// Cast links (bevelled extrusions), machined joint housings with bolt circles, finned servo motors,
// a parallel gripper, and a full joint drive inside each axis for the exploded "anatomy" view.
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { JOINTS, N } from './robot.js';

const OFF = JOINTS.map(j => new THREE.Vector3(...j.off));

// ---------- materials ----------
function noiseTex(size = 256, lo = 150, hi = 215, seed = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  const img = g.createImageData(size, size); let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < size * size; i++) { const v = lo + (hi - lo) * (0.6 * rnd() + 0.4 * rnd()); img.data.set([v, v, v, 255], i * 4); }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); return t;
}
export function robotMaterials() {
  const grain = noiseTex();
  return {
    paint: new THREE.MeshPhysicalMaterial({ color: 0xe6e4df, roughness: 0.42, metalness: 0.0, clearcoat: 0.3, clearcoatRoughness: 0.5 }),
    alu: new THREE.MeshPhysicalMaterial({ color: 0xc9cdd3, metalness: 1.0, roughness: 0.3, roughnessMap: grain }),
    anod: new THREE.MeshStandardMaterial({ color: 0x24262c, metalness: 0.75, roughness: 0.36, roughnessMap: grain }),
    steel: new THREE.MeshStandardMaterial({ color: 0xa4a9b0, metalness: 1.0, roughness: 0.24 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.7 }),
    accent: new THREE.MeshStandardMaterial({ color: 0xff6b4a, metalness: 0.4, roughness: 0.35 }),
    led: new THREE.MeshBasicMaterial({ color: new THREE.Color('#19d3c5').multiplyScalar(2.2) }),
    copper: new THREE.MeshStandardMaterial({ color: 0xc8753f, metalness: 1.0, roughness: 0.32 }),
    lam: new THREE.MeshStandardMaterial({ color: 0x3a3d44, metalness: 0.85, roughness: 0.45 }),
    friction: new THREE.MeshStandardMaterial({ color: 0x5a3b2e, roughness: 0.9 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xdfe8ef, metalness: 0, roughness: 0.08, transmission: 0.0, transparent: true, opacity: 0.55 }),
  };
}

// ---------- helpers ----------
export const shadowed = m => { m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return m; };
const M = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m; };
// lathe around Z with chamfered edges
function housingGeo(R, L, c = 0.012, seg = 64) {
  const h = L / 2, pts = [[0, -h], [R - c, -h], [R, -h + c], [R, h - c], [R - c, h], [0, h]].map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(pts, seg).rotateX(Math.PI / 2);
}
function ringGeo(R0, R1, t, seg = 64) { // annulus with thickness, around Z
  const s = new THREE.Shape(); s.absarc(0, 0, R0, 0, Math.PI * 2, false);
  const hole = new THREE.Path(); hole.absarc(0, 0, R1, 0, Math.PI * 2, true); s.holes.push(hole);
  return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: seg }).translate(0, 0, -t / 2);
}
function boltRing(parent, n, r, y, mat) { const b = boltCircle(n, r, 0, mat, 0.006); b.rotation.x = -Math.PI / 2; b.position.y = y + 0.003; parent.add(b); return b; }
function boltCircle(n, r, z, mat, size = 0.0065) {
  const geo = new THREE.CylinderGeometry(size, size, size * 0.9, 6).rotateX(Math.PI / 2);
  const im = new THREE.InstancedMesh(geo, mat, n); const d = new THREE.Object3D();
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; d.position.set(Math.cos(a) * r, Math.sin(a) * r, z); d.rotation.set(0, 0, a); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }
  im.castShadow = true; return im;
}
// tapered "cast" link outline in the XY plane from y=0 (radius r0) to y=len (radius r1), extruded along Z
function castLink(r0, r1, len, t, bevel = 0.014) {
  const s = new THREE.Shape();
  s.moveTo(r0, 0); s.lineTo(r1, len); s.absarc(0, len, r1, 0, Math.PI, false); s.lineTo(-r0, 0); s.absarc(0, 0, r0, Math.PI, Math.PI * 2, false);
  const d = Math.max(0.001, t - 2 * bevel);
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 40 }).translate(0, 0, -d / 2);
}
function coverPlate(r0, r1, len, inset, t) {
  const s = new THREE.Shape(), a = r0 - inset, b = r1 - inset, y0 = r0 * 0.9, y1 = len - r1 * 0.9;
  s.moveTo(a, y0); s.lineTo(b, y1); s.absarc(0, y1, b, 0, Math.PI, false); s.lineTo(-a, y0); s.absarc(0, y0, a, Math.PI, Math.PI * 2, false);
  return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 32 });
}
function finnedMotor(R, L, mats) {
  const g = new THREE.Group();
  g.add(M(housingGeo(R * 0.86, L, 0.006), mats.anod));
  const fins = 18, fin = new THREE.BoxGeometry(R * 0.28, 0.004, L * 0.86), im = new THREE.InstancedMesh(fin, mats.anod, fins), d = new THREE.Object3D();
  for (let i = 0; i < fins; i++) { const a = i / fins * Math.PI * 2; d.position.set(Math.cos(a) * R * 0.92, Math.sin(a) * R * 0.92, 0); d.rotation.set(0, 0, a); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }
  im.castShadow = true; g.add(im);
  g.add(M(housingGeo(R * 0.5, 0.012, 0.003), mats.alu, 0, 0, -L / 2 - 0.006));
  g.add(M(new THREE.BoxGeometry(R * 0.7, R * 0.5, L * 0.5), mats.anod, 0, R * 0.95, 0)); // connector block
  g.add(M(new THREE.CylinderGeometry(R * 0.12, R * 0.12, R * 0.3, 16), mats.steel, 0, R * 1.32, 0));
  return g;
}
function nameplate() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160; const g = c.getContext('2d');
  g.fillStyle = '#1d1f24'; g.fillRect(0, 0, 512, 160); g.strokeStyle = '#6b7079'; g.lineWidth = 3; g.strokeRect(6, 6, 500, 148);
  g.fillStyle = '#e6e4df'; g.font = '700 46px "Space Grotesk", sans-serif'; g.fillText('AXIS-6', 26, 64);
  g.fillStyle = '#ff6b4a'; g.fillRect(212, 34, 4, 34);
  g.fillStyle = '#9aa0a8'; g.font = '500 20px "JetBrains Mono", monospace'; g.fillText('6-AXIS ARTICULATED ROBOT', 232, 58);
  g.fillText('PAYLOAD 6 kg   REACH 1430 mm', 26, 108); g.fillText('IP54   48 VDC   GRIDtRAVELER LABS', 26, 138);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function encoderTex() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.fillStyle = 'rgba(220,232,240,0.15)'; g.beginPath(); g.arc(256, 256, 256, 0, 7); g.fill();
  g.translate(256, 256);
  for (let ring = 0; ring < 3; ring++) { const n = [256, 128, 64][ring], r0 = 240 - ring * 26;
    for (let i = 0; i < n; i++) { if (ring === 0 || (i * 7 + ring) % 3) { g.rotate(Math.PI * 2 / n); g.fillStyle = '#20242a'; g.fillRect(r0 - 18, -1.4, 18, 2.8); } else g.rotate(Math.PI * 2 / n); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------- joint drive (for the exploded view) ----------
// Built along local +Z; parts are stacked from the housing outward when exploded.
const PART_INFO = {
  cover: ['Machined cover', 'Seals the drive (IP54). Removing it is step one of any joint service.'],
  bearing: ['Cross-roller bearing', 'Carries radial, axial and tilting loads at once, so the arm stays rigid under payload.'],
  gear: ['Strain-wave gear · 100:1', 'Zero-backlash reduction: multiplies motor torque about 100× for precise, repeatable motion.'],
  brake: ['Spring-applied brake', 'Locks the joint whenever power is lost. A key safety component to test during maintenance.'],
  motor: ['Servo motor (PMSM)', 'A permanent-magnet synchronous motor. The servo drive switches its current thousands of times a second.'],
  encoder: ['Absolute encoder', 'Reads the exact joint angle, even after power-up. This is how the robot knows its pose.'],
};
function jointDrive(R, mats, encTex) {
  const g = new THREE.Group(), parts = [];
  const add = (key, obj) => { obj.userData.key = key; g.add(obj); parts.push(obj); return obj; };
  // bearing: outer ring + rollers
  { const b = new THREE.Group(); b.add(M(ringGeo(R * 0.92, R * 0.74, 0.03), mats.steel));
    const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(R * 0.05, R * 0.05, R * 0.08, 10), mats.steel, 28), d = new THREE.Object3D();
    for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; d.position.set(Math.cos(a) * R * 0.7, Math.sin(a) * R * 0.7, 0); d.rotation.set(i % 2 ? 0.8 : -0.8, 0, a); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }
    b.add(im); add('bearing', b); }
  // strain-wave gear: circular spline with teeth + flexspline cup + elliptical wave generator
  { const gg = new THREE.Group(); gg.add(M(ringGeo(R * 0.86, R * 0.66, 0.034), mats.steel));
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(R * 0.05, R * 0.03, 0.032), mats.steel, 72), d = new THREE.Object3D();
    for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2; d.position.set(Math.cos(a) * R * 0.645, Math.sin(a) * R * 0.645, 0); d.rotation.set(0, 0, a); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }
    gg.add(im);
    gg.add(M(new THREE.CylinderGeometry(R * 0.6, R * 0.6, 0.05, 48, 1, true).rotateX(Math.PI / 2), mats.alu, 0, 0, -0.012));
    const wg = M(new THREE.CylinderGeometry(R * 0.44, R * 0.44, 0.03, 48).rotateX(Math.PI / 2), mats.anod); wg.scale.set(1.14, 0.9, 1); gg.add(wg);
    add('gear', gg); }
  // brake: friction disc + steel armature plate
  { const b = new THREE.Group(); b.add(M(ringGeo(R * 0.62, R * 0.2, 0.012), mats.friction, 0, 0, 0.008)); b.add(M(ringGeo(R * 0.64, R * 0.2, 0.008), mats.steel, 0, 0, -0.006)); add('brake', b); }
  // motor: laminated stator, copper end windings, rotor shaft
  { const m = new THREE.Group(); m.add(M(ringGeo(R * 0.66, R * 0.36, 0.06), mats.lam));
    for (const z of [-0.036, 0.036]) m.add(M(new THREE.TorusGeometry(R * 0.5, R * 0.09, 10, 40), mats.copper, 0, 0, z));
    m.add(M(new THREE.CylinderGeometry(R * 0.3, R * 0.3, 0.07, 32).rotateX(Math.PI / 2), mats.anod));
    m.add(M(new THREE.CylinderGeometry(R * 0.07, R * 0.07, 0.14, 16).rotateX(Math.PI / 2), mats.steel));
    add('motor', m); }
  // encoder: glass code disc + read head
  { const e = new THREE.Group();
    e.add(M(new THREE.CylinderGeometry(R * 0.5, R * 0.5, 0.004, 64).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: encTex, transparent: true, roughness: 0.15, metalness: 0.2 })));
    e.add(M(new THREE.BoxGeometry(R * 0.2, R * 0.16, 0.02), mats.anod, R * 0.42, 0, 0.012)); add('encoder', e); }
  parts.forEach(p => p.visible = false);
  return { g, parts };
}

// ---------- the arm ----------
export function buildRobot(scene, mats = robotMaterials()) {
  const enc = encoderTex();
  const links = []; let parent = scene;
  for (let i = 0; i < N; i++) { const g = new THREE.Group(); g.position.copy(OFF[i]); parent.add(g); links.push(g); parent = g; }
  const [L1, L2, L3, L4, L5, L6] = links;
  const explodables = []; // { obj, dir (local), dist }
  const drives = [];      // { drive, cover, R, L, axisGroup }
  const anchors = {};

  // base (static): square foot plate with anchor bolts, pedestal, connector panel, nameplate
  const base = new THREE.Group(); scene.add(base);
  { const plate = M(new THREE.BoxGeometry(0.56, 0.028, 0.56), mats.anod, 0, 0.014, 0); base.add(plate);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      base.add(M(new THREE.CylinderGeometry(0.016, 0.016, 0.014, 6), mats.steel, sx * 0.235, 0.035, sz * 0.235));
      base.add(M(new THREE.CylinderGeometry(0.024, 0.024, 0.004, 24), mats.steel, sx * 0.235, 0.0295, sz * 0.235));
    } }
  base.add(M(new THREE.LatheGeometry([[0, 0.028], [0.25, 0.028], [0.25, 0.042], [0.215, 0.07], [0.205, 0.13], [0, 0.13]].map(([r, y]) => new THREE.Vector2(r, y)), 64), mats.paint));
  base.add(M(new THREE.BoxGeometry(0.08, 0.075, 0.15), mats.anod, -0.235, 0.088, 0));
  for (const z of [-0.04, 0.04]) base.add(M(new THREE.CylinderGeometry(0.018, 0.018, 0.04, 20).rotateZ(Math.PI / 2), mats.steel, -0.285, 0.088, z));
  { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.05), new THREE.MeshStandardMaterial({ map: nameplate(), roughness: 0.4, metalness: 0.3 }));
    p.position.set(0.2085, 0.1, 0); p.rotation.y = Math.PI / 2; base.add(p); }

  // J1 carousel: rotating drum, side tower carrying the shoulder, counterbalance bracket
  L1.add(M(new THREE.LatheGeometry([[0, 0.131], [0.2, 0.131], [0.2, 0.165], [0, 0.165]].map(([r, y]) => new THREE.Vector2(r, y)), 64), mats.anod));
  L1.add(M(new THREE.LatheGeometry([[0, 0.165], [0.192, 0.165], [0.188, 0.2], [0.17, 0.27], [0.13, 0.3], [0, 0.3]].map(([r, y]) => new THREE.Vector2(r, y)), 64), mats.paint));
  boltRing(L1, 16, 0.18, 0.166, mats.steel);
  { const t = M(castLink(0.15, 0.15, 0.2, 0.1, 0.018), mats.paint); t.position.set(0, 0.2, -0.13); L1.add(t); } // side tower (z -0.18..-0.08)
  { const b = M(new RoundedBoxGeometry(0.07, 0.07, 0.12, 3, 0.012), mats.paint); b.position.set(-0.175, 0.245, 0.135); L1.add(b); }
  const cbPivotL1 = new THREE.Vector3(-0.2, 0.245, 0.205);
  L1.add(M(new THREE.CylinderGeometry(0.014, 0.014, 0.05, 20).rotateX(Math.PI / 2), mats.steel, cbPivotL1.x, cbPivotL1.y, cbPivotL1.z - 0.01));
  explodables.push({ obj: L1, dir: new THREE.Vector3(0, 1, 0), dist: 0.06 });

  // joint housing + drive at a Z-axis joint (motor optional: wrist motors sit in the forearm pack)
  function zJoint(link, R, L, motorR, motorL) {
    const hg = new THREE.Group(); link.add(hg);
    hg.add(M(housingGeo(R, L), mats.paint));
    const cover = new THREE.Group();
    cover.add(M(housingGeo(R * 0.78, 0.014, 0.004), mats.alu, 0, 0, 0));
    cover.add(boltCircle(10, R * 0.68, 0.008, mats.steel));
    cover.add(M(ringGeo(R * 0.83, R * 0.8, 0.006), mats.anod, 0, 0, 0.001));
    cover.add(M(housingGeo(R * 0.22, 0.01, 0.003), mats.anod, 0, 0, 0.0115));
    cover.position.z = L / 2 + 0.004; hg.add(cover);
    const back = new THREE.Group(); back.add(M(housingGeo(R * 0.78, 0.014, 0.004), mats.alu)); back.add(boltCircle(10, R * 0.68, -0.008, mats.steel)); back.position.z = -L / 2 - 0.004; hg.add(back);
    let motor = null;
    if (motorR) { motor = finnedMotor(motorR, motorL, mats); motor.position.z = -L / 2 - motorL / 2 - 0.012; hg.add(motor); }
    const d = jointDrive(R, mats, enc); hg.add(d.g);
    drives.push({ drive: d, cover, R, L, hg, motor });
    return hg;
  }
  // shoulder J2 + upper arm with counterbalance bracket
  zJoint(L2, 0.135, 0.3, 0.085, 0.13);
  L2.add(M(castLink(0.13, 0.1, 0.6, 0.15), mats.paint));
  for (const z of [-1, 1]) { const c = M(coverPlate(0.13, 0.1, 0.6, 0.032, 0.004), mats.paint); c.position.z = z * 0.0752; if (z < 0) c.rotation.y = Math.PI; L2.add(c); }
  { const b = M(new RoundedBoxGeometry(0.055, 0.055, 0.12, 3, 0.01), mats.paint); b.position.set(-0.11, 0.17, 0.135); L2.add(b); }
  const cbPivotL2 = new THREE.Vector3(-0.11, 0.17, 0.205);
  L2.add(M(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 20).rotateX(Math.PI / 2), mats.steel, cbPivotL2.x, cbPivotL2.y, cbPivotL2.z - 0.01));
  explodables.push({ obj: L2, dir: new THREE.Vector3(0, 1, 0), dist: 0.1 });
  // gas-spring counterbalance: body on the carousel, rod on the upper arm; re-aimed every pose
  const cbBody = new THREE.Group(); cbBody.position.copy(cbPivotL1); L1.add(cbBody);
  cbBody.add(M(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 32), mats.anod, 0, 0.12, 0));
  cbBody.add(M(new THREE.CylinderGeometry(0.033, 0.033, 0.018, 32), mats.alu, 0, 0.022, 0));
  cbBody.add(M(new THREE.CylinderGeometry(0.033, 0.033, 0.014, 32), mats.alu, 0, 0.218, 0));
  cbBody.add(M(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 24).rotateX(Math.PI / 2), mats.alu));
  const cbRod = new THREE.Group(); cbRod.position.copy(cbPivotL2); L2.add(cbRod);
  cbRod.add(M(new THREE.CylinderGeometry(0.011, 0.011, 0.24, 20), mats.steel, 0, 0.12, 0));
  cbRod.add(M(new THREE.CylinderGeometry(0.018, 0.018, 0.026, 24).rotateX(Math.PI / 2), mats.alu));

  // elbow J3 + rear motor pack (J4, J5, J6 drive motors live here, counterweighting the forearm)
  zJoint(L3, 0.112, 0.26, 0.07, 0.11);
  // side casting beside the upper arm (z +0.09..0.16) so the motor pack can swing past it at any angle
  { const c = M(castLink(0.1, 0.085, 0.3, 0.072).translate(0, -0.2, 0), mats.paint); c.position.z = 0.125; L3.add(c); }
  L3.add(M(new RoundedBoxGeometry(0.16, 0.09, 0.2, 3, 0.02), mats.paint, 0, 0.16, 0.05));
  L3.add(M(new RoundedBoxGeometry(0.19, 0.016, 0.085, 2, 0.004), mats.anod, 0, -0.275, 0.125));
  for (const x of [-0.052, 0, 0.052]) {
    const mo = finnedMotor(0.03, 0.085, mats); mo.rotation.x = Math.PI / 2; mo.position.set(x, -0.33, 0.125); L3.add(mo);
  }
  explodables.push({ obj: L3, dir: new THREE.Vector3(0, 1, 0), dist: 0.12 });

  // J4 roll: slim forearm tube ending in the wrist fork
  L4.add(M(new THREE.CylinderGeometry(0.081, 0.081, 0.022, 48), mats.anod, 0, 0.0, 0));
  L4.add(M(new THREE.LatheGeometry([[0, 0.011], [0.068, 0.011], [0.066, 0.06], [0.056, 0.25], [0.05, 0.27], [0, 0.27]].map(([r, y]) => new THREE.Vector2(r, y)), 48), mats.paint));
  L4.add(M(new RoundedBoxGeometry(0.12, 0.05, 0.23, 3, 0.012), mats.paint, 0, 0.265, 0));
  for (const z of [-1, 1]) { const f = M(castLink(0.06, 0.08, 0.13, 0.018, 0.006), mats.paint); f.position.set(0, 0.25, z * 0.104); L4.add(f); }
  explodables.push({ obj: L4, dir: new THREE.Vector3(0, 1, 0), dist: 0.08 });

  // wrist J5 (motor in the rear pack, driven through the forearm)
  zJoint(L5, 0.07, 0.17, 0, 0);
  L5.add(M(new THREE.LatheGeometry([[0, 0.0], [0.058, 0.0], [0.055, 0.07], [0.05, 0.088], [0, 0.088]].map(([r, y]) => new THREE.Vector2(r, y)), 40), mats.paint));
  explodables.push({ obj: L5, dir: new THREE.Vector3(0, 1, 0), dist: 0.08 });

  // J6 flange, tool changer, parallel gripper (no coplanar faces anywhere: every touching part is offset)
  L6.add(M(new THREE.CylinderGeometry(0.05, 0.05, 0.022, 48), mats.alu, 0, 0.0, 0));
  { const b = boltCircle(6, 0.036, 0, mats.steel, 0.004); b.rotation.x = -Math.PI / 2; b.position.y = 0.0125; L6.add(b); }
  L6.add(M(new THREE.CylinderGeometry(0.046, 0.046, 0.012, 6), mats.anod, 0, 0.0165, 0));
  L6.add(M(new RoundedBoxGeometry(0.16, 0.05, 0.075, 3, 0.006), mats.anod, 0, 0.0475, 0));
  L6.add(M(new THREE.BoxGeometry(0.163, 0.004, 0.078), mats.led, 0, 0.0285, 0));
  L6.add(M(new THREE.BoxGeometry(0.15, 0.008, 0.02), mats.steel, 0, 0.0755, 0));
  L6.add(M(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 6).rotateZ(Math.PI / 2), mats.steel, -0.084, 0.045, 0)); // air fitting
  const fingers = [-1, 1].map(s => {
    const f = new THREE.Group();
    f.add(M(new THREE.BoxGeometry(0.02, 0.03, 0.05), mats.alu, 0, 0.0895, 0));
    f.add(M(new THREE.BoxGeometry(0.014, 0.085, 0.04), mats.alu, 0, 0.1355, 0));
    f.add(M(new THREE.BoxGeometry(0.004, 0.05, 0.036), mats.rubber, -s * 0.0092, 0.15, 0));
    f.position.x = s * 0.06; L6.add(f); return { f, s };
  });
  explodables.push({ obj: L6, dir: new THREE.Vector3(0, 1, 0), dist: 0.07 });

  // collision volumes (link-local) used by the cable dress pack
  const colliders = [
    { obj: base, kind: 'cyl', axis: 'y', r: 0.25, y0: 0, y1: 0.045 }, { obj: base, kind: 'cyl', axis: 'y', r: 0.215, y0: 0, y1: 0.13 },
    { obj: base, kind: 'box', min: [-0.31, 0.05, -0.08], max: [-0.19, 0.13, 0.08] },
    { obj: L1, kind: 'cyl', axis: 'y', r: 0.2, y0: 0.13, y1: 0.2 }, { obj: L1, kind: 'cyl', axis: 'y', r: 0.175, y0: 0.2, y1: 0.3 },
    { obj: L1, kind: 'box', min: [-0.16, 0.05, -0.19], max: [0.16, 0.56, -0.075] }, { obj: L1, kind: 'box', min: [-0.21, 0.21, 0.07], max: [-0.14, 0.28, 0.2] },
    { obj: L2, kind: 'cyl', axis: 'z', r: 0.137, y0: -0.16, y1: 0.16 }, { obj: L2, kind: 'cyl', axis: 'z', r: 0.09, y0: -0.31, y1: -0.15 },
    { obj: L2, kind: 'box', min: [-0.125, 0, -0.082], max: [0.125, 0.62, 0.082] }, { obj: L2, kind: 'box', min: [-0.14, 0.14, 0.07], max: [-0.08, 0.2, 0.2] },
    { obj: L3, kind: 'cyl', axis: 'z', r: 0.114, y0: -0.135, y1: 0.135 }, { obj: L3, kind: 'cyl', axis: 'z', r: 0.075, y0: -0.26, y1: -0.13 },
    { obj: L3, kind: 'box', min: [-0.1, -0.3, 0.087], max: [0.1, 0.185, 0.163] }, { obj: L3, kind: 'box', min: [-0.08, 0.115, -0.05], max: [0.08, 0.205, 0.15] }, { obj: L3, kind: 'box', min: [-0.09, -0.4, 0.085], max: [0.09, -0.27, 0.165] },
    { obj: L4, kind: 'cyl', axis: 'y', r: 0.068, y0: 0, y1: 0.27 }, { obj: L4, kind: 'box', min: [-0.062, 0.238, -0.117], max: [0.062, 0.292, 0.117] }, { obj: L4, kind: 'box', min: [-0.08, 0.25, 0.093], max: [0.08, 0.47, 0.115] }, { obj: L4, kind: 'box', min: [-0.08, 0.25, -0.115], max: [0.08, 0.47, -0.093] },
    { obj: L5, kind: 'cyl', axis: 'z', r: 0.072, y0: -0.095, y1: 0.095 }, { obj: L5, kind: 'cyl', axis: 'y', r: 0.06, y0: 0, y1: 0.09 },
    { obj: L6, kind: 'cyl', axis: 'y', r: 0.05, y0: -0.011, y1: 0.023 }, { obj: L6, kind: 'box', min: [-0.082, 0.022, -0.04], max: [0.082, 0.08, 0.04] },
  ];
  for (const { f } of fingers) colliders.push({ obj: f, kind: 'box', min: [-0.01, 0.074, -0.025], max: [0.01, 0.18, 0.025] });
  scene.traverse(o => { if (o.isMesh && o.castShadow === undefined) shadowed(o); });
  const setFingers = x => { for (const { f, s } of fingers) f.position.x = s * x; };
  const _p = new THREE.Vector3(), _qi = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
  const pose = q => {
    for (let i = 0; i < N; i++) links[i].quaternion.setFromAxisAngle(JOINTS[i].axis, q[i]);
    // counterbalance: aim body (L1) at the rod pivot and the rod (L2) back at the body pivot
    _p.copy(cbPivotL2).applyQuaternion(L2.quaternion).add(L2.position).sub(cbPivotL1).normalize();
    cbBody.quaternion.setFromUnitVectors(_Y, _p);
    _p.copy(cbPivotL1).sub(L2.position).applyQuaternion(_qi.copy(L2.quaternion).invert()).sub(cbPivotL2).normalize();
    cbRod.quaternion.setFromUnitVectors(_Y, _p);
  };

  // explode: 0 = assembled, 1 = fully exploded (links separate, drives open up)
  let exploded = 0;
  function setExplode(e) {
    exploded = e;
    explodables.forEach(({ obj, dir, dist }, i) => obj.position.copy(OFF[i]).addScaledVector(dir, dist * e));
    for (const { drive, cover, L, R } of drives) {
      const s = R / 0.135, step = 0.1 * s;
      cover.position.z = L / 2 + 0.004 + e * (0.12 + 5.5 * step);
      drive.parts.forEach((p, k) => { p.visible = e > 0.02; p.position.z = L / 2 - 0.02 + e * (0.08 + k * step); });
    }
  }
  setExplode(0);
  // labels for the anatomy lesson: the shoulder drive in detail
  const labelled = drives[0];
  const labels = [['cover', labelled.cover], ...labelled.drive.parts.map(p => [p.userData.key, p])]
    .map(([k, obj]) => ({ key: k, obj, title: PART_INFO[k][0], text: PART_INFO[k][1] }));
  return { links, base, L6, fingers, setFingers, pose, setExplode, get exploded() { return exploded; }, labels, anchors, drives, colliders, materials: mats };
}
