'use strict';
const VERSION = '1.1.0', SAVE_KEY = 'island-rush.save', TRACK_VERSION = 2; // bump TRACK_VERSION when the course or handling changes: old times and ghosts no longer fit
const MEDALS = [['Gold', 102, '🥇'], ['Silver', 110, '🥈'], ['Bronze', 125, '🥉']];
const COLORS = [0xe02820, 0x1f6fe0, 0xffc21a, 0x20a858, 0xf4f4f6, 0x23262e];
const DT = 1 / 120, GRAVITY = 26, START_S = -14;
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
const parts = [];
// v: speed (negative = reversing), yaw: direction of travel relative to the road,
// drift: how far the nose points away from the direction of travel, dr: side of the current slide (0 = gripping)
const newCar = () => ({ s: START_S, d: 0, h: 0, vy: 0, v: 0, yaw: 0, st: 0, w: 0, slip: 0, drift: 0, dr: 0, drT: 0, air: 0, nitro: 0.35, boost: 0, cool: 0, wheel: 0, pitch: 0, roll: 0, squash: 0, fell: 0, surf: 'road', gas: 0, brake: 0, brakeT: 0, stuck: 0 });

function reset() {
  car = newCar(); prev = { ...car }; time = 0; splits = []; checkI = 0; rec = []; parts.length = 0; shake = 0; zone = -1;
}

function surfaceAt(d, c) {
  if (Math.abs(d) > c.hw + 0.3) return c.biome === SNOW ? 'snow' : c.biome === BEACH || c.biome === DESERT ? 'sand' : c.bridge || c.tunnel || c.biome === TOWN ? 'road' : 'grass';
  return c.biome === SNOW ? 'slush' : c.biome === DESERT ? 'dirt' : 'road';
}
//            sideways grip m/s2, rolling drag m/s2
const SURF = { road: [24, 0], dirt: [22, 0.3], slush: [20.5, 0.3], sand: [16, 9], grass: [17, 7], snow: [14, 8] };
const TOP = 64, BOOST_TOP = 80;
const roadY = (c, d) => c.p[1] + c.r[1] * d;

// Tightest curve the tyres allow at speed v: turning circle when slow, grip when fast.
const maxTurn = (v, grip) => Math.min(1 / 7.5, grip / Math.max(v * v, 1));

const tc = {}, tc2 = {};
function step(inp) {
  const a = car, c = trackAt(a.s, tc), dt = DT, flying = a.air > 0;
  prev = { ...a };
  const gas = inp.gas || inp.nitro, tapped = !inp.brake && a.brakeT > 0 && a.brakeT < 0.32; // a short tap, as opposed to real braking
  a.gas = gas; a.brake = inp.brake; a.brakeT = inp.brake ? a.brakeT + dt : 0; a.cool = Math.max(0, a.cool - dt);
  // the wheel takes about 0.3 s to full lock, and comes back faster
  const same = inp.steer * a.st >= 0;
  a.st = approach(a.st, inp.steer, (inp.steer === 0 ? 5.5 : same ? 3.4 : 8) * dt);
  a.surf = flying ? 'air' : surfaceAt(a.d, c);
  const [base, drag] = SURF[a.surf] || [0, 0];

  // engine, brakes, coasting, reverse
  const nitro = inp.nitro && a.nitro > 0 && a.v > 5 && !inp.brake;
  if (nitro && !a.boost) audio.boost();
  a.boost = nitro ? 1 : 0;
  if (nitro) a.nitro = Math.max(0, a.nitro - 0.38 * dt);
  if (!flying) {
    let f = 0;
    if (inp.brake) f = a.v > 0.3 ? -30 : a.v > -11 ? -8 : 0;
    else if (gas) f = a.v < 0 ? 24 : nitro ? 25 * (1 - Math.pow(a.v / BOOST_TOP, 2)) : 13.5 * (1 - Math.pow(Math.min(a.v / TOP, 1.3), 2));
    else f = -Math.sign(a.v) * Math.min(Math.abs(a.v) * 4, 3.5 + a.v * a.v * 0.0012);
    f -= Math.sign(a.v) * drag * Math.min(1, Math.abs(a.v) / 18) + c.t[1] * 8 * (Math.abs(a.v) > 1 ? 1 : 0);
    const was = a.v; a.v += f * dt;
    if (inp.brake && was > 0.3 && a.v <= 0.3) a.v = 0;
  }

  // cornering
  const v = a.v, av = Math.abs(v), grip = base * (inp.brake ? 0.9 : gas ? 1 : 1.1), sg = Math.sign(a.st);
  if (!a.dr && tapped && Math.abs(a.st) > 0.45 && v > 17 && !flying) { a.dr = sg; a.drT = 0; }
  let turnRate = 0;
  if (a.dr) {
    // sliding: steering into the slide tightens it, steering out catches it
    const into = a.st * a.dr; a.drT = into < -0.3 ? a.drT + dt * 3 : into < 0.15 ? a.drT + dt : !gas && !inp.brake ? a.drT + dt * 1.2 : 0;
    turnRate = a.dr * base * clamp(0.6 + into * 0.52, 0.1, 1.12) / Math.max(av, 9);
    a.drift = lerp(a.drift, a.dr * (0.2 + 0.3 * Math.max(0, into)), 4.5 * dt);
    if (!flying) a.v -= (2 + 5 * Math.abs(a.drift)) * dt;
    if (v > 15 && !flying && !a.cool) a.nitro = Math.min(1, a.nitro + 0.32 * Math.abs(a.drift) * dt);
    if (a.drT > 0.55 || v < 11) a.dr = 0;
  } else {
    turnRate = v * a.st * maxTurn(av, grip);
    a.drift = lerp(a.drift, clamp(a.w * 0.06, -0.07, 0.07), 4 * dt);
    a.v -= Math.sign(v) * Math.abs(a.w * v) * 0.05 * dt;
    if (v > 47 && !a.cool && !nitro) a.nitro = Math.min(1, a.nitro + 0.022 * dt);
  }
  a.w = flying ? a.w * (1 - 2 * dt) : lerp(a.w, turnRate, 9 * dt); // the body needs a moment to follow the wheels
  const ds = v * Math.cos(a.yaw) * dt / Math.max(0.5, 1 - a.d * c.k), y0 = roadY(c, a.d) + a.h;
  a.yaw = clamp(a.yaw + a.w * dt - c.k * ds, -1.2, 1.2); // never quite sideways, so you can't end up facing backwards
  if (!inp.steer && !a.dr && Math.abs(a.yaw) < 0.2 && v > 8) a.yaw -= a.yaw * 0.7 * dt;
  a.s += ds; a.d += v * Math.sin(a.yaw) * dt;
  const lat = a.w * v / 24, limit = smooth(0.85, 1, Math.abs(a.st)) * smooth(18, 32, av);
  a.slip = lerp(a.slip, flying ? 0 : a.dr ? 0.9 : inp.brake && v > 15 ? 0.4 : limit * 0.32, 8 * dt);
  a.roll = lerp(a.roll, -clamp(lat, -1.2, 1.2) * 0.075, 5 * dt);
  a.wheel += v * dt / 0.36;

  // walls
  const n = trackAt(a.s, tc2), edge = n.hw + n.vg - 1.05;
  if (Math.abs(a.d) > edge) {
    const sd = Math.sign(a.d), into = Math.max(0, Math.sin(a.yaw) * sd * Math.sign(a.v));
    a.d = sd * edge;
    if (!a.fell) {
      if (into > 0.02) {
        a.v *= 1 - clamp(into * 1.3 + (into > 0.05 ? 0.22 : 0), 0, 0.85); a.yaw *= -0.25; a.w *= 0.3; a.dr = 0;
        if (av > 6 && !a.cool) { shake = Math.max(shake, clamp(into * av / 22, 0.15, 1)); into * av > 9 ? audio.hit() : audio.knock(); }
        a.cool = 1;
      } else a.yaw -= Math.sign(a.yaw) === sd ? a.yaw * 0.5 : 0;
      a.v -= a.v * 0.9 * dt;
      if (av > 6 && Math.random() < 0.35) sparks(sd);
    }
  }

  // vertical
  const g = roadY(n, a.d), [rh, rs] = rampAt(a.s, a.d), fy = y0 + a.vy * dt - GRAVITY * dt * dt / 2;
  if (n.gap || a.fell || fy > g + rh + 0.015) {
    a.vy -= GRAVITY * dt; a.h = fy - g; a.air += dt;
    if (!n.gap && a.h < -1.1) a.fell = a.fell || 1;
    if (a.h < -4 && a.fell < 2) { a.fell = 2; audio.fall(); }
    if (a.h < -13) return respawn();
  } else {
    if (a.air > 0.28) { a.squash = clamp(a.air * 0.5, 0.1, 0.35); shake = Math.max(shake, clamp(a.air * 0.4, 0, 0.5)); audio.thump(); for (let i = 0; i < 8; i++) dust(1.6); }
    a.air = 0; a.h = rh; a.vy = a.v * (n.t[1] + rs);
  }
  a.pitch = lerp(a.pitch, a.air > 0.05 ? clamp(Math.atan2(a.vy, Math.max(v, 10)) * 0.6, -0.4, 0.4) - Math.asin(clamp(n.t[1], -1, 1)) : Math.atan(rs) + (inp.brake && v > 1 ? -0.045 : nitro ? 0.04 : gas ? 0.022 * (1 - av / TOP) : 0), 7 * dt);
  a.squash = Math.max(0, a.squash - 1.3 * dt);
  a.stuck = av < 5 ? a.stuck + dt : 0;
}
function putBack(s, v) {
  Object.assign(car, { ...newCar(), s, v, nitro: car.nitro, cool: 1 });
  prev = { ...car }; cam.snap = 1; $('flash').classList.remove('go'); void $('flash').offsetWidth; $('flash').classList.add('go');
}
function respawn() { putBack(track.gap[0] - 125, 26); toast('TOO SLOW FOR THE JUMP', '#ffb0a0'); }
const resetCar = () => { if (mode === 'race' && !paused && !car.air) putBack(car.s, 0); };

// Simple driver for the finish roll-out (also handy for testing the course).
function autopilot() {
  const a = car, v = Math.max(a.v, 1), g = (SURF[a.surf] || [22])[0]; let over = 0;
  for (let x = 4; x < 150; x += 4) { const vc = Math.sqrt(g * 0.88 / Math.max(Math.abs(trackAt(a.s + x).k), 0.001)); over = Math.max(over, v * v - vc * vc - 2 * 22 * Math.max(0, x - v * 0.12)); }
  const k = trackAt(a.s + v * 0.2).k, aim = clamp(-a.d * 0.05, -0.2, 0.2);
  return { steer: clamp((k * v + (aim - a.yaw) * 2.6) / (v * maxTurn(v, g)), -1, 1), gas: over <= 0, brake: over > (a.brake ? 0 : 60) };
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
  if (a.boost && pose) for (const s of [-1, 1]) part(V.add(V.add(V.add(pose.o, pose.r, s * 0.45), pose.u, 0.45), pose.f, -2.5), 0.08, Math.random() < 0.5 ? [0.4, 0.8, 1] : [1, 0.75, 0.3], 1, 0.42, 0.14, 'glow');
  if (pose && mode !== 'menu') {
    if (a.v > 50 && Math.random() < dt * (a.v - 44) * 2.2) { const c = trackAt(a.s + 26); parts.push({ p: V.add(onRoad(c, a.d + (Math.random() - 0.5) * 16), [0, 1, 0], 0.6 + Math.random() * 7), v: [0, 0, 0], col: [1, 1, 1], size: 0.03, life: 0.5, t: 0, streak: V.mul(c.t, 3 + a.v * 0.05) }); }
    if (zone === SNOW && Math.random() < dt * 70 && !trackAt(a.s).tunnel) { const c = trackAt(a.s + 8 + Math.random() * 30); parts.push({ p: V.add(onRoad(c, a.d + (Math.random() - 0.5) * 18), [0, 1, 0], 2 + Math.random() * 7), v: [1, -4, 1], col: [1, 1, 1], size: 0.09, life: 1.2, t: 0, reg: 'glow', flat: 1 }); }
  }
  for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.t += dt; if (p.t > p.life) { parts.splice(i, 1); continue; } p.p = V.add(p.p, p.v, dt); if (!p.flat && p.reg === 'puff') { p.v = V.mul(p.v, 1 - 2 * dt); } else if (p.reg === 'glow' && !p.flat) p.v[1] -= 9 * dt; }
  shake = Math.max(0, shake - dt * 2.2);
}

// ---------- rendering ----------
const cam = { p: [0, 10, 0], f: [0, 0, 1], u: [0, 1, 0], fov: 1.3, look: 0, snap: 1 };
let env, progs, carMeshes = [], dyn, waterMesh, skyMesh, vpW, vpH, quality = Math.min(window.devicePixelRatio || 1, 2);
const pathPose = (s, d, h, yaw) => { const c = trackAt(s), y = yaw; return { c, o: V.add(onRoad(c, d), [0, 1, 0], h), r: V.add(V.mul(c.r, Math.cos(y)), c.t, -Math.sin(y)), f: V.add(V.mul(c.t, Math.cos(y)), c.r, Math.sin(y)), u: c.u }; };
const turn = (a, b, t) => [V.add(V.mul(a, Math.cos(t)), b, Math.sin(t)), V.add(V.mul(b, Math.cos(t)), a, -Math.sin(t))];

function resize() {
  const w = innerWidth, h = innerHeight, cw = Math.min(w, Math.round(h * 0.68));
  $('stage').style.width = cw + 'px'; vpW = Math.max(1, Math.round(cw * quality)); vpH = Math.max(1, Math.round(h * quality)); canvas.width = vpW; canvas.height = vpH;
}

function updateCamera(p, a, dt) {
  let pos, f, u, fov = 1.32;
  if (mode === 'menu' || mode === 'done') {
    const ang = clock * (mode === 'menu' ? 0.35 : 0.5) + 2.6, D = 7.6, up = [0, 1, 0];
    pos = V.add(V.add(V.add(p.o, p.f, Math.cos(ang) * D), p.r, Math.sin(ang) * D), up, 2.1); f = V.norm(V.sub(V.add(p.o, up, mode === 'menu' ? -0.75 : -0.6), pos)); u = up; fov = 0.95; cam.snap = 1;
  } else {
    // Look down the road: the camera sits behind the car facing where it will be shortly, and turns
    // a little further still, so in a bend the car slides to the outside and the inside opens up.
    const c = p.c, ahead = t => { const e = trackAt(a.s + 13 + Math.max(a.v, 0) * t), q = V.sub(V.add(onRoad(e, a.d * 0.45), [0, 1, 0], 0), onRoad(c, a.d)); return V.norm(q); };
    const near = ahead(0.45), far = ahead(1.25), side = V.cross(near, [0, 1, 0]), turnIn = clamp(V.dot(far, side), -0.23, 0.23), k = r => cam.snap ? 1 : 1 - Math.exp(-dt * r);
    cam.f = V.norm(V.mix(cam.f, V.norm(V.add(near, V.sub(p.f, c.t), 0.12)), k(7))); cam.look = lerp(cam.look, turnIn, k(5));
    cam.u = V.norm(V.mix(cam.u, V.mix([0, 1, 0], c.u, 0.45), k(6))); cam.fov = lerp(cam.fov, 1.2 + clamp(a.v / 75, 0, 1) * 0.13 + (a.boost ? 0.1 : 0), k(3)); cam.snap = 0;
    pos = V.add(V.add(p.o, cam.f, -9.6), [0, 1, 0], 4.7); if (a.h > 0) pos[1] -= a.h * 0.25;
    const rt = V.norm(V.cross(cam.f, cam.u)); f = V.norm(V.add(V.add(cam.f, rt, Math.tan(cam.look)), cam.u, -0.25)); u = cam.u; fov = cam.fov;
    if (shake > 0) { const q = shake * shake * 0.28; pos = V.add(pos, [(Math.random() - 0.5) * q, (Math.random() - 0.5) * q, (Math.random() - 0.5) * q]); }
    const g = heightAt(pos[0], pos[2]) + 0.6; if (!c.tunnel && a.h > -1 && pos[1] < g) pos[1] = g;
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
  // paint on the road
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -2); gl.uniform1f(u.uCut, 0.01); gl.uniformMatrix4fv(u.uM, false, IDENT);
  decals.forEach(m => draw(m));
  // blob shadows
  const B = new Builder(), blob = (s, d, w, l, yaw, al) => { const c = trackAt(s); if (c.gap) return; const h = rampAt(s, d)[0] + 0.05, P = (x, z) => onRoad(trackAt(s + z * Math.cos(yaw) - x * Math.sin(yaw)), d + x * Math.cos(yaw) + z * Math.sin(yaw), h); B.face(P(-w, -l), P(w, -l), P(w, l), P(-w, l), [0, 0, 0], REG.blob, [1, 1, 1], al); };
  if (a.h > -0.5) blob(a.s, a.d, 1.5 + a.h * 0.12, 3 + a.h * 0.15, a.yaw + a.drift, clamp(0.95 - a.h * 0.1, 0.25, 0.95));
  dyn.set(B); if (dyn.count) draw(dyn, IDENT);
  gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthMask(true); gl.disable(gl.BLEND);

  // cars
  const cu = use(progs.shiny); gl.uniform3fv(cu.uAmb, V.mul(env.amb, env.lit * 1.4)); gl.uniform3fv(cu.uSun, V.mul(env.sun, env.lit * env.lit));
  drawCar(cm, carMeshes[save.color] || carMeshes[0], a.wheel, a.st * 0.9 - a.drift * 1.6);
  const g = save.ghost;
  if (g && (mode === 'race' || mode === 'count')) {
    const x = time * 10, i = Math.floor(x), q0 = g[i], q1 = g[i + 1];
    if (q0 && q1 && Math.abs(q0[0] - a.s) < 260) {
      const f = x - i, jump = Math.abs(q1[0] - q0[0]) > 40, L4 = j => jump ? q0[j] : lerp(q0[j], q1[j], f), gp = pathPose(L4(0), L4(1), L4(2), L4(3));
      if (Math.hypot(...V.sub(gp.o, cam.p)) > 5) { gl.enable(gl.BLEND); gl.uniform1f(cu.uAlpha, 0.38); gl.uniform1f(cu.uCut, 0.01); drawCar(carMatrix(gp, {}), carMeshes[4], a.wheel, 0); gl.disable(gl.BLEND); }
    }
  }
  // particles
  const lamps = a.brake && mode !== 'menu' ? [-0.58, 0.58].map(x => ({ p: V.add(V.add(V.add(cm.o, cm.r, x), cm.u, 0.72), cm.f, -2.35), col: [1, 0.12, 0.08], size: 0.45, life: 1, t: 0, reg: 'glow', flat: 1 })) : [];
  if (parts.length || lamps.length) {
    const Q = new Builder(), Z = [0, 0, 0];
    for (const q of [...parts, ...lamps]) {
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
// Next corner: arrow side, coloured by how much too fast you are for it
function hudTurn() {
  let best = 0, k = 0; const v = Math.max(car.v, 12);
  for (let x = 6; x < 20 + v * 2.4; x += 6) { const c = trackAt(car.s + x), q = Math.abs(c.k); if (q > best) { best = q; k = c.k; } }
  const e = $('turn'), vc = Math.sqrt(22 / Math.max(best, 0.0001)), r = v / vc;
  if (best < 0.0085) { e.className = ''; return; }
  const n = best > 0.022 ? 3 : best > 0.0135 ? 2 : 1; e.textContent = (k > 0 ? '❯' : '❮').repeat(n);
  e.className = 'show ' + (k > 0 ? 'r ' : 'l ') + (r > 1.3 ? 'hot' : r > 1.02 ? 'warm' : 'ok');
}
const map = { cv: $('map') };
function buildMap() {
  const c = map.cv, S = 192; c.width = c.height = S; const bg = map.bg = paint(S, S, g => {
    let lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (const q of track.S) { lo = [Math.min(lo[0], q.p[0]), Math.min(lo[1], q.p[2])]; hi = [Math.max(hi[0], q.p[0]), Math.max(hi[1], q.p[2])]; }
    const k = (S - 28) / Math.max(hi[0] - lo[0], hi[1] - lo[1]); map.xy = p => [14 + (p[0] - lo[0]) * k, 14 + (p[2] - lo[1]) * k];
    for (const [w, col] of [[15, 'rgba(0,0,0,.45)'], [8, '#fff']]) { g.lineWidth = w; g.lineJoin = 'round'; g.strokeStyle = col; g.beginPath(); track.S.forEach(q => g.lineTo(...map.xy(q.p))); g.closePath(); g.stroke(); }
    const s = map.xy(track.S[0].p); g.fillStyle = '#111'; g.fillRect(s[0] - 3, s[1] - 8, 6, 16);
  });
}
let hudT = 0;
function hud() {
  $('time').textContent = fmt(time); $('speed').textContent = Math.round(Math.abs(car.v) * 3.6);
  $('nitro').style.setProperty('--n', (car.nitro * 360).toFixed(0) + 'deg'); $('nitro').classList.toggle('ready', car.nitro > 0.03); $('reset').hidden = !(car.stuck > 1.2 && time > 3 && mode === 'race');
  hudTurn();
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
  audio.start(); reset(); mode = 'count'; paused = false; countT = 0; countN = 4; cam.snap = 1; show(null); $('delta').textContent = ''; $('hints').className = save.runs ? '' : 'first';
}
function setPause(p) { if (p === paused || p && mode !== 'race' && mode !== 'count') return; paused = p; p ? audio.suspend() : audio.resume(); show(p ? 'pause' : null); keys.clear(); touches.clear(); }
function delta(t, ref) { const d = t - ref, e = $('delta'); e.textContent = (d < 0 ? '−' : '+') + Math.abs(d).toFixed(2); e.className = ''; void e.offsetWidth; e.className = 'show ' + (d <= 0 ? 'good' : 'bad'); }
function finish() {
  const t = time - (car.s - L) / Math.max(car.v, 1); mode = 'done'; rec.push([car.s, car.d, car.h, car.yaw + car.drift]);
  const old = save.best, isBest = !old || t < old; save.runs = (save.runs || 0) + 1;
  if (isBest) { save.best = t; save.splits = splits; save.ghost = rec.map(r => [Math.round(r[0] * 100) / 100, Math.round(r[1] * 100) / 100, Math.round(r[2] * 100) / 100, Math.round(r[3] * 1000) / 1000]); }
  persist(); audio.finish();
  const next = [...MEDALS].reverse().find(m => t > m[1]);
  $('resTime').textContent = fmt(t); $('resMedal').textContent = medalFor(t) || '🏁';
  $('resNote').textContent = isBest ? (old ? `New best! ${(old - t).toFixed(2)} s faster` : 'First time on the board!') : `Best ${fmt(old)} (+${(t - old).toFixed(2)})`;
  $('resNext').textContent = next ? `${next[2]} ${next[0]} needs ${fmt(next[1])}` : 'Gold beaten. Now race your ghost!';
  setTimeout(() => { if (mode === 'done') show('result'); }, 1300); toast('FINISH!', '#ffe14a', true);
}

// ---------- input: left thumb steers, right thumb has gas / brake / nitro ----------
const keys = new Set(), touches = new Map();
const KEY = { ArrowLeft: 'L', a: 'L', ArrowRight: 'R', d: 'R', ArrowUp: 'G', w: 'G', ArrowDown: 'B', s: 'B', ' ': 'N', Shift: 'N' }, keyOf = e => KEY[e.key.length === 1 ? e.key.toLowerCase() : e.key];
const BTN = { L: 'hl', R: 'hr', G: 'gas', B: 'brake', N: 'nitro' };
function input() {
  const on = k => keys.has(k) || [...touches.values()].some(t => t.k === k), v = {};
  for (const k in BTN) $(BTN[k]).classList.toggle('on', v[k] = on(k));
  return { steer: (v.R ? 1 : 0) - (v.L ? 1 : 0), gas: v.G, brake: v.B, nitro: v.N };
}
// A thumb picks the nearest button of its own hand, so it can miss, rest or slide without lifting.
const pad = $('pad');
function pick(hand, e) {
  let best = 1e9, key;
  for (const k of hand) { const r = $(BTN[k]).getBoundingClientRect(), q = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)); if (q < best) { best = q; key = k; } }
  return key;
}
pad.addEventListener('pointerdown', e => { e.preventDefault(); const r = pad.getBoundingClientRect(), hand = e.clientX < r.left + r.width / 2 ? 'LR' : 'GBN'; touches.set(e.pointerId, { hand, k: pick(hand, e) }); try { pad.setPointerCapture(e.pointerId); } catch (x) {} });
pad.addEventListener('pointermove', e => { const t = touches.get(e.pointerId); if (t) t.k = pick(t.hand, e); });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(t, e => touches.delete(e.pointerId));
addEventListener('keydown', e => {
  if (keyOf(e) && mode !== 'menu' && !paused && $('result').hidden) { keys.add(keyOf(e)); e.preventDefault(); return; }
  if (e.repeat) return;
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') setPause(!paused);
  else if ((e.key === 'r' || e.key === 'R') && mode !== 'menu') { audio.resume(); startRace(); }
  else if (e.key === 't' || e.key === 'T' || e.key === 'Backspace') resetCar();
  else if (e.key === 'Enter' && document.activeElement.tagName !== 'BUTTON' && mode === 'menu') startRace();
});
addEventListener('keyup', e => { if (keyOf(e)) keys.delete(keyOf(e)); });
addEventListener('blur', () => { keys.clear(); touches.clear(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) setPause(true); });
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (e.cancelable && !e.target.closest('.card')) e.preventDefault(); }, { passive: false });
addEventListener('resize', resize);
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); setPause(true); });
canvas.addEventListener('webglcontextrestored', () => location.reload());

function raceStep(inp) {
  step(inp); time += DT;
  if (rec.length <= time * 10) rec.push([car.s, car.d, car.h, car.yaw + car.drift]);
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
      else { const ap = autopilot(); step({ steer: ap.steer, gas: car.v < 20, brake: ap.brake || car.v > 24 }); time += DT; }
    }
  } else { acc = 0; if (mode === 'count') input(); }
  updateEffects(dt);
  const z = trackAt(car.s).biome; if (z !== zone) { if (zone >= 0 && mode === 'race') toast(BIOMES[z].name.toUpperCase()); zone = z; }
  audio.engine(Math.abs(car.v), mode === 'race' ? (car.boost ? 1 : car.gas ? 0.6 : 0) : 0, car.air ? 0 : car.slip, mode !== 'menu');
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
  buildTextures(); TEX[DECAL] = TEX.atlas; buildTrack(); buildTerrain(); buildRoad(); buildScenery(); uploadBatches();
  carMeshes = COLORS.map(c => buildCar(hex(c))); dyn = new Mesh(null, 'atlas', true);
  const w = new Builder(), R = 2600, q = R / 22, wc = [0.2, 0.62, 0.78]; w.quad(w.v([-R, 0, -R], [0, 1, 0], -q, -q, wc), w.v([R, 0, -R], [0, 1, 0], q, -q, wc), w.v([R, 0, R], [0, 1, 0], q, q, wc), w.v([-R, 0, R], [0, 1, 0], -q, q, wc)); waterMesh = new Mesh(w, 'water');
  const sb = new Builder(); [[-1, -1], [3, -1], [-1, 3]].forEach(p => sb.v([p[0], p[1], 0], [0, 0, 0], 0, 0, [1, 1, 1])); sb.i.push(0, 1, 2); skyMesh = new Mesh(sb, 'clouds');
  buildMap(); resize();
  $('medals').innerHTML = MEDALS.map(m => `<span>${m[2]} ${fmt(m[1]).slice(0, -3)}</span>`).join('');
  COLORS.forEach((c, i) => { const b = document.createElement('button'); b.style.background = '#' + c.toString(16).padStart(6, '0'); b.setAttribute('aria-label', 'Car colour ' + (i + 1)); b.classList.toggle('on', i === save.color); b.onclick = () => { save.color = i; persist(); [...$('colors').children].forEach((e, j) => e.classList.toggle('on', j === i)); }; $('colors').append(b); });
  const mute = () => document.querySelectorAll('.mute').forEach(b => { b.textContent = audio.muted ? '🔇 Sound off' : '🔊 Sound on'; }); mute();
  document.querySelectorAll('.mute').forEach(b => { b.onclick = () => { audio.toggle(); mute(); }; });
  $('start').onclick = startRace; $('again').onclick = startRace; $('resume').onclick = () => setPause(false); $('restart').onclick = () => { audio.resume(); startRace(); };
  $('quit').onclick = () => { audio.resume(); menu(); }; $('toMenu').onclick = menu; $('pauseBtn').onclick = () => setPause(true); $('reset').onclick = resetCar;
  $('load').hidden = true; menu(); requestAnimationFrame(t => { last = t; tick(t); });
}
setTimeout(init, 30); // let the loading text paint first
