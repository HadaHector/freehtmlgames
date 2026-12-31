'use strict';
// The course is a closed centreline sampled every DS metres. The car lives in
// track coordinates: s (distance along), d (sideways, + is right), height.
const BEACH = 0, TOWN = 1, FARM = 2, DESERT = 3, SNOW = 4, PARK = 5;
const BIOMES = [
  { name: 'Sunny Beach',   ground: hex(0xe9d6a0), hills: 3,  rail: 'race',  road: 'asphalt', fog: hex(0xcdeaf6), zenith: hex(0x2b8be0), sun: hex(0xb8aa90), amb: hex(0x9aa2ac) },
  { name: 'Old Town',      ground: hex(0x9cb277), hills: 4,  rail: 'wall',  road: 'asphalt', fog: hex(0xd8e6ea), zenith: hex(0x4796da), sun: hex(0xb8a88c), amb: hex(0x9a9ea8) },
  { name: 'Green Hills',   ground: hex(0x7fbf4d), hills: 16, rail: 'wood',  road: 'asphalt', fog: hex(0xd4ecdc), zenith: hex(0x3a92e0), sun: hex(0xb8ac88), amb: hex(0x959ea4) },
  { name: 'Red Canyon',    ground: hex(0xe09a5e), hills: 26, rail: 'metal', road: 'dirt',    fog: hex(0xf5cf9e), zenith: hex(0x5f9ccb), sun: hex(0xc8a070), amb: hex(0xa8988c) },
  { name: 'Frost Peak',    ground: hex(0xf2f7ff), hills: 58, rail: 'metal', road: 'snow',    fog: hex(0xdfeaf4), zenith: hex(0x7fa9d4), sun: hex(0x9c9a94), amb: hex(0x9aa4b4) },
  { name: 'Sunset Park',   ground: hex(0x86ad58), hills: 8,  rail: 'race',  road: 'asphalt', fog: hex(0xf8c4a4), zenith: hex(0x6a62b8), sun: hex(0xd09a68), amb: hex(0x9c90a4) },
];
// x, z, y, biome from here on
const CP = [
  [-200, 422, 4, BEACH], [0, 426, 4, BEACH], [180, 416, 4, BEACH], [310, 362, 5, TOWN], [372, 250, 6, TOWN],
  [345, 135, 7, TOWN], [412, 30, 9, TOWN], [398, -90, 12, FARM], [300, -165, 13, FARM], [180, -150, 14, FARM],
  [62, -195, 14, FARM], [4, -290, 17, DESERT], [62, -385, 20, DESERT], [-15, -472, 22, DESERT], [-160, -478, 22, DESERT],
  [-290, -462, 26, SNOW], [-410, -430, 34, SNOW], [-476, -352, 41, SNOW], [-420, -288, 47, SNOW], [-330, -286, 53, SNOW], [-262, -232, 57, SNOW],
  [-335, -178, 54, SNOW], [-440, -160, 45, SNOW], [-486, -75, 33, PARK], [-430, 20, 23, PARK], [-320, 50, 17, PARK],
  [-110, 50, 13, PARK], [40, 62, 10, PARK], [112, 140, 9, PARK], [40, 222, 8, PARK], [-100, 230, 8, PARK],
  [-260, 230, 7, PARK], [-405, 240, 6, PARK], [-478, 326, 5, BEACH], [-400, 412, 4, BEACH],
];
const LOOP_R = 17, LOOP_N = 56, LOOP_SHIFT = 7;
const track = { ramps: [], pads: [], patches: [], checks: [] };
let N, DS, L;
const cpS = []; // distance of each control point

function buildTrack() {
  // centripetal Catmull-Rom through the control points, densely sampled
  const n = CP.length, dense = [], cpDense = [];
  for (let i = 0; i < n; i++) {
    const p = [-1, 0, 1, 2].map(k => { const c = CP[(i + k + n) % n]; return [c[0], c[2], c[1]]; });
    const t = [0]; for (let k = 1; k < 4; k++) t[k] = t[k - 1] + Math.sqrt(Math.hypot(p[k][0] - p[k - 1][0], p[k][2] - p[k - 1][2]));
    const mixAt = (a, b, ta, tb, x) => V.mix(a, b, (x - ta) / (tb - ta));
    cpDense.push(dense.length);
    for (let j = 0; j < 200; j++) {
      const x = lerp(t[1], t[2], j / 200);
      const a1 = mixAt(p[0], p[1], t[0], t[1], x), a2 = mixAt(p[1], p[2], t[1], t[2], x), a3 = mixAt(p[2], p[3], t[2], t[3], x);
      dense.push(mixAt(mixAt(a1, a2, t[0], t[2], x), mixAt(a2, a3, t[1], t[3], x), t[1], t[2], x));
    }
  }
  const cum = [0]; for (let i = 1; i <= dense.length; i++) cum[i] = cum[i - 1] + Math.hypot(...V.sub(dense[i % dense.length], dense[i - 1]));
  const total = cum[dense.length], M = Math.round(total / 16) * 8;
  DS = total / M;
  let base = [];
  for (let i = 0, j = 0; i < M; i++) { const s = i * DS; while (cum[j + 1] < s) j++; base.push(V.mix(dense[j], dense[(j + 1) % dense.length], (s - cum[j]) / (cum[j + 1] - cum[j]))); }
  const bs = cpDense.map(j => cum[j]);

  // loop sits on the long straight; the road swings aside so entry and exit miss each other
  const loopI = Math.round((bs[30] + 40) / DS);
  for (let i = 0; i < n; i++) cpS[i] = bs[i] + (bs[i] / DS > loopI ? LOOP_N * DS : 0);
  const bump = (from, to, amp, waves) => { for (let i = Math.round(from / DS); i < to / DS; i++) { const t = (i * DS - from) / (to - from); base[i][1] += amp * Math.sin(t * Math.PI * 2 * waves) * smooth(0, 0.15, t) * smooth(1, 0.85, t); } };
  bump(bs[8] - 20, bs[10] - 10, 2.6, 3);      // roller-coaster hills in the farmland
  bump(bs[25] + 5, bs[26] - 90, 1.2, 1);
  // smooth heights
  for (let pass = 0; pass < 3; pass++) { const y = base.map(p => p[1]); base.forEach((p, i) => { let s = 0; for (let k = -4; k <= 4; k++) s += y[(i + k + M) % M]; p[1] = s / 9; }); }

  const flat = base.map((p, i) => { const q = base[(i + 1) % M], o = base[(i - 1 + M) % M], t = V.norm([q[0] - o[0], 0, q[2] - o[2]]); return { t, r: [-t[2], 0, t[0]] }; });
  const pts = [];
  base.forEach((p, i) => {
    const near = (i - loopI) * DS;
    const off = near <= 0 ? -LOOP_SHIFT * smooth(-90, -8, near) : LOOP_SHIFT * smooth(100, 14, near);
    pts.push({ p: V.add(p, flat[i].r, off), base: i, near });
    if (i === loopI) {
      const o = p, { t, r } = flat[i];
      for (let k = 1; k <= LOOP_N; k++) {
        const a = k / LOOP_N * Math.PI * 2, q = V.add(V.add(V.add(o, t, Math.sin(a) * LOOP_R), [0, 1, 0], (1 - Math.cos(a)) * LOOP_R), r, lerp(-LOOP_SHIFT, LOOP_SHIFT, smooth(0, 1, k / LOOP_N)));
        pts.push({ p: q, base: i, near: 0, loop: 1, up: V.add(V.mul(t, -Math.sin(a)), [0, 1, 0], Math.cos(a)) });
      }
    }
  });
  N = pts.length; L = N * DS;
  const S = track.S = pts;
  S.forEach((c, i) => {
    c.t = V.norm(V.sub(S[(i + 1) % N].p, S[(i - 1 + N) % N].p));
    c.i = i; c.s = i * DS;
    let b = 0; for (let k = 0; k < n; k++) if (cpS[k] <= c.s + 0.01) b = CP[k][3];
    c.biome = b;
  });
  // signed curvature (+ = right-hand bend), smoothed
  let k = S.map((c, i) => { if (c.loop) return 0; const a = S[(i - 1 + N) % N], b = S[(i + 1) % N]; if (a.loop || b.loop) return 0; const r = V.norm([-c.t[2], 0, c.t[0]]); return V.dot(V.sub(b.t, a.t), r) / (2 * DS); });
  for (let pass = 0; pass < 2; pass++) k = k.map((_, i) => { let s = 0; for (let j = -5; j <= 5; j++) s += k[(i + j + N) % N]; return S[i].loop ? 0 : s / 11; });
  const range = (from, to, fn) => { for (let i = Math.round(from / DS); i <= to / DS; i++) fn(S[(i + N) % N], i); };
  S.forEach((c, i) => {
    c.k = k[i]; c.hw = 7.5; c.vg = 4.5;
    if (c.near > -100 && c.near < 110) { const w = c.loop ? 1 : 1 - smooth(20, 90, Math.abs(c.near)); c.hw = lerp(7.5, 5.4, w); c.vg = lerp(4.5, 0.8, w); }
  });
  // special sections
  track.loop = [S.findIndex(c => c.loop) * DS, 0]; track.loop[1] = track.loop[0] + LOOP_N * DS;
  track.gap = [cpS[14] - 20, cpS[14] + 20]; range(...track.gap, c => { c.gap = 1; });
  track.bridge = [cpS[26] - 92, cpS[26] + 82]; range(...track.bridge, c => { c.bridge = 1; });
  track.tunnel = [cpS[21] + 5, cpS[22] - 10]; range(...track.tunnel, c => { c.tunnel = 1; });
  const narrow = (a, b, hw, vg, ease = 40) => S.forEach(c => { const w = smooth(a - ease, a, c.s) * smooth(b + ease, b, c.s); c.hw = lerp(c.hw, hw, w); c.vg = lerp(c.vg, vg, w); });
  narrow(...track.bridge, 6.5, 0.9); narrow(...track.tunnel, 6.5, 1.4); narrow(track.gap[0] - 30, track.gap[1] + 20, 7, 1.2);
  // orientation
  S.forEach(c => {
    let up = c.up || [0, 1, 0];
    up = V.norm(V.sub(up, V.mul(c.t, V.dot(up, c.t))));
    let r = V.cross(c.t, up);
    if (!c.loop) { const a = -clamp(c.k * 11, -0.19, 0.19); const u2 = V.add(V.mul(up, Math.cos(a)), r, -Math.sin(a)); r = V.cross(c.t, u2); up = u2; }
    c.u = up; c.r = r;
    c.tex = Math.abs(c.near) < 24 ? 'stunt' : BIOMES[c.biome].road;
  });
  S.forEach((c, i) => { if (c.tex === 'asphalt') for (let j = -8; j <= 8; j++) if (Math.abs(k[(i + j + N) % N]) > 0.0075) { c.tex = 'kerb'; break; } });
  layoutFeatures();
}

function trackAt(s, o = {}) {
  let x = s / DS % N; if (x < 0) x += N;
  const i = Math.floor(x) % N, f = x - Math.floor(x), a = track.S[i], b = track.S[(i + 1) % N];
  o.p = V.mix(a.p, b.p, f); o.t = V.norm(V.mix(a.t, b.t, f)); o.u = V.norm(V.mix(a.u, b.u, f)); o.r = V.norm(V.mix(a.r, b.r, f));
  o.k = lerp(a.k, b.k, f); o.hw = lerp(a.hw, b.hw, f); o.vg = lerp(a.vg, b.vg, f);
  o.loop = a.loop; o.gap = a.gap; o.bridge = a.bridge; o.tunnel = a.tunnel; o.biome = a.biome;
  return o;
}
const wrapS = ds => { ds %= L; return ds > L / 2 ? ds - L : ds < -L / 2 ? ds + L : ds; };

// Extra height from ramps, and its slope along the road.
function rampAt(s, d) {
  for (const r of track.ramps) { const x = wrapS(s - r.s); if (x >= 0 && x <= r.len && Math.abs(d - r.d) < r.w / 2) return [r.h * x / r.len, r.h / r.len]; }
  return [0, 0];
}

// Where everything on the road goes. C(cp, metres) = distance relative to a control point.
function layoutFeatures() {
  const C = (cp, off = 0) => cpS[cp] + off, T = track;
  T.obstacles = [];
  const ob = (type, s, d, o) => T.obstacles.push({ type, s, d, ...o });
  const pad = (s, d) => T.pads.push({ s, d }), ramp = (s, d, w, len, h, o) => T.ramps.push({ s, d, w, len, h, ...o });
  const patch = (type, s, d, w, len) => T.patches.push({ type, s, d, w, len });
  const nitro = (s, d) => ob('nitro', s, d), row = (type, s, ds) => ds.forEach(d => ob(type, s, d));

  // Beach: warm-up
  pad(C(0, 95), 0);
  row('cone', C(0, 150), [-6, -4.5, -3]); row('cone', C(0, 156), [-5.2, -3.8]);
  nitro(C(1, 15), 4);
  ramp(C(1, 55), 0, 7, 13, 2.1, { ring: 1 });
  row('crate', C(1, 150), [-5.5, -3.8]); row('crate', C(1, 153), [-4.6]);
  patch('sand', C(2, 30), 4, 7, 16); patch('sand', C(2, 62), -4, 7, 14);
  // Town: sliding barriers and market crates
  row('barrel', C(3, 50), [3.5, 5, 6.3]);
  ob('slider', C(4, 5), 0, { amp: 4, speed: 1.5, phase: 0 });
  nitro(C(4, 40), -4.5);
  pad(C(5, 5), 3.5);
  ob('slider', C(5, 62), 0, { amp: 4, speed: 1.7, phase: 2.2 });
  row('crate', C(6, 25), [-6, -4.4]); row('crate', C(6, 28), [-5.2, -3.6]);
  patch('oil', C(6, 70), 1.5, 5, 6);
  // Farm: hills, hay, mud and cows
  row('hay', C(8, 25), [-4.8]); row('hay', C(8, 78), [4.2]);
  patch('mud', C(9, -20), -3.6, 7.5, 18);
  ob('cow', C(9, 25), 3, { face: 1.2 }); ob('cow', C(9, 40), -3.6, { face: -0.6 }); ob('cow', C(9, 47), 0.4, { face: 2.6 });
  nitro(C(9, 75), 0);
  patch('mud', C(10, 5), 3.8, 7, 16);
  // Canyon: rocks, then the big gap
  row('rock', C(11, 35), [4.2]); row('rock', C(11, 80), [-3.5]);
  patch('sand', C(12, 10), 3.8, 7, 18);
  nitro(C(12, 40), -4);
  row('rock', C(13, -25), [0]);
  pad(C(14, -98), -3.2); pad(C(14, -98), 3.2); pad(C(14, -62), 0);
  ramp(C(14, -35), 0, 14, 15, 2.6, { full: 1 });
  // Mountain: ice and rolling snowballs, tunnel
  patch('ice', C(15, 40), 0, 12, 22);
  ob('snowball', C(16, 0), 0, { amp: 7, speed: 1.1, phase: 0.5 });
  patch('ice', C(17, -28), -3.5, 7, 18);
  ob('snowball', C(18, 45), 0, { amp: 7, speed: 1.3, phase: 1.6 });
  nitro(C(19, 5), 3.5);
  patch('ice', C(20, 12), 2.5, 8, 14);
  pad(C(21, 28), 0); row('barrel', C(21, 72), [-4.6, -3.2]); row('barrel', C(22, -36), [3.4, 4.8]);
  // Downhill, big jump, bridge
  row('cone', C(23, 40), [2, 3.4, 4.8]);
  nitro(C(24, 20), -4);
  ramp(C(25, 25), 0, 8, 14, 2.4, { ring: 1 });
  patch('oil', C(26, -40), -2.6, 5, 6); patch('oil', C(26, 10), 3, 5, 6);
  pad(C(26, 45), -2);
  // Fairground: bales, loop, last jump, hairpin
  row('hay', C(28, 5), [-4.8]); ob('slider', C(29, 25), 0, { amp: 4, speed: 1.6, phase: 1 });
  pad(track.loop[0] - 62, 0);
  nitro(C(31, 45), 0);
  ramp(C(31, 75), -3.8, 6.5, 13, 2.1, {}); row('crate', C(31, 82), [2.2, 3.9, 5.6]);
  row('cone', C(33, -6), [5.5]); row('cone', C(33, 4), [5.5]); row('cone', C(33, 14), [5.5]);
  pad(C(34, 45), 0);
  T.checks = [C(5, 30), C(10, 40), C(16, 50), C(24, -10), C(29, 60)];
  T.obstacles.sort((a, b) => a.s - b.s);
}
