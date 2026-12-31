'use strict';
// ---------- small math helpers ----------
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const approach = (v, target, step) => v < target ? Math.min(target, v + step) : Math.max(target, v - step);
const V = {
  add: (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  mix: (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)],
};
function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const hex = h => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];

function matMul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
function perspective(fovY, aspect, n, f) {
  const t = 1 / Math.tan(fovY / 2), o = new Float32Array(16);
  o[0] = t / aspect; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f);
  return o;
}
// Model matrix from a right / up / forward basis and an origin.
function basis(r, u, f, o, s = 1) {
  return new Float32Array([r[0] * s, r[1] * s, r[2] * s, 0, u[0] * s, u[1] * s, u[2] * s, 0, f[0] * s, f[1] * s, f[2] * s, 0, o[0], o[1], o[2], 1]);
}
const IDENT = basis([1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]);
// Local rotations, applied on the right of a model matrix.
function rotX(m, a) { const c = Math.cos(a), s = Math.sin(a); return matMul(m, new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1])); }
function rotY(m, a) { const c = Math.cos(a), s = Math.sin(a); return matMul(m, new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1])); }
function rotZ(m, a) { const c = Math.cos(a), s = Math.sin(a); return matMul(m, new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])); }
const moveBy = (m, x, y, z) => matMul(m, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]));

// ---------- mesh builder: position, normal, uv, colour in 28 bytes ----------
// A zero normal means "unlit" (full brightness).
const STRIDE = 28;
class Builder {
  constructor() { this.p = []; this.i = []; this.n = 0; }
  v(p, n, u, v, c, a = 1) { this.p.push(p[0], p[1], p[2], n[0], n[1], n[2], u, v, c[0], c[1], c[2], a); return this.n++; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  face(p0, p1, p2, p3, n, reg, col, a = 1) {
    const [u0, v0, u1, v1] = reg;
    this.quad(this.v(p0, n, u0, v1, col, a), this.v(p1, n, u1, v1, col, a), this.v(p2, n, u1, v0, col, a), this.v(p3, n, u0, v0, col, a));
  }
  pack() {
    const buf = new ArrayBuffer(this.n * STRIDE), f = new Float32Array(buf), b = new Int8Array(buf), ub = new Uint8Array(buf);
    for (let i = 0, k = 0; i < this.n; i++, k += 12) {
      const o = i * 7, q = i * STRIDE, p = this.p;
      f[o] = p[k]; f[o + 1] = p[k + 1]; f[o + 2] = p[k + 2];
      b[q + 12] = p[k + 3] * 127; b[q + 13] = p[k + 4] * 127; b[q + 14] = p[k + 5] * 127;
      f[o + 4] = p[k + 6]; f[o + 5] = p[k + 7];
      for (let j = 0; j < 4; j++) ub[q + 24 + j] = clamp(p[k + 8 + j], 0, 1) * 255;
    }
    return buf;
  }
}

// ---------- WebGL ----------
const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' });

const VS = `
attribute vec3 aPos; attribute vec3 aNor; attribute vec2 aUV; attribute vec4 aCol;
uniform mat4 uVP, uM; uniform vec3 uCam, uSunDir, uSun, uAmb; uniform vec2 uUVOff;
varying vec2 vUV; varying vec4 vCol; varying vec3 vRel; varying vec3 vNor;
void main(){
  vec4 w = uM * vec4(aPos, 1.0);
  vec3 n = mat3(uM[0].xyz, uM[1].xyz, uM[2].xyz) * aNor;
  vec3 light = vec3(1.0);
  if (dot(n, n) > 0.01) { n = normalize(n); light = uAmb * (0.8 + 0.2 * n.y) + uSun * max(0.0, dot(n, uSunDir)); }
  vNor = n; vUV = aUV + uUVOff; vCol = vec4(aCol.rgb * light, aCol.a); vRel = w.xyz - uCam;
  gl_Position = uVP * w;
}`;
const FS = `
precision highp float;
uniform sampler2D uTex; uniform vec3 uFog, uSunDir; uniform vec2 uFogR; uniform float uCut, uAlpha;
varying vec2 vUV; varying vec4 vCol; varying vec3 vRel; varying vec3 vNor;
void main(){
  vec4 c = texture2D(uTex, vUV);
  if (c.a < uCut) discard;
  c *= vCol;
  float dist = length(vRel);
#ifdef SHINE
  if (dot(vNor, vNor) > 0.2) {
    vec3 n = normalize(vNor), e = vRel / dist, r = reflect(e, n);
    float fres = 0.10 + 0.55 * pow(1.0 - abs(dot(e, n)), 3.0);
    vec3 env = mix(vec3(0.16, 0.15, 0.14), mix(vec3(1.0), uFog * 0.75, smoothstep(0.0, 0.7, r.y)), smoothstep(-0.05, 0.08, r.y));
    c.rgb = mix(c.rgb, env, fres * vCol.a) + pow(max(0.0, dot(r, uSunDir)), 40.0) * 0.7;
  }
#endif
  float f = clamp((dist - uFogR.x) / (uFogR.y - uFogR.x), 0.0, 1.0);
  gl_FragColor = vec4(mix(c.rgb, uFog, f * f * (3.0 - 2.0 * f)), c.a * uAlpha);
}`;
const SKY_VS = `attribute vec3 aPos; uniform vec3 uX, uY, uZ; varying vec3 vD; void main(){ vD = uX * aPos.x + uY * aPos.y + uZ; gl_Position = vec4(aPos.xy, 0.9999, 1.0); }`;
const SKY_FS = `
precision highp float;
uniform vec3 uFog, uZenith, uSunDir; uniform sampler2D uTex; uniform float uTime; varying vec3 vD;
void main(){
  vec3 d = normalize(vD);
  vec3 c = mix(uFog, uZenith, smoothstep(0.02, 0.65, d.y));
  if (d.y > 0.03) {
    float k = texture2D(uTex, d.xz / (d.y + 0.12) * 0.13 + uTime * 0.002).r;
    c = mix(c, vec3(1.0), k * smoothstep(0.03, 0.25, d.y) * 0.85);
  }
  float s = max(0.0, dot(d, uSunDir));
  c += vec3(1.0, 0.9, 0.7) * (pow(s, 500.0) + pow(s, 12.0) * 0.22);
  gl_FragColor = vec4(c, 1.0);
}`;
const ATTR = ['aPos', 'aNor', 'aUV', 'aCol'];
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  ATTR.forEach((a, i) => gl.bindAttribLocation(p, i, a));
  gl.linkProgram(p);
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}
class Mesh {
  constructor(b, tex, dynamic) {
    this.tex = tex; this.vb = gl.createBuffer(); this.ib = gl.createBuffer(); this.dyn = dynamic;
    if (b) this.set(b);
  }
  set(b) {
    const use = this.dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW;
    this.count = b.i.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vb); gl.bufferData(gl.ARRAY_BUFFER, b.pack(), use);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(b.i), use);
  }
  bind() {
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0);
    gl.vertexAttribPointer(1, 3, gl.BYTE, true, STRIDE, 12);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, STRIDE, 16);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, STRIDE, 24);
  }
}
function makeTexture(cv, repeat, noMip) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  const w = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
  if (!noMip) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return t;
}

// ---------- static world geometry, batched by texture and map cell ----------
const CELL = 100, batches = new Map();
function batch(tex, x, z) {
  const base = tex + '|' + Math.floor(x / CELL) + '|' + Math.floor(z / CELL);
  let b = batches.get(base);
  if (!b || b.n > 60000) { b = new Builder(); b.tex = tex; if (batches.has(base)) batches.set(base + '|' + batches.size, batches.get(base)); batches.set(base, b); }
  return b;
}
const staticMeshes = [];
function uploadBatches() {
  for (const b of batches.values()) {
    const m = new Mesh(b, b.tex), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < b.p.length; i += 12) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.p[i + k]); hi[k] = Math.max(hi[k], b.p[i + k]); }
    m.c = V.mix(lo, hi, 0.5); m.r = Math.hypot(...V.sub(hi, lo)) / 2;
    staticMeshes.push(m);
  }
  staticMeshes.sort((a, b) => a.tex < b.tex ? -1 : a.tex > b.tex ? 1 : 0);
  batches.clear();
}

// ---------- primitives. fr = { o: origin, r, u, f: axes } ----------
const frame = (o, ang = 0) => ({ o, r: [Math.cos(ang), 0, -Math.sin(ang)], u: [0, 1, 0], f: [Math.sin(ang), 0, Math.cos(ang)] });
const LOCAL = frame([0, 0, 0]);
const at = (fr, x, y, z) => [
  fr.o[0] + fr.r[0] * x + fr.u[0] * y + fr.f[0] * z,
  fr.o[1] + fr.r[1] * x + fr.u[1] * y + fr.f[1] * z,
  fr.o[2] + fr.r[2] * x + fr.u[2] * y + fr.f[2] * z];
const dirOf = (fr, x, y, z) => V.sub(at(fr, x, y, z), fr.o);
// Box standing on y; t = top scale.
function box(b, fr, x, y, z, sx, sy, sz, col, reg = REG.white, topReg = REG.white, topCol = col, t = 1) {
  const a = sx / 2, c = sz / 2, A = a * t, C = c * t, P = (px, py, pz) => at(fr, x + px, y + py, z + pz);
  b.face(P(-a, 0, c), P(a, 0, c), P(A, sy, C), P(-A, sy, C), dirOf(fr, 0, 0, 1), reg, col);
  b.face(P(a, 0, -c), P(-a, 0, -c), P(-A, sy, -C), P(A, sy, -C), dirOf(fr, 0, 0, -1), reg, col);
  b.face(P(a, 0, c), P(a, 0, -c), P(A, sy, -C), P(A, sy, C), dirOf(fr, 1, 0, 0), reg, col);
  b.face(P(-a, 0, -c), P(-a, 0, c), P(-A, sy, C), P(-A, sy, -C), dirOf(fr, -1, 0, 0), reg, col);
  b.face(P(-A, sy, C), P(A, sy, C), P(A, sy, -C), P(-A, sy, -C), dirOf(fr, 0, 1, 0), topReg, topCol);
}
// Surface of revolution around the local y axis; prof = [[radius, y], ...]
function lathe(b, fr, x, y, z, prof, seg, col, reg = REG.white, unlit) {
  for (let j = 0; j < prof.length - 1; j++) {
    const [r0, y0] = prof[j], [r1, y1] = prof[j + 1], ny = r0 - r1, nr = y1 - y0, nl = Math.hypot(ny, nr) || 1, ids = [];
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), u = lerp(reg[0], reg[2], i / seg);
      const n = unlit ? [0, 0, 0] : dirOf(fr, c * nr / nl, ny / nl, s * nr / nl);
      const cc = Array.isArray(col[0]) ? col[i % col.length] : col;
      ids.push([b.v(at(fr, x + c * r0, y + y0, z + s * r0), n, u, reg[3], cc), b.v(at(fr, x + c * r1, y + y1, z + s * r1), n, u, reg[1], cc)]);
    }
    for (let i = 0; i < seg; i++) b.quad(ids[i][0], ids[i + 1][0], ids[i + 1][1], ids[i][1]);
  }
}
// Thin square bar between two world points.
function bar(b, p, q, w, col) {
  const f = V.norm(V.sub(q, p)), r = V.norm(V.cross(f, Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), u = V.cross(r, f);
  for (const [n, t] of [[r, u], [V.mul(r, -1), u], [u, r], [V.mul(u, -1), r]]) {
    const c = V.mul(n, w / 2), e = V.mul(t, w / 2);
    b.face(V.sub(V.add(p, c), e), V.sub(V.add(q, c), e), V.add(V.add(q, c), e), V.add(V.add(p, c), e), n, REG.white, col);
  }
}
// Two crossed upright cards (trees and so on).
function cards(b, fr, w, h, reg, col = [1, 1, 1], n = 2) {
  for (let i = 0; i < n; i++) {
    const a = i * Math.PI / n, x = Math.cos(a) * w / 2, z = Math.sin(a) * w / 2;
    b.face(at(fr, -x, 0, -z), at(fr, x, 0, z), at(fr, x, h, z), at(fr, -x, h, -z), [0, 0.8, 0], reg, V.mul(col, i ? 0.88 : 1));
  }
}
