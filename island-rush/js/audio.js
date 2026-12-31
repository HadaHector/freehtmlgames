'use strict';
const audio = (() => {
  let ctx, master, eng, noiseBuf, wind, skid, muted = false;
  try { muted = localStorage.getItem('island-rush.muted') === '1'; } catch (e) {}
  function loopNoise(type, freq, q) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
    s.connect(f).connect(g).connect(master); s.start(); return { f, g };
  }
  function start() { // must run inside a user gesture
    if (ctx) { if (ctx.state !== 'running') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = 0; f.connect(g).connect(master);
    const osc = (type, mul, vol) => { const o = ctx.createOscillator(), v = ctx.createGain(); o.type = type; v.gain.value = vol; o.connect(v).connect(f); o.start(); return { o, mul }; };
    eng = { f, g, os: [osc('sawtooth', 1, 0.5), osc('square', 0.5, 0.35), osc('sawtooth', 1.51, 0.2)] };
    wind = loopNoise('bandpass', 700, 0.6); skid = loopNoise('bandpass', 1900, 5);
  }
  const set = (p, v) => p.setTargetAtTime(v, ctx.currentTime, 0.04);
  // speed in m/s, on = engine audible
  function engine(speed, load, slip, on) {
    if (!ctx) return;
    const gears = [0, 13, 24, 36, 48, 62, 95]; let g = 1; while (g < 6 && speed > gears[g]) g++;
    const rpm = 0.4 + 0.6 * (speed - gears[g - 1] * 0.55) / (gears[g] - gears[g - 1] * 0.55), f = 45 + rpm * 105;
    for (const o of eng.os) set(o.o.frequency, f * o.mul);
    set(eng.f.frequency, 300 + rpm * 900 + load * 500); set(eng.g.gain, on ? 0.13 + load * 0.07 : 0);
    set(wind.g.gain, on ? Math.min(0.16, speed * speed * 0.00004) : 0); set(wind.f.frequency, 400 + speed * 14); set(skid.g.gain, on ? slip * 0.22 : 0);
  }
  function tone(f0, f1, dur, type = 'square', vol = 0.2, delay = 0) {
    if (!ctx) return; const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur);
  }
  function burst(freq, dur, vol, type = 'lowpass', f1 = freq) {
    if (!ctx) return; const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + dur);
  }
  return {
    start, engine, get muted() { return muted; },
    toggle() { muted = !muted; try { localStorage.setItem('island-rush.muted', muted ? '1' : '0'); } catch (e) {} if (ctx) master.gain.value = muted ? 0 : 0.5; },
    suspend() { if (ctx) ctx.suspend(); }, resume() { if (ctx) ctx.resume(); },
    beep: go => tone(go ? 880 : 440, go ? 880 : 440, go ? 0.5 : 0.18, 'square', 0.16),
    boost() { burst(500, 0.9, 0.5, 'bandpass', 3200); tone(180, 700, 0.5, 'sawtooth', 0.12); },
    pickup() { tone(700, 700, 0.08, 'square', 0.12); tone(1050, 1050, 0.16, 'square', 0.12, 0.08); },
    check() { [660, 880, 1100].forEach((f, i) => tone(f, f, 0.12, 'triangle', 0.3, i * 0.08)); },
    hit() { burst(900, 0.35, 0.8, 'lowpass', 120); tone(140, 45, 0.3, 'square', 0.3); },
    knock() { burst(1500, 0.14, 0.4, 'lowpass', 300); }, thump() { burst(260, 0.2, 0.7); tone(90, 40, 0.18, 'sine', 0.5); },
    moo() { tone(190, 125, 0.75, 'sawtooth', 0.22); }, splash() { burst(1200, 0.4, 0.3, 'bandpass', 500); }, fall() { tone(600, 90, 0.9, 'triangle', 0.3); },
    finish() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, f, i === 5 ? 0.6 : 0.16, 'square', 0.15, i * 0.13)); },
  };
})();
