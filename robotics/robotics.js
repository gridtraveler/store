// AXIS: Robotics Lab 01. GRIDtRAVELER Labs.
// A six-axis arm with real forward kinematics, a damped-least-squares IK solver, joint-space and
// Cartesian trajectories and a small pick-and-place program, rendered live with three.js WebGPU.
import * as THREE from 'three/webgpu';
import { pass, mrt, normalView, screenUV, screenSize, vec2, float, builtinAOContext } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { JOINTS, N, LIM, TOOL, REACH, DOWN, fk, ik, ikState, manipulability, clamp, deg, rad, quintic } from './robot.js';
import { buildRobot } from './robot-model.js';
import { Harness, conduitMaterial } from './harness.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

// ---------- the robot: shared kinematics, realistic model, elastic cables ----------

// ---------- renderer & stage ----------
const canvas = $('#view');
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
try { await renderer.init(); }
catch (e) { const b = $('#errbox'); b.hidden = false; b.textContent = 'This browser cannot run the 3D lab (WebGPU and WebGL 2 are both unavailable).'; throw e; }
$('#api').textContent = renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0b0d12');
scene.fog = new THREE.Fog('#0b0d12', 6, 16);
try { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.6; } catch { /* lights alone are fine */ }

const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.05, 60);
camera.position.set(2.9, 1.9, 2.6);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0.35, 0.62, 0);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 1.6; controls.maxDistance = 7; controls.maxPolarAngle = Math.PI * 0.49;
controls.autoRotate = true; controls.autoRotateSpeed = 0.35;

scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x1a1410, 0.5));
const key = new THREE.DirectionalLight(0xfff1e0, 1.7);
key.position.set(3, 5, 2.5); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 2; key.shadow.camera.left = -1.6; key.shadow.camera.right = 1.6; key.shadow.camera.top = 1.6; key.shadow.camera.bottom = -1.6; key.shadow.camera.near = 1; key.shadow.camera.far = 12; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.012;
scene.add(key);
const rim = new THREE.DirectionalLight(0xff8a6a, 1.4); rim.position.set(-3, 2.5, -3); scene.add(rim);
const fill = new THREE.DirectionalLight(0x7fd8ff, 0.5); fill.position.set(-2, 1, 3); scene.add(fill);

// floor: dark disc with a fine grid and a soft light pool
const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 96), new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.85, metalness: 0.1 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const grid = new THREE.GridHelper(8, 32, 0x3a3f4a, 0x22262e); grid.position.y = 0.001;
grid.material.transparent = true; grid.material.opacity = 0.55; scene.add(grid);
const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.425, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff6b4a').multiplyScalar(1.6) }));
ring.position.y = 0.002; scene.add(ring);

const robot = buildRobot(scene);
const { links, L6 } = robot;
const graphite = robot.materials.anod;
const sh = m => { m.castShadow = true; m.receiveShadow = true; return m; };
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = sh(new THREE.Mesh(geo, mat)); m.position.set(x, y, z); return m; };
let gripOpen = 1, gripTarget = 1;
const setGrip = open => robot.setFingers(0.051 + 0.03 * open);

// dress pack: corrugated conduit clamped to the links (fixed-length elastic rod per free span),
// collisions against every link volume and between conduits
const links_ = robot.links, bse = robot.base;
const clampMat = robot.materials.anod;
const conduit = new Harness(scene, {
  radius: 0.0125, material: conduitMaterial(0x15161a), clampMat, colliders: robot.colliders, pitch: 0.0075,
  clamps: [
    { obj: bse, p: [-0.31, 0.088, 0], t: [-1, 0, 0], mount: false },
    { obj: links_[0], p: [-0.215, 0.215, 0.04], t: [0, 1, 0], tOut: [-0.35, 1, 0], mount: [1, 0, 0], standoff: 0.03, slack: 1.16 },
    { obj: links_[1], p: [-0.16, 0.22, 0], t: [0, 1, 0], tIn: [0.35, 1, 0], mount: [1, 0, 0], standoff: 0.025, slack: 1.2 },
    { obj: links_[1], p: [-0.145, 0.4, 0], t: [0, 1, 0], tOut: [-0.5, 1, 0.25], mount: [1, 0, 0], standoff: 0.025, free: false },
    { obj: links_[2], p: [-0.13, -0.02, 0.125], t: [0, 1, 0], tIn: [0.5, 1, 0], mount: [1, 0, 0], standoff: 0.028, slack: 1.3 },
    { obj: links_[3], p: [-0.092, 0.085, 0], t: [0, 1, 0], mount: [1, 0, 0], standoff: 0.012, slack: 1.12 },
    { obj: links_[3], p: [-0.088, 0.215, 0], t: [0, 1, 0], mount: [1, 0, 0], standoff: 0.016, free: false },
  ],
});
const airHose = new Harness(scene, {
  radius: 0.0062, material: new THREE.MeshPhysicalMaterial({ color: 0x2f7fd0, roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.3 }), clampMat, colliders: robot.colliders, samples: 40,
  clamps: [
    { obj: links_[3], p: [-0.088, 0.232, 0.0], t: [0, 1, 0], mount: false },
    { obj: links_[5], p: [-0.094, 0.045, 0], t: [1, 0, 0], mount: false, slack: 1.22 },
  ],
});
const cables = [conduit, airHose];
conduit.others = [airHose]; airHose.others = [conduit];
{ // junction block where the conduit splits into the wrist air line
  const j = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.03, 0.034, 2, 0.005), robot.materials.anod); j.position.set(-0.088, 0.228, 0); j.castShadow = true; links_[3].add(j);
}
function stepCables(dt) {
  scene.updateMatrixWorld();
  airHose.step(dt); conduit.step(dt); airHose.resolve();
  conduit.render(); airHose.render();
}

// joint frames (lesson 1)
const frameAxes = links.map(l => { const a = new THREE.AxesHelper(0.16); a.material.depthTest = false; a.renderOrder = 10; l.add(a); return a; });
const tcpAxes = new THREE.AxesHelper(0.12); tcpAxes.position.copy(TOOL); tcpAxes.material.depthTest = false; tcpAxes.renderOrder = 10; L6.add(tcpAxes);

// ---------- work cell: two tables and three blocks ----------
const TABLE_H = 0.34, BLOCK = 0.08;
const tableTop = new THREE.MeshStandardMaterial({ color: 0x5a5e66, roughness: 0.55, metalness: 0.3 });
const tables = [new THREE.Vector3(0.82, 0, 0.5), new THREE.Vector3(0.82, 0, -0.5)];
for (const t of tables) {
  scene.add(mesh(new THREE.BoxGeometry(0.46, TABLE_H - 0.02, 0.4), graphite, t.x, (TABLE_H - 0.02) / 2, t.z));
  scene.add(mesh(new THREE.BoxGeometry(0.48, 0.02, 0.42), tableTop, t.x, TABLE_H - 0.01, t.z));
}
scene.add(mesh(new THREE.TorusGeometry(0.07, 0.003, 6, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color('#19d3c5').multiplyScalar(1.6) }), tables[1].x, TABLE_H + 0.002, tables[1].z));
const blockMats = ['#ff6b4a', '#d9d4ca', '#19d3c5'].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4 }));
const startSpots = [[-0.12, 0.08], [0.02, -0.08], [0.13, 0.07]].map(([dx, dz]) => new THREE.Vector3(tables[0].x + dx, TABLE_H + BLOCK / 2, tables[0].z + dz));
const blocks = blockMats.map((m, i) => { const b = mesh(new THREE.BoxGeometry(BLOCK, BLOCK, BLOCK), m); scene.add(b); return b; });
function resetBlocks() { blocks.forEach((b, i) => { scene.attach(b); b.position.copy(startSpots[i]); b.rotation.set(0, i * 0.4 - 0.4, 0); }); }
resetBlocks();
const stackSlot = i => new THREE.Vector3(tables[1].x, TABLE_H + BLOCK / 2 + i * BLOCK, tables[1].z);

// IK target (lesson 2) and reach envelope
const target = new THREE.Group();
const targetBall = new THREE.Mesh(new THREE.SphereGeometry(0.035, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff6b4a').multiplyScalar(2) }));
const targetHalo = new THREE.Mesh(new THREE.SphereGeometry(0.075, 32, 16), new THREE.MeshBasicMaterial({ color: 0xff6b4a, transparent: true, opacity: 0.16, depthWrite: false }));
const targetStem = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 1, 6), new THREE.MeshBasicMaterial({ color: 0xff6b4a, transparent: true, opacity: 0.45 }));
target.add(targetBall, targetHalo); scene.add(target, targetStem);
target.position.set(0.75, 0.55, 0.15);
const envelope = new THREE.Mesh(new THREE.SphereGeometry(REACH, 48, 24), new THREE.MeshBasicMaterial({ color: 0x19d3c5, wireframe: true, transparent: true, opacity: 0.08, depthWrite: false }));
envelope.position.set(0, 0.4, 0); scene.add(envelope);

// tool path trace
const TRACE = 900;
const traceGeo = new THREE.BufferGeometry();
traceGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRACE * 3), 3));
const trace = new THREE.Line(traceGeo, new THREE.LineBasicMaterial({ color: new THREE.Color('#19d3c5').multiplyScalar(1.8), transparent: true, opacity: 0.9 }));
trace.frustumCulled = false; scene.add(trace);
let traceN = 0;
function traceReset() { traceN = 0; traceGeo.setDrawRange(0, 0); }
function tracePush(p) {
  const a = traceGeo.attributes.position.array;
  if (traceN >= TRACE) { a.copyWithin(0, 3); traceN = TRACE - 1; }
  a[traceN * 3] = p.x; a[traceN * 3 + 1] = p.y; a[traceN * 3 + 2] = p.z; traceN++;
  traceGeo.attributes.position.needsUpdate = true; traceGeo.setDrawRange(0, traceN);
}

// ---------- post ----------
const Pipeline = THREE.RenderPipeline || THREE.PostProcessing;
const post = new Pipeline(renderer);
const prePass = pass(scene, camera);
prePass.setMRT(mrt({ output: normalView }));
const aoPass = ao(prePass.getTextureNode('depth'), prePass.getTextureNode(), camera);
aoPass.resolutionScale = 0.5;
const sp = pass(scene, camera);
// 3x3 tent blur over the half-res AO buffer: removes the GTAO noise pattern (speckle) on smooth paint
const aoT = aoPass.getTextureNode(), aoPx = vec2(2, 2).div(screenSize);
let aoSum = float(0);
for (const [dx, dy, w] of [[0, 0, 4], [1, 0, 2], [-1, 0, 2], [0, 1, 2], [0, -1, 2], [1, 1, 1], [-1, 1, 1], [1, -1, 1], [-1, -1, 1]])
  aoSum = aoSum.add(aoT.sample(screenUV.add(vec2(dx, dy).mul(aoPx))).r.mul(w / 16));
sp.contextNode = builtinAOContext(aoSum);
const col = sp.getTextureNode('output');
post.outputNode = col.add(bloom(col, 0.22, 0.25, 1.1));

// ---------- state ----------
const q = new Float64Array([0, rad(-28), rad(-62), 0, rad(-88), 0]);
const qPrev = Float64Array.from(q);
let HOME;
{ const t = Float64Array.from(q); ik(t, new THREE.Vector3(0.62, 0.78, 0), DOWN, 200); HOME = t; q.set(t); }
let lesson = 'fk';
const tcp = new THREE.Vector3(), tcpAxis = new THREE.Vector3();

// ---------- pick & place program ----------
const CODE = [
  ['<span class="k">for</span> block <span class="k">in</span> blocks:', 0],
  ['    <span class="f">move_j</span>(above(block))', 1],
  ['    <span class="f">move_l</span>(block)', 2],
  ['    gripper.<span class="f">close</span>()', 3],
  ['    <span class="f">move_l</span>(above(block))', 4],
  ['    <span class="f">move_j</span>(above(stack))', 5],
  ['    <span class="f">move_l</span>(stack.next_slot())', 6],
  ['    gripper.<span class="f">open</span>()', 7],
  ['    <span class="f">move_l</span>(above(stack))', 8],
  ['<span class="f">move_j</span>(home)', 9],
];
$('#code').innerHTML = CODE.map(([h]) => `<span>${h}</span>`).join('');
const UP = new THREE.Vector3(0, 0.2, 0);
function buildProgram() {
  const steps = [];
  blocks.forEach((b, i) => {
    const p = startSpots[i], s = stackSlot(i);
    steps.push({ t: 'j', at: p.clone().add(UP), line: 1, label: `Approach block ${i + 1}` });
    steps.push({ t: 'l', at: p.clone(), line: 2, label: 'Descend' });
    steps.push({ t: 'grip', open: 0, block: i, line: 3, label: 'Grip' });
    steps.push({ t: 'l', at: p.clone().add(UP), line: 4, label: 'Lift' });
    steps.push({ t: 'j', at: s.clone().add(UP), line: 5, label: 'Carry to stack' });
    steps.push({ t: 'l', at: s.clone(), line: 6, label: `Place on level ${i + 1}` });
    steps.push({ t: 'grip', open: 1, block: i, line: 7, label: 'Release' });
    steps.push({ t: 'l', at: s.clone().add(UP), line: 8, label: 'Retract' });
  });
  steps.push({ t: 'home', line: 9, label: 'Home' });
  return steps;
}
const prog = { steps: [], i: -1, t: 0, dur: 1, running: false, speed: 1, done: false, held: -1, q0: null, q1: null, p0: null, p1: null };
function startStep() {
  const s = prog.steps[prog.i];
  prog.t = 0;
  if (s.t === 'j' || s.t === 'home') {
    prog.q0 = Float64Array.from(q);
    prog.q1 = s.t === 'home' ? Float64Array.from(HOME) : (() => { const t = Float64Array.from(q); ik(t, s.at, DOWN, 160); return t; })();
    // keep the base turning the short way and the wrist roll unwound
    let maxd = 0; for (let j = 0; j < N; j++) maxd = Math.max(maxd, Math.abs(prog.q1[j] - prog.q0[j]));
    prog.dur = Math.max(1.0, maxd / 0.95);
  } else if (s.t === 'l') {
    fk(q, tcp); prog.p0 = tcp.clone(); prog.p1 = s.at.clone();
    prog.dur = Math.max(0.6, prog.p0.distanceTo(prog.p1) / 0.24);
  } else prog.dur = 0.55;
  $$('#code > span').forEach((el, k) => el.classList.toggle('cur', k === s.line));
  setState(s.label);
}
function runProgram() {
  if (prog.done || prog.i < 0) { resetCell(); prog.steps = buildProgram(); prog.i = 0; prog.done = false; startStep(); }
  prog.running = !prog.running;
  $('#run').textContent = prog.running ? 'Pause' : 'Resume';
}
function resetCell() {
  prog.running = false; prog.i = -1; prog.done = false; prog.held = -1;
  resetBlocks(); q.set(HOME); gripTarget = 1; traceReset();
  $('#run').textContent = 'Run'; $$('#code > span').forEach(el => el.classList.remove('cur'));
  setState('Ready');
}
function stepProgram(dt) {
  if (!prog.running || prog.i < 0) return;
  const s = prog.steps[prog.i];
  prog.t = Math.min(1, prog.t + dt * prog.speed / prog.dur);
  const k = quintic(prog.t);
  if (s.t === 'j' || s.t === 'home') for (let j = 0; j < N; j++) q[j] = prog.q0[j] + (prog.q1[j] - prog.q0[j]) * k;
  else if (s.t === 'l') ik(q, prog.p0.clone().lerp(prog.p1, k), DOWN, 12);
  else if (s.t === 'grip') {
    gripTarget = s.open;
    if (prog.t >= 1) {
      const b = blocks[s.block];
      if (s.open === 0) { L6.attach(b); prog.held = s.block; }
      else { scene.attach(b); b.position.copy(stackSlot(s.block)); b.rotation.set(0, b.rotation.y, 0); prog.held = -1; }
    }
  }
  if (prog.t >= 1) {
    if (++prog.i >= prog.steps.length) { prog.running = false; prog.done = true; prog.i = -1; $('#run').textContent = 'Run again'; setState('Program complete · 3 blocks stacked'); $$('#code > span').forEach(el => el.classList.remove('cur')); }
    else startStep();
  }
}

// ---------- UI ----------
function setState(t, warn = false) { const s = $('#state'); s.textContent = t; s.classList.toggle('warn', warn); }
$('#sliders').innerHTML = JOINTS.map((j, i) => `<label class="sl" title="${j.role}"><span>${j.name}</span><input type="range" min="${j.min}" max="${j.max}" step="0.5" data-j="${i}"><output id="o${i}"></output></label>`).join('');
$('#joints').innerHTML = JOINTS.map((j, i) => `<div class="jt" title="${j.role}"><span>${j.name}</span><div class="bar"><i id="jb${i}"></i></div><b id="jv${i}"></b></div>`).join('');
const sliders = $$('#sliders input');
function syncSliders() { sliders.forEach((s, i) => { s.value = deg(q[i]).toFixed(1); $('#o' + i).textContent = deg(q[i]).toFixed(0) + '°'; }); }
sliders.forEach(s => s.addEventListener('input', () => { const i = +s.dataset.j; q[i] = rad(+s.value); $('#o' + i).textContent = Math.round(+s.value) + '°'; }));

function setLesson(l) {
  if (l === 'map') { openMap(); return; }
  lesson = l;
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.lesson === l));
  $$('.lesson').forEach(d => d.hidden = d.dataset.for !== l);
  const fkOn = l === 'fk';
  frameAxes.forEach(a => a.visible = fkOn && $('#frames').checked); tcpAxes.visible = fkOn && $('#frames').checked;
  target.visible = targetStem.visible = l === 'ik';
  envelope.visible = l === 'ik' && $('#workspace').checked;
  $('#code').hidden = l !== 'pp';
  if (l !== 'pp') { if (prog.held >= 0 || prog.i >= 0 || prog.done) resetCell(); prog.running = false; }
  if (l === 'fk') { syncSliders(); setState('Move the sliders'); }
  if (l === 'ik') { traceReset(); if (prog.held < 0) gripTarget = 1; setState('Drag the target'); }
  if (l === 'pp') { resetCell(); }
  if (l === 'anat') enterAnatomy(); else setExplodeTarget(0);
  controls.autoRotate = false;
}
$$('.tabs button').forEach(b => b.onclick = () => setLesson(b.dataset.lesson));
$('#frames').onchange = () => setLesson('fk');
$('#workspace').onchange = () => envelope.visible = $('#workspace').checked;
$('#rand').onclick = () => { const a = Math.random() * Math.PI * 1.6 - 0.8, r = 0.45 + Math.random() * 0.75; target.position.set(Math.cos(a) * r, 0.15 + Math.random() * 1.0, Math.sin(a) * r); };
$('#run').onclick = runProgram;
$('#reset').onclick = resetCell;
$$('#speed button').forEach(b => b.onclick = () => { prog.speed = +b.dataset.s; $$('#speed button').forEach(x => x.classList.toggle('on', x === b)); });

// roadmap
const MONTHS = [
  { n: '01', t: 'Math & Python', p: 'Vectors, matrices and rotations are the language of robots. Get fluent in Python and NumPy at the same time.',
    r: [['Essence of Linear Algebra', 'https://www.3blue1brown.com/topics/linear-algebra', '3Blue1Brown · video series'], ['NumPy: learn', 'https://numpy.org/learn/', 'official tutorials']],
    b: 'Write rotation matrices by hand and animate a 2-link arm in Python.' },
  { n: '02', t: 'Kinematics', p: 'Forward and inverse kinematics, frames, Jacobians and singularities: everything this lab shows, done properly.',
    r: [['Modern Robotics (Lynch & Park)', 'https://hades.mech.northwestern.edu/index.php/Modern_Robotics', 'Northwestern · free book + videos'], ['Modern Robotics on Coursera', 'https://www.coursera.org/specializations/modernrobotics', 'free to audit'], ['Robotics Toolbox for Python', 'https://github.com/petercorke/robotics-toolbox-python', 'Peter Corke · open source']],
    b: 'Implement FK and a damped-least-squares IK solver for a 6-axis arm.' },
  { n: '03', t: 'ROS 2', p: 'The Robot Operating System is how real robots are wired together: nodes, topics, services, TF frames and URDF models.',
    r: [['ROS 2 tutorials', 'https://docs.ros.org/en/jazzy/Tutorials.html', 'official docs'], ['Gazebo', 'https://gazebosim.org/', 'open-source robot simulator']],
    b: 'Describe your arm in URDF and drive it in Gazebo from a ROS 2 node.' },
  { n: '04', t: 'Dynamics & control', p: 'Forces, torques and feedback. PID first, then model-based control and how robots stay stable and safe.',
    r: [['Underactuated Robotics (MIT)', 'https://underactuated.csail.mit.edu/', 'Russ Tedrake · free course notes'], ['MuJoCo', 'https://mujoco.org/', 'open-source physics engine']],
    b: 'Tune a PID joint controller in MuJoCo and plot the step response.' },
  { n: '05', t: 'Perception & manipulation', p: 'Cameras, depth, point clouds and grasping: how a robot sees an object and picks it up.',
    r: [['Robotic Manipulation (MIT)', 'https://manipulation.csail.mit.edu/', 'Russ Tedrake · free course notes'], ['OpenCV tutorials', 'https://docs.opencv.org/4.x/d9/df8/tutorial_root.html', 'official docs']],
    b: 'Detect a coloured block with a camera and pick it up in simulation.' },
  { n: '06', t: 'Learning & a real robot', p: 'Robot learning from demonstrations, then hardware: build a low-cost open-source arm and teach it a task.',
    r: [['LeRobot', 'https://github.com/huggingface/lerobot', 'Hugging Face · open source'], ['SO-ARM100', 'https://github.com/TheRobotStudio/SO-ARM100', 'open-source low-cost arm']],
    b: 'Train a policy that stacks blocks, film it, and publish the repo.' },
];
$('#months').innerHTML = MONTHS.map(m => `<article class="month"><header><i>MONTH ${m.n}</i><h4>${m.t}</h4></header><p>${m.p}</p><ul>${m.r.map(([a, u, s]) => `<li><a href="${u}" target="_blank" rel="noopener">${a} ↗</a><small>${s}</small></li>`).join('')}</ul><div class="build"><b>Build</b>${m.b}</div></article>`).join('');
function openMap() { $('#roadmap').hidden = false; }
$('#openmap').onclick = openMap;
$('#closemap').onclick = () => $('#roadmap').hidden = true;
addEventListener('keydown', e => { if (e.key === 'Escape') $('#roadmap').hidden = true; });

// ---------- anatomy: exploded joint drives ----------
const ANAT = [0, rad(-22), rad(-70), 0, rad(-60), 0];
let explodeT = 0, explodeV = 0, camTween = 0, selected = null;
const camFrom = { p: new THREE.Vector3(), t: new THREE.Vector3() }, camTo = { p: new THREE.Vector3(2.05, 1.05, 1.15), t: new THREE.Vector3(0.0, 0.8, 0.42) };
const tagsEl = $('#tags');
const tags = robot.labels.map((L, i) => {
  const el = document.createElement('button'); el.className = 'tag'; el.innerHTML = '<i></i><em></em><b>' + L.title + '</b>';
  el.onclick = () => selectPart(i); tagsEl.appendChild(el); return el;
});
$('#parts').innerHTML = robot.labels.map((L, i) => '<li><button data-i="' + i + '"><i>' + String(i + 1).padStart(2, '0') + '</i>' + L.title + '</button></li>').join('');
$$('#parts button').forEach(b => b.onclick = () => selectPart(+b.dataset.i));
function selectPart(i) {
  selected = robot.labels[i];
  if (explodeT < 0.5) setExplodeTarget(1);
  $$('#parts button').forEach((b, k) => b.classList.toggle('on', k === i));
  tags.forEach((t, k) => t.classList.toggle('on', k === i));
  $('#partinfo').innerHTML = '<b>' + selected.title + '</b><span>' + selected.text + '</span>';
}
function setExplodeTarget(e) {
  explodeT = e; $('#explode').value = Math.round(e * 100); $('#explodeOut').textContent = Math.round(e * 100) + '%';
  $('#explodeBtn').textContent = e > 0.5 ? 'Assemble' : 'Explode the arm';
}
$('#explode').oninput = e => setExplodeTarget(+e.target.value / 100);
$('#explodeBtn').onclick = () => setExplodeTarget(explodeT > 0.5 ? 0 : 1);
function enterAnatomy() {
  camFrom.p.copy(camera.position); camFrom.t.copy(controls.target); camTween = 1e-6;
  setState('Anatomy · shoulder drive J2');
  setTimeout(() => { if (lesson === 'anat' && explodeT === 0) setExplodeTarget(1); }, 700);
}
const _tv = new THREE.Vector3();
function updateTags() {
  const show = lesson === 'anat' && explodeV > 0.55 && $('#labelsOn').checked;
  tagsEl.style.display = show ? '' : 'none';
  robot.labels.forEach(L => L.obj.scale.setScalar(1));
  if (!show) return;
  // runs after the camera has moved this frame; GPU-composited transforms with sub-pixel precision, no layout reads
  camera.updateMatrixWorld();
  const W = innerWidth, H = innerHeight;
  robot.labels.forEach((L, i) => {
    L.obj.getWorldPosition(_tv); _tv.y += 0.02; _tv.project(camera);
    const x = (_tv.x * 0.5 + 0.5) * W, y = (-_tv.y * 0.5 + 0.5) * H + (i % 2 ? -26 : 26);
    tags[i].style.transform = `translate3d(${(x - 6).toFixed(2)}px, ${y.toFixed(2)}px, 0) translateY(-50%)`;
    const vis = _tv.z < 1 ? '1' : '0'; if (tags[i].style.opacity !== vis) tags[i].style.opacity = vis;
  });
  if (selected) selected.obj.scale.setScalar(1 + 0.05 * (0.5 + 0.5 * Math.sin(performance.now() / 180)));
}

// drag the IK target
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), dragPlane = new THREE.Plane(), hit = new THREE.Vector3();
let dragging = false;
function setNdc(e) { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, camera); }
canvas.addEventListener('pointerdown', e => {
  controls.autoRotate = false;
  if (lesson !== 'ik') return;
  setNdc(e);
  if (ray.intersectObjects([targetBall, targetHalo]).length) {
    dragging = true; controls.enabled = false; canvas.setPointerCapture(e.pointerId);
    dragPlane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), target.position);
  }
});
canvas.addEventListener('pointermove', e => {
  if (lesson === 'ik' && !dragging) { setNdc(e); canvas.style.cursor = ray.intersectObjects([targetBall, targetHalo]).length ? 'grab' : ''; }
  if (!dragging) return;
  setNdc(e);
  if (ray.ray.intersectPlane(dragPlane, hit)) { hit.y = clamp(hit.y, 0.04, 1.9); target.position.copy(hit); }
});
addEventListener('pointerup', () => { if (dragging) { dragging = false; controls.enabled = true; } });

// servo sound
const audio = { ctx: null };
function startAudio() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const g = ctx.createGain(); g.gain.value = 0; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 4;
  const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 180; o.connect(f); f.connect(g); g.connect(ctx.destination); o.start();
  Object.assign(audio, { ctx, g, f, o });
}
function updateAudio(vel) {
  if (!audio.ctx) return;
  const t = audio.ctx.currentTime, v = Math.min(vel, 3);
  audio.g.gain.setTargetAtTime(Math.min(0.05, v * 0.03), t, 0.05);
  audio.o.frequency.setTargetAtTime(140 + v * 260, t, 0.05); audio.f.frequency.setTargetAtTime(600 + v * 900, t, 0.05);
}

$('#start').onclick = () => {
  try { startAudio(); } catch { /* silent is fine */ }
  $('#intro').classList.add('out'); $('#lessons').hidden = false; $('#telemetry').hidden = false;
  setLesson('fk');
};

function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
window.__axis = { renderer, capture: null, camera, controls, robot, cables };

// ---------- frame ----------
setLesson('fk'); controls.autoRotate = true; $('#lessons').hidden = true; $('#telemetry').hidden = true;
let last = performance.now(), frames = 0, fpsT = 0, tele = 0, idleT = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.05); last = now;
  frames++; fpsT += dt; if (fpsT > 0.5) { $('#fps').textContent = Math.round(frames / fpsT) + ' fps'; frames = 0; fpsT = 0; }
  qPrev.set(q);

  if ($('#intro').classList.contains('out')) {
    if (lesson === 'ik') {
      const err = ik(q, target.position, $('#vertical').checked ? DOWN : null, 10);
      fk(q, tcp); tracePush(tcp);
      targetBall.material.color.set(err > 0.01 ? '#ffb347' : '#ff6b4a').multiplyScalar(2);
    } else if (lesson === 'pp') { stepProgram(dt); fk(q, tcp); if (prog.running) tracePush(tcp); }
    else if (lesson === 'anat') { for (let j = 0; j < N; j++) q[j] += (ANAT[j] - q[j]) * (1 - Math.exp(-dt * 3)); gripTarget = 1; }
  } else { // idle demo behind the intro: the arm draws a slow figure in the air
    idleT += dt;
    const p = new THREE.Vector3(0.68 + 0.12 * Math.sin(idleT * 0.7), 0.7 + 0.18 * Math.sin(idleT * 1.4), 0.32 * Math.sin(idleT * 0.7 + 1));
    ik(q, p, DOWN, 8); fk(q, tcp); tracePush(tcp);
  }

  // pose the geometry from the joint vector
  explodeV += (explodeT - explodeV) * (1 - Math.exp(-dt * 2.2)); robot.setExplode(explodeV < 0.001 ? 0 : explodeV);
  robot.pose(q); stepCables(dt);
  if (camTween > 0) { camTween = Math.min(1, camTween + dt / 1.4); const k = quintic(camTween); camera.position.lerpVectors(camFrom.p, camTo.p, k); controls.target.lerpVectors(camFrom.t, camTo.t, k); if (camTween >= 1) camTween = 0; }
  gripOpen += (gripTarget - gripOpen) * (1 - Math.exp(-dt * 12)); setGrip(gripOpen);
  target.position && targetStem.position.set(target.position.x, target.position.y / 2, target.position.z);
  targetStem.scale.y = Math.max(target.position.y, 0.001);
  targetHalo.scale.setScalar(1 + 0.12 * Math.sin(now / 300));

  let vel = 0; for (let j = 0; j < N; j++) vel += Math.abs(q[j] - qPrev[j]); updateAudio(vel / Math.max(dt, 1e-3));

  if ((tele = (tele + 1) % 4) === 0 && !$('#telemetry').hidden) {
    fk(q, tcp, tcpAxis);
    for (let i = 0; i < N; i++) {
      $('#jv' + i).textContent = deg(q[i]).toFixed(1) + '°';
      $('#jb' + i).style.left = ((q[i] - LIM[i][0]) / (LIM[i][1] - LIM[i][0]) * 100).toFixed(1) + '%';
    }
    // report in a right-handed robot frame: X forward, Y left, Z up
    $('#tx').textContent = Math.round(tcp.x * 1000); $('#ty').textContent = Math.round(-tcp.z * 1000); $('#tz').textContent = Math.round(tcp.y * 1000);
    $('#err').textContent = lesson === 'ik' || lesson === 'pp' ? (ikState.err * 1000).toFixed(1) + ' mm' : '—';
    const w = manipulability(q);
    $('#manip').textContent = w.toFixed(3);
    $('#manipbar').style.width = clamp(w / 0.25 * 100, 2, 100) + '%';
    if (lesson === 'ik') {
      if (ikState.err > 0.01) setState('Out of reach · closest pose shown', true);
      else if (w < 0.03) setState('Near a singularity', true);
      else setState('On target');
    }
    if (lesson === 'fk') syncSliders();
  }

  controls.update();
  updateTags();
  post.render();
  if (window.__axis.capture) { const cb = window.__axis.capture; window.__axis.capture = null; cb(canvas.toDataURL('image/jpeg', 0.92)); }
});
