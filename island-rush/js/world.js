'use strict';
// Terrain, road surface and scenery. Everything static is baked into batches.
const GRID = 8, GX0 = -656, GZ0 = -656, GN = 160;
let heights;
const movers = []; // animated scenery: { mesh, c, r, m(t) -> matrix }

function noise2(x, z) {
  const h = (i, j) => { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
  const i = Math.floor(x), j = Math.floor(z), u = smooth(0, 1, x - i), v = smooth(0, 1, z - j);
  return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
}
function heightAt(x, z) {
  const fx = (x - GX0) / GRID, fz = (z - GZ0) / GRID, i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= GN || j >= GN) return -10;
  const u = fx - i, v = fz - j, k = j * (GN + 1) + i, a = heights[k], b = heights[k + 1], c = heights[k + GN + 2], d = heights[k + GN + 1];
  return u >= v ? a + u * (b - a) + v * (c - b) : a + v * (d - a) + u * (c - d);
}
function trackDist(x, z) { let m = 1e9; for (const c of track.S) { const dx = c.p[0] - x, dz = c.p[2] - z, d = dx * dx + dz * dz; if (d < m) m = d; } return Math.sqrt(m); }
function insideTrack(x, z) {
  let odd = false; const S = track.S;
  for (let i = 0, j = N - 4; i < N; j = i, i += 4) { const a = S[i].p, b = S[j].p; if (a[2] > z !== b[2] > z && x < (b[0] - a[0]) * (z - a[2]) / (b[2] - a[2]) + a[0]) odd = !odd; }
  return odd;
}

function buildTerrain() {
  const S = track.S, solid = S.filter(c => !c.loop && !c.gap && !c.bridge), gapC = trackAt((track.gap[0] + track.gap[1]) / 2).p;
  const W = GN + 1; heights = new Float32Array(W * W);
  const cols = [], rock = [hex(0xb9ab90), hex(0x9a9a88), hex(0x9c9676), hex(0xc06f42), hex(0x8f9aa8), hex(0x9a9478)];
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const x = GX0 + i * GRID, z = GZ0 + j * GRID;
    let best = 1e9, bc = null, sw = 0, sh = 0, amp = 0; const bw = [0, 0, 0, 0, 0, 0];
    for (let q = 0; q < solid.length; q++) {
      const c = solid[q], dx = c.p[0] - x, dz = c.p[2] - z, d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; bc = c; }
      if (!(q & 3)) { const w = 1 / ((d2 + 150) * (d2 + 150)); sw += w; sh += w * c.p[1]; bw[c.biome] += w; }
    }
    const d1 = Math.sqrt(best); let col = [0, 0, 0], rk = [0, 0, 0];
    for (let b = 0; b < 6; b++) { const w = bw[b] / sw; amp += w * BIOMES[b].hills; col = V.add(col, BIOMES[b].ground, w); rk = V.add(rk, rock[b], w); }
    const side = clamp(V.dot(V.sub([x, 0, z], [bc.p[0], 0, bc.p[2]]), bc.r), -16, 16);
    const near = bc.p[1] + side * bc.r[1] - 1.3;
    let nz = noise2(x / 74 + 9, z / 74) * 0.65 + noise2(x / 31, z / 31 + 5) * 0.35;
    if (bw[DESERT] / sw > 0.5) nz = lerp(nz, Math.round(nz * 4) / 4, 0.8) + 0.05;
    const far = sh / sw + amp * (nz - 0.22) * smooth(18, 75, d1);
    let h = lerp(near, far, smooth(17, 46, d1));
    // the island ends in the sea
    if (!insideTrack(x, z)) { const a = lerp(75, 21, smooth(385, 428, z)); h = lerp(h, -9, smooth(a, a * 1.9, d1)); }
    // river under the big gap runs into the central lake
    const guard = smooth(13, 25, d1), rx = gapC[0] + Math.sin((z - gapC[2]) / 45) * 9 * smooth(15, 60, Math.abs(z - gapC[2]));
    if (z < -120) h = lerp(h, -4, (1 - smooth(9, 19, Math.abs(x - rx))));
    h = lerp(h, -6, (1 - smooth(92, 136, Math.hypot(x + 120, (z + 42) * 1.05))) * guard);
    heights[j * W + i] = h; cols.push([col, rk]);
  }
  const sand = hex(0xe9d8a6), chunk = 20;
  for (let cj = 0; cj < GN; cj += chunk) for (let ci = 0; ci < GN; ci += chunk) {
    let mx = -99; for (let j = cj; j <= cj + chunk; j++) for (let i = ci; i <= ci + chunk; i++) mx = Math.max(mx, heights[j * W + i]);
    if (mx < -2) continue;
    const b = batch('ground', GX0 + (ci + chunk / 2) * GRID, GZ0 + (cj + chunk / 2) * GRID), ids = [];
    for (let j = cj; j <= cj + chunk; j++) for (let i = ci; i <= ci + chunk; i++) {
      const g = (a, c) => heights[clamp(c, 0, GN) * W + clamp(a, 0, GN)], k = j * W + i, h = heights[k];
      const nn = V.norm([g(i - 1, j) - g(i + 1, j), GRID * 2, g(i, j - 1) - g(i, j + 1)]);
      let c = V.mix(cols[k][1], cols[k][0], smooth(0.72, 0.88, nn[1]));
      c = V.mix(sand, c, smooth(1.2, 3.2, h)); c = V.mul(c, h < 0.3 ? 0.78 : 0.88 + noise2(i / 3, j / 3) * 0.24);
      const x = GX0 + i * GRID, z = GZ0 + j * GRID;
      ids.push(b.v([x, h, z], nn, x / 13, z / 13, c));
    }
    for (let j = 0; j < chunk; j++) for (let i = 0; i < chunk; i++) { const a = j * (chunk + 1) + i; b.quad(ids[a], ids[a + 1], ids[a + chunk + 2], ids[a + chunk + 1]); }
  }
}

// ---------- road ribbon ----------
const onRoad = (c, d, h = 0) => V.add(V.add(c.p, c.r, d), c.u, h);
function buildRoad() {
  const S = track.S, W = [1, 1, 1];
  const vcol = S.map((c, i) => { let s = [0, 0, 0]; for (let k = -10; k <= 10; k++) s = V.add(s, BIOMES[S[(i + k * 2 + 2 * N) % N].biome].ground, 1 / 21); return s; });
  S.forEach((c, i) => {
    if (c.biome === TOWN) vcol[i] = V.mix(vcol[i], hex(0xb9b4aa), 0.85);
    if (c.loop) vcol[i] = hex(0xffd23c); if (c.bridge) vcol[i] = hex(0xa9adb3); if (c.tunnel) vcol[i] = [0.5, 0.5, 0.53];
  });
  for (let i = 0; i < N; i++) {
    const a = S[i], b = S[(i + 1) % N];
    if (a.gap && b.gap) continue;
    const dark = a.tunnel ? 0.62 : 1, flat = a.tunnel || a.loop, na = flat ? [0, 0, 0] : a.u, nb = flat ? [0, 0, 0] : b.u;
    const strip = (tex, da, db, ha, hb, ea, eb, ga, gb, u0, u1, v0, v1, ca, cb, n1, n2) => {
      const B = batch(tex, a.p[0], a.p[2]);
      B.quad(B.v(onRoad(a, da, ha), n1, u0, v0, ca), B.v(onRoad(a, ea, ga), n1, u1, v0, ca), B.v(onRoad(b, eb, gb), n2, u1, v1, cb), B.v(onRoad(b, db, hb), n2, u0, v1, cb));
    };
    const v0 = -i / 8, v1 = -(i + 1) / 8, w = V.mul(W, dark);
    strip('road_' + a.tex, -a.hw, -b.hw, 0, 0, a.hw, b.hw, 0, 0, 0, 1, v0, v1, w, w, na, nb);
    const deck = a.loop || a.bridge, ca = V.mul(vcol[i], dark), cb = V.mul(vcol[(i + 1) % N], dark), style = a.loop ? 'race' : a.bridge ? 'metal' : BIOMES[a.biome].rail;
    const rc = a.bridge ? [1, 0.42, 0.32] : a.loop ? [0.7, 0.85, 1] : W;
    for (const s of [-1, 1]) {
      const A = s * (a.hw + a.vg), Bd = s * (b.hw + b.vg), out = s < 0 ? V.mul(a.r, -1) : a.r;
      strip('ground', s * a.hw, s * b.hw, 0, 0, A, Bd, 0, 0, a.hw / 8, (a.hw + a.vg) / 8, i / 4, (i + 1) / 4, ca, cb, na, nb);
      if (deck) strip('ground', A, Bd, 0, 0, A, Bd, -1.1, -1.1, 0, 0.15, i / 4, (i + 1) / 4, rc, rc, out, out);
      else strip('ground', A, Bd, 0, 0, A + s * 4.5, Bd + s * 4.5, -3.8, -3.8, 0, 0.7, i / 4, (i + 1) / 4, V.mul(ca, 0.92), V.mul(cb, 0.92), V.norm(V.add(a.u, out, 0.6)), V.norm(V.add(b.u, out, 0.6)));
      if (!a.tunnel) strip('rail_' + style, A, Bd, 1, 1, A, Bd, 0, 0, 0, 1, 0, 0, rc, rc, V.norm(V.add(a.u, out, -0.7)), V.norm(V.add(b.u, out, -0.7)));
    }
  }
  // the rail strip above has u across its height, so fix the mapping: u along the road, v down
  for (const [k, B] of batches) if (k.startsWith('rail_')) for (let q = 0; q < B.n; q += 4) {
    const set = (v, x, y) => { B.p[(q + v) * 12 + 6] = x; B.p[(q + v) * 12 + 7] = y; };
    set(0, 0, 0.05); set(1, 0, 0.98); set(2, 1, 0.98); set(3, 1, 0.05);
  }
  // cut faces either side of the gap
  for (const s of track.gap) { const c = trackAt(s + (s === track.gap[0] ? 0.2 : -0.2)), B = batch('atlas', c.p[0], c.p[2]), w = c.hw + c.vg + 3; B.face(onRoad(c, -w, -16), onRoad(c, w, -16), onRoad(c, c.hw + c.vg, 0), onRoad(c, -c.hw - c.vg, 0), V.mul(c.t, s === track.gap[0] ? 1 : -1), REG.strata, W); }
}

// Flat picture painted on the road surface.
const DECAL = 'decal';
function decal(s, d, w, len, reg, col = [1, 1, 1], a = 1, lift = 0.03) {
  const n = Math.max(1, Math.ceil(len / 2)), c0 = trackAt(s), B = batch(DECAL, c0.p[0], c0.p[2]);
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const c = trackAt(s + len * i / n), v = lerp(reg[3], reg[1], i / n), h = lift + rampAt(s + len * i / n, d)[0];
    const row = [B.v(onRoad(c, d - w / 2, h), c.u, reg[0], v, col, a), B.v(onRoad(c, d + w / 2, h), c.u, reg[2], v, col, a)];
    if (prev) B.quad(prev[0], prev[1], row[1], row[0]);
    prev = row;
  }
}

// frame standing beside the road: x = right, z = driving direction
function roadFrame(s, d, y) {
  const c = trackAt(s), f = V.norm([c.t[0], 0, c.t[2]]), r = [-f[2], 0, f[0]], o = V.add(c.p, c.r, d);
  if (y !== undefined) o[1] = y;
  return { o, r, u: [0, 1, 0], f };
}
// picture facing oncoming drivers
function sign(b, fr, x, y, z, w, h, reg, col = [1, 1, 1], n = V.mul(fr.f, -1)) { b.face(at(fr, x - w / 2, y, z), at(fr, x + w / 2, y, z), at(fr, x + w / 2, y + h, z), at(fr, x - w / 2, y + h, z), n, reg, col); }

function gantry(s, reg, col, h = 7) {
  const fr = roadFrame(s, 0), c = trackAt(s), w = c.hw + c.vg - 0.4, b = batch('atlas', fr.o[0], fr.o[2]);
  for (const x of [-w, w]) box(b, fr, x, -1.5, 0, 0.8, h + 1.5, 0.8, col, REG.hazard);
  box(b, fr, 0, h, 0, w * 2 + 0.8, 3, 0.7, col);
  sign(b, fr, 0, h + 0.1, -0.4, w * 2, 2.8, reg, [1, 1, 1], [0, 0, 0]);
}

function buildScenery() {
  const S = track.S, W = [1, 1, 1], R = rng(2024), C = (cp, o = 0) => cpS[cp] + o;
  // --- on-road markings and ramps ---
  for (const p of track.pads) decal(p.s, p.d, 4.4, 9, REG.boost, W, 1, 0.05);
  for (const p of track.patches) decal(p.s, p.d, p.w, p.len, REG[p.type], W, 1, 0.035);
  decal(0, 0, 15, 3, [REG.checker[0], REG.checker[1], REG.checker[2], REG.checker[3]], W, 1, 0.045);
  for (const r of track.ramps) {
    const a = trackAt(r.s), e = trackAt(r.s + r.len), b = batch('atlas', a.p[0], a.p[2]), l = r.d - r.w / 2, q = r.d + r.w / 2, rg = REG.white;
    const n = V.norm(V.add(a.u, a.t, -r.h / r.len));
    for (let i = 0; i < 6; i++) {
      const s0 = r.s + r.len * i / 6, s1 = r.s + r.len * (i + 1) / 6, c = trackAt(s0), d = trackAt(s1), h0 = r.h * i / 6 + 0.02, h1 = r.h * (i + 1) / 6 + 0.02, col = i % 2 ? hex(0xffce1f) : hex(0xe8452c);
      b.face(onRoad(c, l, h0), onRoad(c, q, h0), onRoad(d, q, h1), onRoad(d, l, h1), n, rg, col);
      for (const [x, sg] of [[l, -1], [q, 1]]) b.face(onRoad(c, x, 0), onRoad(d, x, 0), onRoad(d, x, h1), onRoad(c, x, h0), V.mul(c.r, sg), rg, hex(0x8a8f98));
    }
    b.face(onRoad(e, l, 0), onRoad(e, q, 0), onRoad(e, q, r.h), onRoad(e, l, r.h), e.t, REG.hazard, W);
    if (r.ring) { // hoop to jump through
      const c = trackAt(r.s + r.len + 15), B = batch('atlas', c.p[0], c.p[2]), P = a2 => onRoad(c, r.d + Math.cos(a2) * 5.6, 4.6 + Math.sin(a2) * 4.6);
      for (let i = 0; i < 16; i++) bar(B, P(i / 16 * 6.2832), P((i + 1) / 16 * 6.2832), 0.6, i % 2 ? hex(0xff5a1f) : W);
    }
  }
  gantry(0, REG.finish, hex(0x2b2f3a));
  track.checks.forEach(s => gantry(s, REG.check, hex(0x8fb8e0)));
  // corner boards
  for (let i = 0; i < N; i += 6) {
    const c = S[i]; if (Math.abs(c.k) < 0.0125 || c.tunnel || c.gap || c.bridge) continue;
    const sd = -Math.sign(c.k), fr = roadFrame(c.s, sd * (c.hw + c.vg + 1)), b = batch('atlas', fr.o[0], fr.o[2]);
    sign(b, fr, 0, 0.9, 0, 4.4, 1.3, c.k > 0 ? REG.chevR : REG.chevL); box(b, fr, 0, -2, 0.12, 0.25, 3, 0.15, hex(0x777777));
  }
  // --- free placement ---
  const spots = [];
  const place = (s, d, r, minY = 1.2) => {
    const c = trackAt(s), x = c.p[0] + c.r[0] * d, z = c.p[2] + c.r[2] * d, y = heightAt(x, z);
    if (y < minY || trackDist(x, z) < r + 13 || spots.some(q => Math.hypot(q[0] - x, q[1] - z) < r + q[2])) return null;
    spots.push([x, z, r]);
    const e = heightAt(x + 1, z) - y, f = heightAt(x, z + 1) - y;
    return { ...frame([x, y - 0.15 - (Math.abs(e) + Math.abs(f)) * 0.4, z], R() * 6.28), b: batch('atlas', x, z), slope: Math.abs(e) + Math.abs(f) };
  };
  const shade = (fr, r) => { // soft patch under trees
    const B = batch(DECAL, fr.o[0], fr.o[2]), P = (x, z) => { const X = fr.o[0] + x * r, Z = fr.o[2] + z * r; return [X, heightAt(X, Z) + 0.18, Z]; };
    B.face(P(-1, 1), P(1, 1), P(1, -1), P(-1, -1), [0, 0, 0], REG.blob, W, 0.5);
  };
  const tree = (fr, reg, h, tint) => { cards(fr.b, fr, h * 0.95, h, reg, tint); shade(fr, h * 0.42); };
  const t = () => { const v = 0.82 + R() * 0.3; return [v, v, v * 0.95]; };
  const rockProp = (fr, r, col, reg = REG.rock) => lathe(fr.b, fr, 0, -r * 0.3, 0, [[r, 0], [r * (0.8 + R() * 0.3), r * 0.5], [r * 0.45, r * (0.95 + R() * 0.3)], [0, r * 1.15]], 6, col, reg);
  const billboard = (s, sd, i) => {
    const c = trackAt(s), fr = roadFrame(s, sd * (c.hw + c.vg + 6)), gy = Math.max(heightAt(fr.o[0], fr.o[2]), -2); fr.o[1] = Math.max(gy, c.p[1] - 5); if (trackDist(fr.o[0], fr.o[2]) < 14) return;
    const b = batch('atlas', fr.o[0], fr.o[2]), a = sd * 0.35; fr.r = V.norm(V.add(fr.r, fr.f, -a)); fr.f = [fr.r[2], 0, -fr.r[0]];
    const H = c.p[1] - fr.o[1] + 3.2;
    box(b, fr, -3, -1, 0.2, 0.4, H + 1, 0.4, hex(0x666b73)); box(b, fr, 3, -1, 0.2, 0.4, H + 1, 0.4, hex(0x666b73)); box(b, fr, 0, H, 0.3, 10, 5, 0.4, hex(0x3a3f47));
    sign(b, fr, 0, H, 0, 10, 5, REG['ad' + i % 4], W); spots.push([fr.o[0], fr.o[2], 5]);
  };
  [[C(1, 95), 1, 0], [C(2, 100), -1, 1], [C(5, 75), 1, 2], [C(7, 60), -1, 3], [C(9, -40), 1, 0], [C(12, -20), 1, 2], [C(15, -20), -1, 1], [C(19, -30), 1, 0], [C(23, 70), -1, 1], [C(25, 5), 1, 2], [C(27, 60), -1, 3], [C(31, 120), 1, 0], [C(32, -30), -1, 2], [C(34, 20), -1, 3]].forEach(a => billboard(...a));

  // grandstands at the start and by the loop
  const stand = (s, sd, len) => {
    const c = trackAt(s), fr = roadFrame(s, sd * (c.hw + c.vg + 2.5)), b = batch('atlas', fr.o[0], fr.o[2]); spots.push([fr.o[0], fr.o[2], len / 2]);
    for (let k = 0; k < 4; k++) {
      const x = sd * k * 2.2, y = k * 1.5, P = (dx, yy, z) => at(fr, x + sd * dx, yy, z);
      for (let q = 0; q < len; q += 10) b.face(P(0, y - (k ? 0 : 3), q - len / 2), P(0, y - (k ? 0 : 3), q + 10 - len / 2), P(0.9, y + 2.1, q + 10 - len / 2), P(0.9, y + 2.1, q - len / 2), [0, 1, 0], REG.crowd, W);
      b.face(P(0.9, y + 1.5, -len / 2), P(0.9, y + 1.5, len / 2), P(2.2, y + 1.5, len / 2), P(2.2, y + 1.5, -len / 2), [0, 1, 0], REG.white, hex(0x9aa0a8));
    }
    for (let q = 0; q <= len; q += len / 4) box(b, fr, sd * 9, -4, q - len / 2, 0.3, 13.5, 0.3, hex(0xd8dce2));
    b.face(at(fr, -sd * 0.5, 9, -len / 2), at(fr, -sd * 0.5, 9, len / 2), at(fr, sd * 9.5, 10.4, len / 2), at(fr, sd * 9.5, 10.4, -len / 2), [0, 1, 0], REG.tent, W);
  };
  stand(26, -1, 60); stand(-34, -1, 40); stand(track.loop[0] - 34, -1, 40);

  // --- things close to the road, for speed ---
  for (let i = 0; i < N; i += 1) {
    const c = S[i]; if (c.tunnel || c.gap || c.loop || Math.abs(c.near) < 40) continue;
    const lamp = (d, col, h) => { const fr = roadFrame(c.s, d), b = batch('atlas', fr.o[0], fr.o[2]), sd = -Math.sign(d); box(b, fr, 0, -1.5, 0, 0.22, h + 1.5, 0.22, col); box(b, fr, sd * 1.3, h, 0, 2.8, 0.18, 0.2, col); box(b, fr, sd * 2.4, h - 0.12, 0, 0.8, 0.14, 0.4, [1, 0.95, 0.7]); };
    const e = c.hw + c.vg + 0.5;
    if (c.biome === TOWN && i % 14 === 0) lamp(i % 28 ? e : -e, hex(0x3c444c), 6.5);
    if (c.bridge && i % 10 === 0) lamp(i % 20 ? e - 0.6 : -e + 0.6, hex(0xb84030), 5);
    if (c.biome === BEACH && i % 16 === 0) for (const sd of [-1, 1]) { const fr = roadFrame(c.s, sd * (e + 1.8)), b = batch('atlas', fr.o[0], fr.o[2]); fr.o[1] = Math.max(heightAt(fr.o[0], fr.o[2]), c.p[1] - 2.2) - 0.1; if (spots.every(q => Math.hypot(q[0] - fr.o[0], q[1] - fr.o[2]) > q[2] + 2)) { const h = 8.5 + R() * 2.5; cards(b, fr, h * 0.95, h, REG.palm, t()); } }
    if (c.biome === PARK && !c.bridge && i % 11 === 0) for (const sd of [-1, 1]) { const fr = roadFrame(c.s, sd * (e + 0.3)), b = batch('atlas', fr.o[0], fr.o[2]), cl = [hex(0xe0342b), hex(0xffce1f), hex(0x2f8fe0), hex(0x36b060)][i / 11 & 3]; box(b, fr, 0, -1.5, 0, 0.14, 7, 0.14, hex(0xeeeeee)); b.face(at(fr, 0, 3, 0), at(fr, 0, 3, 1.6), at(fr, 0, 5.4, 1.6), at(fr, 0, 5.4, 0), [0, 1, 0], REG.white, cl); }
    if (c.biome === SNOW && i % 8 === 0) for (const sd of [-1, 1]) { const fr = roadFrame(c.s, sd * (c.hw + 0.5)), b = batch('atlas', fr.o[0], fr.o[2]); box(b, fr, 0, -0.5, 0, 0.12, 2.3, 0.12, hex(0xe0342b)); box(b, fr, 0, 1.3, 0, 0.14, 0.3, 0.14, W); }
    if (c.biome === DESERT && i % 7 === 0) { const sd = R() < 0.5 ? -1 : 1, fr = roadFrame(c.s, sd * (e + 1.2 + R())); fr.o[1] -= 1.2; fr.b = batch('atlas', fr.o[0], fr.o[2]); rockProp(fr, 1.4 + R() * 1.6, hex(0xd58a58)); }
    if (c.biome === FARM && i % 9 === 0) { const sd = R() < 0.5 ? -1 : 1, fr = roadFrame(c.s, sd * (e + 2)); fr.o[1] -= 1.6; const h = 3 + R(); cards(batch('atlas', fr.o[0], fr.o[2]), fr, h, h, REG.bush, t()); }
  }

  // --- landmarks ---
  const ground = (x, z) => heightAt(x, z);
  const animated = (x, y, z, r, build, m) => { const b = new Builder(); build(b); movers.push({ mesh: new Mesh(b, 'atlas'), c: [x, y, z], r, m }); };
  // ferris wheel in the fairground
  { const fr = frame([-190, ground(-190, 172), 172], 0.35), b = batch('atlas', -190, 172), hub = 27; spots.push([-190, 172, 26]);
    for (const z of [-3, 3]) for (const x of [-11, 11]) bar(b, at(fr, x, -3, z), at(fr, 0, hub, z), 0.9, hex(0xf4f4f4));
    const base = basis(fr.r, fr.u, fr.f, at(fr, 0, hub, 0)), n = 12;
    animated(-190, fr.o[1] + hub, 172, 30, bb => { for (const z of [-2, 2]) for (let i = 0; i < 24; i++) { const P = k => [Math.cos(k / 24 * 6.2832) * 23, Math.sin(k / 24 * 6.2832) * 23, z]; bar(bb, P(i), P(i + 1), 0.45, i % 2 ? hex(0xff4d6d) : hex(0xffd23c)); if (i % 2 === 0) bar(bb, [0, 0, z], P(i), 0.22, W); } }, tm => rotZ(base, tm * 0.25));
    for (let i = 0; i < n; i++) animated(-190, fr.o[1] + hub, 172, 30, bb => { lathe(bb, LOCAL, 0, -3.6, 0, [[0.3, 0], [1.7, 0.4], [1.7, 1.5]], 8, [hex(0xe0342b), hex(0x2f8fe0), hex(0xffce1f), hex(0x36b060)][i % 4]); lathe(bb, LOCAL, 0, -1.2, 0, [[2, 0], [0, 1.2]], 8, W); }, tm => { const a = tm * 0.25 + i / n * 6.2832; return moveBy(base, Math.cos(a) * 23, Math.sin(a) * 23, 0); }); }
  // carousel tents
  for (const [s, d] of [[C(29, -20), -34], [C(30, 60), 36], [C(30, 95), 44], [C(31, 100), -36], [C(31, 130), 34], [C(28, 30), -36], [C(32, -50), 32]]) { const fr = place(s, d, 7); if (fr) { lathe(fr.b, fr, 0, -1, 0, [[5.5, 0], [5.5, 4.2]], 12, W, REG.tent); lathe(fr.b, fr, 0, 3.2, 0, [[6.6, 0], [0, 4.8]], 12, W, REG.tent); bar(fr.b, at(fr, 0, 7, 0), at(fr, 0, 10, 0), 0.15, hex(0xffce1f)); } }
  // wind turbines over the farmland
  for (const [x, z] of [[230, -60], [150, -70], [70, -85], [300, -260], [200, -245], [110, -290]]) {
    const y = ground(x, z); if (y < 1 || trackDist(x, z) < 22) continue; spots.push([x, z, 5]);
    const fr = frame([x, y - 1, z], 0.5), hub = 34; lathe(batch('atlas', x, z), fr, 0, 0, 0, [[1.5, 0], [0.8, hub]], 8, W); box(batch('atlas', x, z), fr, 0, hub - 1, -0.5, 1.8, 1.8, 4.5, W);
    const m = basis(fr.r, fr.u, fr.f, at(fr, 0, hub, 2.2)), ph = x;
    animated(x, y + hub, z, 18, bb => { for (let i = 0; i < 3; i++) { const a = i * 2.0944, d = [Math.cos(a), Math.sin(a), 0], q = [-d[1] * 1.1, d[0] * 1.1, 0]; bb.face([0, 0, 0], q, V.add(V.mul(d, 16), q, 0.25), V.mul(d, 16), [0, 0.5, 0.8], REG.white, W); } }, tm => rotZ(m, tm * 1.3 + ph));
  }
  // hot-air balloons
  [[-20, 62, 300, 0xe0342b, 0xffd23c], [240, 70, 180, 0x2f8fe0, 0xffffff], [160, 85, -330, 0x36b060, 0xffffff], [-250, 60, 130, 0xc050c0, 0xffd23c], [-60, 75, -330, 0xf07818, 0xffffff], [80, 55, 470, 0x2f8fe0, 0xffd23c]].forEach(([x, y, z, a, b2], i) =>
    animated(x, y, z, 20, bb => { const cs = [hex(a), hex(a), hex(b2), hex(b2)]; lathe(bb, LOCAL, 0, 0, 0, [[1.6, -9], [5.5, -4.5], [8, 1], [7.4, 5], [4.6, 8], [0, 9.3]], 16, cs); box(bb, LOCAL, 0, -13, 0, 2.2, 1.7, 2.2, hex(0x8a5a28), REG.crate); for (const q of [-1, 1]) for (const w of [-1, 1]) bar(bb, [q, -11.3, w], [q * 1.4, -8.6, w * 1.4], 0.1, hex(0x333333)); },
      tm => basis([1, 0, 0], [0, 1, 0], [0, 0, 1], [x + Math.sin(tm * 0.1 + i) * 9, y + Math.sin(tm * 0.35 + i * 2) * 2.5, z + Math.cos(tm * 0.08 + i) * 9])));
  // sailing boats
  [[-60, 505, 0], [90, 530, 1], [230, 500, 2], [-190, 520, 3], [-130, -40, 1], [-90, -80, 2], [-300, 540, 1]].forEach(([x, z, i]) =>
    animated(x, 5, z, 12, bb => { lathe(bb, frame([0, 0, 0]), 0, -0.4, 0, [[1.2, 0], [2.4, 1.4]], 10, [hex(0xffffff), hex(0xe0342b), hex(0x2f6fc0), hex(0xf0c040)][i]); box(bb, LOCAL, 0, 0, 0, 0.2, 11, 0.2, hex(0x8a5a28)); bb.face([0, 2, 0.2], [0, 2, 5], [0, 11, 0.2], [0, 11, 0.2], [0.8, 0.5, 0], REG.white, W); bb.face([0, 2, -0.2], [0, 2, -3.4], [0, 9, -0.2], [0, 9, -0.2], [0.8, 0.5, 0], REG.white, hex(0xffd9d0)); },
      tm => rotZ(basis([1, 0, 0], [0, 1, 0], [0, 0, 1], [x + Math.sin(tm * 0.06 + z) * 22, Math.sin(tm + x) * 0.2, z]), Math.sin(tm * 0.9 + x) * 0.07)));
  // lighthouse on the shore
  { const x = 280, z = 412, y = Math.max(0, ground(x, z)), b = batch('atlas', x, z), fr = frame([x, y - 3, z]); lathe(b, fr, 0, 0, 0, [[4, 0], [3.6, 7]], 12, W); lathe(b, fr, 0, 7, 0, [[3.6, 0], [3.2, 6]], 12, hex(0xe0342b)); lathe(b, fr, 0, 13, 0, [[3.2, 0], [2.8, 6]], 12, W); lathe(b, fr, 0, 19, 0, [[2.8, 0], [2.4, 6]], 12, hex(0xe0342b)); lathe(b, fr, 0, 25, 0, [[3.4, 0], [3.4, 0.6]], 12, hex(0x333333)); lathe(b, fr, 0, 25.6, 0, [[1.9, 0], [1.9, 2.6]], 10, [1, 0.95, 0.6], REG.white, true); lathe(b, fr, 0, 28.2, 0, [[2.5, 0], [0, 2]], 12, hex(0xe0342b)); spots.push([x, z, 6]); }
  // suspension bridge
  { const [a, e] = track.bridge, n = 2, col = hex(0xd8452f), towers = [lerp(a, e, 0.2), lerp(a, e, 0.8)], pt = (s, sd, h) => { const c = trackAt(s); return V.add(onRoad(c, sd * (c.hw + c.vg + 0.2)), [0, 1, 0], h); };
    for (const s of towers) { for (const sd of [-1, 1]) { const p = pt(s, sd, 0); bar(batch('atlas', p[0], p[2]), [p[0], -6, p[2]], V.add(p, [0, 23, 0]), 1.5, col); } for (const h of [11, 21]) bar(batch('atlas', ...[pt(s, 1, 0)[0], pt(s, 1, 0)[2]]), pt(s, -1, h), pt(s, 1, h), 1.2, col); }
    const cable = (s0, s1, h0, h1, sag) => { const q = 14; for (const sd of [-1, 1]) for (let i = 0; i < q; i++) { const f = k => { const v = k / q; return pt(lerp(s0, s1, v), sd, lerp(h0, h1, v) - sag * 4 * v * (1 - v)); }, p = f(i), o = f(i + 1), b = batch('atlas', p[0], p[2]); bar(b, p, o, 0.35, col); bar(b, pt(lerp(s0, s1, i / q), sd, 0), p, 0.12, hex(0xe8e8e8)); } };
    cable(towers[0], towers[1], 22, 22, 19); cable(a, towers[0], 1, 22, 2); cable(towers[1], e, 22, 1, 2); }
  // loop supports
  for (const f of [0.25, 0.4, 0.6, 0.75]) { const sd = f < 0.5 ? -1 : 1, c = trackAt(lerp(...track.loop, f)), p = onRoad(c, sd * (c.hw + c.vg)), b = batch('atlas', p[0], p[2]), out = V.mul([c.r[0], 0, c.r[2]], sd * 5); bar(b, p, [p[0] + out[0], heightAt(p[0] + out[0], p[2] + out[2]) - 1, p[2] + out[2]], 0.7, hex(0x3f7fd0)); }
  buildTunnel();

  // --- mass scenery by region ---
  for (let i = 0; i < N; i += 2) {
    const c = S[i]; if (c.loop) continue;
    for (const sd of [-1, 1]) for (let k = 0; k < 2; k++) {
      const d = sd * (16 + Math.pow(R(), 1.6) * 75), q = R(), s = c.s + R() * 4;
      if (c.biome === BEACH) {
        if (q < 0.22) { const fr = place(s, d, 2.5, 0.8); if (fr) { const h = 8 + R() * 5; tree(fr, REG.palm, h, t()); } }
        else if (q < 0.42) { const fr = place(s, d, 2, 0.3); if (fr && fr.o[1] < 4.5) { const cl = [hex(0xe0342b), hex(0x2f8fe0), hex(0xffce1f), hex(0x36b060)][R() * 4 | 0]; lathe(fr.b, fr, 0, 2.2, 0, [[2, 0], [0, 0.9]], 8, [cl, W]); box(fr.b, fr, 0, 0, 0, 0.12, 2.6, 0.12, W); box(fr.b, fr, 1.4, 0.1, 0.4, 0.8, 0.35, 2, cl); } }
        else if (q < 0.47) { const fr = place(s, d, 5); if (fr) { box(fr.b, fr, 0, -1, 0, 5, 4, 4, [hex(0x8ed1e8), hex(0xf6b0b8), hex(0xf8e08a)][R() * 3 | 0], REG.container); box(fr.b, fr, 0, 3, 0, 5.8, 1.6, 4.8, hex(0xd8643a), REG.white, REG.white, hex(0xd8643a), 0.35); } }
      } else if (c.biome === TOWN) {
        if (q < 0.55) {
          const near = R() < 0.6, dd = sd * (near ? 24 + R() * 3 : 30 + R() * 60), fr = place(s, dd, 9.5);
          if (fr) { const rf = roadFrame(s, 0); fr.r = rf.r; fr.f = rf.f; const h = 9 + R() * (near ? 10 : 22), w = 13 + R() * 4, reg = REG['facade' + (h > 21 ? 2 : [0, 1, 3][R() * 3 | 0])], tn = t(); box(fr.b, fr, 0, -2, 0, w, h + 2, w, tn, reg, REG.white, hex(0x8f8a84));
            if (h < 17) box(fr.b, fr, 0, h, 0, w + 1, 3.6, w + 1, hex(0xc4553a), REG.white, REG.white, hex(0xb04a32), 0.25); else { box(fr.b, fr, 2, h, 1, 4, 2, 3, hex(0xb8bcc0)); box(fr.b, fr, 0, h, 0, w + 0.6, 0.7, w + 0.6, V.mul(tn, 0.75)); } }
        } else if (q < 0.75) { const fr = place(s, d, 2.5); if (fr) tree(fr, REG.tree, 6 + R() * 3, t()); }
      } else if (c.biome === FARM) {
        if (q < 0.4) { const fr = place(s, d, 3); if (fr) tree(fr, REG.tree, 7 + R() * 5, t()); }
        else if (q < 0.5) { const fr = place(s, d, 2); if (fr) lathe(fr.b, { ...fr, u: fr.r, r: fr.u }, 0.9, -0.8, 0, [[0, 0], [1.1, 0], [1.1, 1.6], [0, 1.6]], 10, W, REG.hay); }
        else if (q < 0.58) { const fr = place(s, d, 2); if (fr) buildCow(fr.b, fr); }
        else if (q < 0.61) { const fr = place(s, sd * (32 + R() * 30), 9); if (fr) { box(fr.b, fr, 0, -2, 0, 9, 7.5, 13, hex(0xc23b2e), REG.container); box(fr.b, fr, 0, 5.5, 0, 10, 4, 13.6, hex(0x6a4a3a), REG.white, REG.white, hex(0x6a4a3a), 0.3); lathe(fr.b, fr, 9, -2, 0, [[2.4, 0], [2.4, 12], [0, 14]], 10, hex(0xd8dde2)); } }
        else if (q < 0.75) { const fr = place(s, d, 1.5); if (fr) cards(fr.b, fr, 3.5, 3, REG.bush, t()); }
      } else if (c.biome === DESERT) {
        if (q < 0.25) { const fr = place(s, d, 1.8); if (fr) { const h = 3.5 + R() * 3; cards(fr.b, fr, h, h, REG.cactus, t()); } }
        else if (q < 0.5) { const fr = place(s, d, 3); if (fr) rockProp(fr, 1.5 + R() * 3.5, hex(0xd58a58)); }
        else if (q < 0.62) { const fr = place(s, sd * (34 + R() * 50), 13); if (fr) { const r = 7 + R() * 6, h = 16 + R() * 26; lathe(fr.b, fr, 0, -6, 0, [[r * 1.45, 0], [r * 1.05, 8], [r, h * 0.7], [r * 0.86, h * 0.72], [r * 0.8, h + 6], [0, h + 6.6]], 9, t(), REG.strata); } }
      } else if (c.biome === SNOW) {
        if (q < 0.62) { const fr = place(s, d, 2.4); if (fr) tree(fr, REG.snowpine, 7 + R() * 7, t()); }
        else if (q < 0.72) { const fr = place(s, d, 3); if (fr) { const r = 1.5 + R() * 3; rockProp(fr, r, hex(0x8a95a4)); fr.o[1] += r * 0.45; rockProp(fr, r * 0.72, W, REG.white); } }
        else if (q < 0.735) { const fr = place(s, sd * (28 + R() * 14), 8); if (fr && fr.slope < 0.7) { box(fr.b, fr, 0, -3, 0, 8, 6.5, 7, hex(0xa06a3c), REG.crate); box(fr.b, fr, 0, 3.5, 0, 10, 4.5, 9, W, REG.white, REG.white, W, 0.12); } }
      } else {
        if (q < 0.34) { const fr = place(s, d, 3); if (fr) tree(fr, R() < 0.5 ? REG.tree : REG.pine, 8 + R() * 6, t()); }
        else if (q < 0.42) { const fr = place(s, d, 1.5); if (fr) cards(fr.b, fr, 3.5, 3, REG.bush, t()); }
      }
    }
  }
}

function buildTunnel() {
  const [a, e] = track.tunnel, i0 = Math.round(a / DS), i1 = Math.round(e / DS), S = track.S, Z = [0, 0, 0], white = [1, 1, 1];
  const inner = c => { const w = c.hw + c.vg; return [[-w, 0], [-w, 4], [-w * 0.72, 7], [0, 8.4], [w * 0.72, 7], [w, 4], [w, 0]]; };
  const outer = [[-36, -7], [-25, 6], [-13, 13], [0, 15.5], [13, 13], [25, 6], [36, -7]], col = [hex(0x8f9aa8), white, white, white, white, white, hex(0x8f9aa8)];
  for (let i = i0; i < i1; i++) {
    const c = S[i], d = S[i + 1], B = batch('ground', c.p[0], c.p[2]), A = batch('atlas', c.p[0], c.p[2]);
    for (let k = 0; k < 6; k++) {
      const p = inner(c), q = inner(d), g = 0.36 - Math.abs(k - 2.5) * 0.02 + (i % 10 < 3 ? 0.12 : 0), cc = [g * 1.05, g, g * 0.95];
      B.quad(B.v(onRoad(c, ...p[k]), Z, k / 2, i / 4, cc), B.v(onRoad(c, ...p[k + 1]), Z, (k + 1) / 2, i / 4, cc), B.v(onRoad(d, ...q[k + 1]), Z, (k + 1) / 2, i / 4 + 0.25, cc), B.v(onRoad(d, ...q[k]), Z, k / 2, i / 4 + 0.25, cc));
      const n = V.norm(V.add(c.r, c.u, 1.2 - 0)), m = V.norm(V.add(V.mul(c.r, (k - 2.5) / 2.5), c.u, 1));
      B.quad(B.v(onRoad(c, ...outer[k]), m, k, i / 6, col[k]), B.v(onRoad(c, ...outer[k + 1]), m, k + 1, i / 6, col[k + 1]), B.v(onRoad(d, ...outer[k + 1]), m, k + 1, i / 6 + 0.17, col[k + 1]), B.v(onRoad(d, ...outer[k]), m, k, i / 6 + 0.17, col[k]));
    }
    if (i % 5 === 0) for (const x of [-3.2, 3.2]) A.face(onRoad(c, x - 0.5, 7.2), onRoad(c, x + 0.5, 7.2), onRoad(d, x + 0.5, 7.2), onRoad(d, x - 0.5, 7.2), Z, REG.white, [1, 0.9, 0.55]);
  }
  for (const [c, sg] of [[S[i0], -1], [S[i1], 1]]) {
    const B = batch('ground', c.p[0], c.p[2]), A = batch('atlas', c.p[0], c.p[2]), p = inner(c), n = V.mul(c.t, sg);
    for (let k = 0; k < 6; k++) {
      B.quad(...[p[k], p[k + 1], outer[k + 1], outer[k]].map(([x, y]) => B.v(onRoad(c, x, y), n, x / 8, y / 8, hex(0x9aa5b3))));
      bar(A, V.add(onRoad(c, ...p[k]), n, 0.3), V.add(onRoad(c, ...p[k + 1]), n, 0.3), 0.9, k % 2 ? hex(0xffce1f) : hex(0x2b2f36));
    }
  }
}
