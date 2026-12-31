'use strict';
const VERSION = '1.0.0', SAVE_KEY = 'island-rush.save', TRACK_VERSION = 1; // bump TRACK_VERSION when the course changes: old ghosts no longer fit
const MEDALS = [['Gold', 90, '🥇'], ['Silver', 98, '🥈'], ['Bronze', 110, '🥉']];
const COLORS = [0xe02820, 0x1f6fe0, 0xffc21a, 0x20a858, 0xf4f4f6, 0x23262e];
const DT = 1 / 120, GRAVITY = 26, START_S = -14, STEER = 1.2;
const $ = id => document.getElementById(id);

let save = { color: 0 };
try { save = { ...save, ...JSON.parse(localStorage.getItem(SAVE_KEY)) }; } catch (e) {}
if (save.track !== TRACK_VERSION) { delete save.best; delete save.splits; delete save.ghost; save.track = TRACK_VERSION; }
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} };
const fmt = t => { const c = Math.round(t * 100), m = Math.floor(c / 6000); return m + ':' + String(Math.floor(c / 100) % 60).padStart(2, '0') + '.' + String(c % 100).padStart(2, '0'); };

// ---------- race state ----------
let mode = 'menu'; // menu | count | race | done
let paused = false, time = 0, clock = 0, countT = 0, countN = 0;
let car, prev, splits, checkI, rec, medalT, zone, shake = 0, demo = false;
const obs = [], parts = [];
const newCar = () => ({ s: START_S, d: 0, h: 0, vy: 0, v: 0, yaw: 0, st: 0, slip: 0, drift: 0, air: 0, airT: 0, boost: 0, nitro: 1, cool: 0, wall: 0, spin: 0, wheel: 0, pitch: 0, roll: 0, squash: 0, fell: 0, surf: 'road', padCool: 0 });

function reset() {
  car = newCar(); prev = { ...car }; time = 0; splits = []; checkI = 0; rec = []; parts.length = 0; shake = 0; zone = -1;
  obs.length = 0; for (const o of track.obstacles) obs.push({ ...o, k: OBJ[o.type], hit: 0, fly: null, d0: o.d });
}

function surfaceAt(s, d, c) {
  if (c.loop) return 'road';
  for (const p of track.patches) { const x = wrapS(s - p.s); if (x > 0 && x < p.len && Math.abs(d - p.d) < p.w / 2) return p.type; }
  if (Math.abs(d) > c.hw + 0.3) return c.biome === SNOW ? 'snow' : c.biome === BEACH || c.biome === DESERT ? 'sand' : c.bridge || c.tunnel || c.biome === TOWN ? 'road' : 'grass';
  return c.biome === SNOW ? 'slush' : c.biome === DESERT ? 'dirt' : 'road';
}
//            grip, top speed
const SURF = { road: [36, 58], dirt: [32, 57], slush: [30, 56], ice: [11, 56], oil: [7, 58], mud: [22, 34], sand: [24, 36], grass: [25, 38], snow: [20, 36] };
const roadY = (c, d) => c.p[1] + c.r[1] * d;
const obD = (o, t) => o.amp ? o.d0 + o.amp * Math.sin(o.speed * t + o.phase) : o.d0;

function useNitro() {
  if (mode !== 'race' || paused || car.nitro < 1 || car.boost > 1.2) return;
  car.nitro--; car.boost = 2.2; audio.boost(); shake = Math.max(shake, 0.25); hudNitro();
}

const tc = {}, tc2 = {};
function step(inp) {
  const a = car, c = trackAt(a.s, tc), dt = DT;
  prev = { ...a };
  // steering eases in, so taps are gentle and holds are sharp
  a.st = approach(a.st, inp.steer, (Math.abs(inp.steer) > Math.abs(a.st) && inp.steer * a.st >= 0 ? 5 : 9) * dt);
  const flying = a.air > 0;
  a.surf = flying ? 'air' : surfaceAt(a.s, a.d, c);
  const [grip, top] = SURF[a.surf] || [30, 60];
  a.boost = Math.max(0, a.boost - dt); a.cool = Math.max(0, a.cool - dt); a.padCool = Math.max(0, a.padCool - dt);
  const vmax = a.boost > 0 ? Math.max(top + 18, 60) : top;
  if (!flying) {
    if (inp.brake) a.v -= 36 * dt;
    else if (a.v < vmax) a.v += (a.boost > 0 ? 44 : 21) * (1 - 0.86 * Math.pow(a.v / vmax, 2)) * dt;
    else a.v = approach(a.v, vmax, (a.surf === 'road' || a.surf === 'dirt' || a.surf === 'slush' ? 13 : 42) * dt);
    a.v -= c.t[1] * 9 * dt * (c.loop ? 0.6 : 1);
    if (c.loop) a.v = Math.max(a.v, 36);
  }
  a.v = Math.max(a.v, inp.brake ? 6 : 0);
  // turning: the driver follows part of the bend alone, the player does the rest, tyres set the limit
  const v = a.v, want = a.st * STEER / (1 + v / 75) + c.k * v * 0.6;
  let lim = flying ? 0.5 : grip / Math.max(v, 8); if (inp.brake && !flying) lim *= 1.12;
  const w = clamp(want, -lim, lim), over = flying ? 0 : Math.abs(want) - Math.abs(w);
  a.slip = lerp(a.slip, clamp(over * 2.2 + (inp.brake && Math.abs(a.st) > 0.5 && v > 20 ? 0.5 : 0), 0, 1), 6 * dt);
  a.v -= over * 7 * dt * (v > 15 ? 1 : 0);
  if (Math.abs(inp.steer) < 0.1) a.yaw -= a.yaw * 3 * dt;
  const ds = v * Math.cos(a.yaw) * dt / Math.max(0.5, 1 - a.d * c.k);
  a.yaw = clamp(a.yaw + w * dt - c.k * ds, -0.75, 0.75);
  const y0 = roadY(c, a.d) + a.h;
  a.s += ds; a.d += v * Math.sin(a.yaw) * dt;
  if (c.loop) { a.d -= a.d * 1.2 * dt; a.yaw -= a.yaw * 2 * dt; }
  a.drift = lerp(a.drift, clamp(a.st * v * 0.0045 * (1 + a.slip * 2.6), -0.5, 0.5), 7 * dt);
  a.roll = lerp(a.roll, -a.st * Math.min(v / 60, 1) * 0.06, 6 * dt);
  a.wheel += v * dt / 0.36;

  // walls
  const n = trackAt(a.s, tc2), edge = n.hw + n.vg - 1.05;
  if (Math.abs(a.d) > edge) {
    const sd = Math.sign(a.d), into = Math.max(0, Math.sin(a.yaw) * sd);
    a.d = sd * edge; if (!a.fell) {
      a.v -= a.v * (into * 0.9 + 0.7 * dt); if (into > 0) a.yaw = -a.yaw * 0.35;
      if (into > 0.1 && a.cool <= 0.4) { a.cool = 0.5; shake = Math.max(shake, into * 1.4); into > 0.25 ? audio.hit() : audio.knock(); }
      if (Math.random() < 0.35) sparks(sd);
    }
  }
  // vertical
  const g = roadY(n, a.d), [rh, rs] = rampAt(a.s, a.d);
  if (n.loop) { a.h = 0; a.vy = 0; a.air = 0; }
  else {
    const fy = y0 + a.vy * dt - GRAVITY * dt * dt / 2;
    if (n.gap || a.fell || fy > g + rh + 0.015) {
      a.vy -= GRAVITY * dt; a.h = fy - g; a.air += dt;
      if (!n.gap && a.h < -1.1) a.fell = a.fell || 1;
      if (a.h < -4 && a.fell < 2) { a.fell = 2; audio.fall(); }
      if (a.h < -13) return respawn();
    } else {
      if (a.air > 0.28) { a.squash = clamp(a.air * 0.5, 0.1, 0.35); shake = Math.max(shake, clamp(a.air * 0.4, 0, 0.5)); audio.thump(); for (let i = 0; i < 8; i++) dust(1.6); }
      a.air = 0; a.h = rh; a.vy = v * (n.t[1] + rs);
    }
  }
  a.pitch = lerp(a.pitch, a.air > 0.05 ? clamp(Math.atan2(a.vy, Math.max(v, 10)) * 0.6, -0.4, 0.4) - Math.asin(clamp(n.t[1], -1, 1)) : Math.atan(rs) + (inp.brake ? -0.03 : a.boost > 0 ? 0.035 : 0), 10 * dt);
  a.squash = Math.max(0, a.squash - 1.3 * dt);

  // pads and obstacles
  if (a.air === 0 && a.padCool <= 0) for (const p of track.pads) { const x = wrapS(a.s - p.s); if (x > 0 && x < 9 && Math.abs(a.d - p.d) < 2.9) { a.boost = Math.max(a.boost, 1.5); a.v = Math.max(a.v, 45); a.padCool = 0.6; audio.boost(); shake = Math.max(shake, 0.2); } }
  for (const o of obs) {
    o.d = obD(o, time);
    if (o.hit && (o.k.loose || o.k.pick || o.k.burst || time < o.hit + 1.5)) continue;
    const x = wrapS(o.s - a.s); if (Math.abs(x) > 2.1 + o.k.l || Math.abs(o.d - a.d) > 0.92 + o.k.r || a.h - rh > o.k.h) continue;
    collide(o);
  }
}

function collide(o) {
  const a = car, k = o.k; o.hit = time || 0.001;
  if (k.pick) { a.nitro = Math.min(3, a.nitro + 1); audio.pickup(); hudNitro(); toast('+1 NITRO', '#7ff0ff'); return; }
  const c = trackAt(o.s), p = onRoad(c, o.d), keep = a.boost > 0 ? Math.sqrt(k.keep) : k.keep;
  if (k.loose) {
    const sd = Math.sign(o.d - a.d) || 1, f = clamp(a.v / 50, 0.3, 1.4);
    o.fly = { p: [...p], v: V.add(V.add(V.mul(c.t, a.v * 0.75), c.r, sd * (4 + Math.random() * 7) * f), [0, 1, 0], (6 + Math.random() * 6) * f), r: [0, Math.random() * 6, 0], w: [Math.random() * 14 - 7, Math.random() * 6, Math.random() * 14 - 7], y: p[1], t: 0 };
    o.type === 'cow' ? audio.moo() : audio.knock();
    if (o.type === 'hay') for (let i = 0; i < 14; i++) part(p, 0.7, [0.9, 0.75, 0.35], 7, 0.3, 0.7);
    if (o.type === 'crate') for (let i = 0; i < 8; i++) part(p, 0.6, [0.6, 0.42, 0.22], 7, 0.2, 0.9);
    if (keep < 0.8) { shake = Math.max(shake, 0.6); audio.hit(); }
  } else {
    a.yaw = clamp((Math.sign(a.d - o.d) || 1) * 0.16, -0.3, 0.3); shake = 1; audio.hit(); a.boost = 0;
    for (let i = 0; i < 16; i++) k.burst ? part(V.add(p, [0, 1.4, 0]), 0.8, [1, 1, 1], 9, 0.7, 0.8) : part(V.add(p, [0, 0.8, 0]), 0.4, [1, 0.8, 0.3], 10, 0.12, 1, 'glow');
    if (k.burst) o.gone = 1;
  }
  a.v *= keep;
}
function respawn() {
  Object.assign(car, { s: track.gap[0] - 112, d: 0, h: 0, vy: 0, v: 28, yaw: 0, air: 0, fell: 0, boost: 0, st: 0, pitch: 0 });
  prev = { ...car }; cam.snap = 1; $('flash').classList.remove('go'); void $('flash').offsetWidth; $('flash').classList.add('go'); toast('TOO SLOW! TRY AGAIN', '#ffb0a0');
}

// Simple driver for the finish roll-out (also handy for testing the course).
function autopilot() {
  const a = car, v = a.v; let target = 0, brake = false;
  for (const p of track.pads) { const x = wrapS(p.s - a.s); if (x > 0 && x < 70) target = p.d; }
  for (const o of obs) {
    const x = wrapS(o.s - a.s); if (o.hit || x < 0 || x > 65) continue;
    const od = obD(o, time + x / Math.max(v, 10)), need = o.k.r + 1.7;
    if (o.k.pick) { target = od; continue; }
    if (Math.abs(od - target) < need) target = od > 0 ? od - need : od + need;
  }
  for (let x = 5; x < 90; x += 5) { const c = trackAt(a.s + x), vc = Math.sqrt(27 / Math.max(Math.abs(c.k), 0.001)); if (v * v > vc * vc + 2 * 26 * x) brake = true; }
  const c = trackAt(a.s + v * 0.15), e = trackAt(a.s + v * 0.5);
  if (!a.air) target -= Math.sign(-e.k) * Math.min(Math.abs(e.k) * 150, 2) * (target === 0 ? 1 : 0);
  const want = clamp((target - a.d) * 0.075, -0.3, 0.3) - a.yaw;
  return { steer: clamp(want * 6 + c.k * v * 0.4 * (1 + v / 75) / STEER, -1, 1), brake };
}

// ---------- particles ----------
function part(p, spread, col, sp, size, life, reg = 'puff') { if (parts.length < 260) parts.push({ p: [p[0] + (Math.random() - 0.5) * spread * 2, p[1] + Math.random() * spread, p[2] + (Math.random() - 0.5) * spread * 2], v: [(Math.random() - 0.5) * sp, Math.random() * sp * 0.6, (Math.random() - 0.5) * sp], col, size, life, t: 0, reg }); }
const DUST = { sand: [0.93, 0.83, 0.62], dirt: [0.85, 0.62, 0.42], grass: [0.55, 0.62, 0.35], mud: [0.4, 0.27, 0.15], snow: [1, 1, 1], slush: [0.95, 0.97, 1], ice: [0.85, 0.95, 1] };
let pose = null; // last rendered car pose
function dust(size) { if (!pose) return; const s = Math.random() < 0.5 ? -1 : 1; part(V.add(V.add(pose.o, pose.r, s * 0.85), pose.f, -1.6), 0.2, DUST[car.surf] || [0.86, 0.86, 0.88], 2.5, size, 0.7); }
function sparks(sd) { if (pose) part(V.add(V.add(pose.o, pose.r, sd), pose.u, 0.4), 0.3, [1, 0.8, 0.35], 9, 0.13, 0.3, 'glow'); }

function updateEffects(dt) {
  const a = car, moving = a.v > 8 && !a.air;
  const loose = DUST[a.surf] && a.surf !== 'ice' && a.surf !== 'slush' && a.surf !== 'dirt';
  if (moving && (a.slip > 0.3 || loose || a.surf === 'dirt' || a.surf === 'slush') && Math.random() < dt * 60 * (loose || a.slip > 0.3 ? 0.9 : 0.4)) dust(loose ? 1.1 : 0.8);
  if (a.boost > 0 && pose) for (const s of [-1, 1]) part(V.add(V.add(V.add(pose.o, pose.r, s * 0.45), pose.u, 0.45), pose.f, -2.5), 0.08, Math.random() < 0.5 ? [0.4, 0.8, 1] : [1, 0.75, 0.3], 1, 0.42, 0.14, 'glow');
  if (pose && mode !== 'menu') {
    if (a.v > 50 && !track.S[Math.floor(((a.s % L) + L) / DS) % N].loop && Math.random() < dt * (a.v - 44) * 2.2) { const c = trackAt(a.s + 26); parts.push({ p: V.add(onRoad(c, a.d + (Math.random() - 0.5) * 16), [0, 1, 0], 0.6 + Math.random() * 7), v: [0, 0, 0], col: [1, 1, 1], size: 0.03, life: 0.5, t: 0, streak: V.mul(c.t, 3 + a.v * 0.05) }); }
    if (zone === SNOW && Math.random() < dt * 70 && !trackAt(a.s).tunnel) { const c = trackAt(a.s + 8 + Math.random() * 30); parts.push({ p: V.add(onRoad(c, a.d + (Math.random() - 0.5) * 18), [0, 1, 0], 2 + Math.random() * 7), v: [1, -4, 1], col: [1, 1, 1], size: 0.09, life: 1.2, t: 0, reg: 'glow', flat: 1 }); }
  }
  for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.t += dt; if (p.t > p.life) { parts.splice(i, 1); continue; } p.p = V.add(p.p, p.v, dt); if (!p.flat && p.reg === 'puff') { p.v = V.mul(p.v, 1 - 2 * dt); } else if (p.reg === 'glow' && !p.flat) p.v[1] -= 9 * dt; }
  for (const o of obs) if (o.fly) { const f = o.fly; f.t += dt; f.p = V.add(f.p, f.v, dt); f.v[1] -= 24 * dt; if (f.p[1] < f.y && f.v[1] < 0) { f.p[1] = f.y; f.v = [f.v[0] * 0.6, -f.v[1] * 0.4, f.v[2] * 0.6]; f.w = V.mul(f.w, 0.6); } f.r = V.add(f.r, f.w, dt); }
  shake = Math.max(0, shake - dt * 2.2);
}

// ---------- rendering ----------
const cam = { p: [0, 10, 0], f: [0, 0, 1], u: [0, 1, 0], fov: 1.3, snap: 1 };
let env, progs, carMeshes = [], dyn, waterMesh, skyMesh, vpW, vpH, quality = Math.min(window.devicePixelRatio || 1, 2);
const pathPose = (s, d, h, yaw) => { const c = trackAt(s), y = yaw; return { c, o: V.add(onRoad(c, d), c.loop ? c.u : [0, 1, 0], h), r: V.add(V.mul(c.r, Math.cos(y)), c.t, -Math.sin(y)), f: V.add(V.mul(c.t, Math.cos(y)), c.r, Math.sin(y)), u: c.u }; };
const turn = (a, b, t) => [V.add(V.mul(a, Math.cos(t)), b, Math.sin(t)), V.add(V.mul(b, Math.cos(t)), a, -Math.sin(t))];

function resize() {
  const w = innerWidth, h = innerHeight, cw = Math.min(w, Math.round(h * 0.68));
  $('stage').style.width = cw + 'px'; vpW = Math.max(1, Math.round(cw * quality)); vpH = Math.max(1, Math.round(h * quality)); canvas.width = vpW; canvas.height = vpH;
}

function updateCamera(p, a, dt) {
  let pos, f, u, fov = 1.32;
  if (mode === 'menu' || mode === 'done') {
    const ang = clock * (mode === 'menu' ? 0.35 : 0.5) + 2.6, D = 7.6, up = p.c.loop ? p.c.u : [0, 1, 0];
    pos = V.add(V.add(V.add(p.o, p.f, Math.cos(ang) * D), p.r, Math.sin(ang) * D), up, 2.1); f = V.norm(V.sub(V.add(p.o, up, mode === 'menu' ? -0.75 : -0.6), pos)); u = up; fov = 0.95; cam.snap = 1;
  } else {
    const c = p.c, ff = V.norm(V.add(c.t, V.sub(p.f, c.t), 0.55)), k = cam.snap ? 1 : 1 - Math.exp(-dt * (c.loop ? 16 : 9));
    cam.f = V.norm(V.mix(cam.f, ff, k)); cam.u = V.norm(V.mix(cam.u, c.u, k)); cam.fov = lerp(cam.fov, 1.2 + clamp(a.v / 75, 0, 1) * 0.2 + (a.boost > 0 ? 0.14 : 0), cam.snap ? 1 : 1 - Math.exp(-dt * 4)); cam.snap = 0;
    const back = 7.6 + (cam.fov - 1.2) * 3.5, hi = c.loop ? 2.7 : 3.1;
    pos = V.add(V.add(p.o, cam.f, -back), cam.u, hi); if (!c.loop && a.h > 0) pos[1] -= a.h * 0.25;
    f = V.norm(V.add(cam.f, cam.u, -0.17)); u = cam.u; fov = cam.fov;
    if (shake > 0) { const q = shake * shake * 0.28; pos = V.add(pos, [(Math.random() - 0.5) * q, (Math.random() - 0.5) * q, (Math.random() - 0.5) * q]); }
    const g = heightAt(pos[0], pos[2]) + 0.6; if (!c.loop && !c.tunnel && a.h > -1 && pos[1] < g) pos[1] = g;
  }
  cam.p = pos;
  const r = V.norm(V.cross(f, u)), U = V.cross(r, f), asp = vpW / vpH;
  const view = new Float32Array([r[0], U[0], -f[0], 0, r[1], U[1], -f[1], 0, r[2], U[2], -f[2], 0, -V.dot(r, pos), -V.dot(U, pos), V.dot(f, pos), 1]);
  cam.view = { r, u: U, f, tan: Math.tan(fov / 2), asp, vp: matMul(perspective(fov, asp, 0.35, 1600), view) };
}
function visible(c, r) {
  const v = cam.view, d = V.sub(c, cam.p), z = V.dot(d, v.f); if (z < -r || z > FAR + r) return false;
  const ty = v.tan, tx = ty * v.asp;
  return Math.abs(V.dot(d, v.r)) < z * tx + r * Math.hypot(1, tx) && Math.abs(V.dot(d, v.u)) < z * ty + r * Math.hypot(1, ty);
}
const FAR = 620, SUN = V.norm([0.45, 0.62, 0.5]);
function use(p) {
  gl.useProgram(p.p); const u = p.u, e = env;
  gl.uniformMatrix4fv(u.uVP, false, cam.view.vp); gl.uniform3fv(u.uCam, cam.p); gl.uniform3fv(u.uSunDir, SUN); gl.uniform3fv(u.uSun, e.sun); gl.uniform3fv(u.uAmb, e.amb);
  gl.uniform3fv(u.uFog, e.fog); gl.uniform2f(u.uFogR, 130, FAR); gl.uniform1f(u.uCut, 0.45); gl.uniform1f(u.uAlpha, 1); gl.uniform2f(u.uUVOff, 0, 0); gl.uniformMatrix4fv(u.uM, false, IDENT);
  cur = p; return u;
}
let cur, bound;
function draw(m, mat) {
  if (bound !== m.tex) { gl.bindTexture(gl.TEXTURE_2D, TEX[m.tex]); bound = m.tex; }
  if (mat) gl.uniformMatrix4fv(cur.u.uM, false, mat);
  m.bind(); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
}

function carMatrix(p, a, ghost) {
  let { r, u, f } = p; [f, r] = turn(f, r, a.drift || 0); [f, u] = turn(f, u, a.pitch || 0); [r, u] = turn(r, u, a.roll || 0);
  const o = V.add(p.o, u, 0.02 - (a.squash || 0) * 0.4); return { m: basis(r, u, f, o), r, u, f, o };
}
function drawCar(cm, meshes, wheel, steer) {
  draw(meshes.body, cm.m);
  for (const x of [-0.86, 0.86]) for (const z of [-1.35, 1.35]) { let m = moveBy(cm.m, x, 0.36, z); if (z > 0) m = rotY(m, steer * 0.42); draw(meshes.wheel, rotX(m, wheel)); }
}

function render(dt, alpha) {
  const mix = k => lerp(prev[k], car[k], alpha), a = { ...car }; for (const k of ['s', 'd', 'h', 'yaw', 'drift', 'pitch', 'roll', 'squash', 'wheel', 'st']) a[k] = mix(k);
  const p = pathPose(a.s, a.d, a.h, a.yaw), cm = carMatrix(p, a); pose = cm;
  updateCamera(p, a, dt);
  // surroundings fade from region to region
  const b = BIOMES[p.c.biome], k = env ? 1 - Math.exp(-dt * 1.4) : 1; env = env || { fog: b.fog, zenith: b.zenith, sun: b.sun, amb: b.amb, lit: 1 };
  for (const q of ['fog', 'zenith', 'sun', 'amb']) env[q] = V.mix(env[q], b[q], k); env.lit = lerp(env.lit, p.c.tunnel ? 0.45 : 1, 1 - Math.exp(-dt * 9));

  gl.viewport(0, 0, vpW, vpH); gl.disable(gl.BLEND); gl.depthMask(false); gl.disable(gl.DEPTH_TEST); bound = null;
  // sky
  const S = progs.sky, cv = cam.view; gl.useProgram(S.p); gl.bindTexture(gl.TEXTURE_2D, TEX.clouds); skyMesh.bind();
  gl.uniform3fv(S.u.uX, V.mul(cv.r, cv.tan * cv.asp)); gl.uniform3fv(S.u.uY, V.mul(cv.u, cv.tan)); gl.uniform3fv(S.u.uZ, cv.f); gl.uniform3fv(S.u.uFog, env.fog); gl.uniform3fv(S.u.uZenith, env.zenith); gl.uniform3fv(S.u.uSunDir, SUN); gl.uniform1f(S.u.uTime, clock);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);

  // world
  const u = use(progs.world), decals = [];
  for (const m of staticMeshes) if (visible(m.c, m.r)) m.tex === DECAL ? decals.push(m) : draw(m);
  gl.uniform2f(u.uUVOff, clock * 0.012, clock * 0.02); draw(waterMesh); gl.uniform2f(u.uUVOff, 0, 0);
  for (const m of movers) if (visible(m.c, m.r + 12)) draw(m.mesh, m.m(clock));
  for (const o of obs) {
    if (o.gone || o.hit && o.k.pick || o.fly && o.fly.t > 4) continue;
    const c = trackAt(o.s); if (Math.abs(wrapS(o.s - a.s)) > 330 || !visible(c.p, 12)) continue;
    let m;
    if (o.fly) m = rotZ(rotX(rotY(basis([1, 0, 0], [0, 1, 0], [0, 0, 1], o.fly.p), o.fly.r[1]), o.fly.r[0]), o.fly.r[2]);
    else {
      const d = obD(o, time); m = basis(c.r, c.u, c.t, onRoad(c, d, o.type === 'snowball' ? 1.45 : o.type === 'nitro' ? 0.5 + Math.sin(clock * 3) * 0.15 : 0));
      if (o.type === 'nitro') m = rotY(m, clock * 2.5); else if (o.type === 'snowball') m = rotZ(m, -d / 1.45); else if (o.face) m = rotY(m, o.face);
    }
    draw(objMesh[o.type], m);
  }
  // paint on the road
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -2); gl.uniform1f(u.uCut, 0.01); gl.uniformMatrix4fv(u.uM, false, IDENT);
  decals.forEach(m => draw(m));
  // blob shadows
  const B = new Builder(), blob = (s, d, w, l, yaw, al) => { const c = trackAt(s); if (c.gap) return; const h = rampAt(s, d)[0] + 0.05, P = (x, z) => onRoad(trackAt(s + z * Math.cos(yaw) - x * Math.sin(yaw)), d + x * Math.cos(yaw) + z * Math.sin(yaw), h); B.face(P(-w, -l), P(w, -l), P(w, l), P(-w, l), [0, 0, 0], REG.blob, [1, 1, 1], al); };
  if (a.h > -0.5) blob(a.s, a.d, 1.5 + a.h * 0.12, 3 + a.h * 0.15, a.yaw + a.drift, clamp(0.95 - a.h * 0.1, 0.25, 0.95));
  for (const o of obs) if (!o.hit || !(o.k.loose || o.k.pick || o.gone)) { const x = wrapS(o.s - a.s); if (x > -15 && x < 160) blob(o.s, obD(o, time), o.k.r * 1.5, o.k.l * 1.5, 0, 0.7); }
  dyn.set(B); if (dyn.count) draw(dyn, IDENT);
  gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthMask(true); gl.disable(gl.BLEND);

  // cars
  const cu = use(progs.shiny); gl.uniform3fv(cu.uAmb, V.mul(env.amb, env.lit * 1.4)); gl.uniform3fv(cu.uSun, V.mul(env.sun, env.lit * env.lit));
  drawCar(cm, carMeshes[save.color] || carMeshes[0], a.wheel, a.st);
  const g = save.ghost;
  if (g && (mode === 'race' || mode === 'count')) {
    const x = time * 10, i = Math.floor(x), q0 = g[i], q1 = g[i + 1];
    if (q0 && q1 && Math.abs(q0[0] - a.s) < 260) {
      const f = x - i, jump = Math.abs(q1[0] - q0[0]) > 40, L4 = j => jump ? q0[j] : lerp(q0[j], q1[j], f), gp = pathPose(L4(0), L4(1), L4(2), L4(3));
      if (Math.hypot(...V.sub(gp.o, cam.p)) > 5) { gl.enable(gl.BLEND); gl.uniform1f(cu.uAlpha, 0.38); gl.uniform1f(cu.uCut, 0.01); drawCar(carMatrix(gp, {}), carMeshes[4], a.wheel, 0); gl.disable(gl.BLEND); }
    }
  }
  // particles
  if (parts.length) {
    const Q = new Builder(), Z = [0, 0, 0];
    for (const q of parts) {
      const t = q.t / q.life, col = q.col;
      if (q.streak) { const e = V.mul(V.norm(V.cross(q.streak, V.sub(q.p, cam.p))), q.size); Q.face(V.sub(q.p, e), V.add(V.sub(q.p, e), q.streak), V.add(V.add(q.p, e), q.streak), V.add(q.p, e), Z, REG.white, col, 0.4); continue; }
      const s = q.size * (q.reg === 'puff' ? 0.6 + t * 1.5 : 1 - t * 0.5) , X = V.mul(cv.r, s), Y = V.mul(cv.u, s), al = q.reg === 'puff' ? (1 - t) * 0.6 : q.flat ? 0.9 : 1 - t;
      Q.face(V.sub(V.sub(q.p, X), Y), V.sub(V.add(q.p, X), Y), V.add(V.add(q.p, X), Y), V.add(V.sub(q.p, X), Y), Z, REG[q.reg], col, al);
    }
    const pu = use(progs.world); gl.uniform1f(pu.uCut, 0.01); gl.enable(gl.BLEND); gl.depthMask(false); dyn.set(Q); draw(dyn); gl.depthMask(true); gl.disable(gl.BLEND);
  }
}

// ---------- HUD ----------
let toastT;
function toast(text, col = '#fff', big) { const e = $('toast'); e.textContent = text; e.style.color = col; e.className = ''; void e.offsetWidth; e.className = big ? 'show big' : 'show'; clearTimeout(toastT); toastT = setTimeout(() => { e.className = ''; }, 1500); }
const hudNitro = () => { const b = $('nitro'); b.querySelectorAll('i').forEach((e, i) => e.classList.toggle('on', i < car.nitro)); b.classList.toggle('ready', car.nitro > 0); };
const map = { cv: $('map') };
function buildMap() {
  const c = map.cv, S = 192; c.width = c.height = S; const bg = map.bg = paint(S, S, g => {
    let lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (const q of track.S) { lo = [Math.min(lo[0], q.p[0]), Math.min(lo[1], q.p[2])]; hi = [Math.max(hi[0], q.p[0]), Math.max(hi[1], q.p[2])]; }
    const k = (S - 28) / Math.max(hi[0] - lo[0], hi[1] - lo[1]); map.xy = p => [14 + (p[0] - lo[0]) * k, 14 + (p[2] - lo[1]) * k];
    for (const [w, col] of [[15, 'rgba(0,0,0,.45)'], [8, '#fff']]) { g.lineWidth = w; g.lineJoin = 'round'; g.strokeStyle = col; g.beginPath(); track.S.forEach(q => { if (!q.loop) g.lineTo(...map.xy(q.p)); }); g.closePath(); g.stroke(); }
    const s = map.xy(track.S[0].p); g.fillStyle = '#111'; g.fillRect(s[0] - 3, s[1] - 8, 6, 16);
  });
}
let hudT = 0;
function hud() {
  $('time').textContent = fmt(time); $('speed').textContent = Math.round(car.v * 3.6);
  if (hudT++ % 4) return;
  const g = map.cv.getContext('2d'); g.clearRect(0, 0, 192, 192); g.drawImage(map.bg, 0, 0);
  const dot = (s, col, r) => { const [x, y] = map.xy(trackAt(s).p); g.fillStyle = '#000'; g.beginPath(); g.arc(x, y, r + 3, 0, 7); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const q = save.ghost && save.ghost[Math.floor(time * 10)]; if (q) dot(q[0], '#9fd4ff', 7);
  dot(car.s, '#ff3b2f', 9);
}

// ---------- flow ----------
const show = id => { for (const e of ['menu', 'pause', 'result']) $(e).hidden = e !== id; $('hud').hidden = mode === 'menu'; $('hud').classList.toggle('over', id === 'result'); };
function menu() { mode = 'menu'; paused = false; reset(); $('bestLine').textContent = save.best ? `Best ${fmt(save.best)} ${medalFor(save.best)}` : 'No time set yet'; show('menu'); }
const medalFor = t => (MEDALS.find(m => t <= m[1]) || ['', 0, ''])[2];
function startRace() {
  audio.start(); reset(); mode = 'count'; paused = false; countT = 0; countN = 4; cam.snap = 1; show(null); hudNitro(); $('delta').textContent = ''; $('hints').className = save.runs ? '' : 'first';
}
function setPause(p) { if (p === paused || p && mode !== 'race' && mode !== 'count') return; paused = p; p ? audio.suspend() : audio.resume(); show(p ? 'pause' : null); keys.clear(); touches.clear(); }
function delta(t, ref) { const d = t - ref, e = $('delta'); e.textContent = (d < 0 ? '−' : '+') + Math.abs(d).toFixed(2); e.className = ''; void e.offsetWidth; e.className = 'show ' + (d <= 0 ? 'good' : 'bad'); }
function finish() {
  const t = time - (car.s - L) / Math.max(car.v, 1); mode = 'done'; rec.push([car.s, car.d, car.h, car.yaw]);
  const old = save.best, isBest = !old || t < old; save.runs = (save.runs || 0) + 1;
  if (isBest) { save.best = t; save.splits = splits; save.ghost = rec.map(r => [Math.round(r[0] * 100) / 100, Math.round(r[1] * 100) / 100, Math.round(r[2] * 100) / 100, Math.round(r[3] * 1000) / 1000]); }
  persist(); audio.finish();
  const next = [...MEDALS].reverse().find(m => t > m[1]);
  $('resTime').textContent = fmt(t); $('resMedal').textContent = medalFor(t) || '🏁';
  $('resNote').textContent = isBest ? (old ? `New best! ${(old - t).toFixed(2)} s faster` : 'First time on the board!') : `Best ${fmt(old)} (+${(t - old).toFixed(2)})`;
  $('resNext').textContent = next ? `${next[2]} ${next[0]} needs ${fmt(next[1])}` : 'Gold beaten. Now race your ghost!';
  setTimeout(() => { if (mode === 'done') show('result'); }, 1300); toast('FINISH!', '#ffe14a', true);
}

// ---------- input: hold left / right half to steer, both to brake ----------
const keys = new Set(), touches = new Map();
const KEY = { ArrowLeft: 'L', a: 'L', A: 'L', ArrowRight: 'R', d: 'R', D: 'R', ArrowDown: 'B', s: 'B', S: 'B' };
function input() {
  let l = keys.has('L'), r = keys.has('R'), b = keys.has('B');
  for (const s of touches.values()) s < 0 ? l = true : r = true;
  if (l && r) b = true;
  $('hl').classList.toggle('on', l); $('hr').classList.toggle('on', r);
  return { steer: (r ? 1 : 0) - (l ? 1 : 0), brake: b };
}
const pad = $('pad'), sideOf = e => { const r = pad.getBoundingClientRect(); return e.clientX < r.left + r.width / 2 ? -1 : 1; };
pad.addEventListener('pointerdown', e => { e.preventDefault(); touches.set(e.pointerId, sideOf(e)); try { pad.setPointerCapture(e.pointerId); } catch (x) {} });
pad.addEventListener('pointermove', e => { if (touches.has(e.pointerId)) touches.set(e.pointerId, sideOf(e)); });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(t, e => touches.delete(e.pointerId));
$('nitro').addEventListener('pointerdown', e => { e.preventDefault(); useNitro(); });
addEventListener('keydown', e => {
  if (KEY[e.key]) { keys.add(KEY[e.key]); e.preventDefault(); return; }
  if (e.repeat) return;
  if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'Shift') { if (mode === 'race' && !paused) { useNitro(); e.preventDefault(); } }
  else if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') setPause(!paused);
  else if ((e.key === 'r' || e.key === 'R') && mode !== 'menu') { audio.resume(); startRace(); }
  else if (e.key === 'Enter' && document.activeElement.tagName !== 'BUTTON' && mode === 'menu') startRace();
});
addEventListener('keyup', e => { if (KEY[e.key]) keys.delete(KEY[e.key]); });
addEventListener('blur', () => { keys.clear(); touches.clear(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) setPause(true); });
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (e.cancelable && !e.target.closest('.card')) e.preventDefault(); }, { passive: false });
addEventListener('resize', resize);
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); setPause(true); });
canvas.addEventListener('webglcontextrestored', () => location.reload());

function raceStep(inp) {
  step(inp); time += DT;
  if (rec.length <= time * 10) rec.push([car.s, car.d, car.h, car.yaw]);
  if (checkI < track.checks.length && car.s >= track.checks[checkI]) {
    splits.push(time); audio.check(); if (save.splits) delta(time, save.splits[checkI]); else toast(fmt(time), '#bfe6ff'); checkI++;
  }
  if (car.s >= L) finish();
}

let last = 0, acc = 0, slow = 0, frames = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const raw = (now - last) / 1000; last = now; const dt = clamp(raw, 0, 0.05); if (paused) return;
  clock += dt;
  if (mode === 'count') {
    countT += dt; const n = 3 - Math.floor(countT / 0.8);
    if (n < countN) { countN = n; if (n > 0) { toast(String(n), '#fff', true); audio.beep(); } else { toast('GO!', '#7dff6a', true); audio.beep(true); mode = 'race'; acc = 0; } }
  }
  if (mode === 'race' || mode === 'done') {
    acc += dt; const inp = input();
    while (acc >= DT) {
      acc -= DT;
      if (mode === 'race') raceStep(demo ? autopilot() : inp);
      else { const ap = autopilot(); step({ steer: ap.steer, brake: car.v > 24 }); time += DT; }
    }
  } else acc = 0;
  updateEffects(dt);
  const z = trackAt(car.s).biome; if (z !== zone) { if (zone >= 0 && mode === 'race') toast(BIOMES[z].name.toUpperCase()); zone = z; }
  audio.engine(car.v, mode === 'race' ? (car.boost > 0 ? 1 : 0.5) : 0, car.air ? 0 : car.slip, mode !== 'menu');
  render(dt, mode === 'race' || mode === 'done' ? acc / DT : 1);
  if (mode === 'race' || mode === 'count') hud();
  // drop the resolution if the device can't keep up
  if (raw < 0.25) { slow += raw; if (++frames === 90) { if (slow / 90 > 0.026 && quality > 0.8) { quality = Math.max(0.75, quality * 0.78); resize(); } slow = frames = 0; } }
}

function init() {
  $('ver').textContent = 'v' + VERSION;
  if (!gl) { $('load').textContent = 'This game needs WebGL, which this browser does not offer.'; return; }
  progs = { world: program(VS, FS), shiny: program(VS, '#define SHINE\n' + FS), sky: program(SKY_VS, SKY_FS) };
  for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
  buildTextures(); TEX[DECAL] = TEX.atlas; buildTrack(); buildTerrain(); buildRoad(); buildScenery(); uploadBatches(); buildObjects();
  carMeshes = COLORS.map(c => buildCar(hex(c))); dyn = new Mesh(null, 'atlas', true);
  const w = new Builder(), R = 2600, q = R / 22, wc = [0.2, 0.62, 0.78]; w.quad(w.v([-R, 0, -R], [0, 1, 0], -q, -q, wc), w.v([R, 0, -R], [0, 1, 0], q, -q, wc), w.v([R, 0, R], [0, 1, 0], q, q, wc), w.v([-R, 0, R], [0, 1, 0], -q, q, wc)); waterMesh = new Mesh(w, 'water');
  const sb = new Builder(); [[-1, -1], [3, -1], [-1, 3]].forEach(p => sb.v([p[0], p[1], 0], [0, 0, 0], 0, 0, [1, 1, 1])); sb.i.push(0, 1, 2); skyMesh = new Mesh(sb, 'clouds');
  buildMap(); resize();
  $('medals').innerHTML = MEDALS.map(m => `<span>${m[2]} ${fmt(m[1]).slice(0, -3)}</span>`).join('');
  COLORS.forEach((c, i) => { const b = document.createElement('button'); b.style.background = '#' + c.toString(16).padStart(6, '0'); b.setAttribute('aria-label', 'Car colour ' + (i + 1)); b.classList.toggle('on', i === save.color); b.onclick = () => { save.color = i; persist(); [...$('colors').children].forEach((e, j) => e.classList.toggle('on', j === i)); }; $('colors').append(b); });
  const mute = () => document.querySelectorAll('.mute').forEach(b => { b.textContent = audio.muted ? '🔇 Sound off' : '🔊 Sound on'; }); mute();
  document.querySelectorAll('.mute').forEach(b => { b.onclick = () => { audio.toggle(); mute(); }; });
  $('start').onclick = startRace; $('again').onclick = startRace; $('resume').onclick = () => setPause(false); $('restart').onclick = () => { audio.resume(); startRace(); };
  $('quit').onclick = () => { audio.resume(); menu(); }; $('toMenu').onclick = menu; $('pauseBtn').onclick = () => setPause(true);
  $('load').hidden = true; menu(); requestAnimationFrame(t => { last = t; tick(t); });
}
setTimeout(init, 30); // let the loading text paint first
