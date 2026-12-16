'use strict';
// ============================================================================
// THE ESCAPE - side-view levels (a cutaway of the prison, floor by floor).
// A level has floors (walkable lines), stairs/ladders between them, doors to
// other levels, hiding spots, cameras, lights, static art and live props.
// The story still talks about four areas: cell, corridor, laundry, yard.
// ============================================================================

// Display names for the story areas (used by the HUD and the AI prompts).
const ROOMS = {
  cell: { name: 'Cell 14' },
  corridor: { name: 'Cell Block C' },
  laundry: { name: 'Laundry Room' },
  yard: { name: 'The Yard' },
};

const LEVELS = {
  // -------------------------------------------------------------- CELL BLOCK
  block: {
    w: 1800, h: 600,
    floors: [{ y: 520, x1: 75, x2: 1745 }, { y: 260, x1: 75, x2: 1395 }],
    stairs: [{ bottom: 1640, top: 1380, kind: 'stairs' }],
    hides: [
      { x: 212, floor: 0, w: 56, label: 'Hide in the storage alcove' },
      { x: 1188, floor: 0, w: 60, label: 'Hide behind the vending machine' },
      { x: 1290, floor: 1, w: 80, label: 'Hide in the dark corner' },
    ],
    cameras: [{ x: 830, mountY: 296, floor: 0, from: 560, to: 1120, speed: 0.55 }],
    area(x, f) { return f === 1 && x > 622 && x < 918 ? 'cell' : 'corridor'; },
    darkness: 0.25, nightDark: 0.9,
    lights: [
      ...[180, 470, 770, 1060].map((x) => ({ x, y: 80, r: 230, a: 0.9, flicker: x === 470 ? 0.05 : 0.01 })),
      ...[200, 520, 840, 1160, 1500].map((x) => ({ x, y: 310, r: 250, a: 0.9, flicker: x === 1160 ? 0.04 : 0.01 })),
      { x: 1727, y: 400, r: 120, a: 0.6, color: '90,200,120' },
    ],
    nightLights: [
      { x: 770, y: 140, r: 110, a: 0.45, color: '150,25,15' },
      { x: 330, y: 380, r: 130, a: 0.45, color: '150,25,15' },
      { x: 1500, y: 380, r: 140, a: 0.5, color: '150,25,15' },
      { x: 1727, y: 400, r: 110, a: 0.55, color: '90,200,120' },
    ],
    bg(c, rng) {
      masonry(c, 0, 0, this.w, this.h, rng);
      // ---- upper tier: four cells and a landing ----
      const cells = [[60, 330, '12'], [340, 610, '13'], [620, 920, '14'], [930, 1200, '15']];
      for (const [a, b, n] of cells) {
        room(c, a, 40, b - a, 220, rng, n === '14' ? 'cell14' : 'cell');
        c.fillStyle = n === '14' ? 'rgba(217,164,65,.55)' : 'rgba(220,215,190,.22)'; c.font = '700 14px Oswald, Impact, sans-serif'; c.fillText(`C-${n}`, a + 14, 66);
        if (n !== '14') bunk(c, a + 140, 260);
      }
      room(c, 1210, 40, 190, 220, rng, 'landing');
      for (const x of [330, 610, 920, 1200]) divider(c, x, 40, 260, true);
      // cell 14 details
      bunk(c, 640, 260); tally(c, 636, 120); vent(c, 722, 96); window_(c, 828, 84);
      desk(c, 800, 260); sink(c, 872, 260);
      c.fillStyle = 'rgba(0,0,0,.32)'; c.fillRect(1212, 40, 140, 220); // dark corner
      // ---- stairwell (double height) ----
      room(c, 1400, 40, 345, 480, rng, 'stair');
      // ---- lower corridor ----
      room(c, 60, 285, 1340, 235, rng, 'corridor');
      // alcove
      c.fillStyle = '#121513'; c.fillRect(180, 330, 64, 190); c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(184, 334, 56, 186);
      // notice board
      c.fillStyle = '#5a4630'; c.fillRect(570, 345, 70, 50); c.fillStyle = '#8a7350'; c.fillRect(574, 349, 62, 42);
      for (let i = 0; i < 5; i++) { c.fillStyle = ['#d8d2bc', '#c9b98a', '#e2dccb'][i % 3]; c.fillRect(578 + (i % 3) * 19, 352 + Math.floor(i / 3) * 19, 15, 16); }
      // guard desk
      c.fillStyle = '#2c3138'; c.fillRect(720, 470, 110, 50); c.fillStyle = '#3c434c'; c.fillRect(716, 464, 118, 8);
      c.fillStyle = '#1a1f24'; c.fillRect(740, 440, 30, 24); c.fillStyle = '#5fa0c8'; c.fillRect(743, 443, 24, 16);
      // laundry door
      door(c, 985, 520, 52, 110, '#3d4652', 'LAUNDRY · STAFF');
      c.fillStyle = '#111'; c.fillRect(1044, 448, 10, 16); c.fillStyle = '#c33'; c.fillRect(1047, 452, 4, 3);
      // yard exit
      door(c, 1702, 520, 50, 110, '#4a4f45', '');
      c.fillStyle = '#123'; c.fillRect(1708, 392, 38, 14); c.fillStyle = '#4fc87a'; c.font = 'bold 10px monospace'; c.fillText('YARD', 1714, 403);
      // stairs and slabs
      slab(c, 40, 260, 1360, 26); slab(c, 40, 520, 1720, 40); slab(c, 40, 20, 1720, 22);
      stairs(c, 1380, 260, 1640, 520);
      railing(c, 1395, 260, 50);
      outerWalls(c, this.w, this.h);
    },
    props(t) {
      return [
        { draw(c) { cart(c, 470, 520, !S.flags.wrench_taken); } },
        { fg: true, draw(c) { vending(c, 1160, 520, t); } },
        { fg: true, draw(c) { c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(184, 420, 56, 100); } },
      ];
    },
  },

  // -------------------------------------------------------------- LAUNDRY
  laundry: {
    w: 1100, h: 600,
    floors: [{ y: 520, x1: 75, x2: 1045 }, { y: 300, x1: 575, x2: 865 }],
    stairs: [{ bottom: 600, top: 600, kind: 'ladder' }],
    hides: [
      { x: 420, floor: 0, w: 60, label: 'Hide in the laundry cart' },
      { x: 880, floor: 0, w: 60, label: 'Hide in the laundry cart' },
    ],
    cameras: [],
    area() { return 'laundry'; },
    darkness: 0.32, nightDark: 0.9,
    lights: [180, 460, 740, 980].map((x) => ({ x, y: 120, r: 280, a: 0.85, flicker: x === 740 ? 0.06 : 0.01 })),
    nightLights: [{ x: 1020, y: 420, r: 140, a: 0.5, color: '150,25,15' }, { x: 300, y: 300, r: 120, a: 0.3, color: '60,90,140' }],
    bg(c, rng) {
      masonry(c, 0, 0, this.w, this.h, rng);
      room(c, 60, 40, 990, 480, rng, 'laundry');
      for (let i = 0; i < 5; i++) washer(c, 120 + i * 70, 520);
      c.fillStyle = '#4b524c'; c.fillRect(60, 90, 990, 8); c.fillRect(60, 110, 990, 5);
      for (let x = 130; x < 1000; x += 160) { c.fillStyle = '#3b413c'; c.fillRect(x, 90, 6, 60); }
      // mezzanine shelf
      c.fillStyle = '#2c302d'; c.fillRect(560, 300, 320, 14); c.fillStyle = '#4a504b'; c.fillRect(560, 298, 320, 4);
      for (const x of [566, 868]) { c.fillStyle = '#262a27'; c.fillRect(x, 314, 8, 206); }
      for (let i = 0; i < 4; i++) { c.fillStyle = ['#c9c4b0', '#8f9c8a', '#a8b2a0'][i % 3]; c.fillRect(640 + i * 26, 270, 22, 28); }
      ladder(c, 600, 300, 520);
      railing(c, 640, 300, 225, true);
      door(c, 66, 520, 50, 110, '#3d4652', '');
      door(c, 990, 520, 54, 120, '#555b51', 'SERVICE EXIT');
      c.fillStyle = '#111'; c.fillRect(972, 440, 14, 22);
      slab(c, 40, 520, 1030, 40); slab(c, 40, 20, 1030, 22);
      outerWalls(c, this.w, this.h);
    },
    props(t) {
      const out = [];
      for (let i = 0; i < 5; i++) out.push({ draw(c) { drum(c, 120 + i * 70 + 31, 470, t * (i % 2 ? 6 : -4) + i, S.night); } });
      out.push({ draw(c) { sheets(c, 240, 170, t); } });
      out.push({ draw(c) { rack(c, 800, 300, !S.flags.jacket_taken); } });
      out.push({ fg: true, draw(c) { laundryCart(c, 420, 520); laundryCart(c, 880, 520); } });
      out.push({ draw(c) { c.fillStyle = S.night ? '#222' : '#c33'; c.fillRect(975, 444, 8, 6); } });
      return out;
    },
  },

  // -------------------------------------------------------------- YARD
  yard: {
    w: 2100, h: 600,
    floors: [{ y: 520, x1: 75, x2: 2040 }],
    stairs: [],
    hides: [
      { x: 1625, floor: 0, w: 80, label: 'Hide behind the dumpster' },
      { x: 250, floor: 0, w: 70, label: 'Hide in the shadow of the wall' },
    ],
    cameras: [{ x: 1450, mountY: 196, floor: 0, from: 1150, to: 2030, speed: 0.38, searchlight: true }],
    area() { return 'yard'; },
    darkness: 0.06, nightDark: 0.9,
    lights: [],
    nightLights: [{ x: 1450, y: 200, r: 90, a: 0.6, color: '240,230,180' }, { x: 90, y: 400, r: 120, a: 0.4, color: '150,25,15' }],
    bg(c, rng) {
      const g = c.createLinearGradient(0, 0, 0, 520); g.addColorStop(0, '#59645f'); g.addColorStop(1, '#8c948a');
      c.fillStyle = g; c.fillRect(0, 0, this.w, 520);
      for (let i = 0; i < 14; i++) { c.fillStyle = 'rgba(255,255,255,.05)'; c.beginPath(); c.ellipse(rng() * this.w, 40 + rng() * 160, 120 + rng() * 160, 18 + rng() * 20, 0, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = '#4c534d'; c.fillRect(0, 330, this.w, 190);
      for (let x = 0; x < this.w; x += 80) { c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(x, 330, 2, 190); }
      c.strokeStyle = 'rgba(40,45,40,.6)'; c.lineWidth = 1.2;
      for (let x = 0; x < this.w; x += 14) { c.beginPath(); c.arc(x, 324, 6, 0, Math.PI * 2); c.stroke(); }
      // building on the left
      c.fillStyle = '#2b302c'; c.fillRect(0, 120, 130, 400);
      for (let y = 140; y < 500; y += 24) for (let x = (y / 24) % 2 ? 0 : 20; x < 130; x += 40) { c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(x, y, 38, 2); }
      door(c, 62, 520, 50, 110, '#4a4f45', '');
      c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(130, 330, 200, 190);
      // basketball hoop
      c.fillStyle = '#3a3e3a'; c.fillRect(1146, 300, 8, 220); c.fillStyle = '#d8d6cc'; c.fillRect(1120, 290, 60, 40);
      c.strokeStyle = '#a84a2e'; c.lineWidth = 2; c.strokeRect(1140, 308, 20, 14); c.beginPath(); c.ellipse(1150, 332, 12, 3, 0, 0, Math.PI * 2); c.stroke();
      // weights bench
      c.fillStyle = '#2a2d2a'; c.fillRect(790, 494, 70, 8); c.fillRect(796, 502, 6, 18); c.fillRect(848, 502, 6, 18);
      c.fillStyle = '#1c1e1c'; c.fillRect(770, 470, 110, 5); circle(c, 772, 472, 12); circle(c, 878, 472, 12);
      // Rick's bench
      c.fillStyle = '#5a4a36'; c.fillRect(380, 488, 130, 9); c.fillRect(380, 470, 130, 6); c.fillStyle = '#3a3026'; c.fillRect(388, 497, 6, 23); c.fillRect(496, 497, 6, 23);
      // guard tower
      c.fillStyle = '#353a36'; c.fillRect(1430, 230, 40, 290); c.fillStyle = '#2a2e2b'; c.fillRect(1400, 180, 100, 54);
      c.fillStyle = '#1e2220'; c.fillRect(1394, 172, 112, 10); c.fillStyle = '#9fb3b8'; c.fillRect(1410, 192, 80, 20);
      for (let y = 250; y < 520; y += 30) { c.strokeStyle = '#272b28'; c.lineWidth = 2; c.beginPath(); c.moveTo(1430, y); c.lineTo(1470, y + 30); c.stroke(); }
      // fence
      c.fillStyle = '#2f3430'; for (const x of [1760, 1860, 1960, 2060]) c.fillRect(x, 300, 6, 220);
      c.strokeStyle = 'rgba(60,66,60,.55)'; c.lineWidth = 1;
      for (let x = 1760; x < 2080; x += 12) { c.beginPath(); c.moveTo(x, 310); c.lineTo(x + 40, 520); c.moveTo(x + 40, 310); c.lineTo(x, 520); c.stroke(); }
      for (let x = 1760; x < 2080; x += 14) { c.beginPath(); c.arc(x, 296, 7, 0, Math.PI * 2); c.stroke(); }
      // ground
      c.fillStyle = '#3a3f3a'; c.fillRect(0, 520, this.w, 80);
      speckle(c, 0, 520, this.w, 80, 2400, ['rgba(0,0,0,.25)', 'rgba(255,255,255,.05)'], rng, 2);
      c.fillStyle = '#4d534d'; c.fillRect(0, 518, this.w, 4);
      // drain grate
      c.fillStyle = '#1a1c1a'; c.fillRect(1930, 516, 70, 10); c.fillStyle = '#7a4a2e';
      for (let x = 1934; x < 1996; x += 8) c.fillRect(x, 517, 4, 8);
    },
    props() { return [{ fg: true, draw(c) { dumpster(c, 1580, 520); } }]; },
  },
};

// ---------------------------------------------------------------- painters
function masonry(c, x, y, w, h, rng) {
  c.fillStyle = '#1a1d1b'; c.fillRect(x, y, w, h);
  for (let yy = y; yy < y + h; yy += 18) for (let xx = x + ((yy / 18) % 2 ? 0 : 22); xx < x + w; xx += 44) {
    c.fillStyle = `rgba(255,255,255,${0.015 + rng() * 0.02})`; c.fillRect(xx, yy, 42, 16);
  }
}
function room(c, x, y, w, h, rng, kind) {
  const top = kind === 'laundry' ? ['#56605a', '#47504a'] : kind === 'corridor' || kind === 'stair' ? ['#4c524b', '#414740'] : ['#4a4f48', '#3e433d'];
  let g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, top[0]); g.addColorStop(1, top[1]);
  c.fillStyle = g; c.fillRect(x, y, w, h);
  const wain = y + h * 0.55;
  g = c.createLinearGradient(0, wain, 0, y + h); g.addColorStop(0, '#3a4a3d'); g.addColorStop(1, '#2c3a2f');
  c.fillStyle = g; c.fillRect(x, wain, w, y + h - wain);
  c.fillStyle = '#26302a'; c.fillRect(x, wain - 2, w, 4);
  c.fillStyle = '#1b201c'; c.fillRect(x, y + h - 8, w, 8);
  for (let i = 0; i < w / 30; i++) {
    const dx = x + rng() * w, dl = 10 + rng() * h * 0.5;
    const dg = c.createLinearGradient(0, y, 0, y + dl); dg.addColorStop(0, 'rgba(20,18,10,.25)'); dg.addColorStop(1, 'rgba(20,18,10,0)');
    c.fillStyle = dg; c.fillRect(dx, y, 1.5 + rng() * 3, dl);
  }
  speckle(c, x, y, w, h, w * h / 80, ['rgba(0,0,0,.18)', 'rgba(255,255,255,.035)'], rng);
  if (kind === 'cell14') { c.fillStyle = 'rgba(217,164,65,.05)'; c.fillRect(x, y, w, h); }
}
function slab(c, x, y, w, th) {
  const g = c.createLinearGradient(0, y, 0, y + th); g.addColorStop(0, '#5e655e'); g.addColorStop(0.2, '#3d433d'); g.addColorStop(1, '#262a27');
  c.fillStyle = g; c.fillRect(x, y, w, th);
  c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(x, y, w, 2);
  for (let xx = x + 40; xx < x + w; xx += 120) { c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(xx, y + 2, 2, th - 2); }
}
function divider(c, x, y1, y2, gate) {
  c.fillStyle = '#2a2e2b'; c.fillRect(x - 5, y1, 10, y2 - y1 - 130);
  c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(x - 5, y1, 2, y2 - y1 - 130);
  if (gate) { // barred gate standing open
    c.fillStyle = '#3a403b'; c.fillRect(x - 5, y2 - 132, 10, 4);
    for (let i = 0; i < 3; i++) { c.fillStyle = '#6c736c'; c.fillRect(x - 4 + i * 3.4, y2 - 128, 1.8, 128); }
  }
}
function outerWalls(c, w, h) {
  c.fillStyle = '#121413'; c.fillRect(0, 0, 60, h); c.fillRect(w - 40, 0, 40, h); c.fillRect(0, 0, w, 22); c.fillRect(0, 560, w, h - 560);
  c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(58, 22, 2, 538); c.fillRect(w - 40, 22, 2, 538);
}
function bunk(c, x, fy) {
  c.fillStyle = '#2d312d'; c.fillRect(x, fy - 40, 6, 40); c.fillRect(x + 96, fy - 40, 6, 40);
  c.fillStyle = '#6f7564'; c.fillRect(x, fy - 46, 102, 10); c.fillStyle = '#c4c1b0'; c.fillRect(x + 4, fy - 54, 26, 9);
  c.fillStyle = '#5f6556'; c.fillRect(x + 32, fy - 50, 66, 6);
}
function desk(c, x, fy) {
  c.fillStyle = '#3e3a30'; c.fillRect(x - 30, fy - 46, 60, 6); c.fillRect(x - 26, fy - 40, 5, 40); c.fillRect(x + 21, fy - 40, 5, 40);
  c.fillStyle = '#d8d2bc'; c.fillRect(x - 18, fy - 50, 18, 4);
}
function sink(c, x, fy) {
  c.fillStyle = '#9aa29c'; c.fillRect(x - 14, fy - 62, 28, 10); c.fillStyle = '#6b726c'; c.fillRect(x - 4, fy - 52, 8, 52);
  c.fillStyle = '#7d847e'; c.fillRect(x - 2, fy - 72, 3, 10);
}
function tally(c, x, y) {
  c.strokeStyle = 'rgba(220,220,200,.4)'; c.lineWidth = 1;
  for (let g = 0; g < 4; g++) for (let i = 0; i < 5; i++) {
    const bx = x + g * 9 + i * 1.6, by = y + (g % 2) * 12;
    c.beginPath(); if (i === 4) { c.moveTo(bx - 7, by + 1); c.lineTo(bx + 1, by + 8); } else { c.moveTo(bx, by); c.lineTo(bx, by + 9); } c.stroke();
  }
}
function vent(c, x, y) {
  c.fillStyle = '#1c201d'; c.fillRect(x, y, 46, 26); c.fillStyle = '#3c423d'; c.fillRect(x + 2, y + 2, 42, 22);
  c.fillStyle = '#151816'; for (let i = 0; i < 4; i++) c.fillRect(x + 5, y + 5 + i * 5, 36, 2.5);
}
function window_(c, x, y) {
  c.fillStyle = '#0d1418'; c.fillRect(x, y, 50, 30);
  const wg = c.createLinearGradient(x, y, x + 50, y + 30); wg.addColorStop(0, '#3a4a54'); wg.addColorStop(1, '#141c22');
  c.fillStyle = wg; c.fillRect(x + 2, y + 2, 46, 26); c.fillStyle = '#222'; for (let i = 0; i < 4; i++) c.fillRect(x + 8 + i * 11, y, 2.5, 30);
}
function door(c, x, fy, w, h, col, label) {
  c.fillStyle = '#151816'; c.fillRect(x - 4, fy - h - 4, w + 8, h + 4);
  c.fillStyle = col; c.fillRect(x, fy - h, w, h);
  c.fillStyle = 'rgba(255,255,255,.07)'; c.fillRect(x + 4, fy - h + 4, w - 8, 2);
  c.fillStyle = '#20252a'; c.fillRect(x + 8, fy - h + 16, w - 16, 26);
  c.fillStyle = '#9a9a8a'; c.fillRect(x + w - 10, fy - h / 2, 5, 10);
  if (label) { c.fillStyle = '#d6d0b8'; c.font = 'bold 7px monospace'; c.fillText(label, x + 2, fy - h - 8); }
}
function stairs(c, x1, y1, x2, y2) {
  const n = 13, dx = (x2 - x1) / n, dy = (y2 - y1) / n;
  c.fillStyle = '#2a2e2b';
  c.beginPath(); c.moveTo(x1, y1); for (let i = 0; i < n; i++) { c.lineTo(x1 + dx * i, y1 + dy * (i + 1)); c.lineTo(x1 + dx * (i + 1), y1 + dy * (i + 1)); }
  c.lineTo(x2, y2 + 6); c.lineTo(x1, y1 + 26); c.closePath(); c.fill();
  c.fillStyle = '#5a615a'; for (let i = 0; i < n; i++) c.fillRect(x1 + dx * i, y1 + dy * (i + 1) - 2, dx, 3);
  c.strokeStyle = '#6c736c'; c.lineWidth = 3; c.beginPath(); c.moveTo(x1, y1 - 46); c.lineTo(x2, y2 - 46); c.stroke();
  c.lineWidth = 1.5; for (let i = 0; i <= n; i += 2) { c.beginPath(); c.moveTo(x1 + dx * i, y1 + dy * i - 46); c.lineTo(x1 + dx * i, y1 + dy * i); c.stroke(); }
}
function railing(c, x, y, w, back) {
  c.strokeStyle = back ? '#555c55' : '#6c736c'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(x, y - 44); c.lineTo(x + w, y - 44); c.stroke();
  c.lineWidth = 1.5; for (let xx = x; xx <= x + w; xx += 14) { c.beginPath(); c.moveTo(xx, y - 44); c.lineTo(xx, y); c.stroke(); }
}
function ladder(c, x, y1, y2) {
  c.fillStyle = '#5a615a'; c.fillRect(x - 16, y1 - 40, 4, y2 - y1 + 40); c.fillRect(x + 12, y1 - 40, 4, y2 - y1 + 40);
  for (let y = y1 - 30; y < y2; y += 22) c.fillRect(x - 14, y, 28, 3);
}
function washer(c, x, fy) {
  c.fillStyle = '#b8bcb2'; c.fillRect(x, fy - 100, 62, 100); c.fillStyle = '#8f948a'; c.fillRect(x, fy - 100, 62, 16);
  c.fillStyle = '#2a2e2b'; circle(c, x + 31, fy - 50, 22); c.fillStyle = '#e04a3a'; c.fillRect(x + 48, fy - 94, 5, 4);
}
function drum(c, x, y, a, off) {
  c.save(); c.translate(x, y); c.rotate(off ? 0 : a);
  c.fillStyle = '#41606c'; circle(c, 0, 0, 18); c.fillStyle = '#c9c4b0'; c.fillRect(-12, -4, 14, 9); c.fillStyle = '#8f9c8a'; c.fillRect(2, 2, 10, 8);
  c.restore(); c.fillStyle = 'rgba(200,230,240,.12)'; circle(c, x - 5, y - 6, 7);
}
function sheets(c, x, y, t) {
  c.strokeStyle = '#2a2e2b'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x - 60, y); c.lineTo(x + 280, y); c.stroke();
  for (let i = 0; i < 5; i++) {
    const sx = x - 40 + i * 64, sw = Math.sin(t * 1.3 + i) * 4;
    c.fillStyle = ['#d8d4c4', '#c4cbbc', '#d0cfc6'][i % 3];
    c.beginPath(); c.moveTo(sx, y); c.lineTo(sx + 50, y); c.lineTo(sx + 50 + sw, y + 70); c.lineTo(sx + sw, y + 74); c.closePath(); c.fill();
  }
}
function rack(c, x, fy, jacket) {
  c.fillStyle = '#3a403b'; c.fillRect(x - 30, fy - 90, 4, 90); c.fillRect(x + 26, fy - 90, 4, 90); c.fillRect(x - 30, fy - 92, 60, 4);
  if (jacket) {
    c.fillStyle = '#2b3a50'; c.beginPath(); c.moveTo(x - 14, fy - 86); c.lineTo(x + 14, fy - 86); c.lineTo(x + 20, fy - 70); c.lineTo(x + 16, fy - 40); c.lineTo(x - 16, fy - 40); c.lineTo(x - 20, fy - 70); c.closePath(); c.fill();
    c.fillStyle = '#c9a44a'; circle(c, x - 6, fy - 74, 2);
  }
}
function cart(c, x, fy, wrench) {
  c.fillStyle = '#3a5a7a'; c.fillRect(x - 40, fy - 50, 80, 36); c.fillStyle = '#2a4058'; c.fillRect(x - 40, fy - 22, 80, 8);
  c.fillStyle = '#7b6a3a'; c.fillRect(x - 30, fy - 64, 18, 14); c.fillStyle = '#9aa29c'; c.fillRect(x + 22, fy - 100, 3, 50);
  c.fillStyle = '#c9c4b0'; c.fillRect(x + 16, fy - 104, 15, 8);
  if (wrench) { c.fillStyle = '#8f9893'; c.fillRect(x - 6, fy - 56, 22, 4); circle(c, x - 8, fy - 54, 4); }
  c.fillStyle = '#111'; circle(c, x - 30, fy - 6, 6); circle(c, x + 30, fy - 6, 6);
}
function vending(c, x, fy, t) {
  c.fillStyle = '#5a2626'; c.fillRect(x, fy - 120, 56, 120); c.fillStyle = '#3a1818'; c.fillRect(x, fy - 120, 56, 10);
  c.fillStyle = Math.sin(t * 2) > -0.9 ? '#8fc8d8' : '#3a5a62'; c.fillRect(x + 6, fy - 104, 32, 70);
  for (let i = 0; i < 4; i++) { c.fillStyle = ['#c84a3a', '#d8b84a', '#4a8ac8'][i % 3]; c.fillRect(x + 9, fy - 98 + i * 17, 26, 8); }
  c.fillStyle = '#1a0c0c'; c.fillRect(x + 6, fy - 26, 32, 12); c.fillStyle = '#ccc'; c.fillRect(x + 44, fy - 90, 6, 14);
}
function laundryCart(c, x, fy) {
  c.fillStyle = '#5a5f66'; c.fillRect(x - 34, fy - 52, 68, 44);
  c.fillStyle = '#d8d4c4'; c.beginPath(); c.ellipse(x, fy - 54, 32, 10, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#c4cbbc'; c.beginPath(); c.ellipse(x - 10, fy - 58, 14, 6, 0.3, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#111'; circle(c, x - 26, fy - 5, 5); circle(c, x + 26, fy - 5, 5);
}
function dumpster(c, x, fy) {
  c.fillStyle = '#2e4a36'; c.fillRect(x, fy - 64, 90, 58); c.fillStyle = '#243a2b'; c.fillRect(x - 3, fy - 70, 96, 9);
  c.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 1; i < 4; i++) c.fillRect(x + i * 22, fy - 60, 2, 50);
  c.fillStyle = '#111'; circle(c, x + 12, fy - 4, 5); circle(c, x + 78, fy - 4, 5);
}

// Pre-render each level's static art once.
const STATIC_SCALE = Math.min(2, Math.max(1.5, (window.devicePixelRatio || 1) * 1.4));
const STATIC = {};
function buildStatics() {
  let seed = 7;
  for (const id in LEVELS) {
    const L = LEVELS[id];
    const cv = document.createElement('canvas'); cv.width = Math.round(L.w * STATIC_SCALE); cv.height = Math.round(L.h * STATIC_SCALE);
    const c = cv.getContext('2d'); c.scale(STATIC_SCALE, STATIC_SCALE);
    L.bg(c, mulberry(seed += 13));
    STATIC[id] = cv;
  }
}
buildStatics();
