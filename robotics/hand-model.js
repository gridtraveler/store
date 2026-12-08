// AXIS-D dexterous hand: an original, tendon-driven anthropomorphic design.
// 16 actuators: 12 extrinsic tendon drives in the forearm (finger and thumb flexion) and
// 4 intrinsic micro-drives in the palm (finger spread, thumb opposition). DIP joints are coupled to PIP.
// Palm frame: fingers along +Y, palmar (grip) side facing +Z.
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { robotMaterials } from './robot-model.js';

export const FINGERS = [
  { key: 'thumb', name: 'Thumb', L: [0.042, 0.031, 0.026], w: 0.021 },
  { key: 'index', name: 'Index', base: [0.029, 0.099, 0], abd0: -0.07, L: [0.045, 0.027, 0.022], w: 0.019 },
  { key: 'middle', name: 'Middle', base: [0.009, 0.102, 0], abd0: 0, L: [0.049, 0.030, 0.023], w: 0.0195 },
  { key: 'ring', name: 'Ring', base: [-0.0115, 0.099, 0], abd0: 0.07, L: [0.046, 0.028, 0.022], w: 0.0185 },
  { key: 'little', name: 'Little', base: [-0.031, 0.091, 0], abd0: 0.15, L: [0.036, 0.022, 0.019], w: 0.0165 },
];
// joint limits (radians) and actuator assignment
export const LIMITS = { abd: [-0.3, 0.3], mcp: [0, 1.5], pip: [0, 1.75], opp: [0, 1.25], cmc: [0, 0.95], tmcp: [0, 1.0], ip: [0, 1.35] };
export const ACTUATORS = [
  ['thumb', 'opp', 'intrinsic'], ['thumb', 'cmc', 'tendon'], ['thumb', 'ip', 'tendon'],
  ['index', 'abd', 'intrinsic'], ['index', 'mcp', 'tendon'], ['index', 'pip', 'tendon'],
  ['middle', 'mcp', 'tendon'], ['middle', 'pip', 'tendon'],
  ['ring', 'abd', 'intrinsic'], ['ring', 'mcp', 'tendon'], ['ring', 'pip', 'tendon'],
  ['little', 'abd', 'intrinsic'], ['little', 'mcp', 'tendon'], ['little', 'pip', 'tendon'],
  ['thumb', 'tmcp', 'tendon'], ['middle', 'abd', 'fixed'],
];
export const DIP_COUPLING = 0.75;

const PART_INFO = {
  motors: ['Tendon drive motors', '12 brushless gearmotors in the forearm, one per tendon. Putting the mass in the forearm keeps the fingers light and fast, like human forearm muscles.'],
  spools: ['Capstan spools', 'Each motor winds its tendon onto a spool. Spool radius sets the trade-off between finger speed and grip force.'],
  tendons: ['Tendons & sheaths', 'Ultra-high-molecular-weight polyethylene cord (as strong as steel wire, far lighter) running in low-friction sheaths. They stretch and wear: the top maintenance item on any tendon hand.'],
  pulleys: ['Wrist pulleys', 'Route every tendon through the wrist so wrist motion barely changes tendon length.'],
  palm: ['Palm chassis', 'Machined aluminium frame carrying the knuckle bar, intrinsic drives and tendon guides.'],
  intrinsic: ['Intrinsic micro-drives', 'Small motors in the palm that spread the fingers and swing the thumb into opposition.'],
  joint: ['Knuckle joint', 'Hardened steel pin in miniature ball bearings. Joint play here shows up directly as fingertip error.'],
  sensor: ['Hall-effect joint sensor', 'A magnet in the link and a sensor chip in the joint measure each angle, so the controller knows the real pose even if a tendon stretches.'],
  tactile: ['Tactile fingertip', 'A 4 × 6 grid of pressure-sensing cells under silicone skin. It lets the hand feel contact, slip and force, essential for fragile objects.'],
  pcb: ['Hand controller', 'Runs the joint control loops at 1 kHz, reads all sensors and talks to the robot over EtherCAT or CAN.'],
};

function rbox(w, h, d, r, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) * 0.999), mat);
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m;
}
function cyl(r, len, mat, axis = 'x', x = 0, y = 0, z = 0, seg = 24) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m;
}
function tactileTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 96;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { c, g: c.getContext('2d'), t };
}

export function buildHand(parent, M = robotMaterials()) {
  const root = new THREE.Group(); parent.add(root);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x9fb2bd, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false });
  const pcbMat = new THREE.MeshStandardMaterial({ color: 0x0f3b36, roughness: 0.5, metalness: 0.2 });
  const chipMat = new THREE.MeshStandardMaterial({ color: 0x111215, roughness: 0.35 });
  const padGrey = new THREE.MeshStandardMaterial({ color: 0x4a4d55, roughness: 0.78 });
  const magnetMat = new THREE.MeshStandardMaterial({ color: 0x8a8f99, metalness: 0.9, roughness: 0.3 });
  const explodables = [], anchors = {}, labels = [];
  const ex = (obj, dir, dist) => { explodables.push({ obj, base: obj.position.clone(), dir: new THREE.Vector3(...dir), dist }); return obj; };

  // ---------- forearm: housing, 12 tendon drives, controller ----------
  const fore = new THREE.Group(); root.add(fore);
  const housing = new THREE.Group(); fore.add(ex(housing, [0, 0, -1], 0.06));
  housing.add(rbox(0.096, 0.205, 0.01, 0.004, M.paint, 0, -0.112, -0.025));
  for (const x of [-1, 1]) housing.add(rbox(0.012, 0.205, 0.064, 0.0055, M.paint, x * 0.046, -0.112, 0.004));
  housing.add(rbox(0.104, 0.016, 0.068, 0.007, M.paint, 0, -0.21, 0.003));
  fore.add(ex(rbox(0.09, 0.008, 0.056, 0.003, M.anod, 0, -0.222, 0.003), [0, -1, 0], 0.03));
  const pcb = new THREE.Group(); pcb.add(rbox(0.082, 0.17, 0.003, 0.001, pcbMat));
  for (let i = 0; i < 9; i++) pcb.add(rbox(0.012 + (i % 3) * 0.004, 0.008, 0.003, 0.0006, chipMat, -0.028 + (i % 3) * 0.028, -0.06 + Math.floor(i / 3) * 0.05, 0.002));
  pcb.position.set(0, -0.11, -0.0172); fore.add(ex(pcb, [0, 0, -1], 0.14));
  const motors = [], spools = [];
  const motorGroup = new THREE.Group(); motorGroup.position.z = -0.012; fore.add(ex(motorGroup, [0, 0, 1], 0.05));
  const cols = [-0.033, -0.011, 0.011, 0.033], rows = [-0.172, -0.124, -0.076];
  rows.forEach((y, r) => cols.forEach((x, c) => {
    const m = new THREE.Group(); m.position.set(x, y, 0.006);
    m.add(cyl(0.0085, 0.022, M.anod, 'z', 0, 0, 0.011));
    m.add(cyl(0.0088, 0.002, M.accent, 'z', 0, 0, 0.0005));
    m.add(cyl(0.0075, 0.01, M.alu, 'z', 0, 0, 0.027));
    const sp = cyl(0.0065, 0.006, M.steel, 'z', 0, 0, 0.035); m.add(sp);
    m.add(cyl(0.0068, 0.0012, M.steel, 'z', 0, 0, 0.0385)); m.add(cyl(0.0068, 0.0012, M.steel, 'z', 0, 0, 0.0315));
    motorGroup.add(m); motors.push(m); spools.push(sp);
  }));
  const window_ = rbox(0.082, 0.19, 0.003, 0.0015, glass, 0, -0.112, 0.0328); fore.add(ex(window_, [0, 0, 1], 0.1));
  fore.add(rbox(0.104, 0.014, 0.068, 0.006, M.paint, 0, -0.014, 0.003));

  // ---------- wrist: flange + pulley row ----------
  const wrist = new THREE.Group(); root.add(wrist);
  wrist.add(cyl(0.034, 0.012, M.alu, 'y', 0, -0.008, 0, 48));
  const pulleys = new THREE.Group(); wrist.add(ex(pulleys, [0, -1, 1], 0.03));
  for (let i = 0; i < 6; i++) pulleys.add(cyl(0.004, 0.006, M.steel, 'x', -0.03 + i * 0.012, -0.004, 0.024));
  pulleys.add(cyl(0.0015, 0.074, M.steel, 'x', 0, -0.004, 0.024));

  // ---------- palm ----------
  const palm = new THREE.Group(); root.add(palm);
  palm.add(rbox(0.084, 0.1, 0.027, 0.0125, M.paint, 0, 0.05, -0.002));
  { const th = rbox(0.034, 0.052, 0.022, 0.011, M.paint, 0.03, 0.03, 0.006); th.rotation.z = -0.35; palm.add(th); }
  palm.add(ex(rbox(0.076, 0.086, 0.004, 0.003, M.anod, 0, 0.052, -0.016), [0, 0, -1], 0.05));
  const palmGlass = rbox(0.07, 0.06, 0.002, 0.0015, glass, -0.004, 0.06, 0.0134); palm.add(ex(palmGlass, [0, 0, 1], 0.07));
  palm.add(ex(rbox(0.05, 0.022, 0.004, 0.002, M.rubber, -0.008, 0.02, 0.012), [0, 0, 1], 0.09));
  palm.add(cyl(0.0095, 0.078, M.anod, 'x', -0.001, 0.097, 0.0, 32));
  const intrinsic = new THREE.Group(); palm.add(ex(intrinsic, [0, 0, 1], 0.035));
  for (const x of [0.024, -0.012, -0.029, 0.038]) { intrinsic.add(cyl(0.0055, 0.016, M.anod, 'y', x, 0.07, 0.006)); intrinsic.add(cyl(0.0057, 0.002, M.accent, 'y', x, 0.079, 0.006)); }

  // ---------- fingers ----------
  const fingers = {};
  function phalanx(len, w, d, tip, f) {
    const g = new THREE.Group();
    g.add(rbox(w, len - 0.004, d, Math.min(w, d) * 0.42, M.paint, 0, len / 2, 0));
    g.add(rbox(w * 0.6, len * 0.5, 0.0016, 0.0007, M.anod, 0, len * 0.52, -d / 2 + 0.0002));
    if (!tip) g.add(rbox(w * 0.62, len * 0.5, 0.0024, 0.0011, padGrey, 0, len * 0.52, d / 2 - 0.0002));
    g.add(cyl(0.0016, w + 0.0035, M.steel, 'x', 0, 0, 0, 12));
    g.add(cyl(d * 0.4, w * 0.62, M.alu, 'x', 0, 0, 0, 28));
    for (const sx of [-1, 1]) g.add(cyl(d * 0.42, 0.0016, M.anod, 'x', sx * w * 0.33, 0, 0, 28));
    let pad = null;
    if (tip) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(w / 2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.paint);
      cap.scale.set(1, 0.7, d / w); cap.position.y = len - 0.0015; cap.castShadow = true; g.add(cap);
      const tex = tactileTexture();
      const padMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex.t, roughness: 0.55, emissive: 0xffffff, emissiveMap: tex.t, emissiveIntensity: 0.55 });
      pad = rbox(w * 0.74, len * 0.7, 0.0036, 0.0015, padMat, 0, len * 0.55, d / 2 - 0.0004);
      g.add(pad); f.tactile = { ...tex, mat: padMat, pad, value: 0, cv: 0.5, dead: false };
      g.add(rbox(w * 0.5, len * 0.36, 0.0012, 0.0005, M.alu, 0, len * 0.66, -d / 2 - 0.0012));
    }
    // hall sensor: magnet in the link, chip at the joint
    g.add(cyl(0.0022, 0.002, magnetMat, 'x', w / 2 + 0.0012, 0.004, 0, 12));
    return g;
  }
  for (const F of FINGERS) {
    const f = { def: F, groups: {} };
    const d = F.w * 0.86;
    let base;
    if (F.key === 'thumb') {
      // CMC: opposition swings the thumb about the palm's long axis, from beside the palm to in front of it;
      // a fixed splay tilts it out from the palm; flexion then curls it toward the fingers.
      base = new THREE.Group(); base.position.set(0.031, 0.02, 0.006); palm.add(base);
      const opp = new THREE.Group(); base.add(opp);
      const splay = new THREE.Group(); splay.rotation.z = -0.55; opp.add(splay);
      base.add(cyl(0.0105, 0.016, M.anod, 'y', 0, -0.002, 0, 28)); // opposition drive housing
      const cmc = new THREE.Group(); splay.add(cmc);
      cmc.add(phalanx(F.L[0], F.w * 1.05, d * 1.05, false, f));
      const mcp = new THREE.Group(); mcp.position.y = F.L[0]; cmc.add(mcp); mcp.add(phalanx(F.L[1], F.w, d, false, f));
      const ip = new THREE.Group(); ip.position.y = F.L[1]; mcp.add(ip); ip.add(phalanx(F.L[2], F.w * 0.96, d * 0.96, true, f));
      Object.assign(f.groups, { base, opp, cmc, mcp, ip });
      f.chain = [cmc, mcp, ip];
    } else {
      base = new THREE.Group(); base.position.set(...F.base); palm.add(base);
      const abd = new THREE.Group(); abd.rotation.z = F.abd0; base.add(abd);
      const mcp = new THREE.Group(); abd.add(mcp); mcp.add(phalanx(F.L[0], F.w, d, false, f));
      const pip = new THREE.Group(); pip.position.y = F.L[0]; mcp.add(pip); pip.add(phalanx(F.L[1], F.w * 0.95, d * 0.95, false, f));
      const dip = new THREE.Group(); dip.position.y = F.L[1]; pip.add(dip); dip.add(phalanx(F.L[2], F.w * 0.9, d * 0.9, true, f));
      Object.assign(f.groups, { base, abd, mcp, pip, dip });
      f.chain = [mcp, pip, dip];
    }
    // explode: each link separates along its own +Y; the fingertip pad lifts off
    ex(base, F.key === 'thumb' ? [0.6, -0.2, 0.4] : [F.base[0] * 6, 1, 0.25], 0.03);
    f.chain.slice(1).forEach(g => ex(g, [0, 1, 0], 0.018));
    ex(f.tactile.pad, [0, 0, 1], 0.025);
    f.tip = new THREE.Object3D(); f.tip.position.y = F.L[2] * 0.62; f.tip.position.z = d * 0.5; f.chain[2].add(f.tip);
    fingers[F.key] = f;
  }

  // ---------- tendons: 12 routes from forearm spools to their insertion points ----------
  const A = (obj, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); obj.add(o); return o; };
  const tendonDefs = [];
  const SPOOL = { thumb: [3, 11], index: [2, 6], middle: [1, 5], ring: [0, 4], little: [8, 9] };
  for (const F of FINGERS) {
    const f = fingers[F.key], g = f.groups;
    const jointsOf = F.key === 'thumb' ? ['cmc', 'ip'] : ['mcp', 'pip'];
    jointsOf.forEach((jt, k) => {
      const dx = k ? 0.0022 : -0.0022, spoolIdx = SPOOL[F.key][k], sp = spools[spoolIdx];
      const z = 0.0015; // inside the link: tendons run through internal channels
      const route = [A(sp, 0, 0.007, 0), A(sp, 0, 0.012, 0.0)];
      route.push(A(wrist, (F.key === 'thumb' ? 0.03 : F.base[0] * 0.9) + dx, -0.002, 0.028));
      if (F.key === 'thumb') {
        route.push(A(palm, 0.03 + dx, 0.012, 0.0095));
        route.push(A(g.base, dx, -0.004, z + 0.004));
        route.push(A(g.cmc, dx, F.L[0] * 0.5, z)); route.push(A(g.mcp, dx, 0, z));
        if (jt === 'cmc') route.push(A(g.mcp, dx, F.L[1] * 0.35, z));
        else { route.push(A(g.mcp, dx, F.L[1] * 0.6, z)); route.push(A(g.ip, dx, 0, z)); route.push(A(g.ip, dx, F.L[2] * 0.45, z * 0.95)); }
      } else {
        route.push(A(palm, F.base[0] + dx, 0.05, 0.0095));
        route.push(A(palm, F.base[0] + dx, 0.088, 0.0075));
        route.push(A(g.mcp, dx, 0, z + 0.004));
        if (jt === 'mcp') route.push(A(g.mcp, dx, F.L[0] * 0.3, z));
        else { route.push(A(g.mcp, dx, F.L[0] * 0.6, z)); route.push(A(g.pip, dx, 0, z)); route.push(A(g.pip, dx, F.L[1] * 0.55, z * 0.95)); }
      }
      tendonDefs.push({ finger: F.key, joint: jt, motor: spoolIdx, route });
          });
  }
  // thumb MCP tendon on spool 7; spool 10 is a spare
  tendonDefs.push({ finger: 'thumb', joint: 'tmcp', motor: 7, route: [A(spools[7], 0, 0.007, 0), A(spools[7], 0, 0.012, 0), A(wrist, 0.036, -0.002, 0.028), A(palm, 0.036, 0.014, 0.0095), A(fingers.thumb.groups.base, 0.004, 0, 0.004), A(fingers.thumb.groups.cmc, 0.004, fingers.thumb.def.L[0] * 0.8, 0.0015), A(fingers.thumb.groups.mcp, 0.004, 0.006, 0.0015)] });

  // labels for the anatomy lesson
  const lab = (key, obj) => labels.push({ key, obj, title: PART_INFO[key][0], text: PART_INFO[key][1] });
  lab('motors', motors[5]); lab('spools', A(spools[2], 0, 0, 0.003)); lab('pcb', A(pcb, 0.03, -0.06, 0));
  lab('pulleys', A(pulleys, 0.018, -0.004, 0.028)); lab('tendons', A(palm, 0.0095, 0.05, 0.02)); lab('palm', A(palm, -0.035, 0.03, 0.0));
  lab('intrinsic', A(intrinsic, -0.012, 0.07, 0.012)); lab('joint', A(fingers.middle.groups.pip, 0.011, 0, 0)); lab('sensor', A(fingers.index.groups.pip, 0.012, 0.004, 0));
  lab('tactile', A(fingers.index.tactile.pad, 0, 0, 0.003));

  // ---------- pose ----------
  // q: { thumb: {opp, cmc, tmcp, ip}, index: {abd, mcp, pip}, ... } in radians
  function pose(q) {
    for (const F of FINGERS) {
      const g = fingers[F.key].groups, s = q[F.key];
      if (F.key === 'thumb') { g.opp.rotation.y = -s.opp * 1.1; g.cmc.rotation.x = s.cmc; g.mcp.rotation.x = s.tmcp; g.ip.rotation.x = s.ip; }
      else { g.abd.rotation.z = F.abd0 + s.abd; g.mcp.rotation.x = s.mcp; g.pip.rotation.x = s.pip; g.dip.rotation.x = s.pip * DIP_COUPLING; }
    }
  }
  function setExplode(e) { for (const x of explodables) x.obj.position.copy(x.base).addScaledVector(x.dir, x.dist * e); }
  // tactile: value 0..1, cv = contact location along the pad (0 = base, 1 = tip)
  function drawTactile(f) {
    const T = f.tactile, g = T.g; g.fillStyle = '#16181d'; g.fillRect(0, 0, 64, 96);
    for (let r = 0; r < 6; r++) for (let c = 0; c < 4; c++) {
      const dy = (5 - r) / 5 - T.cv, dx = (c - 1.5) / 1.5;
      let p = T.dead ? 0 : T.value * Math.exp(-(dy * dy * 6 + dx * dx * 1.2));
      const h = 200 - p * 200;
      g.fillStyle = p < 0.03 ? '#262a31' : `hsl(${h}, 95%, ${42 + p * 18}%)`;
      g.beginPath(); g.roundRect(4 + c * 14.5, 4 + r * 15, 12, 12.5, 3); g.fill();
    }
    T.t.needsUpdate = true;
  }
  Object.values(fingers).forEach(drawTactile);
  root.traverse(o => { if (o.isMesh && o.material !== glass) { o.castShadow = true; o.receiveShadow = true; } });
  return { root, fingers, motors, spools, tendonDefs, labels, pose, setExplode, drawTactile, materials: M, palm, wrist };
}
