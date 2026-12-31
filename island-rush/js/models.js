'use strict';
// Car and cow meshes. Local axes: x right, y up, z forward.
function buildCow(b, fr) {
  const W = [1, 1, 1], dk = hex(0x2b2624);
  box(b, fr, 0, 0.75, 0, 0.85, 0.85, 1.8, W, REG.cow, REG.cow, W);
  for (const x of [-0.28, 0.28]) for (const z of [-0.7, 0.7]) box(b, fr, x, 0, z, 0.2, 0.8, 0.2, W);
  box(b, fr, 0, 1.2, 1.2, 0.5, 0.5, 0.7, W, REG.cow, REG.cow, W); box(b, fr, 0, 1.18, 1.6, 0.4, 0.3, 0.2, hex(0xf0a8a0));
  for (const x of [-0.33, 0.33]) box(b, fr, x, 1.6, 1.05, 0.25, 0.12, 0.1, dk);
  box(b, fr, 0, 0.8, -0.95, 0.08, 0.7, 0.08, dk);
}

function buildCar(paint) {
  const b = new Builder(), dark = [0.05, 0.055, 0.07], trim = [0.09, 0.09, 0.1], W = [1, 1, 1];
  // Loft: rings of points along z with smooth normals. alpha = shininess.
  const loft = (rings, col, a, reg = REG.white) => {
    const n = rings[0].length, nor = rings.map((r, i) => r.map((p, j) => {
      const u = V.sub(rings[Math.min(i + 1, rings.length - 1)][j], rings[Math.max(i - 1, 0)][j]), v = V.sub(r[Math.min(j + 1, n - 1)], r[Math.max(j - 1, 0)]);
      return V.norm(V.cross(v, u));
    }));
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n - 1; j++)
      b.quad(...[[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([p, q]) => b.v(rings[p][q], nor[p][q], reg[0], reg[1], typeof col === 'function' ? col(p, q) : col, a)));
  };
  const ring = (z, w, y0, ym, y1, top) => [[-w * 0.93, y0], [-w, lerp(y0, ym, 0.4)], [-w, ym], [-w * 0.9, y1 - 0.03], [-w * top, y1], [0, y1 + 0.025], [w * top, y1], [w * 0.9, y1 - 0.03], [w, ym], [w, lerp(y0, ym, 0.4)], [w * 0.93, y0]].map(p => [p[0], p[1], z]);
  const body = [ring(-2.2, 0.9, 0.36, 0.72, 0.9, 0.72), ring(-2.0, 0.97, 0.26, 0.74, 0.96, 0.74), ring(-1.35, 1.0, 0.22, 0.76, 0.97, 0.76), ring(-0.6, 0.95, 0.2, 0.68, 0.9, 0.78), ring(0.4, 0.94, 0.2, 0.64, 0.86, 0.78), ring(1.2, 0.98, 0.2, 0.66, 0.8, 0.72), ring(1.8, 0.95, 0.22, 0.56, 0.66, 0.7), ring(2.25, 0.78, 0.26, 0.42, 0.5, 0.66)];
  loft(body, (i, j) => j >= 4 && j <= 6 && j !== 5 ? V.mul(paint, 0.96) : paint, 1);
  const cap = (r, col, z) => { for (let j = 0; j < 5; j++) { const p = [r[j], r[j + 1], r[9 - j], r[10 - j]]; b.quad(...p.map(q => b.v([q[0], q[1], q[2]], [0, 0.1, z], REG.white[0], REG.white[1], col, 0.4))); } };
  cap(body[0], V.mul(paint, 0.9), -1); cap(body[7], V.mul(paint, 0.9), 1);
  // cabin: glass with a painted roof
  const cab = (z, w, y0, y1, wt) => [[-w, y0], [-lerp(w, wt, 0.7), lerp(y0, y1, 0.75)], [-wt, y1], [0, y1 + 0.03], [wt, y1], [lerp(w, wt, 0.7), lerp(y0, y1, 0.75)], [w, y0]].map(p => [p[0], p[1], z]);
  loft([cab(-1.75, 0.68, 0.93, 0.95, 0.6), cab(-0.85, 0.78, 0.9, 1.3, 0.56), cab(-0.1, 0.8, 0.86, 1.35, 0.58), cab(0.95, 0.76, 0.8, 0.83, 0.62)], dark, 1);
  loft([-0.88, -0.45, -0.05].map(z => { const y = z < -0.8 ? 1.315 : z < -0.2 ? 1.365 : 1.355; return [[-0.6, y - 0.06, z], [-0.5, y, z], [0, y + 0.03, z], [0.5, y, z], [0.6, y - 0.06, z]]; }), paint, 1);
  // racing stripes
  for (const x of [-0.2, 0.2]) { const st = (z0, y0, z1, y1) => b.face([x - 0.11, y0, z0], [x + 0.11, y0, z0], [x + 0.11, y1, z1], [x - 0.11, y1, z1], [0, 1, 0], REG.white, W, 0.6); st(-0.88, 1.35, -0.45, 1.4); st(-0.45, 1.4, -0.05, 1.39); st(0.98, 0.85, 1.2, 0.835); st(1.2, 0.835, 1.8, 0.695); st(1.8, 0.695, 2.25, 0.535); st(-2.2, 0.932, -2.0, 0.995); st(-2.0, 0.995, -1.7, 1.0); }
  // rear end
  const rz = -2.215, rect = (x0, y0, x1, y1, c, n = [0, 0, -1], z = rz) => b.face([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], n, REG.white, c, 0);
  rect(-0.8, 0.6, 0.8, 0.82, trim); rect(-0.78, 0.36, 0.78, 0.54, trim);
  for (const s of [-1, 1]) { rect(s * 0.76, 0.64, s * 0.4, 0.78, [1, 0.12, 0.08], [0, 0, 0], rz - 0.01); rect(s * 0.6, 0.68, s * 0.5, 0.74, [1, 0.75, 0.6], [0, 0, 0], rz - 0.02); lathe(b, { o: [s * 0.45, 0.43, rz + 0.05], r: [1, 0, 0], u: [0, 0, -1], f: [0, 1, 0] }, 0, 0, 0, [[0.085, 0], [0.085, 0.14], [0.05, 0.14], [0, 0.02]], 10, hex(0xb8bcc4)); }
  b.face([-0.24, 0.62, rz - 0.015], [0.24, 0.62, rz - 0.015], [0.24, 0.8, rz - 0.015], [-0.24, 0.8, rz - 0.015], [0, 0.3, -1], REG.plate, W, 0);
  // spoiler, mirrors, skirts, front
  for (const x of [-0.62, 0.62]) box(b, LOCAL, x, 0.94, -1.95, 0.07, 0.3, 0.2, trim);
  box(b, LOCAL, 0, 1.23, -2.0, 1.86, 0.06, 0.42, paint); for (const x of [-0.94, 0.94]) box(b, LOCAL, x, 1.12, -2.0, 0.05, 0.24, 0.48, trim);
  for (const x of [-0.95, 0.95]) { box(b, LOCAL, x * 1.02, 0.93, 0.5, 0.24, 0.13, 0.16, paint); box(b, LOCAL, x, 0.16, 0, 0.1, 0.12, 2, trim); }
  box(b, LOCAL, 0, 0.18, 2.12, 1.5, 0.1, 0.4, trim); rect(-0.5, 0.27, 0.5, 0.4, trim, [0, 0, 1], 2.262);
  for (const s of [-1, 1]) b.face([s * 0.74, 0.43, 2.2], [s * 0.42, 0.45, 2.27], [s * 0.44, 0.56, 2.05], [s * 0.8, 0.56, 1.9], [0, 0, 0], REG.white, [1, 0.98, 0.85], 0);
  for (const s of [-1, 1]) for (const z of [-1.35, 1.35]) lathe(b, { o: [s * 0.99, 0.36, z], r: [0, 0, 1], u: [s, 0, 0], f: [0, 1, 0] }, 0, 0, 0, [[0.43, -0.12], [0.43, 0.012], [0.3, 0.014]], 14, trim);
  const w = new Builder(), wf = { o: [0, 0, 0], r: [0, 0, 1], u: [1, 0, 0], f: [0, 1, 0] };
  lathe(w, wf, 0, 0, 0, [[0.3, -0.14], [0.36, -0.11], [0.36, 0.11], [0.3, 0.14]], 14, [0.1, 0.1, 0.11]);
  for (const s of [-1, 1]) w.face([s * 0.142, -0.34, -0.34], [s * 0.142, -0.34, 0.34], [s * 0.142, 0.34, 0.34], [s * 0.142, 0.34, -0.34], [s, 0.4, 0], REG.wheelRound, W, 0);
  return { body: new Mesh(b, 'atlas'), wheel: new Mesh(w, 'atlas') };
}
