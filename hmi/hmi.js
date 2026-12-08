// AURA: concept cockpit HMI. GRIDtRAVELER Labs.
// three.js WebGPURenderer (falls back to WebGL 2), TSL sky shader, bloom post-processing,
// a 2D-canvas UI mapped onto a curved pillar-to-pillar display, AR guidance on the road and Web Audio sound design.
import * as THREE from 'three/webgpu';
import { pass, uniform, mix, smoothstep, normalize, positionLocal, dot, pow, max, vec3, step, fract } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = s => document.querySelector(s);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------- driving characters ----------
const MODES = {
  comfort: { name: 'Comfort', accent: '#ff6b4a', accent2: '#ffb347', top: '#0a0f24', mid: '#3b1a4c', hor: '#ff6f6a', fog: '#2a1531', sun: '#ffb070', speed: 72, fov: 55, bloom: 0.7, chord: [523.25, 659.25, 783.99], wave: 'sine' },
  sport: { name: 'Sport', accent: '#ff2d55', accent2: '#ff8a00', top: '#08050f', mid: '#330a22', hor: '#ff4262', fog: '#250818', sun: '#ff7a4a', speed: 132, fov: 61, bloom: 1.0, chord: [440, 554.37, 659.25, 880], wave: 'triangle' },
  pilot: { name: 'Autopilot', accent: '#19d3c5', accent2: '#8f7bff', top: '#040a1a', mid: '#17244f', hor: '#ff5f9a', fog: '#1a1a3d', sun: '#ff9ac0', speed: 96, fov: 55, bloom: 0.8, chord: [587.33, 739.99, 880, 1174.66], wave: 'sine' },
};
const KEYS = ['accent', 'accent2', 'top', 'mid', 'hor', 'fog', 'sun'];
const P = Object.fromEntries(KEYS.map(k => [k, new THREE.Color(MODES.comfort[k])]));
let mode = 'comfort', modeT = 0;

// ---------- renderer ----------
const canvas = $('#view');
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
try { await renderer.init(); }
catch (e) { $('#err').hidden = false; $('#err').textContent = 'This browser cannot run the real-time cockpit (WebGPU and WebGL 2 are both unavailable).'; throw e; }
$('#api').textContent = renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(P.fog.clone(), 0.0026);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 1500);
const VIEWS = { cabin: { pos: new THREE.Vector3(0, 1.36, 0.72), look: new THREE.Vector3(0, 0.55, -12), name: 'Cabin view' },
                driver: { pos: new THREE.Vector3(-0.55, 1.33, 0.2), look: new THREE.Vector3(-0.45, 0.5, -12), name: 'Driver view' } };
let view = 'cabin';
const camPos = VIEWS.cabin.pos.clone(), camLook = VIEWS.cabin.look.clone();

// ---------- sky (TSL) ----------
const uTop = uniform(P.top.clone()), uMid = uniform(P.mid.clone()), uHor = uniform(P.hor.clone()), uSun = uniform(P.sun.clone()), uFog = uniform(P.fog.clone());
{
  const d = normalize(positionLocal), h = d.y;
  let col = mix(uHor, uMid, smoothstep(0.0, 0.2, h));
  col = mix(col, uTop, smoothstep(0.14, 0.7, h));
  const sunDir = vec3(0.32, 0.055, -1).normalize();
  const s = max(dot(d, sunDir), 0.0);
  const disc = smoothstep(0.9968, 0.9982, s);
  const stripes = mix(1.0, step(0.45, fract(h.mul(150.0))), step(h, 0.058));
  col = col.add(uSun.mul(disc.mul(stripes).mul(1.7))).add(uSun.mul(pow(s, 90.0).mul(0.7).add(pow(s, 7.0).mul(0.14))));
  col = mix(uFog, col, smoothstep(-0.03, 0.005, h));
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  skyMat.fog = false;
  skyMat.colorNode = col;
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMat));
}

// ---------- light ----------
const hemi = new THREE.HemisphereLight(P.mid.clone(), 0x040508, 0.55);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0xa9b8ff, 0.35);
moon.position.set(-30, 60, 20);
scene.add(moon);
const glowLight = new THREE.PointLight(P.accent.clone(), 2.2, 3.2, 1.6);
glowLight.position.set(0, 1.02, -0.62);
scene.add(glowLight);

// ---------- world ----------
const L = 420; // loop length of the moving world, metres
const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ color: 0x06070b, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const road = new THREE.Mesh(new THREE.PlaneGeometry(14, 3000), new THREE.MeshStandardMaterial({ color: 0x0d0e14, roughness: 0.42, metalness: 0.15 }));
road.rotation.x = -Math.PI / 2; road.position.y = 0.005;
scene.add(road);
const lineMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 0.8, 0.85) });
for (const x of [-6.75, 6.75]) {
  const edge = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 3000), lineMat);
  edge.rotation.x = -Math.PI / 2; edge.position.set(x, 0.01, 0);
  scene.add(edge);
}

const dummy = new THREE.Object3D();
function mover(geo, mat, items) {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { mesh, items };
}
function moveAll(m, dist) {
  for (let i = 0; i < m.items.length; i++) {
    const it = m.items[i];
    const z = ((it.z + dist) % L) - L + 24;
    dummy.position.set(it.x, it.y || 0, z);
    dummy.rotation.set(0, it.ry || 0, it.rz || 0);
    dummy.scale.setScalar(it.s || 1);
    dummy.updateMatrix();
    m.mesh.setMatrixAt(i, dummy.matrix);
  }
  m.mesh.instanceMatrix.needsUpdate = true;
}

// lane dashes
const dashes = mover(new THREE.BoxGeometry(0.14, 0.012, 3.2), lineMat,
  [-2.33, 2.33].flatMap(x => Array.from({ length: Math.floor(L / 12) }, (_, k) => ({ x, y: 0.008, z: k * 12 }))));

// street lights: pole + arm (geometry pivot at the pole base, arm toward +x), glowing head, light pool on the road
const poleGeo = mergeGeometries([
  new THREE.CylinderGeometry(0.07, 0.11, 8, 8).translate(0, 4, 0),
  new THREE.BoxGeometry(2.3, 0.08, 0.1).translate(1.1, 7.95, 0),
]);
const lampItems = [-8.6, 8.6].flatMap((x, side) => Array.from({ length: Math.floor(L / 34) }, (_, k) => ({ x, z: k * 34 + side * 17, ry: side ? Math.PI : 0 })));
const poles = mover(poleGeo, new THREE.MeshStandardMaterial({ color: 0x14151b, roughness: 0.6, metalness: 0.4 }), lampItems);
const warm = new THREE.Color('#ffc58a');
const heads = mover(new THREE.BoxGeometry(0.7, 0.07, 0.24).translate(2.1, 7.88, 0), new THREE.MeshBasicMaterial({ color: warm.clone().multiplyScalar(5) }), lampItems);
const poolTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
const pools = mover(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2).translate(2.3, 0.012, 0),
  new THREE.MeshBasicMaterial({ map: poolTex, color: warm.clone().multiplyScalar(0.22), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), lampItems);

// palms: trunk + drooping fronds merged into one silhouette geometry
function palmGeometry() {
  const parts = [new THREE.CylinderGeometry(0.13, 0.24, 9.5, 7, 6).translate(0, 4.75, 0)];
  for (let k = 0; k < 10; k++) {
    const fr = new THREE.PlaneGeometry(4.2, 0.75, 8, 1).translate(2.1, 0, 0);
    const p = fr.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) * (1 - x / 4.6)); p.setZ(i, -0.13 * x * x); }
    fr.rotateX(Math.PI / 2 * 0.25).rotateY((k / 10) * Math.PI * 2 + rnd(-0.15, 0.15)).translate(0, 9.5, 0);
    parts.push(fr);
  }
  return mergeGeometries(parts.map(g => g.toNonIndexed()));
}
const palmItems = [];
for (let k = 0; k < 64; k++) {
  const side = k % 2 ? 1 : -1;
  palmItems.push({ x: side * rnd(11, 34), z: rnd(0, L), ry: rnd(0, 6.28), rz: rnd(-0.1, 0.1), s: rnd(0.8, 1.35) });
}
const palms = mover(palmGeometry(), new THREE.MeshStandardMaterial({ color: 0x0a0910, roughness: 1, side: THREE.DoubleSide }), palmItems);

// skyline at the end of the road: lit windows from a small canvas texture
function windowsTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#05060b'; g.fillRect(0, 0, 64, 256);
  for (let y = 4; y < 256; y += 10) for (let x = 4; x < 64; x += 12) {
    if (Math.random() < 0.42) { g.fillStyle = Math.random() < 0.7 ? `rgba(255,${190 + Math.random() * 50 | 0},140,${0.5 + Math.random() * 0.5})` : `rgba(140,220,255,${0.4 + Math.random() * 0.5})`; g.fillRect(x, y, 7, 5); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter;
  return t;
}
{
  const n = 170, sky = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ map: windowsTexture(), color: new THREE.Color(1.6, 1.5, 1.5) }), n);
  for (let i = 0; i < n; i++) {
    const w = rnd(14, 38), h = rnd(18, 150) * (Math.random() < 0.12 ? 1.6 : 1);
    dummy.position.set(rnd(-650, 650), 0, rnd(-760, -420)); dummy.rotation.set(0, 0, 0); dummy.scale.set(w, h, w); dummy.updateMatrix();
    sky.setMatrixAt(i, dummy.matrix);
  }
  scene.add(sky);
}

// traffic ahead with glowing tail lights
const carGeo = mergeGeometries([new THREE.BoxGeometry(1.9, 0.62, 4.5).translate(0, 0.55, 0), new THREE.BoxGeometry(1.6, 0.5, 2.3).translate(0, 1.1, 0.25)]);
const cars = [];
const carMat = new THREE.MeshStandardMaterial({ color: 0x15161d, roughness: 0.3, metalness: 0.6 });
const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.25, 0.3) });
for (const [x, z, v] of [[0, -34, 0], [-4.67, -70, 24], [4.67, -120, 30], [-4.67, -190, 27], [4.67, -40, 22]]) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(carGeo, carMat));
  for (const sx of [-0.62, 0.62]) { const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.04), tailMat); tl.position.set(sx, 0.72, 2.27); g.add(tl); }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.025, 0.04), tailMat); bar.position.set(0, 0.74, 2.27); g.add(bar);
  g.position.set(x, 0, z);
  scene.add(g);
  cars.push({ g, v, lane: x });
}

// ---------- cockpit ----------
const cabin = new THREE.Group();
scene.add(cabin);
const trim = new THREE.MeshStandardMaterial({ color: 0x0b0c11, roughness: 0.42, metalness: 0.25 });
const soft = new THREE.MeshStandardMaterial({ color: 0x15161c, roughness: 0.85 });
const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); cabin.add(m); return m; };
add(new THREE.BoxGeometry(2.7, 0.2, 0.8), trim, 0, 0.77, -1.0);           // dash body
add(new THREE.BoxGeometry(2.7, 0.04, 0.5), soft, 0, 0.885, -1.12);        // dash top
add(new THREE.BoxGeometry(0.3, 0.14, 1.0), trim, 0, 0.6, -0.32);          // centre console
function beam(a, b, w, d, mat) { // box spanning two points
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, dir.length(), d), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  cabin.add(m); return m;
}
for (const s of [-1, 1]) beam([s * 0.97, 0.86, -1.3], [s * 0.78, 1.63, -0.3], 0.07, 0.11, trim); // A-pillars
add(new THREE.BoxGeometry(1.7, 0.035, 0.22), trim, 0, 1.66, -0.28);       // roof header
for (const x of [-1.02, 1.02]) add(new THREE.BoxGeometry(0.06, 0.32, 1.6), soft, x, 0.82, -0.05); // door cards

// ambient light strips (mode colour)
const stripMat = new THREE.MeshBasicMaterial({ color: P.accent.clone() });
add(new THREE.BoxGeometry(2.55, 0.007, 0.007), stripMat, 0, 0.672, -0.61);
for (const x of [-0.985, 0.985]) add(new THREE.BoxGeometry(0.007, 0.007, 1.5), stripMat, x, 0.95, -0.05);

// curved pillar-to-pillar display: inside of a cylinder segment, UI drawn into a canvas texture
const UW = 3072, UH = 384;
const uiCanvas = document.createElement('canvas'); uiCanvas.width = UW; uiCanvas.height = UH;
const ui = uiCanvas.getContext('2d');
window.__aura = { uiCanvas, hudCanvas: null, renderer };
const uiTex = new THREE.CanvasTexture(uiCanvas);
uiTex.colorSpace = THREE.SRGBColorSpace; uiTex.anisotropy = 8;
uiTex.wrapS = THREE.RepeatWrapping; uiTex.repeat.x = -1; uiTex.offset.x = 1; // seen from inside: unmirror
const R = 2.25, DH = 0.27, ARC = 2.12 / R;
const display = new THREE.Group();
const TILT = 0.1;
display.rotation.x = -TILT; // lean the top away; compensate so the screen stays at dash height
display.position.set(0, 1.0 + R * Math.sin(TILT), -0.86 + R - R * (1 - Math.cos(TILT)));
const screenMesh = new THREE.Mesh(new THREE.CylinderGeometry(R, R, DH, 96, 1, true, Math.PI - ARC / 2, ARC), new THREE.MeshBasicMaterial({ map: uiTex, side: THREE.BackSide, toneMapped: false }));
display.add(screenMesh);
display.add(new THREE.Mesh(new THREE.CylinderGeometry(R + 0.012, R + 0.012, DH + 0.035, 96, 1, true, Math.PI - ARC / 2 - 0.012, ARC + 0.024), new THREE.MeshStandardMaterial({ color: 0x050507, roughness: 0.2, metalness: 0.5, side: THREE.BackSide })));
cabin.add(display);

// yoke: open-top rim, hub with a mode-coloured ring; stows toward the dash in Autopilot
const yoke = new THREE.Group();
const rim = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.017, 14, 72, Math.PI * 1.3), new THREE.MeshStandardMaterial({ color: 0x15161b, roughness: 0.35, metalness: 0.3 }));
rim.rotation.z = THREE.MathUtils.degToRad(90 - (Math.PI * 1.3 * 180 / Math.PI + 360) / 2);
yoke.add(rim);
const spokes = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.028, 0.02), rim.material); spokes.position.y = -0.02; yoke.add(spokes);
const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.03, 32).rotateX(Math.PI / 2), trim); yoke.add(hub);
const hubMat = new THREE.MeshBasicMaterial({ color: P.accent.clone() });
const hubRing = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.0025, 8, 48), hubMat); hubRing.position.z = 0.016; yoke.add(hubRing);
const column = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.42, 12).rotateX(Math.PI / 2).translate(0, 0, -0.21), trim); yoke.add(column);
yoke.rotation.x = -0.38;
cabin.add(yoke);
const YOKE = { out: new THREE.Vector3(-0.55, 0.85, -0.4), stowed: new THREE.Vector3(-0.55, 0.78, -0.58) };
yoke.position.copy(YOKE.out);

// AR head-up display: floating speed / maneuver panel + chevrons painted on the road
const hudCanvas = document.createElement('canvas'); hudCanvas.width = 512; hudCanvas.height = 192;
const hud = hudCanvas.getContext('2d');
const hudTex = new THREE.CanvasTexture(hudCanvas); hudTex.colorSpace = THREE.SRGBColorSpace;
const hudPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.232), new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
hudPlane.position.set(0, 1.27, -2.1);
scene.add(hudPlane);

const chevShape = new THREE.Shape();
chevShape.moveTo(-1.1, 0); chevShape.lineTo(0, 1.0); chevShape.lineTo(1.1, 0); chevShape.lineTo(1.1, -0.5); chevShape.lineTo(0, 0.5); chevShape.lineTo(-1.1, -0.5); chevShape.closePath();
const chevGeo = new THREE.ShapeGeometry(chevShape).rotateX(-Math.PI / 2);
const chevrons = Array.from({ length: 6 }, () => {
  const m = new THREE.Mesh(chevGeo, new THREE.MeshBasicMaterial({ color: P.accent.clone(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.y = 0.03; scene.add(m); return m;
});
const laneGlow = [-2.33, 2.33].map(x => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 140).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: P.accent.clone(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.set(x, 0.02, -72); scene.add(m); return m;
});

// perception overlay (2D, screen space): brackets around tracked vehicles in Autopilot
const overlay = document.createElement('canvas');
overlay.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2';
document.body.appendChild(overlay);
const ov = overlay.getContext('2d');

// ---------- post-processing ----------
const Pipeline = THREE.RenderPipeline || THREE.PostProcessing;
const post = new Pipeline(renderer);
const scenePass = pass(scene, camera);
const sceneColor = scenePass.getTextureNode('output');
const bloomPass = bloom(sceneColor, 0.7, 0.45, 0.62);
post.outputNode = sceneColor.add(bloomPass);

// ---------- state ----------
let speed = 0, target = MODES.comfort.speed, boost = 0, dist = 0, power = 0, regen = 0, odo = 0;
let nextTurn = 820, street = 0;
const STREETS = ['Collins Ave', 'Ocean Dr', 'Alton Rd', 'Lincoln Rd', 'Biscayne Blvd', 'Brickell Ave', 'Venetian Way', 'Washington Ave'];
const mouse = { x: 0, y: 0 }, look = { x: 0, y: 0 };
let running = false;

// ---------- sound design (Web Audio) ----------
const audio = { ctx: null, on: true };
function startAudio() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const master = ctx.createGain(); master.gain.value = 0.55;
  const comp = ctx.createDynamicsCompressor(); master.connect(comp); comp.connect(ctx.destination);
  // motor: two detuned oscillators through a low-pass that opens with speed
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3;
  const motor = ctx.createGain(); motor.gain.value = 0;
  const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
  const o2 = ctx.createOscillator(); o2.type = 'sine';
  o1.connect(lp); o2.connect(lp); lp.connect(motor); motor.connect(master);
  // inverter whine
  const whine = ctx.createOscillator(); whine.type = 'sine';
  const whineG = ctx.createGain(); whineG.gain.value = 0; whine.connect(whineG); whineG.connect(master);
  // wind / tyre noise
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0, b = 0; i < ch.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); ch[i] = b * 3; }
  const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.6;
  const wind = ctx.createGain(); wind.gain.value = 0; noise.connect(bp); bp.connect(wind); wind.connect(master);
  // shimmer delay for interface chimes
  const delay = ctx.createDelay(1); delay.delayTime.value = 0.23;
  const fb = ctx.createGain(); fb.gain.value = 0.38;
  const wet = ctx.createGain(); wet.gain.value = 0.5;
  delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(master);
  const analyser = ctx.createAnalyser(); analyser.fftSize = 128; master.connect(analyser);
  [o1, o2, whine, noise].forEach(n => n.start());
  Object.assign(audio, { ctx, master, lp, motor, o1, o2, whine, whineG, wind, bp, delay, analyser, bins: new Uint8Array(64) });
}
function chime(m) {
  if (!audio.ctx || !audio.on) return;
  const { ctx } = audio, t0 = ctx.currentTime;
  MODES[m].chord.forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = MODES[m].wave; o.frequency.value = f;
    const t = t0 + i * 0.07;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0008, t + 1.1);
    o.connect(g); g.connect(audio.master); g.connect(audio.delay);
    o.start(t); o.stop(t + 1.2);
  });
}
function tick() {
  if (!audio.ctx || !audio.on) return;
  const { ctx } = audio, o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
  o.type = 'square'; o.frequency.value = 2400;
  g.gain.setValueAtTime(0.025, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
  o.connect(g); g.connect(audio.master); o.start(t); o.stop(t + 0.04);
}
function updateAudio() {
  if (!audio.ctx) return;
  const t = audio.ctx.currentTime, v = speed, sport = mode === 'sport' ? 1 : 0;
  const f = 38 + v * 1.25 + sport * 14;
  audio.o1.frequency.setTargetAtTime(f, t, 0.08);
  audio.o2.frequency.setTargetAtTime(f * 2.005, t, 0.08);
  audio.lp.frequency.setTargetAtTime(180 + v * 9 + power * 900 * (0.6 + sport), t, 0.1);
  audio.motor.gain.setTargetAtTime((0.025 + power * 0.07 + sport * 0.03) * (audio.on ? 1 : 0), t, 0.12);
  audio.whine.frequency.setTargetAtTime(420 + v * 21, t, 0.08);
  audio.whineG.gain.setTargetAtTime((0.004 + power * 0.012) * (audio.on ? 1 : 0), t, 0.12);
  audio.wind.gain.setTargetAtTime(Math.pow(v / 160, 2) * 0.35 * (audio.on ? 1 : 0), t, 0.2);
  audio.bp.frequency.setTargetAtTime(500 + v * 6, t, 0.2);
}

// ---------- UI drawing ----------
const css = c => `#${c.getHexString()}`;
const rgba = (c, a) => `rgba(${c.r * 255 | 0},${c.g * 255 | 0},${c.b * 255 | 0},${a})`;
const F = (w, s, fam = 'Space Grotesk') => `${w} ${s}px "${fam}", system-ui, sans-serif`;
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

// procedural street map, generated once
const mapStreets = [];
for (let i = -6; i <= 6; i++) mapStreets.push({ x: i * 130 + rnd(-20, 20), w: Math.random() < 0.3 ? 9 : 4 });
function drawUI(t) {
  const g = ui, A = P.accent, A2 = P.accent2;
  g.clearRect(0, 0, UW, UH);
  const bg = g.createLinearGradient(0, 0, 0, UH); bg.addColorStop(0, '#0b0e18'); bg.addColorStop(1, '#03050a');
  g.fillStyle = bg; g.fillRect(0, 0, UW, UH);
  const wash = g.createRadialGradient(640, 230, 20, 640, 230, 520); wash.addColorStop(0, rgba(A, 0.16)); wash.addColorStop(1, rgba(A, 0));
  g.fillStyle = wash; g.fillRect(0, 0, 1050, UH);

  // status row
  const now = new Date();
  g.font = F(500, 22, 'JetBrains Mono'); g.fillStyle = 'rgba(244,241,234,.55)'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillText(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), 46, 44);
  g.fillText('27°C  MIAMI BEACH', 190, 44);
  g.textAlign = 'right'; g.fillText(`${Math.round(odo * 10) / 10} km  ·  78%`, UW - 46, 44);
  g.textAlign = 'center'; g.fillStyle = rgba(A, 0.9); g.font = F(600, 20, 'JetBrains Mono');
  g.fillText(`AURA · ${MODES[mode].name.toUpperCase()}`, UW / 2, 44);

  // ---- driver cluster ----
  const cx = 640, cy = 226, r = 128, a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  g.lineCap = 'round';
  g.lineWidth = 10; g.strokeStyle = 'rgba(255,255,255,.07)'; g.beginPath(); g.arc(cx, cy, r, a0, a1); g.stroke();
  if (mode === 'sport' || modeT < 1) {
    g.save(); g.globalAlpha = mode === 'sport' ? Math.min(1, modeT * 2) : 0;
    for (let i = 0; i <= 30; i++) { const a = a0 + (a1 - a0) * i / 30, big = i % 5 === 0; g.strokeStyle = i / 30 < power ? css(A) : 'rgba(255,255,255,.18)'; g.lineWidth = big ? 4 : 2;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * (r + 18), cy + Math.sin(a) * (r + 18)); g.lineTo(cx + Math.cos(a) * (r + (big ? 34 : 26)), cy + Math.sin(a) * (r + (big ? 34 : 26))); g.stroke(); }
    g.restore();
  }
  g.shadowColor = css(A); g.shadowBlur = 24;
  g.lineWidth = mode === 'sport' ? 14 : 10; g.strokeStyle = css(A);
  g.beginPath(); g.arc(cx, cy, r, a0, a0 + (a1 - a0) * clamp(power, 0.02, 1)); g.stroke();
  if (regen > 0.02) { g.strokeStyle = css(A2); g.beginPath(); g.arc(cx, cy, r, a0 - (Math.PI * 0.35) * regen, a0); g.stroke(); }
  g.shadowBlur = 0;
  g.fillStyle = '#f4f1ea'; g.textAlign = 'center'; g.font = F(500, 124); g.fillText(Math.round(speed), cx, cy + 40);
  g.font = F(500, 22, 'JetBrains Mono'); g.fillStyle = 'rgba(244,241,234,.5)'; g.fillText('KM/H', cx, cy + 82);
  g.fillText(power > 0.04 ? `${Math.round(power * 340)} kW` : regen > 0.02 ? `REGEN ${Math.round(regen * 120)} kW` : 'COAST', cx, cy + 118);
  // gears
  g.font = F(600, 34); ['P', 'R', 'N', 'D'].forEach((k, i) => { g.fillStyle = k === 'D' ? css(A) : 'rgba(244,241,234,.22)'; g.fillText(k, 300, 118 + i * 58); });
  // range + battery
  g.textAlign = 'left'; g.fillStyle = '#f4f1ea'; g.font = F(500, 64); g.fillText('412', 850, 160);
  g.font = F(500, 20, 'JetBrains Mono'); g.fillStyle = 'rgba(244,241,234,.5)'; g.fillText('KM RANGE', 852, 192);
  rr(g, 852, 212, 160, 10, 5); g.fillStyle = 'rgba(255,255,255,.1)'; g.fill();
  rr(g, 852, 212, 160 * 0.78, 10, 5); g.fillStyle = css(A); g.fill();
  g.fillStyle = 'rgba(244,241,234,.5)'; g.fillText((15 + power * 9).toFixed(1) + ' kWh/100', 852, 256);
  // driver assistance
  const lane = mode === 'pilot' ? 1 : 0.25;
  g.save(); g.translate(1000, 316); g.scale(0.55, 0.55); g.strokeStyle = rgba(A, lane); g.lineWidth = 5; g.shadowColor = css(A); g.shadowBlur = mode === 'pilot' ? 18 : 0;
  g.beginPath(); g.moveTo(-60, 30); g.lineTo(-30, -30); g.moveTo(60, 30); g.lineTo(30, -30); g.stroke();
  rr(g, -13, -8, 26, 36, 6); g.fillStyle = rgba(A, lane); g.fill(); g.restore();
  g.font = F(600, 18, 'JetBrains Mono'); g.textAlign = 'left'; g.fillStyle = rgba(A, mode === 'pilot' ? 1 : 0.45);
  g.fillText(mode === 'pilot' ? 'HANDS-FREE' : 'LANE ASSIST', 852, 302);
  g.fillStyle = 'rgba(244,241,234,.45)'; g.fillText(`ACC  ${Math.round(-cars[0].g.position.z)} m`, 852, 330);

  // ---- navigation ----
  const nx = 1060, nw = 1000, mx = nx + nw / 2;
  g.save(); rr(g, nx, 70, nw, UH - 92, 22); g.clip();
  g.fillStyle = '#060912'; g.fillRect(nx, 70, nw, UH);
  const ws = g.createLinearGradient(mx + 260, 0, mx + 420, 0); ws.addColorStop(0, 'rgba(25,60,110,0)'); ws.addColorStop(1, 'rgba(25,60,110,.55)');
  g.fillStyle = ws; g.fillRect(mx + 240, 70, 400, UH);  // the ocean, east
  const scroll = (dist * 2.2) % 120;
  // city blocks between the streets, scrolling with the drive
  const row0 = Math.floor(dist * 2.2 / 120);
  for (let r = -1; r < 4; r++) for (let c = 0; c < mapStreets.length - 1; c++) {
    const x0 = mx + mapStreets[c].x + 10, x1 = mx + mapStreets[c + 1].x - 10;
    if (x0 > mx + 250) continue;
    const y = 70 - 120 + scroll + r * 120 + 10, seed = Math.sin((row0 - r) * 12.9898 + c * 78.233) * 43758.5453, h = seed - Math.floor(seed);
    rr(g, x0, y, Math.min(x1, mx + 240) - x0, 100, 8);
    g.fillStyle = h < 0.12 ? 'rgba(60,140,110,.16)' : `rgba(255,255,255,${0.025 + h * 0.03})`; g.fill();
  }
  g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 3;
  for (let y = 70 - 120 + scroll; y < UH; y += 120) { g.beginPath(); g.moveTo(nx, y); g.lineTo(mx + 250, y); g.stroke(); }
  for (const s of mapStreets) { g.lineWidth = s.w; g.beginPath(); g.moveTo(mx + s.x, 70); g.lineTo(mx + s.x, UH); g.stroke(); }
  // route
  g.shadowColor = css(A); g.shadowBlur = 20; g.strokeStyle = css(A); g.lineWidth = 12;
  const turnY = UH - 70 - nextTurn * 0.28;
  g.beginPath(); g.moveTo(mx, UH); g.lineTo(mx, Math.max(turnY, 60)); if (turnY > 60) g.lineTo(mx + 240, turnY); g.stroke();
  g.shadowBlur = 0;
  // vehicle puck
  g.save(); g.translate(mx, UH - 64); g.fillStyle = '#f4f1ea'; g.beginPath(); g.moveTo(0, -20); g.lineTo(14, 14); g.lineTo(0, 6); g.lineTo(-14, 14); g.closePath(); g.fill();
  g.strokeStyle = rgba(A, 0.5 + 0.5 * Math.sin(t * 3)); g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 30 + 6 * Math.sin(t * 3), 0, 7); g.stroke(); g.restore();
  // maneuver card
  rr(g, nx + 24, 92, 330, 124, 16); g.fillStyle = 'rgba(10,13,22,.88)'; g.fill();
  g.save(); g.translate(nx + 84, 154); g.strokeStyle = css(A); g.lineWidth = 9; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(-14, 34); g.lineTo(-14, -6); g.lineTo(20, -6); g.stroke(); g.beginPath(); g.moveTo(8, -22); g.lineTo(26, -6); g.lineTo(8, 10); g.stroke(); g.restore();
  g.textAlign = 'left'; g.fillStyle = '#f4f1ea'; g.font = F(600, 44);
  g.fillText(nextTurn > 1000 ? (nextTurn / 1000).toFixed(1) + ' km' : Math.max(0, Math.round(nextTurn / 10) * 10) + ' m', nx + 140, 152);
  g.font = F(500, 22, 'JetBrains Mono'); g.fillStyle = 'rgba(244,241,234,.6)'; g.fillText(STREETS[(street + 1) % STREETS.length].toUpperCase(), nx + 142, 188);
  // ETA card
  rr(g, nx + nw - 300, 92, 276, 124, 16); g.fillStyle = 'rgba(10,13,22,.88)'; g.fill();
  const eta = new Date(Date.now() + 12 * 60000);
  g.fillStyle = '#f4f1ea'; g.font = F(600, 40); g.fillText('12 min', nx + nw - 276, 146);
  g.font = F(500, 20, 'JetBrains Mono'); g.fillStyle = 'rgba(244,241,234,.6)';
  g.fillText(`8.4 KM · ${eta.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, nx + nw - 276, 180);
  g.fillStyle = css(A2); g.fillText('OCEAN DRIVE', nx + nw - 276, 204);
  g.restore();

  // ---- passenger zone: media + climate ----
  const px = 2110;
  const art = g.createLinearGradient(px, 96, px + 210, 306); art.addColorStop(0, '#2a0f3d'); art.addColorStop(0.55, '#ff3d8b'); art.addColorStop(1, '#ffb347');
  rr(g, px, 96, 210, 210, 18); g.fillStyle = art; g.fill();
  g.save(); rr(g, px, 96, 210, 210, 18); g.clip();
  g.fillStyle = 'rgba(255,240,220,.92)'; g.beginPath(); g.arc(px + 105, 226, 62, 0, 7); g.fill();
  g.fillStyle = '#2a0f3d'; for (let i = 0; i < 6; i++) g.fillRect(px, 232 + i * 11, 210, 4 + i * 0.8);
  g.restore();
  g.textAlign = 'left'; g.fillStyle = '#f4f1ea'; g.font = F(600, 46); g.fillText('Neon Tide', px + 250, 152);
  g.font = F(500, 22, 'JetBrains Mono'); g.fillStyle = 'rgba(244,241,234,.55)'; g.fillText('GRIDtRAVELER · AFTER DARK', px + 252, 188);
  const prog = (t * 0.008) % 1;
  rr(g, px + 252, 214, 430, 6, 3); g.fillStyle = 'rgba(255,255,255,.12)'; g.fill();
  rr(g, px + 252, 214, 430 * prog, 6, 3); g.fillStyle = css(A2); g.fill();
  // spectrum: live from the audio analyser when sound is on
  if (audio.analyser) audio.analyser.getByteFrequencyData(audio.bins);
  for (let i = 0; i < 36; i++) {
    const live = audio.analyser ? audio.bins[(i * 1.4) | 0] / 255 : 0;
    const h = 8 + (live * 0.8 + 0.25 * (0.5 + 0.5 * Math.sin(t * 4 + i * 0.7))) * 62;
    g.fillStyle = rgba(i / 36 < prog ? A2 : P.accent, 0.35 + live * 0.6);
    g.fillRect(px + 252 + i * 12, 304 - h, 7, h);
  }
  // climate
  const cxl = 2880;
  g.fillStyle = '#f4f1ea'; g.font = F(500, 64); g.fillText('21.5°', cxl, 168);
  g.font = F(500, 20, 'JetBrains Mono'); g.fillStyle = 'rgba(244,241,234,.5)'; g.fillText('AUTO · PURE AIR', cxl + 2, 200);
  g.fillText('AMBIENT', cxl + 2, 262);
  ['#ff6b4a', '#ff2d55', '#19d3c5', '#8f7bff'].forEach((c, i) => { g.beginPath(); g.arc(cxl + 14 + i * 40, 292, 12, 0, 7); g.fillStyle = c; g.fill();
    if (c === MODES[mode].accent) { g.strokeStyle = '#f4f1ea'; g.lineWidth = 3; g.beginPath(); g.arc(cxl + 14 + i * 40, 292, 18, 0, 7); g.stroke(); } });

  // zone dividers
  for (const x of [1036, 2084, 2850]) { const d = g.createLinearGradient(0, 70, 0, UH - 20); d.addColorStop(0, 'rgba(255,255,255,0)'); d.addColorStop(0.5, 'rgba(255,255,255,.12)'); d.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = d; g.fillRect(x, 70, 2, UH - 90); }
  uiTex.needsUpdate = true;
}

function drawHUD(t) {
  const g = hud, A = P.accent;
  g.clearRect(0, 0, 512, 192);
  g.textAlign = 'center'; g.fillStyle = 'rgba(244,241,234,.92)'; g.font = F(500, 84); g.fillText(Math.round(speed), 150, 112);
  g.font = F(500, 18, 'JetBrains Mono'); g.fillStyle = 'rgba(244,241,234,.55)'; g.fillText('KM/H', 150, 146);
  g.save(); g.translate(352, 88); g.strokeStyle = css(A); g.lineWidth = 9; g.lineJoin = 'round'; g.lineCap = 'round'; g.shadowColor = css(A); g.shadowBlur = 16;
  g.beginPath(); g.moveTo(-18, 36); g.lineTo(-18, -4); g.lineTo(22, -4); g.stroke(); g.beginPath(); g.moveTo(8, -20); g.lineTo(26, -4); g.lineTo(8, 12); g.stroke(); g.restore();
  g.font = F(600, 22, 'JetBrains Mono'); g.fillStyle = css(A); g.fillText(Math.max(0, Math.round(nextTurn / 10) * 10) + ' m', 352, 160);
  if (mode === 'pilot') { g.font = F(600, 16, 'JetBrains Mono'); g.fillText('AUTOPILOT ENGAGED', 256, 186); }
  hudTex.needsUpdate = true;
}

const v3 = new THREE.Vector3();
function drawOverlay(alpha) {
  const w = overlay.width, h = overlay.height;
  ov.clearRect(0, 0, w, h);
  if (alpha < 0.01) return;
  ov.save(); ov.globalAlpha = alpha; ov.strokeStyle = css(P.accent); ov.fillStyle = css(P.accent); ov.lineWidth = 2 * devicePixelRatio;
  ov.font = `500 ${11 * devicePixelRatio}px "JetBrains Mono", monospace`;
  for (const c of cars) {
    const z = c.g.position.z; if (z > -8 || z < -180) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [dx, dy, dz] of [[-1, 0, -2.3], [1, 0, -2.3], [-1, 1.4, -2.3], [1, 1.4, -2.3], [-1, 0, 2.3], [1, 0, 2.3], [-1, 1.4, 2.3], [1, 1.4, 2.3]]) {
      v3.set(c.g.position.x + dx, dy, z + dz).project(camera);
      const sx = (v3.x * 0.5 + 0.5) * w, sy = (-v3.y * 0.5 + 0.5) * h;
      x0 = Math.min(x0, sx); y0 = Math.min(y0, sy); x1 = Math.max(x1, sx); y1 = Math.max(y1, sy);
    }
    if (y1 > h * 0.62) continue; // keep the brackets above the dashboard
    const k = Math.max(6, (x1 - x0) * 0.22);
    ov.beginPath();
    ov.moveTo(x0, y0 + k); ov.lineTo(x0, y0); ov.lineTo(x0 + k, y0); ov.moveTo(x1 - k, y0); ov.lineTo(x1, y0); ov.lineTo(x1, y0 + k);
    ov.moveTo(x0, y1 - k); ov.lineTo(x0, y1); ov.lineTo(x0 + k, y1); ov.moveTo(x1 - k, y1); ov.lineTo(x1, y1); ov.lineTo(x1, y1 - k);
    ov.stroke();
    ov.fillText(`VEH ${Math.round(-z)}m`, x0, y0 - 6 * devicePixelRatio);
  }
  ov.restore();
}

// ---------- input ----------
function setMode(m) {
  if (m === mode) return;
  mode = m; modeT = 0; target = MODES[m].speed + boost;
  document.querySelectorAll('.modes button').forEach(b => { const on = b.dataset.mode === m; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  document.documentElement.style.setProperty('--accent', MODES[m].accent);
  chime(m);
}
function setView(v) { view = v; $('#cam').textContent = VIEWS[v].name; tick(); }
document.querySelectorAll('.modes button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
$('#cam').onclick = () => setView(view === 'cabin' ? 'driver' : 'cabin');
$('#sound').onclick = () => { audio.on = !audio.on; $('#sound').textContent = audio.on ? 'Sound on' : 'Sound off'; $('#sound').setAttribute('aria-pressed', audio.on); };
addEventListener('keydown', e => {
  if (e.key === '1') setMode('comfort'); else if (e.key === '2') setMode('sport'); else if (e.key === '3') setMode('pilot');
  else if (e.key === 'ArrowUp' || e.key === 'w') { boost = clamp(boost + 8, -60, 80); target = MODES[mode].speed + boost; tick(); }
  else if (e.key === 'ArrowDown' || e.key === 's') { boost = clamp(boost - 8, -60, 80); target = MODES[mode].speed + boost; tick(); }
  else if (e.key === 'v' || e.key === 'V') $('#cam').click();
  else if (e.key === 'm' || e.key === 'M') $('#sound').click();
});
addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = e.clientY / innerHeight * 2 - 1; });
$('#start').onclick = async () => {
  try { startAudio(); } catch { audio.on = false; }
  running = true; target = MODES[mode].speed;
  $('#intro').classList.add('out'); $('#dock').hidden = false;
  chime(mode);
};

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  overlay.width = innerWidth * devicePixelRatio; overlay.height = innerHeight * devicePixelRatio;
}
addEventListener('resize', resize); resize();

// ---------- frame ----------
await document.fonts.load('500 40px "Space Grotesk"').catch(() => {});
await document.fonts.load('500 20px "JetBrains Mono"').catch(() => {});
const timer = new THREE.Timer ? new THREE.Timer() : null;
let last = performance.now(), frames = 0, fpsT = 0, uiFlip = 0, elapsed = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.05); last = now; elapsed += dt;
  frames++; fpsT += dt; if (fpsT > 0.5) { $('#fps').textContent = Math.round(frames / fpsT) + ' fps'; frames = 0; fpsT = 0; }
  modeT = Math.min(1, modeT + dt * 0.9);

  // palette blend
  for (const k of KEYS) P[k].lerp(new THREE.Color(MODES[mode][k]), 1 - Math.exp(-dt * 2.2));
  uTop.value.copy(P.top); uMid.value.copy(P.mid); uHor.value.copy(P.hor); uSun.value.copy(P.sun); uFog.value.copy(P.fog);
  scene.fog.color.copy(P.fog); hemi.color.copy(P.mid);
  stripMat.color.copy(P.accent).multiplyScalar(3); hubMat.color.copy(P.accent).multiplyScalar(0.9);
  glowLight.color.copy(P.accent);
  bloomPass.strength.value = damp(bloomPass.strength.value, MODES[mode].bloom, 2, dt);

  // drive
  const tgt = running ? clamp(target, 20, 220) : 54;
  const prev = speed;
  speed = damp(speed, tgt, mode === 'sport' ? 0.9 : 0.5, dt);
  const accel = (speed - prev) / dt;
  power = damp(power, clamp(accel / 9, 0, 1) * 0.85 + clamp(speed / 260, 0, 1) * 0.35, 4, dt);
  regen = damp(regen, clamp(-accel / 6, 0, 1), 4, dt);
  const mps = speed / 3.6;
  dist += mps * dt; odo += mps * dt / 1000;
  nextTurn -= mps * dt; if (nextTurn < 0) { nextTurn = rnd(600, 1400); street++; tick(); }
  moveAll(dashes, dist); moveAll(poles, dist); moveAll(heads, dist); moveAll(pools, dist); moveAll(palms, dist * 1.0);
  for (const c of cars) {
    let rel = mps - c.v;
    if (c.lane === 0) { c.v = mps; const gap = -c.g.position.z; rel = gap < 30 ? -2 : gap > 46 ? 3 : 0; } // adaptive cruise keeps the lead car ahead
    c.g.position.z += rel * dt;
    if (c.g.position.z > 18) { c.g.position.z = -260 - rnd(0, 60); c.v = rnd(20, 30); }
    if (c.g.position.z < -330) { c.g.position.z = -20; }
  }

  // AR guidance
  const pilot = mode === 'pilot' ? 1 : 0;
  chevrons.forEach((m, k) => {
    const z = -9 - ((k * 6 + elapsed * 14) % 36);
    m.position.set(0, 0.03, z);
    const fade = clamp((z + 45) / 36, 0, 1) * clamp((-z - 8) / 4, 0, 1);
    m.material.opacity = damp(m.material.opacity, (0.25 + pilot * 0.6) * fade, 6, dt);
    m.material.color.copy(P.accent).multiplyScalar(2.2);
  });
  laneGlow.forEach(m => { m.material.opacity = damp(m.material.opacity, pilot * (0.5 + 0.2 * Math.sin(elapsed * 2)), 3, dt); m.material.color.copy(P.accent).multiplyScalar(2); });
  yoke.position.lerp(pilot ? YOKE.stowed : YOKE.out, 1 - Math.exp(-dt * 2.5));

  // camera
  const V = VIEWS[view];
  camPos.lerp(V.pos, 1 - Math.exp(-dt * 3)); camLook.lerp(V.look, 1 - Math.exp(-dt * 3));
  look.x = damp(look.x, mouse.x, 3, dt); look.y = damp(look.y, mouse.y, 3, dt);
  const shake = mode === 'sport' ? speed / 220 : speed / 900;
  camera.position.set(camPos.x + look.x * 0.06, camPos.y - look.y * 0.03 + Math.sin(elapsed * 23) * 0.0012 * shake, camPos.z);
  camera.lookAt(camLook.x + look.x * 2.6, camLook.y - look.y * 1.2, camLook.z);
  camera.fov = damp(camera.fov, MODES[mode].fov + speed / 60, 2, dt); camera.updateProjectionMatrix();
  hudPlane.position.set(-0.5, 1.34, -2.05); hudPlane.lookAt(camera.position);

  // interface
  if ((uiFlip ^= 1)) drawUI(elapsed); else drawHUD(elapsed);
  camera.updateMatrixWorld(); drawOverlay(pilot * modeT);
  updateAudio();
  post.render();
  if (window.__aura.capture) { const cb = window.__aura.capture; window.__aura.capture = null; cb(canvas.toDataURL('image/jpeg', 0.92)); }
});
