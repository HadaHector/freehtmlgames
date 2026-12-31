'use strict';
// All textures are painted at start-up on canvases.
const TEX = {}, REG = {};
function paint(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); return c; }
const css = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

function speckle(g, x, y, w, h, n, r, lo, hi, a, seed) {
  const R = rng(seed);
  for (let i = 0; i < n; i++) { const v = lerp(lo, hi, R()); g.fillStyle = css(v, v, v, a); const s = r * (0.4 + R()); g.fillRect(x + R() * w, y + R() * h, s, s); }
}
// Blobs that wrap around the edges, so the result tiles.
function tileBlobs(g, S, n, r0, r1, colour, seed) {
  const R = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = R() * S, y = R() * S, r = lerp(r0, r1, R()), c = colour(R);
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      if (x + ox + r < 0 || x + ox - r > S || y + oy + r < 0 || y + oy - r > S) continue;
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, `rgba(${c})`); gr.addColorStop(1, `rgba(${c.split(',').slice(0, 3)},0)`);
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
}

function roadTex(kind) {
  return paint(256, 512, (g, W, H) => {
    const base = { asphalt: '#5d6066', kerb: '#5d6066', dirt: '#b98a5c', snow: '#8d98a5', stunt: '#f07818' }[kind];
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    if (kind !== 'stunt') {
      speckle(g, 0, 0, W, H, 5000, 3, 0, 255, 0.055, 5);
      for (const x of [70, 186]) { const gr = g.createLinearGradient(x - 26, 0, x + 26, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - 26, 0, 52, H); }
      // expansion joint, gives a sense of speed
      g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(0, 250, W, 5);
    }
    if (kind === 'stunt') {
      g.fillStyle = '#c95a08'; for (let y = 0; y < H; y += 64) g.fillRect(0, y, W, 5);
      g.fillStyle = '#ffd23c'; g.fillRect(0, 0, 14, H); g.fillRect(W - 14, 0, 14, H);
      g.fillStyle = 'rgba(255,255,255,.85)';
      for (let y = 0; y < H; y += 128) { g.beginPath(); g.moveTo(98, y + 90); g.lineTo(128, y + 50); g.lineTo(158, y + 90); g.lineTo(158, y + 70); g.lineTo(128, y + 30); g.lineTo(98, y + 70); g.fill(); }
      return;
    }
    if (kind === 'dirt') {
      speckle(g, 0, 0, W, H, 900, 6, 60, 140, 0.16, 8);
      for (const x of [0, W]) { const gr = g.createLinearGradient(x, 0, x ? W - 40 : 40, 0); gr.addColorStop(0, 'rgba(226,170,110,.95)'); gr.addColorStop(1, 'rgba(226,170,110,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
      return;
    }
    if (kind === 'snow') for (const x of [0, W]) { const gr = g.createLinearGradient(x, 0, x ? W - 60 : 60, 0); gr.addColorStop(0, 'rgba(245,250,255,1)'); gr.addColorStop(1, 'rgba(245,250,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
    g.fillStyle = kind === 'snow' ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.85)';
    g.fillRect(124, 40, 8, 110); g.fillRect(124, 296, 8, 110);
    if (kind === 'asphalt') { g.fillRect(13, 0, 6, H); g.fillRect(W - 19, 0, 6, H); }
    if (kind === 'kerb') for (let y = 0; y < H; y += 64) for (const x of [0, W - 20]) {
      g.fillStyle = '#e0342b'; g.fillRect(x, y, 20, 32); g.fillStyle = '#f5f5f5'; g.fillRect(x, y + 32, 20, 32);
    }
  });
}

function buildTextures() {
  for (const k of ['asphalt', 'kerb', 'dirt', 'snow', 'stunt']) TEX['road_' + k] = makeTexture(roadTex(k), true);

  TEX.ground = makeTexture(paint(256, 256, g => {
    g.fillStyle = '#d2d2d2'; g.fillRect(0, 0, 256, 256);
    tileBlobs(g, 256, 90, 10, 46, R => R() < 0.5 ? '255,255,255,.35' : '120,120,120,.28', 3);
    speckle(g, 0, 0, 256, 256, 5000, 3.5, 90, 255, 0.22, 4);
  }), true);
  TEX.water = makeTexture(paint(256, 256, g => {
    g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, 256, 256);
    tileBlobs(g, 256, 70, 12, 50, R => R() < 0.5 ? '255,255,255,.3' : '130,140,150,.3', 9);
    const R = rng(12); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2;
    for (let i = 0; i < 40; i++) { const x = 20 + R() * 190, y = 8 + R() * 240; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 10, y - 6, x + 22, y); g.stroke(); }
  }), true);
  TEX.clouds = makeTexture(paint(256, 256, g => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
    const R = rng(21);
    for (let i = 0; i < 13; i++) {
      const cx = R() * 256, cy = R() * 256;
      for (let j = 0; j < 9; j++) {
        const x = cx + (R() - 0.5) * 66, y = cy + (R() - 0.5) * 24, r = 8 + R() * 17;
        for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
          const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
        }
      }
    }
  }), true);
  // side rails: four styles stacked would bleed, so each gets its own texture
  const rail = fn => makeTexture(paint(128, 64, fn), true);
  TEX.rail_metal = rail((g, w, h) => { g.fillStyle = '#7d858d'; g.fillRect(56, 0, 12, h); const gr = g.createLinearGradient(0, 6, 0, 40); gr.addColorStop(0, '#f0f4f7'); gr.addColorStop(0.45, '#8e979f'); gr.addColorStop(0.55, '#d8dee3'); gr.addColorStop(1, '#79828a'); g.fillStyle = gr; g.fillRect(0, 6, w, 34); });
  TEX.rail_race = rail((g, w, h) => { g.fillStyle = '#f4f4f4'; g.fillRect(0, 4, w, h - 4); g.fillStyle = '#dd3a30'; g.fillRect(0, 4, w / 2, h - 4); g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, h - 14, w, 14); g.fillRect(62, 4, 3, h); g.fillRect(0, 4, 3, h); });
  TEX.rail_wood = rail((g, w, h) => { g.fillStyle = '#7a5330'; g.fillRect(56, 0, 14, h); g.fillStyle = '#a87647'; g.fillRect(0, 8, w, 13); g.fillRect(0, 32, w, 13); g.fillStyle = '#c4915e'; g.fillRect(0, 8, w, 4); g.fillRect(0, 32, w, 4); });
  TEX.rail_wall = rail((g, w, h) => { g.fillStyle = '#c2beb4'; g.fillRect(0, 2, w, h); speckle(g, 0, 2, w, h, 400, 4, 60, 255, 0.12, 2); g.fillStyle = '#eae6da'; g.fillRect(0, 2, w, 9); g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(0, 2, 3, h); });

  // ---------- atlas for props ----------
  const S = 1024, atlas = paint(S, S, g => {
    const reg = (name, x, y, w, h, fn, pad = 2) => {
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); fn(w, h); g.restore();
      REG[name] = [(x + pad) / S, (y + pad) / S, (x + w - pad) / S, (y + h - pad) / S];
    };
    const leaves = (w, h, cx, cy, rx, ry, cols, n, seed) => {
      const R = rng(seed);
      for (let i = 0; i < n; i++) {
        const a = R() * 6.28, d = Math.sqrt(R()), x = cx + Math.cos(a) * rx * d, y = cy + Math.sin(a) * ry * d, up = 0.5 - (y - cy) / ry * 0.5 + (R() - 0.5) * 0.5;
        g.fillStyle = cols[clamp(Math.floor(up * cols.length), 0, cols.length - 1)];
        g.beginPath(); g.ellipse(x, y, 5 + R() * 9, 4 + R() * 6, R() * 3, 0, 7); g.fill();
      }
    };
    reg('tree', 0, 0, 256, 256, (w, h) => {
      g.fillStyle = '#6b4a2c'; g.beginPath(); g.moveTo(116, 256); g.lineTo(122, 130); g.lineTo(136, 130); g.lineTo(144, 256); g.fill();
      leaves(w, h, 128, 100, 100, 82, ['#28571f', '#377527', '#4a9132', '#69b244', '#8ccb58'], 620, 1);
    });
    const pine = snow => (w, h) => {
      g.fillStyle = '#5a3d25'; g.fillRect(118, 214, 20, 42);
      for (let k = 0; k < 6; k++) {
        const y = 14 + k * 34, r = 26 + k * 16;
        g.fillStyle = snow ? ['#3d6a5c', '#2f5a4c'][k % 2] : ['#2f6b3c', '#245a31'][k % 2];
        g.beginPath(); g.moveTo(128, y - 12); g.lineTo(128 + r, y + 52); for (let j = 0; j < 7; j++) g.lineTo(128 + r - (j + 0.5) * r * 2 / 7, y + (j % 2 ? 58 : 42)); g.lineTo(128 - r, y + 52); g.fill();
        g.fillStyle = snow ? '#f3f8ff' : 'rgba(150,210,110,.35)';
        g.beginPath(); g.moveTo(128, y - 12); g.lineTo(128 + r * 0.8, y + 40); g.lineTo(128 + r * 0.3, y + (snow ? 26 : 16)); g.lineTo(128, y + (snow ? 36 : 14)); g.lineTo(128 - r * 0.35, y + (snow ? 24 : 12)); g.lineTo(128 - r * 0.8, y + 40); g.fill();
      }
    };
    reg('pine', 256, 0, 256, 256, pine(false));
    reg('snowpine', 512, 0, 256, 256, pine(true));
    reg('palm', 768, 0, 256, 256, () => {
      g.strokeStyle = '#8a6a45'; g.lineWidth = 13; g.beginPath(); g.moveTo(118, 262); g.quadraticCurveTo(112, 160, 130, 84); g.stroke();
      g.strokeStyle = 'rgba(60,40,20,.35)'; g.lineWidth = 3; for (let y = 100; y < 256; y += 13) { g.beginPath(); g.moveTo(106, y); g.lineTo(134, y + 3); g.stroke(); }
      const fr = [[-118, 60], [-112, -4], [-74, -50], [-20, -66], [40, -64], [86, -40], [114, 8], [108, 66], [-70, 92], [66, 94]];
      fr.forEach(([dx, dy], i) => {
        for (let t = 0.08; t <= 1; t += 0.035) {
          const x = 130 + dx * t, y = 80 + dy * t - Math.sin(t * Math.PI) * 24, l = 24 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * 0.86) + 4;
          g.strokeStyle = i % 2 ? '#3e8a36' : '#5aa744'; g.lineWidth = 4;
          g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx * 0.05, y + l); g.stroke();
          g.strokeStyle = '#83c454'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx * 0.06, y - l * 0.3); g.stroke();
        }
      });
      g.fillStyle = '#6b4526'; for (const [x, y] of [[122, 90], [136, 92], [129, 98]]) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); }
    });
    // facades
    const facade = (wall, glass, cols, rows, extra) => (w, h) => {
      g.fillStyle = wall; g.fillRect(0, 0, w, h); speckle(g, 0, 0, w, h, 500, 6, 0, 255, 0.05, cols * 7 + rows);
      const cw = w / cols, ch = (h - 40) / rows, R = rng(cols + rows * 31);
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const x = i * cw + cw * 0.2, y = 10 + j * ch + ch * 0.15, ww = cw * 0.6, hh = ch * 0.62;
        g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x - 3, y - 3, ww + 6, hh + 6);
        g.fillStyle = R() < 0.16 ? '#ffe7a0' : glass; g.fillRect(x, y, ww, hh);
        g.fillStyle = 'rgba(255,255,255,.28)'; g.beginPath(); g.moveTo(x, y + hh * 0.7); g.lineTo(x + ww * 0.8, y); g.lineTo(x, y); g.fill();
      }
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, h - 34, w, 34);
      extra(w, h);
    };
    const shops = cols => (w, h) => cols.forEach((c, i) => { const x = i * w / cols.length + 6, ww = w / cols.length - 12; g.fillStyle = '#bfe3ee'; g.fillRect(x, h - 26, ww, 24); for (let k = 0; k < 6; k++) { g.fillStyle = k % 2 ? '#fff' : c; g.fillRect(x + k * ww / 6, h - 36, ww / 6, 12); } });
    reg('facade0', 0, 256, 256, 256, facade('#e9b872', '#3f6b8a', 5, 6, shops(['#d8413a', '#2f8f5b', '#d8413a'])));
    reg('facade1', 256, 256, 256, 256, facade('#d9775f', '#34566e', 4, 5, shops(['#2d6fb8', '#e0a020'])));
    reg('facade2', 512, 256, 256, 256, facade('#9fc3d6', '#2c5877', 8, 8, shops(['#444', '#444', '#444'])));
    reg('facade3', 768, 256, 256, 256, facade('#f2e6cf', '#4b7f92', 5, 5, shops(['#8c4fb0', '#d8413a', '#2f8f5b'])));
    // billboards
    const ad = (bg, fg, a, b2) => (w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, bg[0]); gr.addColorStop(1, bg[1]); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.moveTo(w * 0.55, 0); g.lineTo(w * 0.8, 0); g.lineTo(w * 0.5, h); g.lineTo(w * 0.25, h); g.fill();
      g.textAlign = 'center'; g.fillStyle = fg; g.font = 'italic 900 48px Arial, sans-serif'; g.fillText(a, w / 2, 66, w - 20); g.font = 'bold 21px Arial, sans-serif'; g.fillText(b2, w / 2, 100, w - 20);
      g.strokeStyle = '#fff'; g.lineWidth = 7; g.strokeRect(3, 3, w - 6, h - 6);
    };
    reg('ad0', 0, 512, 256, 128, ad(['#e0302a', '#8f1020'], '#fff', 'TURBO', 'ENERGY DRINK'));
    reg('ad1', 256, 512, 256, 128, ad(['#1f7fd6', '#123a80'], '#ffe14a', 'ISLAND', 'GRAND PRIX'));
    reg('ad2', 512, 512, 256, 128, ad(['#ffc42e', '#f0780c'], '#3b1a00', 'GRIPPO', 'TYRES THAT STICK'));
    reg('ad3', 768, 512, 256, 128, ad(['#18a06a', '#0b5548'], '#fff', 'LÁNGOS', 'NEXT EXIT'));
    reg('crowd', 0, 640, 256, 128, (w, h) => {
      g.fillStyle = '#4a5260'; g.fillRect(0, 0, w, h); const R = rng(77), cs = ['#e0302a', '#ffd23c', '#2f8fe0', '#fff', '#36b060', '#f07818', '#c050c0'];
      for (let r = 0; r < 6; r++) for (let i = 0; i < 20; i++) { const x = i * 13 + (r % 2) * 6, y = r * 21 + R() * 5; g.fillStyle = cs[R() * 7 | 0]; g.fillRect(x, y + 9, 11, 13); g.fillStyle = ['#f0c8a0', '#b97f55', '#7a4d30'][R() * 3 | 0]; g.beginPath(); g.arc(x + 5.5, y + 6, 4.5, 0, 7); g.fill(); }
    });
    reg('checker', 256, 640, 256, 64, (w, h) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(i * 16, j * 16, 16, 16); } });
    reg('finish', 256, 704, 256, 64, (w, h) => { g.fillStyle = '#15181f'; g.fillRect(0, 0, w, h); for (let i = 0; i < 32; i++) for (const y of [0, 56]) { g.fillStyle = (i + (y ? 1 : 0)) % 2 ? '#fff' : '#111'; g.fillRect(i * 8, y, 8, 8); } g.fillStyle = '#ffe14a'; g.textAlign = 'center'; g.font = 'italic 900 38px Arial, sans-serif'; g.fillText('ISLAND RUSH', w / 2, 45, 236); });
    reg('check', 512, 640, 256, 64, (w, h) => { g.fillStyle = '#1b74d0'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6); g.textAlign = 'center'; g.font = 'italic 900 34px Arial, sans-serif'; g.fillText('CHECKPOINT', w / 2, 44, 236); });
    const chev = dir => (w, h) => { g.fillStyle = '#d42a22'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; for (let i = 0; i < 4; i++) { const x = i * 64 + 14; g.beginPath(); const X = v => dir > 0 ? x + v : w - x - v; g.moveTo(X(0), 6); g.lineTo(X(18), 6); g.lineTo(X(40), h / 2); g.lineTo(X(18), h - 6); g.lineTo(X(0), h - 6); g.lineTo(X(22), h / 2); g.fill(); } };
    reg('chevR', 512, 704, 256, 64, chev(1)); reg('chevL', 768, 704, 256, 64, chev(-1));
    reg('tent', 768, 640, 128, 64, (w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#fff' : '#e0342b'; g.fillRect(i * 16, 0, 16, h); } });
    reg('white', 904, 648, 48, 48, (w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }, 14);
    reg('hazard', 960, 640, 64, 64, (w, h) => { g.fillStyle = '#ffce1f'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b1b1b'; for (let i = -2; i < 4; i++) { g.beginPath(); g.moveTo(i * 32, h); g.lineTo(i * 32 + 16, h); g.lineTo(i * 32 + 80, 0); g.lineTo(i * 32 + 64, 0); g.fill(); } });
    // row at 768: 128 px tiles
    reg('crate', 0, 768, 128, 128, (w, h) => { g.fillStyle = '#c08b4e'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(60,30,0,.35)'; for (let y = 0; y < h; y += 26) g.fillRect(0, y, w, 3); g.strokeStyle = '#8a5a28'; g.lineWidth = 16; g.strokeRect(8, 8, w - 16, h - 16); g.beginPath(); g.moveTo(10, 10); g.lineTo(w - 10, h - 10); g.stroke(); });
    reg('container', 128, 768, 128, 128, (w, h) => { for (let x = 0; x < w; x += 8) { g.fillStyle = x % 16 ? '#fff' : '#bdbdbd'; g.fillRect(x, 0, 8, h); } g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6); });
    reg('hay', 256, 768, 128, 128, (w, h) => { g.fillStyle = '#dcb350'; g.fillRect(0, 0, w, h); const R = rng(5); for (let i = 0; i < 600; i++) { g.strokeStyle = R() < 0.5 ? 'rgba(255,235,150,.7)' : 'rgba(140,95,20,.5)'; const x = R() * w, y = R() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + R() * 18 - 9, y + R() * 8 - 4); g.stroke(); } g.fillStyle = '#a33'; g.fillRect(0, 38, w, 4); g.fillRect(0, 86, w, 4); });
    reg('rock', 384, 768, 128, 128, (w, h) => { g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, w, h); speckle(g, 0, 0, w, h, 900, 9, 90, 255, 0.14, 6); g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 3; const R = rng(8); for (let i = 0; i < 9; i++) { let x = R() * w, y = R() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) g.lineTo(x += R() * 34 - 17, y += R() * 24); g.stroke(); } });
    reg('strata', 512, 768, 128, 128, (w, h) => { const cs = ['#d9824a', '#c26a38', '#e8a468', '#b55a30', '#dd8f56', '#f0b880']; const R = rng(3); for (let y = 0; y < h;) { const t = 5 + R() * 14; g.fillStyle = cs[R() * 6 | 0]; g.fillRect(0, y, w, t + 1); y += t; } speckle(g, 0, 0, w, h, 700, 6, 0, 255, 0.07, 9); });
    reg('cactus', 640, 768, 128, 128, (w, h) => { g.lineCap = 'round'; for (const [c, lw, o] of [['#2f6b34', 24, 0], ['#4c9a48', 13, -3]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(64 + o, 140); g.lineTo(64 + o, 18); g.moveTo(64 + o, 88); g.lineTo(28 + o, 82); g.lineTo(28 + o, 48); g.moveTo(64 + o, 72); g.lineTo(100 + o, 68); g.lineTo(100 + o, 34); g.stroke(); } });
    reg('bush', 768, 768, 128, 128, (w, h) => leaves(w, h, 64, 84, 50, 36, ['#28571f', '#377527', '#4a9132', '#69b244'], 200, 31));
    reg('puff', 896, 768, 128, 128, () => { const gr = g.createRadialGradient(64, 64, 4, 64, 64, 60); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.5, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
    // row at 896
    reg('boost', 0, 896, 128, 128, (w, h) => { g.fillStyle = 'rgba(10,40,90,.8)'; g.fillRect(0, 0, w, h); for (let k = 0; k < 3; k++) { g.fillStyle = ['#fff', '#7ff0ff', '#22b8ff'][k]; const y = 8 + k * 40; g.beginPath(); g.moveTo(64, y); g.lineTo(118, y + 34); g.lineTo(118, y + 52 - 14); g.lineTo(64, y + 20); g.lineTo(10, y + 38); g.lineTo(10, y + 34); g.fill(); } g.strokeStyle = '#7ff0ff'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6); });
    reg('oil', 128, 896, 128, 128, () => { const R = rng(4); for (const [c, s] of [['rgba(12,10,18,.9)', 1], ['rgba(90,50,140,.35)', 0.6], ['rgba(40,150,150,.3)', 0.35]]) { g.fillStyle = c; g.beginPath(); for (let a = 0; a < 6.28; a += 0.25) { const r = (44 + R() * 14) * s; g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } g.fill(); } });
    const patch = (c, c2, seed) => () => { const R = rng(seed); g.fillStyle = c; g.beginPath(); for (let a = 0; a < 6.28; a += 0.3) { const r = 48 + R() * 13; g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } g.fill(); g.fillStyle = c2; for (let i = 0; i < 16; i++) { g.beginPath(); g.ellipse(26 + R() * 76, 26 + R() * 76, 4 + R() * 12, 2 + R() * 5, R() * 3, 0, 7); g.fill(); } };
    reg('ice', 256, 896, 128, 128, patch('rgba(170,220,250,.85)', 'rgba(255,255,255,.7)', 14));
    reg('mud', 384, 896, 128, 128, patch('rgba(92,58,28,.95)', 'rgba(60,36,16,.8)', 15));
    reg('sand', 512, 896, 128, 128, patch('rgba(236,205,140,.95)', 'rgba(210,172,104,.8)', 16));
    reg('wheelRound', 640, 896, 128, 128, () => { g.fillStyle = '#17181b'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill(); g.fillStyle = '#c9ced6'; g.beginPath(); g.arc(64, 64, 42, 0, 7); g.fill(); g.fillStyle = '#26282d'; for (let i = 0; i < 5; i++) { const a = i * 1.2566; g.beginPath(); g.moveTo(64 + Math.cos(a - 0.4) * 37, 64 + Math.sin(a - 0.4) * 37); g.lineTo(64 + Math.cos(a + 0.4) * 37, 64 + Math.sin(a + 0.4) * 37); g.lineTo(64 + Math.cos(a) * 13, 64 + Math.sin(a) * 13); g.fill(); } });
    reg('blob', 768, 896, 128, 128, () => { const gr = g.createRadialGradient(64, 64, 18, 64, 64, 62); gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
    reg('cow', 896, 896, 64, 64, (w, h) => { g.fillStyle = '#f6f3ee'; g.fillRect(0, 0, w, h); g.fillStyle = '#2b2624'; for (const [x, y, a, c] of [[14, 14, 15, 11], [46, 26, 13, 15], [18, 50, 16, 9], [58, 58, 10, 10]]) { g.beginPath(); g.ellipse(x, y, a, c, 0.4, 0, 7); g.fill(); } });
    reg('plate', 960, 896, 64, 32, (w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b3fa0'; g.fillRect(0, 0, 9, h); g.fillStyle = '#111'; g.textAlign = 'center'; g.font = 'bold 22px Arial, sans-serif'; g.fillText('RUSH', 37, 24, 48); });
    reg('glow', 960, 960, 64, 64, () => { const gr = g.createRadialGradient(32, 32, 1, 32, 32, 31); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
  });
  TEX.atlas = makeTexture(atlas, false);
}
