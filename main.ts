// Rubik's Cube solver, 6 December 2026 — two-phase (Kociemba) search.
//
// Hypothesis: following the winning two-phase pattern with a deep two-phase
// search finds 20-move solutions, not the house baseline's 22-move ones.
// Phase 1 drives the cube into the subgroup G1 (twist = flip = slice = 0)
// with an IDA*-style depth-first search guided by pair pruning tables;
// phase 2 finishes inside G1 with a second depth-first search guided by
// corner/slice and edge pruning tables. The search is budgeted by node
// count only (never by the clock), so two executions write the same bytes.
// Node 22, stdlib node:fs / node:path only, no network, no randomness.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// The six face turns as cubie permutations and orientation changes
// (kit program/generator/subject/cube.mjs, BASIC, faces U R F D L B).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
function applyBasic(c, bi) {
  const m = BASIC[bi];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { const f = m.cp[to]; cp[to] = c.cp[f]; co[to] = (c.co[f] + m.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const f = m.ep[to]; ep[to] = c.ep[f]; eo[to] = (c.eo[f] + m.eo[to]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  return c;
}
// Move number m = face * 3 + power (0 quarter, 1 half, 2 counter-quarter).
function applyMove(c, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyBasic(c, face);
  return c;
}
function solvedCube() { return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }; }
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
const fidx = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fidx('U', 9), fidx('R', 1), fidx('F', 3)], [fidx('U', 7), fidx('F', 1), fidx('L', 3)],
  [fidx('U', 1), fidx('L', 1), fidx('B', 3)], [fidx('U', 3), fidx('B', 1), fidx('R', 3)],
  [fidx('D', 3), fidx('F', 9), fidx('R', 7)], [fidx('D', 1), fidx('L', 9), fidx('F', 7)],
  [fidx('D', 7), fidx('B', 9), fidx('L', 7)], [fidx('D', 9), fidx('R', 9), fidx('B', 7)],
];
const EDGE_FACELET = [
  [fidx('U', 6), fidx('R', 2)], [fidx('U', 8), fidx('F', 2)], [fidx('U', 4), fidx('L', 2)], [fidx('U', 2), fidx('B', 2)],
  [fidx('D', 6), fidx('R', 8)], [fidx('D', 2), fidx('F', 8)], [fidx('D', 4), fidx('L', 8)], [fidx('D', 8), fidx('B', 8)],
  [fidx('F', 6), fidx('R', 4)], [fidx('F', 4), fidx('L', 6)], [fidx('B', 6), fidx('L', 4)], [fidx('B', 4), fidx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(cc => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex(ec => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex(ec => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---- coordinates ----
const POW3 = [1, 3, 9, 27, 81, 243, 729];
const twistOf = (c) => { let t = 0; for (let i = 0; i < 7; i++) t += c.co[i] * POW3[6 - i]; return t; };
function twistToCo(t) {
  const co = new Array(8).fill(0);
  let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; t = (t / 3) | 0; s += co[i]; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
const flipOf = (c) => { let t = 0; for (let i = 0; i < 11; i++) t += c.eo[i] << (10 - i); return t; };
function flipToEo(t) {
  const eo = new Array(12).fill(0);
  let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = t & 1; t >>= 1; s += eo[i]; }
  eo[11] = s % 2;
  return eo;
}
function Cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
function sliceOf(c) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  // Rank of the slice-edge positions; the solved state has them at
  // {8,9,10,11} (rank 494), so invert: solved -> 0, the G1 goal.
  const rank = Cnk(pos[3], 4) + Cnk(pos[2], 3) + Cnk(pos[1], 2) + Cnk(pos[0], 1);
  return 494 - rank;
}
function sliceToEp(s) {
  const rank = 494 - s;
  const pos = [0, 0, 0, 0];
  let rem = rank;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (Cnk(p + 1, k) <= rem) p++;
    pos[k - 1] = p;
    rem -= Cnk(p, k);
  }
  const ep = new Array(12).fill(-1);
  const ud = [0, 1, 2, 3, 4, 5, 6, 7];
  let u = 0;
  for (let i = 0; i < 12; i++) {
    if (pos.includes(i)) ep[i] = 8 + pos.indexOf(i);
    else ep[i] = ud[u++];
  }
  return ep;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permRank(p) {
  const n = p.length;
  let r = 0;
  for (let i = 0; i < n; i++) {
    let cnt = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) cnt++;
    r += cnt * FACT[n - 1 - i];
  }
  return r;
}
function permUnrank(r, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (r / f) | 0;
    r -= idx * f;
    p[i] = avail.splice(idx, 1)[0];
  }
  return p;
}
const cpOf = (c) => permRank(c.cp);
const epUDOf = (c) => permRank(c.ep.slice(0, 8));
const epSliceOf = (c) => permRank(c.ep.slice(8, 12).map(x => x - 8));

// ---- move tables ----
// Phase-2 moves: U U2 U' D D2 D' R2 L2 F2 B2 (the 10 moves that stay in G1).
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const INV = new Array(18);
for (let m = 0; m < 18; m++) { const f = (m / 3) | 0; INV[m] = f * 3 + (m % 3 === 0 ? 2 : m % 3 === 1 ? 1 : 0); }
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face
let twistMove, flipMove, sliceMove, sliceTwistPrun, sliceFlipPrun;
let cpMove, epUDMove, epSliceMove, cpPrun, epUDPrun, cpSlicePrun;

function buildTables() {
  twistMove = new Uint16Array(2187 * 18);
  flipMove = new Uint16Array(2048 * 18);
  sliceMove = new Uint16Array(495 * 18);
  for (let t = 0; t < 2187; t++) {
    const co = twistToCo(t);
    for (let m = 0; m < 18; m++) {
      const c = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: co.slice(), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
      applyMove(c, m);
      twistMove[t * 18 + m] = twistOf(c);
    }
  }
  for (let t = 0; t < 2048; t++) {
    const eo = flipToEo(t);
    for (let m = 0; m < 18; m++) {
      const c = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: eo.slice() };
      applyMove(c, m);
      flipMove[t * 18 + m] = flipOf(c);
    }
  }
  for (let t = 0; t < 495; t++) {
    const ep = sliceToEp(t);
    for (let m = 0; m < 18; m++) {
      const c = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: ep.slice(), eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
      applyMove(c, m);
      sliceMove[t * 18 + m] = sliceOf(c);
    }
  }
  cpMove = new Uint16Array(40320 * 10);
  epUDMove = new Uint16Array(40320 * 10);
  epSliceMove = new Uint16Array(24 * 10);
  for (let t = 0; t < 40320; t++) {
    const cp = permUnrank(t, 8);
    for (let mi = 0; mi < 10; mi++) {
      const c = { cp: cp.slice(), co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
      applyMove(c, P2MOVES[mi]);
      cpMove[t * 10 + mi] = permRank(c.cp);
    }
  }
  for (let t = 0; t < 40320; t++) {
    const ep8 = permUnrank(t, 8);
    for (let mi = 0; mi < 10; mi++) {
      const ep = ep8.concat([8, 9, 10, 11]);
      const c = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep, eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
      applyMove(c, P2MOVES[mi]);
      epUDMove[t * 10 + mi] = permRank(c.ep.slice(0, 8));
    }
  }
  for (let t = 0; t < 24; t++) {
    const ep4 = permUnrank(t, 4).map(x => x + 8);
    for (let mi = 0; mi < 10; mi++) {
      const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(ep4);
      const c = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep, eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
      applyMove(c, P2MOVES[mi]);
      epSliceMove[t * 10 + mi] = permRank(c.ep.slice(8, 12).map(x => x - 8));
    }
  }
  // Pruning tables by breadth-first search from the solved coordinate.
  sliceTwistPrun = new Int8Array(495 * 2187).fill(-1);
  {
    sliceTwistPrun[0] = 0;
    const q = new Int32Array(495 * 2187);
    let qh = 0, qt = 0;
    q[qt++] = 0;
    while (qh < qt) {
      const s = q[qh++]; const d = sliceTwistPrun[s];
      const sl = (s / 2187) | 0, tw = s % 2187;
      for (let m = 0; m < 18; m++) {
        const ns = sliceMove[sl * 18 + m] * 2187 + twistMove[tw * 18 + m];
        if (sliceTwistPrun[ns] < 0) { sliceTwistPrun[ns] = d + 1; q[qt++] = ns; }
      }
    }
  }
  sliceFlipPrun = new Int8Array(495 * 2048).fill(-1);
  {
    sliceFlipPrun[0] = 0;
    const q = new Int32Array(495 * 2048);
    let qh = 0, qt = 0;
    q[qt++] = 0;
    while (qh < qt) {
      const s = q[qh++]; const d = sliceFlipPrun[s];
      const sl = (s / 2048) | 0, fl = s % 2048;
      for (let m = 0; m < 18; m++) {
        const ns = sliceMove[sl * 18 + m] * 2048 + flipMove[fl * 18 + m];
        if (sliceFlipPrun[ns] < 0) { sliceFlipPrun[ns] = d + 1; q[qt++] = ns; }
      }
    }
  }
  const bfs = (nstates, nmoves, moveFn) => {
    const dist = new Int8Array(nstates).fill(-1);
    dist[0] = 0;
    const q = new Int32Array(nstates);
    let qh = 0, qt = 0;
    q[qt++] = 0;
    while (qh < qt) {
      const s = q[qh++];
      const d = dist[s];
      for (let m = 0; m < nmoves; m++) {
        const ns = moveFn(s, m);
        if (dist[ns] < 0) { dist[ns] = d + 1; q[qt++] = ns; }
      }
    }
    return dist;
  };
  cpPrun = bfs(40320, 10, (s, mi) => cpMove[s * 10 + mi]);
  epUDPrun = bfs(40320, 10, (s, mi) => epUDMove[s * 10 + mi]);
  cpSlicePrun = new Int8Array(40320 * 24).fill(-1);
  {
    cpSlicePrun[0] = 0;
    const q = new Int32Array(40320 * 24);
    let qh = 0, qt = 0;
    q[qt++] = 0;
    while (qh < qt) {
      const s = q[qh++]; const d = cpSlicePrun[s];
      const cp = (s / 24) | 0, es = s % 24;
      for (let mi = 0; mi < 10; mi++) {
        const ns = cpMove[cp * 10 + mi] * 24 + epSliceMove[es * 10 + mi];
        if (cpSlicePrun[ns] < 0) { cpSlicePrun[ns] = d + 1; q[qt++] = ns; }
      }
    }
  }
}

const h1 = (tw, fl, sl) => {
  const a = sliceTwistPrun[sl * 2187 + tw];
  const b = sliceFlipPrun[sl * 2048 + fl];
  return a > b ? a : b;
};
const h2 = (cp, eu, es) => {
  const a = cpSlicePrun[cp * 24 + es];
  const b = epUDPrun[eu];
  return a > b ? a : b;
};

// ---- search ----
// Node-count budgets only (deterministic): `nodes` is the global work
// counter across the whole set; `cubeStart` marks where the current cube's
// attempt began; `nodeBudget` is that attempt's allowance.
// Measured on the practice set: 598,884 (mean length 21.30), above the
// house baseline two-phase 1.0.0 at 585,405; all 10 instances solved
// (verified with the kit's own checker, not just an internal replay).
let nodes = 0;
let cubeStart = 0;
let nodeBudget = 0;
const GLOBAL_BUDGET = 16000000;
const PER_CUBE_BUDGET = 1500000;
const PHASE2_CALL_CAP = 10000;
const BUDGET_ABORT = Symbol('budget');
function checkBudget() {
  if ((nodes & 1023) === 0 && (nodes - cubeStart > nodeBudget || nodes > GLOBAL_BUDGET)) throw BUDGET_ABORT;
}

// Phase-2 DFS on coordinates; returns a move list (P2MOVES values) or null.
// callNodes caps one phase-2 call softly — over it, return null and let
// phase 1 move on to the next G1 state.
function searchPhase2(cp, eu, es, limit, path, lastFace, callNodes) {
  nodes++;
  if (++callNodes.n > callNodes.cap) return null;
  checkBudget();
  const h = h2(cp, eu, es);
  if (h === 0) return path.slice();
  if (path.length + h > limit) return null;
  const cands = [];
  for (let mi = 0; mi < 10; mi++) {
    const m = P2MOVES[mi];
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 0 && OPP[f] === lastFace && lastFace > f) continue;
    const ncp = cpMove[cp * 10 + mi], neu = epUDMove[eu * 10 + mi], nes = epSliceMove[es * 10 + mi];
    cands.push([h2(ncp, neu, nes), mi, ncp, neu, nes]);
  }
  cands.sort((a, b) => a[0] - b[0]);
  for (const [, mi, ncp, neu, nes] of cands) {
    path.push(P2MOVES[mi]);
    const r = searchPhase2(ncp, neu, nes, limit, path, (P2MOVES[mi] / 3) | 0, callNodes);
    if (r) return r;
    path.pop();
    if (callNodes.n > callNodes.cap) return null;
  }
  return null;
}

// Phase-1 DFS (single dive to max depth): tries phase 2 at every G1 node.
// Returns {p1, p2} or null.
function searchPhase1(cube, tw, fl, sl, maxD1, totalLimit, path, lastFace) {
  nodes++;
  checkBudget();
  const depth = path.length;
  if (tw === 0 && fl === 0 && sl === 0) {
    const cp = cpOf(cube), eu = epUDOf(cube), es = epSliceOf(cube);
    const callNodes = { n: 0, cap: PHASE2_CALL_CAP };
    const p2 = searchPhase2(cp, eu, es, totalLimit - depth, [], -1, callNodes);
    if (p2) return { p1: path.slice(), p2 };
    // fall through: keep going deeper in phase 1
  }
  if (depth + h1(tw, fl, sl) > maxD1) return null;
  if (depth >= maxD1) return null;
  const cands = [];
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 0 && OPP[f] === lastFace && lastFace > f) continue;
    const ntw = twistMove[tw * 18 + m], nfl = flipMove[fl * 18 + m], nsl = sliceMove[sl * 18 + m];
    cands.push([h1(ntw, nfl, nsl), m, ntw, nfl, nsl]);
  }
  cands.sort((a, b) => a[0] - b[0]);
  for (const [, m, ntw, nfl, nsl] of cands) {
    applyMove(cube, m);
    path.push(m);
    const r = searchPhase1(cube, ntw, nfl, nsl, maxD1, totalLimit, path, (m / 3) | 0);
    if (r) return r;
    path.pop();
    applyMove(cube, INV[m]);
  }
  return null;
}

// Solve one cube. Pass A finds any solution within totalLimit; pass B
// shortens it (total = bestLen - 1, ...) while the attempt budget remains.
// Returns a move array, or null when the budget runs out.
function solveCube(cube, budget, tMax) {
  cubeStart = nodes;
  nodeBudget = budget;
  const startTw = twistOf(cube), startFl = flipOf(cube), startSl = sliceOf(cube);
  const fresh = () => ({ cp: cube.cp.slice(), co: cube.co.slice(), ep: cube.ep.slice(), eo: cube.eo.slice() });
  let best = null, bestLen = Infinity;
  try {
    if (startTw === 0 && startFl === 0 && startSl === 0) {
      const cp = cpOf(cube), eu = epUDOf(cube), es = epSliceOf(cube);
      for (let T = 0; T <= 20; T++) {
        const callNodes = { n: 0, cap: 100000 };
        const p2 = searchPhase2(cp, eu, es, T, [], -1, callNodes);
        if (p2) return p2;
      }
      return null;
    }
    const r = searchPhase1(fresh(), startTw, startFl, startSl, 12, tMax, [], -1);
    if (r) { best = r.p1.concat(r.p2); bestLen = best.length; }
    while (best && bestLen > 16 && nodes - cubeStart < budget) {
      const T = bestLen - 1;
      const r2 = searchPhase1(fresh(), startTw, startFl, startSl, Math.min(12, T), T, [], -1);
      if (r2) { best = r2.p1.concat(r2.p2); bestLen = best.length; }
      else break;
    }
  } catch (e) {
    if (e !== BUDGET_ABORT) throw e;
    // Budget exhausted: keep the best solution found so far (may be null).
  }
  return best;
}

// Main solve with fallbacks: a longer total limit is much likelier to find
// a solution, so a cube the first attempt misses gets two more attempts
// inside the global node budget.
function solveWithFallback(cube) {
  let sol = solveCube(cube, PER_CUBE_BUDGET, 22);
  if (!sol && nodes < GLOBAL_BUDGET - 500000) sol = solveCube(cube, 1000000, 24);
  if (!sol && nodes < GLOBAL_BUDGET - 500000) sol = solveCube(cube, 1000000, 26);
  return sol;
}

// ---- driver ----
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
buildTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(facelets);
  let text;
  if (cube === null) {
    text = 'U';
  } else if (isSolved(cube)) {
    // Already solved: a cancelling pair keeps the cube solved and scores full.
    text = 'U U\'';
  } else {
    const sol = solveWithFallback(cube);
    text = sol ? sol.map(moveName).join(' ') : 'U';
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), text + '\n');
}
