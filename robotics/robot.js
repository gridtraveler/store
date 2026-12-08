// AXIS robot: one definition shared by every lab. Kinematic chain, forward kinematics,
// damped-least-squares inverse kinematics, manipulability, and the arm's 3D geometry.
import * as THREE from 'three/webgpu';

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const deg = r => r * 180 / Math.PI, rad = d => d * Math.PI / 180;
export const quintic = t => t * t * t * (10 + t * (-15 + 6 * t));

const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
// Each joint: a fixed offset from the previous joint, then a rotation about its axis (metres, radians).
export const JOINTS = [
  { name: 'J1', off: [0, 0, 0], axis: Y, min: -170, max: 170, role: 'Base · turns the whole arm' },
  { name: 'J2', off: [0, 0.40, 0], axis: Z, min: -100, max: 100, role: 'Shoulder' },
  { name: 'J3', off: [0, 0.60, 0], axis: Z, min: -150, max: 150, role: 'Elbow' },
  { name: 'J4', off: [0, 0.20, 0], axis: Y, min: -180, max: 180, role: 'Forearm roll' },
  { name: 'J5', off: [0, 0.38, 0], axis: Z, min: -125, max: 125, role: 'Wrist pitch' },
  { name: 'J6', off: [0, 0.10, 0], axis: Y, min: -270, max: 270, role: 'Flange roll' },
];
export const TOOL = new THREE.Vector3(0, 0.15, 0); // tool centre point, between the fingertips
export const N = JOINTS.length;
export const LIM = JOINTS.map(j => [rad(j.min), rad(j.max)]);
export const REACH = 0.6 + 0.2 + 0.38 + 0.1 + 0.15;
const OFF = JOINTS.map(j => new THREE.Vector3(...j.off));
export const DOWN = new THREE.Vector3(0, -1, 0);

// forward kinematics: q -> tool position, tool axis (+Y), tool X axis (finger direction), optional frames
const _M = new THREE.Matrix4(), _T = new THREE.Matrix4(), _R = new THREE.Matrix4();
export function fk(q, outP, outA, frames, outX) {
  _M.identity();
  for (let i = 0; i < N; i++) {
    _M.multiply(_T.makeTranslation(OFF[i].x, OFF[i].y, OFF[i].z));
    _M.multiply(_R.makeRotationAxis(JOINTS[i].axis, q[i]));
    if (frames) frames[i].copy(_M);
  }
  _M.multiply(_T.makeTranslation(TOOL.x, TOOL.y, TOOL.z));
  outP.setFromMatrixPosition(_M);
  if (outA) outA.set(_M.elements[4], _M.elements[5], _M.elements[6]).normalize();
  if (outX) outX.set(_M.elements[0], _M.elements[1], _M.elements[2]).normalize();
}

// inverse kinematics: damped least squares on a numerical Jacobian
const _p = new THREE.Vector3(), _a = new THREE.Vector3(), _c = new THREE.Vector3();
const W_ORIENT = 0.35; // metres per radian of tool-axis error
function residual(q, target, axisGoal, r) {
  fk(q, _p, _a);
  r[0] = target.x - _p.x; r[1] = target.y - _p.y; r[2] = target.z - _p.z;
  if (!axisGoal) return 3;
  _c.crossVectors(_a, axisGoal).multiplyScalar(W_ORIENT);
  r[3] = _c.x; r[4] = _c.y; r[5] = _c.z;
  r[6] = (1 - _a.dot(axisGoal)) * W_ORIENT;
  return 7;
}
function solve(A, b, n) {
  for (let i = 0; i < n; i++) {
    let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    const d = A[i][i] || 1e-12;
    for (let k = i + 1; k < n; k++) { const f = A[k][i] / d; if (!f) continue; for (let j = i; j < n; j++) A[k][j] -= f * A[i][j]; b[k] -= f * b[i]; }
  }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < n; j++) s -= A[i][j] * b[j]; b[i] = s / (A[i][i] || 1e-12); }
  return b;
}
const r0 = new Float64Array(7), r1 = new Float64Array(7), Jr = Array.from({ length: 7 }, () => new Float64Array(N));
export const ikState = { err: 0 };
export function ik(q, target, axisGoal, iters = 10, lambda = 0.06, unwind = [3, 5]) {
  const h = 1e-4;
  for (let it = 0; it < iters; it++) {
    const m = residual(q, target, axisGoal, r0);
    let e2 = 0; for (let i = 0; i < 3; i++) e2 += r0[i] * r0[i];
    ikState.err = Math.sqrt(e2);
    let tot = e2; for (let i = 3; i < m; i++) tot += r0[i] * r0[i];
    if (tot < 1e-10) break;
    for (let j = 0; j < N; j++) {
      const keep = q[j]; q[j] = keep + h; residual(q, target, axisGoal, r1); q[j] = keep;
      for (let i = 0; i < m; i++) Jr[i][j] = (r1[i] - r0[i]) / h;
    }
    const A = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, k) => { let s = i === k ? lambda * lambda : 0; for (let j = 0; j < N; j++) s += Jr[i][j] * Jr[k][j]; return s; }));
    const y = solve(A, Array.from(r0.subarray(0, m)), m);
    for (let j = 0; j < N; j++) {
      let d = 0; for (let i = 0; i < m; i++) d -= Jr[i][j] * y[i];
      if (unwind.includes(j)) d -= 0.02 * q[j];
      q[j] = clamp(q[j] + clamp(d, -0.25, 0.25), LIM[j][0], LIM[j][1]);
    }
  }
  return ikState.err;
}
const _pp = new THREE.Vector3();
export function manipulability(q) {
  const h = 1e-4, J = [[], [], []];
  fk(q, _p);
  const bx = _p.x, by = _p.y, bz = _p.z;
  for (let j = 0; j < N; j++) { const k = q[j]; q[j] = k + h; fk(q, _pp); q[j] = k; J[0][j] = (_pp.x - bx) / h; J[1][j] = (_pp.y - by) / h; J[2][j] = (_pp.z - bz) / h; }
  const A = [0, 1, 2].map(i => [0, 1, 2].map(k => J[i].reduce((s, v, j) => s + v * J[k][j], 0)));
  const det = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
  return Math.sqrt(Math.max(det, 0));
}

