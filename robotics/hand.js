// AXIS-D: Robotics Lab 02, the dexterous hand. GRIDtRAVELER Labs.
// Tendon-driven hand with servo + contact simulation, tactile fingertips, fault injection drills,
// a scripting sandbox and a build guide, rendered live with three.js WebGPU.
import * as THREE from 'three/webgpu';
import { pass, mrt, normalView, screenUV, screenSize, vec2, float, builtinAOContext } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildHand, FINGERS, DIP_COUPLING } from './hand-model.js';
import { robotMaterials } from './robot-model.js';
import { DynamicTube } from './cables.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const deg = r => r * 180 / Math.PI;
const quintic = t => t * t * t * (10 + t * (-15 + 6 * t));

// ---------- renderer & stage ----------
const canvas = $('#view');
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
try { await renderer.init(); }
catch (e) { const b = $('#errbox'); b.hidden = false; b.textContent = 'This browser cannot run the 3D lab (WebGPU and WebGL 2 are both unavailable).'; throw e; }
$('#api').textContent = renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0b0d12');
scene.fog = new THREE.Fog('#0b0d12', 2.2, 6);
try { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.65; } catch { /* lights only */ }

const camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.01, 20);
camera.position.set(0.42, 0.5, 0.72);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.37, 0.02);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 0.22; controls.maxDistance = 1.8; controls.maxPolarAngle = Math.PI * 0.52;
controls.autoRotate = true; controls.autoRotateSpeed = 0.5;

scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x1a1410, 0.45));
const key = new THREE.DirectionalLight(0xfff1e0, 1.8);
key.position.set(0.9, 1.6, 1.1); key.castShadow = true;
Object.assign(key.shadow.camera, { left: -0.4, right: 0.4, top: 0.6, bottom: -0.3, near: 0.3, far: 4 });
key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 2; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.004;
key.target.position.set(0, 0.3, 0); scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0xff8a6a, 1.2); rim.position.set(-1, 0.9, -1.2); scene.add(rim);
const fill = new THREE.DirectionalLight(0x7fd8ff, 0.45); fill.position.set(-0.8, 0.4, 1); scene.add(fill);

// bench: dark top, grid, mounting post + quick-change flange
const benchMat = new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: 0.82, metalness: 0.1 });
const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 96), benchMat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const grid = new THREE.GridHelper(2.4, 48, 0x3a3f4a, 0x22262e); grid.position.y = 0.0008; grid.material.transparent = true; grid.material.opacity = 0.5; scene.add(grid);
const M = robotMaterials();
const sh = m => { m.castShadow = m.receiveShadow = true; return m; };
const post = new THREE.Group(); scene.add(post);
post.add(sh(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.018, 48), M.anod))).position.y = 0.009;
{ const p = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.07, 32), M.alu)); p.position.y = 0.05; post.add(p);
  const f = sh(new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.012, 0.075, 2, 0.004), M.anod)); f.position.y = 0.088; post.add(f); }

// ---------- the hand ----------
const handRoot = new THREE.Group(); handRoot.position.set(0, 0.316, 0); scene.add(handRoot);
const hand = buildHand(handRoot, M);
const { fingers } = hand;

// tendons: thin UHMWPE cords following each route through the hand (Catmull-Rom through the anchors)
const tendonMat = new THREE.MeshStandardMaterial({ color: 0xe9e4d4, roughness: 0.45, emissive: 0x000000 });
const tendonBad = new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.4, emissive: 0x521a0d });
const TN = 56;
const tendons = hand.tendonDefs.map(def => {
  const tube = new DynamicTube(TN, 6, 0.00075, tendonMat); tube.mesh.castShadow = false; scene.add(tube.mesh);
  return { ...def, tube, pts: Array.from({ length: TN }, () => new THREE.Vector3()), ctrl: def.route.map(() => new THREE.Vector3()), curve: null };
});
function updateTendons() {
  for (const t of tendons) {
    t.route.forEach((o, i) => o.getWorldPosition(t.ctrl[i]));
    const sl = tendonSlack(t);
    if (sl.broken) { // the cord has snapped at the knuckle: spool side intact, finger side hangs loose
      const c = t.ctrl, cut = Math.min(c.length - 1, 4);
      const keep = c.slice(0, cut + 1).map(v => v.clone());
      const end = keep[keep.length - 1];
      for (let k = 1; k <= 3; k++) keep.push(end.clone().add(new THREE.Vector3(0.004 * k, -0.012 * k * k, 0.006 * k)));
      t.curve = new THREE.CatmullRomCurve3(keep, false, 'centripetal');
    } else {
      t.curve = new THREE.CatmullRomCurve3(t.ctrl, false, 'centripetal');
    }
    for (let i = 0; i < TN; i++) t.curve.getPointAt(i / (TN - 1), t.pts[i]);
    if (sl.sag > 0) { // slack: the cord bows out of its guides between the wrist and the palm
      for (let i = 0; i < TN; i++) { const u = i / (TN - 1); const w = Math.max(0, Math.sin(Math.PI * clamp((u - 0.18) / 0.5, 0, 1))); t.pts[i].z += sl.sag * w; t.pts[i].y -= sl.sag * 0.4 * w; }
    }
    t.tube.update(t.pts);
    t.tube.mesh.material = sl.bad && (lesson === 'diag' && diag.revealed) ? tendonBad : tendonMat;
  }
}

// ---------- joint state, actuators and faults ----------
// Each actuated joint: commanded, actual (physical), measured (sensor), current, temperature, tension
const JOINT_DEFS = [
  ['thumb', 'opp', 0, 1.25], ['thumb', 'cmc', 0, 0.95], ['thumb', 'tmcp', 0, 1.0], ['thumb', 'ip', 0, 1.35],
  ['index', 'abd', -0.3, 0.3], ['index', 'mcp', 0, 1.5], ['index', 'pip', 0, 1.75],
  ['middle', 'mcp', 0, 1.5], ['middle', 'pip', 0, 1.75],
  ['ring', 'abd', -0.3, 0.3], ['ring', 'mcp', 0, 1.5], ['ring', 'pip', 0, 1.75],
  ['little', 'abd', -0.3, 0.3], ['little', 'mcp', 0, 1.5], ['little', 'pip', 0, 1.75],
];
const SHORT = { thumb: 'THB', index: 'IDX', middle: 'MID', ring: 'RNG', little: 'LIT' };
const J = {};
for (const [f, j, lo, hi] of JOINT_DEFS) J[f + '.' + j] = { f, j, lo, hi, cmd: 0, act: 0, meas: 0, vel: 0, I: 0, T: 29 + Math.random() * 2, tension: 0, blocked: false, force: 0 };
const q = () => { const o = {}; for (const F of FINGERS) o[F.key] = {}; for (const k in J) o[J[k].f][J[k].j] = J[k].act; o.middle.abd = 0; return o; };
const setCmd = (f, vals) => { for (const k in vals) { const s = J[f + '.' + k]; if (s) s.cmd = clamp(vals[k], s.lo, s.hi); } };
const OPEN = { thumb: { opp: 0.15, cmc: 0.1, tmcp: 0.08, ip: 0.1 }, index: { abd: 0, mcp: 0.05, pip: 0.06 }, middle: { mcp: 0.05, pip: 0.06 }, ring: { abd: 0, mcp: 0.05, pip: 0.06 }, little: { abd: 0, mcp: 0.05, pip: 0.06 } };
function openHand() { for (const f in OPEN) setCmd(f, OPEN[f]); }
openHand();

let fault = null; // id of the injected fault
function tendonSlack(t) {
  const out = { sag: 0, broken: false, bad: false };
  if (fault === 'slack' && t.finger === 'index' && t.joint === 'pip') { out.sag = 0.0045; out.bad = true; }
  if (fault === 'broken' && t.finger === 'middle' && t.joint === 'pip') { out.broken = true; out.bad = true; }
  return out;
}

// ---------- graspable objects ----------
const objMat = {
  steel: M.steel,
  rubber: new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.55 }),
  poly: new THREE.MeshPhysicalMaterial({ color: 0x19d3c5, roughness: 0.3, clearcoat: 0.6 }),
  card: new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.6 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xcfe9ff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.6 }),
};
const GRASPS = {
  power: { name: 'Power', sub: 'cylinder', info: 'Whole hand wrapped around a handle. Maximum force, low precision: tools, bars, bottles.',
    shape: { kind: 'cyl', r: 0.021, len: 0.13 }, mat: 'steel', mass: 0.35, mu: 0.6,
    cmd: { thumb: { opp: 1.0, cmc: 0.55, tmcp: 0.55, ip: 0.7 }, index: { abd: 0, mcp: 1.45, pip: 1.7 }, middle: { mcp: 1.45, pip: 1.7 }, ring: { abd: 0, mcp: 1.45, pip: 1.7 }, little: { abd: 0, mcp: 1.45, pip: 1.7 } },
    pos: [0.002, 0.084, 0.034] },
  spherical: { name: 'Spherical', sub: 'ball', info: 'Fingers spread around a round object. Good for balls, knobs and fruit.',
    shape: { kind: 'sphere', r: 0.032 }, mat: 'rubber', mass: 0.12, mu: 0.9,
    cmd: { thumb: { opp: 1.05, cmc: 0.45, tmcp: 0.35, ip: 0.45 }, index: { abd: -0.18, mcp: 1.3, pip: 1.3 }, middle: { mcp: 1.3, pip: 1.3 }, ring: { abd: 0.14, mcp: 1.3, pip: 1.3 }, little: { abd: 0.26, mcp: 1.3, pip: 1.3 } },
    pos: [0.004, 0.09, 0.05] },
  tripod: { name: 'Tripod', sub: 'small cube', info: 'Thumb, index and middle tips. The precision grasp used for pens and small parts.',
    shape: { kind: 'box', s: [0.026, 0.026, 0.026] }, mat: 'poly', mass: 0.03, mu: 0.5,
    cmd: { thumb: { opp: 1.2, cmc: 0.5, tmcp: 0.35, ip: 0.3 }, index: { abd: 0.04, mcp: 1.0, pip: 1.0 }, middle: { mcp: 1.0, pip: 1.0 }, ring: { abd: 0.1, mcp: 1.5, pip: 1.75 }, little: { abd: 0.12, mcp: 1.5, pip: 1.75 } },
    place: 'tripod', alpha: 0.8 },
  pinch: { name: 'Pinch', sub: 'marble', info: 'Index tip against thumb tip. The finest control: threading, picking a pill.',
    shape: { kind: 'sphere', r: 0.0095 }, mat: 'glass', mass: 0.006, mu: 0.35,
    cmd: { thumb: { opp: 1.22, cmc: 0.55, tmcp: 0.35, ip: 0.25 }, index: { abd: 0.02, mcp: 0.95, pip: 1.05 }, middle: { mcp: 1.5, pip: 1.75 }, ring: { abd: 0.08, mcp: 1.5, pip: 1.75 }, little: { abd: 0.1, mcp: 1.5, pip: 1.75 } },
    place: 'pinch', alpha: 0.86 },
  hook: { name: 'Hook', sub: 'bar', info: 'Fingers curled, thumb idle. Carrying a bag or a toolbox handle: little effort, no thumb.',
    shape: { kind: 'cyl', r: 0.011, len: 0.12 }, mat: 'steel', mass: 0.4, mu: 0.5,
    cmd: { thumb: { opp: 0.05, cmc: 0.05, tmcp: 0.05, ip: 0.05 }, index: { abd: 0, mcp: 0.35, pip: 1.75 }, middle: { mcp: 0.35, pip: 1.75 }, ring: { abd: 0, mcp: 0.35, pip: 1.75 }, little: { abd: 0, mcp: 0.35, pip: 1.75 } },
    pos: [-0.002, 0.13, 0.026] },
  lateral: { name: 'Lateral', sub: 'card', info: 'Thumb pad presses a flat object against the side of the index finger: keys and cards.',
    shape: { kind: 'box', s: [0.002, 0.036, 0.05] }, mat: 'card', mass: 0.01, mu: 0.4,
    cmd: { thumb: { opp: 0.45, cmc: 0.7, tmcp: 0.45, ip: 0.3 }, index: { abd: 0, mcp: 1.1, pip: 1.5 }, middle: { mcp: 1.3, pip: 1.75 }, ring: { abd: 0, mcp: 1.4, pip: 1.75 }, little: { abd: 0, mcp: 1.45, pip: 1.75 } },
    place: 'lateral', alpha: 0.8 },
};
const objGroup = new THREE.Group(); scene.add(objGroup);
let obj = null; // { mesh, shape, center(world), grasp, fixture }
// contact sample points on the palmar side of each link (link 0 proximal, 1 middle, 2 distal)
const samples = {}, capsules = {}, capR = {};
for (const F of FINGERS) {
  const f = fingers[F.key], d = F.w * 0.86;
  samples[F.key] = f.chain.map((g, k) => { const o = new THREE.Object3D(); o.position.set(0, F.L[k] * 0.55, d * 0.5 + 0.002); g.add(o); return o; });
  // collision capsules: points along each link axis with the link's half-depth as radius (all sides, fingertip cap included)
  capsules[F.key] = f.chain.map((g, k) => [0.12, 0.38, 0.64, 0.9, ...(k === 2 ? [1.08] : [])].map(t => { const o = new THREE.Object3D(); o.position.set(0, F.L[k] * t, 0); g.add(o); return o; }));
  capR[F.key] = [0.5, 0.48, 0.46].map(m => F.w * 0.86 * m + 0.0004);
}
const sampleLink = k => Math.min(k, 2);
const _p = new THREE.Vector3(), _l = new THREE.Vector3(), _m = new THREE.Matrix4();
function sdf(p) { // signed distance from world point to the object surface
  if (!obj) return 1;
  _l.copy(p).applyMatrix4(obj.inv);
  const s = obj.shape;
  if (s.kind === 'sphere') return _l.length() - s.r;
  if (s.kind === 'cyl') { const rd = Math.hypot(_l.y, _l.z) - s.r, ax = Math.abs(_l.x) - s.len / 2; return Math.max(rd, ax); }
  const qx = Math.abs(_l.x) - s.s[0] / 2, qy = Math.abs(_l.y) - s.s[1] / 2, qz = Math.abs(_l.z) - s.s[2] / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
}
// Thumb inverse kinematics: damped least squares on the 4 thumb joints so the thumb pad reaches a target point
const TH = ['opp', 'cmc', 'tmcp', 'ip'];
function thumbTip(v) {
  const g = fingers.thumb.groups;
  g.opp.rotation.y = -v[0] * 1.1; g.cmc.rotation.x = v[1]; g.mcp.rotation.x = v[2]; g.ip.rotation.x = v[3];
  g.base.updateMatrixWorld(true);
  return samples.thumb[2].getWorldPosition(new THREE.Vector3());
}
function thumbIK(target, v0) {
  const v = v0.slice(), lim = TH.map(j => [J['thumb.' + j].lo, J['thumb.' + j].hi]);
  for (let it = 0; it < 60; it++) {
    const p = thumbTip(v), e = target.clone().sub(p);
    if (e.length() < 0.0005) break;
    const Jc = TH.map((_, k) => { const w = v.slice(); w[k] += 1e-3; return thumbTip(w).sub(p).divideScalar(1e-3); });
    // A = J Jᵀ + λ²I (3×3), solve A y = e, dv = Jᵀ y
    const A = new THREE.Matrix3(), l2 = 0.0004; const a = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { let sum = r === c ? l2 : 0; for (const col of Jc) sum += col.getComponent(r) * col.getComponent(c); a[r * 3 + c] = sum; }
    A.set(...a); const y = e.clone().applyMatrix3(A.invert());
    Jc.forEach((col, k) => { v[k] = clamp(v[k] + col.dot(y), lim[k][0], lim[k][1]); });
  }
  return v;
}
const linkAxis = (g, x, y, z) => new THREE.Vector3(x, y, z).transformDirection(g.matrixWorld);
function makeObject(gk) {
  clearObject();
  const G = GRASPS[gk], s = G.shape;
  let geo;
  if (s.kind === 'sphere') geo = new THREE.SphereGeometry(s.r, 48, 24);
  else if (s.kind === 'cyl') geo = new THREE.CylinderGeometry(s.r, s.r, s.len, 40).rotateZ(Math.PI / 2);
  else geo = new RoundedBoxGeometry(s.s[0], s.s[1], s.s[2], 2, Math.min(...s.s) * 0.2);
  const mesh = sh(new THREE.Mesh(geo, objMat[G.mat]));
  if (gk === 'power') { // knurled grip bands on the steel handle
    for (const x of [-0.045, 0.045]) mesh.add(sh(new THREE.Mesh(new THREE.CylinderGeometry(s.r + 0.0012, s.r + 0.0012, 0.014, 40).rotateZ(Math.PI / 2), M.rubber))).position.x = x;
  }
  // pose the hand virtually at alpha of the command to find where the object must sit between the fingers
  const save = {}; for (const k in J) save[k] = J[k].act;
  for (const f in G.cmd) for (const j in G.cmd[f]) { const st = J[f + '.' + j]; if (st) st.act = st.lo + (G.cmd[f][j] - st.lo) * (j === 'opp' || j === 'abd' ? 1 : G.alpha); }
  hand.pose(q()); handRoot.updateMatrixWorld(true);
  const c = new THREE.Vector3();
  let target = null;
  const half = s.kind === 'box' ? (G.place === 'lateral' ? s.s[0] / 2 : s.s[2] / 2) : s.r;
  if (G.pos) handRoot.localToWorld(c.set(...G.pos));
  if (G.place === 'pinch' || G.place === 'tripod') { // object sits on the fingertip pads; thumb pad meets it from the far side
    const fs_ = G.place === 'pinch' ? ['index'] : ['index', 'middle'], n = new THREE.Vector3(), pad = new THREE.Vector3();
    fs_.forEach(f => { pad.add(samples[f][2].getWorldPosition(_p)); n.add(linkAxis(fingers[f].chain[2], 0, 0, 1)); });
    pad.divideScalar(fs_.length); n.normalize();
    c.copy(pad).addScaledVector(n, half + 0.0012); target = c.clone().addScaledVector(n, half + 0.0016);
  } else if (G.place === 'lateral') { // card against the thumb-side face of the index middle phalanx
    const g = fingers.index.chain[1], xd = linkAxis(g, 1, 0, 0);
    const side = new THREE.Vector3(0, FINGERS[1].L[1] * 0.5, 0).applyMatrix4(g.matrixWorld).addScaledVector(xd, FINGERS[1].w * 0.48);
    c.copy(side).addScaledVector(xd, half + 0.0008); target = c.clone().addScaledVector(xd, half + 0.0022);
  } else if (!G.hook && gk !== 'hook') { // whole-hand grasps: thumb pad to the nearest point of the surface
    const tip = thumbTip(TH.map(j => G.cmd.thumb[j]));
    target = c.clone().add(tip.sub(c).normalize().multiplyScalar(half + 0.0016));
  }
  G.thumbCmd = null;
  if (target) {
    const v = thumbIK(target, TH.map(j => G.cmd.thumb[j]));
    G.thumbCmd = { opp: v[0], cmc: v[1] + 0.06, tmcp: v[2] + 0.1, ip: v[3] + 0.14 }; // overshoot past contact = squeeze
  }
  for (const k in J) J[k].act = save[k];
  hand.pose(q());
  mesh.position.copy(c);
  // fixture post: the object is presented on a slim stand, as on a real test bench
  const fixture = new THREE.Group();
  const h = c.y - 0.0;
  const rod = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, h, 12), M.alu)); rod.position.set(c.x, h / 2, c.z + (s.kind === 'cyl' ? 0 : 0) + 0.06); fixture.add(rod);
  const arm = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.06, 12).rotateX(Math.PI / 2), M.alu)); arm.position.set(c.x, c.y - (s.r || (s.s ? s.s[1] / 2 : 0.01)) - 0.003, c.z + 0.03); fixture.add(arm);
  const foot = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.006, 24), M.anod)); foot.position.set(c.x, 0.003, c.z + 0.06); fixture.add(foot);
  objGroup.add(mesh, fixture);
  mesh.updateMatrixWorld(true);
  obj = { mesh, shape: s, grasp: gk, G, fixture, home: c.clone(), inv: new THREE.Matrix4().copy(mesh.matrixWorld).invert(), slip: 0 };
}
function clearObject() { if (!obj) return; objGroup.remove(obj.mesh, obj.fixture); obj = null; }

// ---------- simulation step ----------
const SPEED = 3.2;           // rad/s joint speed limit
const K_CONTACT = 7;        // N per rad of commanded penetration (finger + pad compliance)
let squeeze = 0.45;
function simulate(dt) {
  // contacts: which links touch the object
  const contact = {}, clear = {};
  for (const F of FINGERS) {
    contact[F.key] = [false, false, false]; clear[F.key] = [1, 1, 1];
    if (!obj) continue;
    capsules[F.key].forEach((pts, k) => { let m = 1; for (const o of pts) m = Math.min(m, sdf(o.getWorldPosition(_p)) - capR[F.key][k]); clear[F.key][k] = m; contact[F.key][k] = m < 0.0008; });
  }
  let total = 0;
  for (const k in J) {
    const s = J[k], c = contact[s.f], flexJ = s.j === 'mcp' ? 0 : s.j === 'pip' ? 1 : s.j === 'cmc' ? 0 : s.j === 'tmcp' ? 1 : s.j === 'ip' ? 2 : -1;
    // controller target (what the motor tries to reach, in its own sensor units)
    let target = s.cmd;
    if (fault === 'thermal' && s.f === 'little' && (s.j === 'mcp' || s.j === 'pip') && s.T > 68) target = Math.min(target, s.hi * 0.45); // driver derates torque
    // physical target the joint can reach
    let phys = target;
    if (fault === 'encoder' && s.f === 'ring' && s.j === 'pip') phys = target - 0.314;         // sensor reads 18° high
    if (fault === 'slack' && s.f === 'index' && s.j === 'pip') phys = Math.max(0, target - 0.5); // stretched tendon: dead band
    if (fault === 'broken' && s.f === 'middle' && s.j === 'pip') phys = 0;                     // spring returns the finger open
    phys = clamp(phys, s.lo, s.hi);
    // contact blocks flexion of this joint if this link or any more distal link touches
    const cl = flexJ >= 0 ? Math.min(...clear[s.f].slice(flexJ)) : 1;
    s.blocked = flexJ >= 0 && c && c.slice(flexJ).some(Boolean) && phys > s.act;
    const prev = s.act;
    // approach control: slow down as the finger nears the surface so it never overshoots into it
    const vmax = phys > s.act ? SPEED * clamp(cl / 0.012, 0.05, 1) : SPEED;
    if (!s.blocked) s.act += clamp(phys - s.act, -vmax * dt, vmax * dt);
    if (cl < -0.0004 && flexJ >= 0) s.act = Math.max(s.lo, s.act - 0.25 * dt); // back out of penetration
    // back out of penetration slightly so contact is stable
    s.vel = (s.act - prev) / Math.max(dt, 1e-4);
    // force from the remaining command (series-elastic squeeze)
    s.force = s.blocked ? K_CONTACT * clamp(phys - s.act, 0, 0.6) * (0.25 + squeeze * 1.5) : 0;
    total += s.force;
    // measured angle
    s.meas = s.act + (fault === 'encoder' && s.f === 'ring' && s.j === 'pip' ? 0.314 : 0) + (Math.random() - 0.5) * 0.002;
    // tendon tension and motor current
    const spring = s.j === 'abd' ? 0.8 * Math.abs(s.act) : 1.6 * Math.max(0, s.act);
    s.tension = fault === 'broken' && s.f === 'middle' && s.j === 'pip' ? 0 : spring + s.force;
    if (fault === 'slack' && s.f === 'index' && s.j === 'pip') s.tension *= s.cmd > 0.5 ? 1 : 0.1;
    const spoolVel = (fault === 'broken' && s.f === 'middle' && s.j === 'pip') ? 0 : Math.abs(s.vel);
    s.I = 0.12 + 0.065 * s.tension + 0.05 * spoolVel + (fault === 'thermal' && s.f === 'little' && s.j !== 'abd' ? 0.9 : 0);
    // thermal model: I²R heating against convection
    s.T += (s.I * s.I * 4.2 - (s.T - 29) * 0.06) * dt;
  }
  // object: hold vs slip (friction from the normal forces of the tactile pads)
  let held = false;
  if (obj) {
    const N = total, W = obj.G.mass * 9.81 * (slipTest ? 3.0 : 1);
    held = N * obj.G.mu > W && N > 0.4;
    if (slipTest && !held && N > 0.01) { obj.slip = Math.min(obj.slip + dt * 0.12, 0.25); }
    else if (!slipTest) obj.slip = Math.max(0, obj.slip - dt * 0.3);
    obj.mesh.position.copy(obj.home); obj.mesh.position.y -= obj.slip; obj.mesh.updateMatrixWorld(true);
    obj.inv.copy(obj.mesh.matrixWorld).invert();
  }
  // tactile pads
  for (const F of FINGERS) {
    const f = fingers[F.key], T = f.tactile;
    const fk = F.key === 'thumb' ? ['cmc', 'tmcp', 'ip'] : ['mcp', 'pip'];
    const force = fk.reduce((a, j) => a + (J[F.key + '.' + j]?.force || 0), 0);
    const c = contact[F.key];
    T.dead = fault === 'tactile' && F.key === 'thumb';
    const target = c[2] ? clamp(force / 10, 0.08, 1) : 0;
    T.value += (target - T.value) * (1 - Math.exp(-dt * 18));
    T.cv = c[2] ? 0.62 : 0.4;
    f.force = force;
  }
  return { total, held };
}

// ---------- telemetry ----------
const actsEl = $('#acts');
const actRows = {};
for (const k in J) {
  const s = J[k], row = document.createElement('div'); row.className = 'act';
  row.innerHTML = `<i>${SHORT[s.f]} ${s.j.toUpperCase()}</i><span class="bar"><u></u><s></s></span><b></b><b></b><b></b><b></b>`;
  actsEl.append(row); actRows[k] = { row, u: row.querySelector('u'), s: row.querySelector('s'), b: row.querySelectorAll('b') };
}
const tx = $('#taxels');
for (const F of FINGERS) { const fig = document.createElement('figure'); const c = fingers[F.key].tactile.c; fig.append(c); const cap = document.createElement('figcaption'); cap.textContent = F.name; fig.append(cap); tx.append(fig); }
function telemetry(sim) {
  for (const k in J) {
    const s = J[k], r = actRows[k], span = s.hi - s.lo;
    r.u.style.width = ((s.meas - s.lo) / span * 100).toFixed(1) + '%';
    r.s.style.left = ((s.cmd - s.lo) / span * 100).toFixed(1) + '%';
    r.b[0].textContent = Math.round(deg(s.cmd)); r.b[1].textContent = Math.round(deg(s.meas));
    r.b[2].textContent = s.I.toFixed(2); r.b[3].textContent = Math.round(s.T);
    r.row.classList.toggle('hot', s.T > 60);
  }
  for (const F of FINGERS) hand.drawTactile(fingers[F.key]);
  $('#force').textContent = sim.total.toFixed(1) + ' N';
  $('#forcebar').style.width = clamp(sim.total / 40 * 100, 0, 100) + '%';
}
function setState(t, warn) { const s = $('#state'); s.textContent = t; s.classList.toggle('warn', !!warn); }

// ---------- lessons ----------
let lesson = 'anat';
function setLesson(id) {
  lesson = id;
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.lesson === id));
  $$('.lesson').forEach(l => l.hidden = l.dataset.for !== id);
  if (id !== 'anat') { explodeT = 0; $('#explode').value = 0; $('#explodeOut').textContent = '0%'; $('#explodeBtn').textContent = 'Explode the hand'; }
  if (id !== 'grasp' && id !== 'prog') { clearObject(); }
  if (id !== 'diag') { fault = null; diag.active = false; }
  if (id === 'anat' || id === 'ctrl') { openHand(); applySyn(); }
  if (id === 'grasp') pickGrasp(curGrasp);
  if (id === 'diag') setState('Press New fault to start a drill');
  else if (id === 'grasp') setState('Grasping');
  else setState('Ready');
}
$$('.tabs button').forEach(b => b.onclick = () => setLesson(b.dataset.lesson));

// 01 anatomy
let explodeT = 0, explodeV = 0;
const tagsEl = $('#tags'), partsEl = $('#parts');
const tags = hand.labels.map((L, i) => {
  const t = document.createElement('button'); t.className = 'tag'; t.innerHTML = `<i></i><em></em><b>${L.title}</b>`;
  t.onclick = () => selectPart(i); tagsEl.append(t);
  const li = document.createElement('li'); li.innerHTML = `<button><i>${String(i + 1).padStart(2, '0')}</i>${L.title}</button>`; li.firstChild.onclick = () => selectPart(i); partsEl.append(li);
  return t;
});
let selected = -1;
function selectPart(i) {
  selected = i; const L = hand.labels[i];
  $('#partinfo').innerHTML = `<b>${L.title}</b><span>${L.text}</span>`;
  $$('#parts button').forEach((b, k) => b.classList.toggle('on', k === i)); tags.forEach((t, k) => t.classList.toggle('on', k === i));
  if (explodeT < 0.5) setExplode(1);
}
function setExplode(e) { explodeT = e; $('#explode').value = Math.round(e * 100); $('#explodeOut').textContent = Math.round(e * 100) + '%'; $('#explodeBtn').textContent = e > 0.5 ? 'Assemble' : 'Explode the hand'; }
$('#explode').oninput = e => setExplode(e.target.value / 100);
$('#explodeBtn').onclick = () => setExplode(explodeT > 0.5 ? 0 : 1);
$('#xray').onchange = e => {
  hand.root.traverse(o => { if (o.isMesh && o.material && o.material !== tendonMat && !o.userData.keep) { if (e.target.checked) { o.userData.mat0 = o.material; o.material = xrayMat; } else if (o.userData.mat0) o.material = o.userData.mat0; } });
};
const xrayMat = new THREE.MeshStandardMaterial({ color: 0x8fb4c8, transparent: true, opacity: 0.12, depthWrite: false, roughness: 0.3 });
const _tv = new THREE.Vector3();
function updateTags() {
  const show = lesson === 'anat' && explodeV > 0.4 && $('#labelsOn').checked;
  tagsEl.style.display = show ? '' : 'none';
  if (!show) return;
  camera.updateMatrixWorld();
  const W = innerWidth, H = innerHeight;
  hand.labels.forEach((L, i) => {
    L.obj.getWorldPosition(_tv); _tv.project(camera);
    const x = (_tv.x * 0.5 + 0.5) * W, y = (-_tv.y * 0.5 + 0.5) * H + (i % 2 ? -18 : 18);
    tags[i].style.transform = `translate3d(${(x - 6).toFixed(2)}px, ${y.toFixed(2)}px, 0) translateY(-50%)`;
    const vis = _tv.z < 1 ? '1' : '0'; if (tags[i].style.opacity !== vis) tags[i].style.opacity = vis;
  });
}

// 02 control
const syn1 = $('#syn1'), syn2 = $('#syn2');
function applySyn() {
  const a = syn1.value / 100, b = syn2.value / 100;
  $('#syn1o').textContent = a.toFixed(2); $('#syn2o').textContent = b.toFixed(2);
  for (const F of FINGERS) {
    if (F.key === 'thumb') setCmd('thumb', { opp: 0.15 + 0.55 * a + 0.5 * Math.max(0, b), cmc: 0.1 + 0.6 * a, tmcp: 0.08 + 0.55 * a, ip: 0.1 + 0.8 * a });
    else { const spread = { index: -0.22, middle: 0, ring: 0.16, little: 0.28 }[F.key]; setCmd(F.key, { abd: spread * b, mcp: 0.05 + 1.35 * a, pip: 0.06 + 1.55 * a }); }
  }
  syncJointSliders();
}
syn1.oninput = syn2.oninput = applySyn;
const jointPanel = $('#jointPanel'), jSl = {};
for (const F of FINGERS) {
  const h = document.createElement('h5'); h.textContent = F.name; jointPanel.append(h);
  for (const k in J) if (J[k].f === F.key) {
    const s = J[k], l = document.createElement('label'); l.className = 'sl';
    l.innerHTML = `<span>${s.j.toUpperCase()}</span><input type="range" min="${deg(s.lo).toFixed(0)}" max="${deg(s.hi).toFixed(0)}" step="1"><output></output>`;
    const inp = l.querySelector('input'); inp.value = deg(s.cmd);
    inp.oninput = () => { s.cmd = inp.value * Math.PI / 180; l.querySelector('output').textContent = inp.value + '°'; };
    jointPanel.append(l); jSl[k] = { inp, out: l.querySelector('output') };
  }
}
function syncJointSliders() { for (const k in jSl) { jSl[k].inp.value = deg(J[k].cmd).toFixed(0); jSl[k].out.textContent = deg(J[k].cmd).toFixed(0) + '°'; } }
$$('#ctrlMode button').forEach(b => b.onclick = () => {
  $$('#ctrlMode button').forEach(x => x.classList.toggle('on', x === b));
  $('#synPanel').hidden = b.dataset.m !== 'syn'; jointPanel.hidden = b.dataset.m !== 'joint'; syncJointSliders();
});

// 03 grasp
let curGrasp = 'power', slipTest = false, graspT = 0;
const gEl = $('#grasps');
for (const k in GRASPS) { const b = document.createElement('button'); b.dataset.g = k; b.innerHTML = `${GRASPS[k].name}<small>${GRASPS[k].sub}</small>`; b.onclick = () => pickGrasp(k); gEl.append(b); }
function pickGrasp(k) {
  curGrasp = k; const G = GRASPS[k];
  $$('#grasps button').forEach(b => b.classList.toggle('on', b.dataset.g === k));
  $('#graspinfo').innerHTML = `<b>${G.name} grasp</b><span>${G.info} Object: ${(G.mass * 1000).toFixed(0)} g, friction μ ${G.mu}.</span>`;
  openHand(); for (const k2 in J) J[k2].act = J[k2].cmd; hand.pose(q());
  makeObject(k); graspT = 0.6; // close after a short beat
}
function closeOnObject() { const G = GRASPS[curGrasp]; for (const f in G.cmd) setCmd(f, G.cmd[f]); if (G.thumbCmd) setCmd('thumb', G.thumbCmd); }
$('#release').onclick = () => { openHand(); graspT = 0; };
$('#squeeze').oninput = e => { squeeze = e.target.value / 100; $('#squeezeO').textContent = e.target.value + '%'; };
$('#slipTest').onchange = e => { slipTest = e.target.checked; if (obj) obj.slip = 0; };

// 04 diagnose
const FAULTS = {
  slack: { name: 'Index flexor tendon slack (stretched)', ticket: 'Operator reports the index finger "lags" and does not curl fully when the hand closes. No alarms.',
    steps: ['Stop the cell and lock out power to the hand', 'Remove the forearm cover', 'Inspect the index PIP tendon for elongation and fraying', 'Loosen the spool clamp and re-tension the tendon to spec', 'Run tendon calibration and verify full flexion'],
    why: 'Commanded and measured angles diverge at small commands only (a dead band), with low tendon current until the slack is taken up. Classic stretched tendon.' },
  broken: { name: 'Middle finger tendon broken', ticket: 'Middle finger hangs open during grasps. Line lead heard a "snap" yesterday.',
    steps: ['Stop the cell and lock out power to the hand', 'Remove the forearm and palm covers', 'Pull the broken tendon and check sheath and pulleys for sharp edges', 'Route a new UHMWPE tendon from the insertion to the spool', 'Pre-tension, crimp, then calibrate the joint'],
    why: 'Measured angle stays at 0° while the command rises, and motor current stays at no-load: the spool turns but pulls nothing.' },
  encoder: { name: 'Ring finger PIP joint sensor offset', ticket: 'Grasps on small parts fail on the ring finger side. Telemetry says every joint is on target.',
    steps: ['Stop the cell and lock out power to the hand', 'Remove the ring finger dorsal cover', 'Check the magnet and sensor alignment and the connector', 'Re-seat or replace the Hall-effect sensor', 'Re-zero the joint against a calibration jig'],
    why: 'Telemetry agrees with the command but the finger is visibly less curled. The sensor reads about 18° high, so the controller stops early. Trust your eyes, not only the screen.' },
  tactile: { name: 'Thumb tactile sensor dead', ticket: 'Fragile parts get crushed or dropped. Force control seems to ignore the thumb.',
    steps: ['Stop the cell and lock out power to the hand', 'Inspect the thumb tip flex cable and connector', 'Replace the tactile pad and silicone skin', 'Run a tactile baseline (tare) calibration', 'Verify with a known-weight press test'],
    why: 'All joints move correctly but the thumb pad stays dark while in contact; the other pads light up. The touch sensor or its cable has failed.' },
  thermal: { name: 'Little finger drive overheating (derating)', ticket: 'After an hour of running, the little finger stops closing fully. It recovers after a break.',
    steps: ['Stop the task and let the drive cool', 'Back-drive the finger by hand to check for binding', 'Clean and re-lubricate the spool and pulleys', 'Check driver current limits and firmware version', 'Run a load test while monitoring temperature'],
    why: 'Little finger current is high even at rest and its temperature climbs past 68 °C, then the driver limits torque and the finger stops short.' },
};
const DISTRACTORS = ['Wrist pulley bearing seized', 'Controller lost EtherCAT link'];
const diag = { active: false, revealed: false, tries: 0, step: 0, cycleT: 0 };
const store = (() => { try { return JSON.parse(localStorage.getItem('axisd.score') || '{"score":0,"fixed":0}'); } catch { return { score: 0, fixed: 0 }; } })();
const saveScore = () => { try { localStorage.setItem('axisd.score', JSON.stringify(store)); } catch { /* private mode */ } $('#score').textContent = `Score ${store.score} · Fixed ${store.fixed}`; };
saveScore();
$('#newFault').onclick = () => {
  const ids = Object.keys(FAULTS).filter(k => k !== fault);
  fault = ids[Math.floor(Math.random() * ids.length)];
  for (const k in J) { J[k].T = 29 + Math.random() * 2; }
  if (fault === 'thermal') { J['little.mcp'].T = 62; J['little.pip'].T = 64; }
  Object.assign(diag, { active: true, revealed: false, tries: 0, step: 0, cycleT: 0 });
  makeObject('spherical'); // self-test: the hand repeatedly grasps a test ball
  $('#ticket').hidden = false; $('#ticketTitle').textContent = 'Work order #' + (4100 + Math.floor(Math.random() * 800));
  $('#ticketText').textContent = FAULTS[fault].ticket;
  const opts = [...Object.keys(FAULTS).map(k => [k, FAULTS[k].name]), ...DISTRACTORS.map(d => ['x', d])].sort(() => Math.random() - 0.5);
  const ch = $('#choices'); ch.innerHTML = '';
  opts.forEach(([k, n]) => { const b = document.createElement('button'); b.textContent = n; b.onclick = () => guess(k, b); ch.append(b); });
  $('#steps').hidden = true; $('#diaginfo').hidden = true;
  setState('Self-test running · diagnose the fault', true);
};
function guess(k, b) {
  if (!diag.active || diag.revealed) return;
  diag.tries++;
  if (k !== fault) { b.classList.add('wrong'); store.score = Math.max(0, store.score - 15); saveScore(); return; }
  b.classList.add('right'); diag.revealed = true;
  store.score += diag.tries === 1 ? 100 : diag.tries === 2 ? 50 : 20; saveScore();
  const F = FAULTS[fault];
  const di = $('#diaginfo'); di.hidden = false; di.querySelector('b').textContent = 'Correct: ' + F.name; di.querySelector('span').textContent = F.why;
  const st = $('#steps'); st.hidden = false; st.innerHTML = '<p>Now repair it: click the steps in the right order.</p>';
  F.steps.map((s, i) => [s, i]).sort(() => Math.random() - 0.5).forEach(([s, i]) => {
    const btn = document.createElement('button'); btn.textContent = s;
    btn.onclick = () => {
      if (btn.classList.contains('done')) return;
      if (i !== diag.step) { btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake'); store.score = Math.max(0, store.score - 5); saveScore(); return; }
      diag.step++; btn.dataset.n = String(diag.step).padStart(2, '0') + ' ·'; btn.classList.add('done');
      if (diag.step === F.steps.length) { store.fixed++; store.score += 50; saveScore(); fault = null; diag.active = false; setState('Repaired · hand back in service'); }
    };
    st.append(btn);
  });
  setState('Diagnosed · perform the repair', true);
}

// 05 program
const EXAMPLE = `// Pick up a ball, check the grip, put it down.
await hand.grasp('spherical');
await hand.wait(1200);
log('grip force', hand.force().toFixed(1), 'N');
for (const f of ['thumb', 'index', 'middle', 'ring', 'little'])
  log(f.padEnd(7), 'touch', hand.tactile(f).toFixed(2));
await hand.open();
await hand.wait(600);

// Count to five, one finger at a time.
await hand.close();
await hand.wait(700);
for (const f of ['index', 'middle', 'ring', 'little']) {
  await hand.set(f, { mcp: 0, pip: 0 });
  await hand.wait(350);
}
await hand.set('thumb', { opp: 0.1, cmc: 0, tmcp: 0, ip: 0 });
log('done');`;
const scriptEl = $('#script'); scriptEl.value = localStorage.getItem('axisd.script') || EXAMPLE;
const logEl = $('#log');
const log = (...a) => { logEl.textContent += a.join(' ') + '\n'; logEl.scrollTop = 1e9; };
let runId = 0;
const api = {
  wait: ms => new Promise((res, rej) => { const id = runId; setTimeout(() => id === runId ? res() : rej(new Error('stopped')), ms); }),
  async open() { clearObject(); openHand(); return api.wait(500); },
  async close() { clearObject(); applyClose(); return api.wait(500); },
  async grasp(name) {
    if (!GRASPS[name]) throw new Error('unknown grasp: ' + name);
    pickGrasp(name); graspT = 0.05; await api.wait(300);
    // wait until the grip settles: fingers stopped and force applied (max 4 s)
    for (let t = 0; t < 4000; t += 100) { const moving = Object.values(J).some(s => Math.abs(s.vel) > 0.05); if (!moving && api.force() > 0.5) break; await api.wait(100); }
  },
  async set(f, vals) { if (!fingers[f]) throw new Error('unknown finger: ' + f); setCmd(f, vals); return api.wait(50); },
  tactile: f => fingers[f]?.tactile.dead ? 0 : (fingers[f]?.tactile.value || 0),
  force: () => Object.values(J).reduce((a, s) => a + s.force, 0),
  angle: (f, j) => J[f + '.' + j]?.meas ?? NaN,
};
function applyClose() { for (const F of FINGERS) F.key === 'thumb' ? setCmd('thumb', { opp: 0.9, cmc: 0.8, tmcp: 0.8, ip: 1.1 }) : setCmd(F.key, { abd: 0, mcp: 1.45, pip: 1.7 }); }
$('#runScript').onclick = async () => {
  const id = ++runId; logEl.textContent = ''; localStorage.setItem('axisd.script', scriptEl.value);
  setState('Program running');
  try { const AF = Object.getPrototypeOf(async function () {}).constructor; await new AF('hand', 'log', scriptEl.value)(api, log); if (id === runId) setState('Program finished'); }
  catch (e) { if (id === runId) { const s = document.createElement('span'); s.className = 'e'; s.textContent = 'Error: ' + e.message + '\n'; logEl.append(s); setState('Program error', true); } }
};
$('#stopScript').onclick = () => { runId++; openHand(); setState('Stopped'); };
$('#resetScript').onclick = () => { scriptEl.value = EXAMPLE; };
scriptEl.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); const s = scriptEl.selectionStart; scriptEl.setRangeText('  ', s, scriptEl.selectionEnd, 'end'); } });

// 06 build
const BOM = [
  ['Tendon drive motors (12)', 'Smart servos or DC gearmotors with encoders', '$240–900'],
  ['Intrinsic micro-drives (4)', 'Micro gearmotors for spread and opposition', '$60–200'],
  ['Tendons and sheaths', 'UHMWPE braided line 0.8 mm, PTFE tube', '$25'],
  ['Phalanges and palm', '3D-printed (PETG / nylon) or machined aluminium', '$40–400'],
  ['Joint pins and bearings', 'Hardened dowels, 3×7 mm miniature bearings', '$40'],
  ['Joint sensors (16)', 'Hall-effect angle sensors and magnets', '$50'],
  ['Tactile fingertips (5)', 'Pressure-sensing arrays under silicone skin', '$75–500'],
  ['Controller', 'Microcontroller + motor drivers, CAN or USB', '$60–250'],
  ['Power', '12–24 V supply, fuse, emergency stop', '$40'],
];
$('#bom').innerHTML = BOM.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('');
const LINKS = [
  ['LEAP Hand', 'https://leaphand.com/', 'Low-cost research hand, 16 DoF, open hardware'],
  ['LEAP Hand API', 'https://github.com/leap-hand/LEAP_Hand_API', 'Python / ROS control code'],
  ['AmazingHand', 'https://github.com/pollen-robotics/AmazingHand', 'Open 8-DoF hand from Pollen Robotics'],
  ['ORCA Hand', 'https://www.orcahand.com/', 'Tendon-driven open-source hand'],
  ['InMoov hand and forearm', 'https://inmoov.fr/hand-and-forarm/', 'Printable tendon hand, great first build'],
  ['Shadow Dexterous Hand', 'https://www.shadowrobot.com/dexterous-hand-series/', 'Commercial reference design (tendon-driven)'],
];
$('#links').innerHTML = LINKS.map(([n, u, d]) => `<li><a href="${u}" target="_blank" rel="noopener">${n} ↗</a><small>${d}</small></li>`).join('');
const JOBS = [
  ['Robotics technician', 'robotics technician', 'Build, calibrate and repair robots and end-effectors'],
  ['Field service engineer, robotics', 'field service engineer robotics', 'Diagnose and fix robots at customer sites'],
  ['Medical robotics service technician', 'surgical robot field service', 'Maintain surgical and dental robotic systems'],
  ['Mechatronics engineer', 'mechatronics engineer', 'Design actuators, sensors and their control'],
  ['Robot manipulation engineer', 'robot manipulation engineer', 'Grasping, dexterous manipulation, learning'],
];
$('#jobs').innerHTML = JOBS.map(([n, qy, d]) => `<li><a href="https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(qy)}" target="_blank" rel="noopener">${n} ↗</a><small>${d} · open roles on LinkedIn</small></li>`).join('');

// ---------- post ----------
const Pipeline = THREE.RenderPipeline || THREE.PostProcessing;
const postfx = new Pipeline(renderer);
const prePass = pass(scene, camera);
prePass.setMRT(mrt({ output: normalView }));
const aoPass = ao(prePass.getTextureNode('depth'), prePass.getTextureNode(), camera);
aoPass.resolutionScale = 0.5; aoPass.radius.value = 0.06;
const sp = pass(scene, camera);
const aoT = aoPass.getTextureNode(), aoPx = vec2(2, 2).div(screenSize);
let aoSum = float(0);
for (const [dx, dy, w] of [[0, 0, 4], [1, 0, 2], [-1, 0, 2], [0, 1, 2], [0, -1, 2], [1, 1, 1], [-1, 1, 1], [1, -1, 1], [-1, -1, 1]])
  aoSum = aoSum.add(aoT.sample(screenUV.add(vec2(dx, dy).mul(aoPx))).r.mul(w / 16));
sp.contextNode = builtinAOContext(aoSum);
const col = sp.getTextureNode('output');
postfx.outputNode = col.add(bloom(col, 0.18, 0.25, 1.1));

// camera tween for lessons
let camTween = 0; const camFrom = { p: new THREE.Vector3(), t: new THREE.Vector3() }, camTo = { p: new THREE.Vector3(), t: new THREE.Vector3() };
function flyTo(p, t) { camFrom.p.copy(camera.position); camFrom.t.copy(controls.target); camTo.p.set(...p); camTo.t.set(...t); camTween = 0.0001; }
const VIEWS = { anat: [[0.4, 0.42, 0.66], [0, 0.29, 0.02]], ctrl: [[0.3, 0.5, 0.5], [0, 0.4, 0.02]], grasp: [[0.32, 0.48, 0.42], [0, 0.4, 0.03]], diag: [[0.3, 0.46, 0.5], [0, 0.36, 0.02]], prog: [[0.32, 0.48, 0.46], [0, 0.39, 0.03]], build: [[0.42, 0.5, 0.62], [0, 0.33, 0.02]] };
$$('.tabs button').forEach(b => b.addEventListener('click', () => { controls.autoRotate = false; flyTo(...VIEWS[b.dataset.lesson]); }));
canvas.addEventListener('pointerdown', () => { controls.autoRotate = false; camTween = 0; });

$('#start').onclick = () => {
  $('#intro').classList.add('out'); $('#lessons').hidden = false; $('#telemetry').hidden = false;
  setLesson('anat'); flyTo(...VIEWS.anat); controls.autoRotate = false;
};
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
window.__hand = { renderer, capture: null, camera, controls, hand, J, api, setLesson, pickGrasp, get fault() { return fault; }, set fault(v) { fault = v; } };

// ---------- frame ----------
let last = performance.now(), frames = 0, fpsT = 0, tele = 0, idleT = 0, sim = { total: 0, held: false };
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.05); last = now;
  frames++; fpsT += dt; if (fpsT > 0.5) { $('#fps').textContent = Math.round(frames / fpsT) + ' fps'; frames = 0; fpsT = 0; }

  if (!$('#intro').classList.contains('out')) { // idle: slow synergy wave behind the intro
    idleT += dt; syn1.value = 50 + 45 * Math.sin(idleT * 0.8); syn2.value = 60 * Math.sin(idleT * 0.5); applySyn();
  } else if ((lesson === 'grasp' || lesson === 'prog') && graspT > 0) { graspT -= dt; if (graspT <= 0) closeOnObject(); }
  else if (lesson === 'diag' && diag.active) { // self-test: grasp and release the test ball
    diag.cycleT += dt; const ph = diag.cycleT % 4;
    if (ph < 2.4) { const G = GRASPS.spherical; for (const f in G.cmd) setCmd(f, G.cmd[f]); } else openHand();
  }

  sim = simulate(dt);
  explodeV += (explodeT - explodeV) * (1 - Math.exp(-dt * 2.4));
  hand.setExplode(explodeV < 0.001 ? 0 : explodeV);
  hand.pose(q());
  // spools turn with the motor (a broken tendon's spool keeps turning with the command)
  for (const t of tendons) { const s = J[t.finger + '.' + t.joint]; if (s) hand.spools[t.motor].rotation.z = ((fault === 'broken' && t.finger === 'middle' && t.joint === 'pip') ? s.cmd : s.act) * 3.2; }
  handRoot.updateMatrixWorld(true);
  updateTendons();
  if ((tele = (tele + 1) % 3) === 0 && !$('#telemetry').hidden) {
    telemetry(sim);
    if (lesson === 'grasp' && obj) setState(slipTest ? (sim.held ? 'Holding against pull' : 'Slipping · squeeze harder') : (sim.total > 0.4 ? 'Object held · ' + sim.total.toFixed(1) + ' N' : 'Closing'), slipTest && !sim.held);
  }
  if (camTween > 0) { camTween = Math.min(1, camTween + dt / 1.2); const k = quintic(camTween); camera.position.lerpVectors(camFrom.p, camTo.p, k); controls.target.lerpVectors(camFrom.t, camTo.t, k); if (camTween >= 1) camTween = 0; }
  controls.update();
  updateTags();
  postfx.render();
  if (window.__hand.capture) { const cb = window.__hand.capture; window.__hand.capture = null; cb(canvas.toDataURL('image/jpeg', 0.92)); }
});
