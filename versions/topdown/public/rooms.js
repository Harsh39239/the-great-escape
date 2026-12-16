'use strict';
// ============================================================================
// THE ESCAPE - rooms: geometry, colliders, exits, static art, props, lights
// Interactions are wired up in game.js (ROOM_INTERACTIONS).
// ============================================================================

const ROOMS = {
  cell: {
    name: 'Cell 14',
    view: { x: 270, y: 96, w: 420, h: 400 }, zoom: 1.1, fitHeight: true,
    colliders: [
      { x: 0, y: 0, w: 960, h: 205 }, { x: 0, y: 0, w: 300, h: 600 }, { x: 660, y: 0, w: 300, h: 600 },
      { x: 300, y: 466, w: 150, h: 140 }, { x: 510, y: 466, w: 150, h: 140 }, { x: 0, y: 520, w: 960, h: 80 },
      { x: 305, y: 210, w: 72, h: 145 }, // bunk
      { x: 560, y: 205, w: 95, h: 42 },  // desk
      { x: 616, y: 296, w: 40, h: 38 },  // sink
      { x: 614, y: 372, w: 44, h: 44 },  // toilet
    ],
    exits: [{ x: 450, y: 488, w: 60, h: 40, to: 'corridor', spawn: { x: 220, y: 262, dir: 'down' } }],
    start: { x: 480, y: 400 },
    darkness: 0.5, nightDark: 0.9,
    lights: [{ x: 480, y: 230, r: 300, a: 0.95, flicker: 0.02 }],
    nightLights: [{ x: 480, y: 500, r: 150, a: 0.5, color: '120,20,10' }],
    bg(c, rng) {
      c.fillStyle = '#0a0c0b'; c.fillRect(0, 0, W, H);
      speckle(c, 0, 0, W, H, 3000, ['rgba(255,255,255,.015)', 'rgba(0,0,0,.4)'], rng, 2);
      // corridor glimpse below bars
      tiles(c, 300, 470, 360, 60, 30, '#242826', 'rgba(0,0,0,.4)', rng);
      tiles(c, 300, 200, 360, 270, 30, '#2c302c', 'rgba(10,12,10,.55)', rng);
      backWall(c, 280, 112, 400, 92, rng);
      sideWall(c, 280, 112, 22, 360); sideWall(c, 658, 112, 22, 360);
      // tally scratches
      c.strokeStyle = 'rgba(220,220,200,.25)'; c.lineWidth = 1;
      for (let g = 0; g < 7; g++) for (let i = 0; i < 5; i++) {
        const bx = 392 + g * 9 + i * 1.6, by = 128 + (g % 2) * 12;
        c.beginPath(); if (i === 4) { c.moveTo(bx - 7, by + 1); c.lineTo(bx + 1, by + 8); } else { c.moveTo(bx, by); c.lineTo(bx, by + 9); } c.stroke();
      }
      // vent
      c.fillStyle = '#1c201d'; c.fillRect(486, 124, 54, 30);
      c.fillStyle = '#3c423d'; c.fillRect(488, 126, 50, 26);
      c.fillStyle = '#151816'; for (let i = 0; i < 5; i++) c.fillRect(491, 129 + i * 5, 44, 2.5);
      [[490, 128], [534, 128], [490, 148], [534, 148]].forEach(([x, y]) => { c.fillStyle = '#7d847e'; circle(c, x, y, 1.4); });
      // small barred window
      c.fillStyle = '#0d1418'; c.fillRect(580, 126, 50, 26);
      const wg = c.createLinearGradient(580, 126, 630, 152); wg.addColorStop(0, '#2a3a44'); wg.addColorStop(1, '#141c22');
      c.fillStyle = wg; c.fillRect(582, 128, 46, 22);
      c.fillStyle = '#222'; for (let i = 0; i < 4; i++) c.fillRect(588 + i * 11, 126, 2.5, 26);
      // poster
      c.save(); c.translate(330, 140); c.rotate(-0.04);
      c.fillStyle = '#8c8366'; c.fillRect(0, 0, 34, 44); c.fillStyle = '#5a6e64'; c.fillRect(3, 3, 28, 26);
      c.fillStyle = '#c9b98a'; ellipse(c, 17, 16, 9, 6); c.fillStyle = '#3a3a30'; c.fillRect(5, 33, 24, 2); c.fillRect(5, 37, 18, 2); c.restore();
    },
    props(t) {
      return [
        { y: 356, draw(c) { // bunk
          c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(308, 222, 74, 140);
          c.fillStyle = '#3b3f3a'; c.fillRect(304, 208, 74, 148);
          c.fillStyle = '#7d8270'; rr(c, 308, 214, 66, 136, 4); c.fill();
          c.fillStyle = '#6b705f'; for (let i = 0; i < 6; i++) c.fillRect(308, 226 + i * 22, 66, 1.5);
          c.fillStyle = '#c4c1b0'; rr(c, 314, 218, 54, 22, 5); c.fill();
          c.fillStyle = '#4c5a48'; c.fillRect(308, 290, 66, 58);
          c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(308, 290, 66, 3);
          c.fillStyle = '#262a27'; c.fillRect(304, 208, 4, 150); c.fillRect(374, 208, 4, 150);
        } },
        { y: 250, draw(c) { // desk + stool
          c.fillStyle = '#4a4436'; c.fillRect(560, 205, 95, 30); c.fillStyle = '#5d5543'; c.fillRect(560, 203, 95, 6);
          c.fillStyle = '#2f2b22'; c.fillRect(564, 235, 5, 14); c.fillRect(646, 235, 5, 14);
          if (!S.searched.desk) { c.fillStyle = '#d9cfae'; c.save(); c.translate(590, 214); c.rotate(0.2); c.fillRect(0, 0, 14, 10); c.restore(); }
          c.fillStyle = '#c9c4b0'; c.fillRect(625, 211, 9, 11); // cup
          c.fillStyle = '#3a352a'; ellipse(c, 600, 262, 11, 5);
        } },
        { y: 335, draw(c) { // sink
          c.fillStyle = '#8f9690'; rr(c, 614, 294, 44, 40, 5); c.fill();
          c.fillStyle = '#5c635d'; rr(c, 620, 300, 32, 26, 8); c.fill();
          c.fillStyle = '#a9b0aa'; c.fillRect(633, 294, 6, 8);
        } },
        { y: 418, draw(c) { // toilet
          c.fillStyle = '#8b928c'; rr(c, 616, 372, 40, 44, 12); c.fill();
          c.fillStyle = '#4b524c'; ellipse(c, 636, 396, 13, 14);
          c.fillStyle = '#7b827c'; c.fillRect(646, 372, 12, 44);
        } },
        { y: 476, draw(c) { // front bars + sliding door
          bars(c, 300, 660, 476, 96, [446, 514]);
          const open = !S.night || S.nightUnlocked;
          const dx = open ? 552 : 452;
          for (let i = 0; i < 6; i++) { c.fillStyle = '#5b625c'; c.fillRect(dx - 2 + i * 11, 380, 4, 96); }
          c.fillStyle = '#3a403b'; c.fillRect(dx - 6, 378, 66, 6); c.fillRect(dx - 6, 450, 66, 5);
          c.fillStyle = '#9a8f60'; c.font = 'bold 9px monospace'; c.fillText('C-14', 316, 392);
        } },
      ];
    },
  },

  corridor: {
    name: 'Corridor',
    view: { x: 0, y: 120, w: 960, h: 380 }, zoom: 1.2,
    colliders: [
      { x: 0, y: 0, w: 960, h: 236 }, { x: 0, y: 478, w: 960, h: 122 }, { x: 0, y: 0, w: 12, h: 600 },
      { x: 948, y: 0, w: 12, h: 300 }, { x: 948, y: 400, w: 12, h: 200 },
      { x: 528, y: 398, w: 78, h: 42 }, // janitor cart
    ],
    exits: [
      { x: 195, y: 236, w: 50, h: 14, to: 'cell', spawn: { x: 480, y: 455, dir: 'up' } },
      { x: 934, y: 300, w: 30, h: 100, to: 'yard', spawn: { x: 52, y: 340, dir: 'right' }, day: true },
    ],
    darkness: 0.5, nightDark: 0.94,
    lights: [
      { x: 150, y: 300, r: 210, a: 0.9 }, { x: 430, y: 300, r: 210, a: 0.9, flicker: 0.35 },
      { x: 700, y: 300, r: 210, a: 0.9 }, { x: 900, y: 330, r: 170, a: 0.8 },
    ],
    nightLights: [{ x: 920, y: 260, r: 90, a: 0.6, color: '140,20,10' }, { x: 220, y: 230, r: 60, a: 0.4, color: '140,20,10' }],
    bg(c, rng) {
      c.fillStyle = '#0a0c0b'; c.fillRect(0, 0, W, H);
      tiles(c, 0, 236, 960, 244, 32, '#2a2e2a', 'rgba(10,12,10,.55)', rng);
      // guide line on floor
      c.fillStyle = 'rgba(190,160,70,.22)'; c.fillRect(0, 452, 960, 4);
      backWall(c, 0, 140, 960, 96, rng);
      // cell doors
      [[100, '13'], [220, '14'], [340, '15']].forEach(([x, n]) => {
        c.fillStyle = '#070908'; c.fillRect(x - 30, 150, 60, 86);
        if (x !== 220) { c.fillStyle = 'rgba(30,34,31,.9)'; circle(c, x - 4, 196, 7); c.fillRect(x - 12, 204, 18, 26); }
        bars(c, x - 30, x + 30, 236, 84);
        c.fillStyle = '#9a8f60'; c.font = 'bold 9px monospace'; c.fillText('C-' + n, x - 10, 147);
      });
      // notice board
      c.fillStyle = '#4b3d2a'; c.fillRect(440, 158, 64, 46); c.fillStyle = '#6e5a3e'; c.fillRect(443, 161, 58, 40);
      [[447, 164, '#d8d2bb'], [472, 166, '#c9c1a0'], [450, 182, '#e0dccb'], [478, 184, '#b8a676']].forEach(([x, y, col]) => {
        c.fillStyle = col; c.fillRect(x, y, 20, 14); c.fillStyle = '#a33'; circle(c, x + 10, y + 1.5, 1.2);
      });
      // laundry door
      c.fillStyle = '#1b1f22'; c.fillRect(672, 150, 58, 86); c.fillStyle = '#3d4650'; c.fillRect(676, 154, 50, 82);
      c.fillStyle = '#2f363e'; c.fillRect(680, 160, 42, 30); c.fillRect(680, 196, 42, 36);
      c.fillStyle = '#c9c4a8'; c.fillRect(682, 164, 38, 9); c.fillStyle = '#333'; c.font = 'bold 6px monospace'; c.fillText('LAUNDRY', 687, 171);
      c.fillStyle = '#111'; c.fillRect(734, 186, 8, 12);
      // yard doorway (right)
      c.fillStyle = '#0b0e0c'; c.fillRect(948, 300, 12, 100);
      // bottom wall
      c.fillStyle = '#151816'; c.fillRect(0, 478, 960, 122);
      c.fillStyle = '#2d3a2f'; c.fillRect(0, 478, 960, 14);
      c.fillStyle = '#1e2620'; c.fillRect(0, 490, 960, 3);
      speckle(c, 0, 478, 960, 122, 900, ['rgba(255,255,255,.02)', 'rgba(0,0,0,.3)'], rng, 2);
      // camera
      c.fillStyle = '#2a2e2b'; c.fillRect(856, 150, 22, 10); c.fillStyle = '#1a1d1b'; c.fillRect(862, 144, 4, 8);
    },
    props(t) {
      return [
        { y: 440, draw(c) { // janitor cart
          c.fillStyle = 'rgba(0,0,0,.35)'; ellipse(c, 567, 442, 44, 7);
          c.fillStyle = '#7a6a2a'; c.fillRect(528, 404, 78, 30); c.fillStyle = '#958236'; c.fillRect(528, 400, 78, 6);
          c.fillStyle = '#4a5560'; rr(c, 534, 384, 26, 20, 3); c.fill(); // bucket
          c.fillStyle = '#6a7a84'; c.fillRect(534, 384, 26, 3);
          c.strokeStyle = '#8b7350'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(548, 388); c.lineTo(540, 346); c.stroke();
          c.fillStyle = '#a9a28a'; c.fillRect(534, 340, 12, 8);
          if (!has('wrench') && !S.flags.wrench_taken) { c.save(); c.translate(582, 398); c.rotate(-0.3); c.fillStyle = '#9aa29d'; c.fillRect(-2, -10, 4, 16); circle(c, 0, -12, 4); c.restore(); }
          c.fillStyle = '#222'; circle(c, 534, 436, 4); circle(c, 600, 436, 4);
        } },
        { y: 600, draw(c) { // railing
          c.fillStyle = '#3a403b'; c.fillRect(0, 486, 960, 4);
          for (let x = 10; x < 960; x += 40) c.fillRect(x, 486, 3, 14);
        } },
        { y: 0, draw(c) { // camera blink
          if (!S.night && Math.sin(t * 4) > 0.6) { c.fillStyle = '#e33'; circle(c, 858, 156, 1.6); }
        } },
      ];
    },
  },

  laundry: {
    name: 'Laundry Room',
    view: { x: 305, y: 106, w: 350, h: 400 }, zoom: 1.1, fitHeight: true,
    colliders: [
      { x: 0, y: 0, w: 960, h: 222 }, { x: 0, y: 0, w: 330, h: 600 }, { x: 630, y: 0, w: 330, h: 600 },
      { x: 330, y: 470, w: 120, h: 130 }, { x: 510, y: 470, w: 120, h: 130 }, { x: 0, y: 520, w: 960, h: 80 },
      { x: 340, y: 222, w: 210, h: 48 }, // washers
      { x: 362, y: 352, w: 120, h: 44 }, // table
    ],
    exits: [{ x: 450, y: 486, w: 60, h: 40, to: 'corridor', spawn: { x: 700, y: 262, dir: 'down' } }],
    start: { x: 480, y: 450 },
    darkness: 0.55, nightDark: 0.93,
    lights: [{ x: 480, y: 300, r: 260, a: 0.9, flicker: 0.05 }],
    nightLights: [{ x: 640, y: 340, r: 80, a: 0.6, color: '150,20,10' }],
    bg(c, rng) {
      c.fillStyle = '#0a0c0b'; c.fillRect(0, 0, W, H);
      tiles(c, 330, 220, 300, 260, 26, '#2f3330', 'rgba(10,12,10,.5)', rng);
      tiles(c, 330, 478, 300, 50, 26, '#262a27', 'rgba(0,0,0,.4)', rng);
      backWall(c, 312, 128, 336, 94, rng);
      sideWall(c, 312, 128, 20, 350); sideWall(c, 628, 128, 20, 350);
      // service door on right wall
      c.fillStyle = '#2b3036'; c.fillRect(624, 300, 10, 84); c.fillStyle = '#3c444c'; c.fillRect(616, 304, 8, 76);
      c.fillStyle = '#7a2a22'; c.fillRect(612, 290, 18, 7); c.fillStyle = '#ddd'; c.font = 'bold 5px monospace'; c.fillText('EXIT', 614, 296);
      // hook
      c.fillStyle = '#777'; c.fillRect(596, 168, 10, 3);
      c.fillStyle = '#c9c4a8'; c.fillRect(380, 150, 80, 12); c.fillStyle = '#333'; c.font = 'bold 7px monospace'; c.fillText('STAFF ONLY', 386, 159);
    },
    props(t) {
      return [
        { y: 270, draw(c) {
          for (let i = 0; i < 3; i++) {
            const x = 342 + i * 70;
            c.fillStyle = '#9ba19c'; rr(c, x, 210, 64, 60, 4); c.fill(); c.fillStyle = '#7b817c'; c.fillRect(x, 210, 64, 12);
            c.fillStyle = '#2a3036'; circle(c, x + 32, 246, 17); c.fillStyle = '#4a5864'; circle(c, x + 32, 246, 13);
            c.fillStyle = 'rgba(160,200,220,.25)'; circle(c, x + 28, 242, 5);
            c.fillStyle = S.night ? '#300' : (i === 1 ? '#3c3' : '#c33'); circle(c, x + 54, 216, 2);
          }
        } },
        { y: 396, draw(c) {
          c.fillStyle = '#56503f'; c.fillRect(362, 352, 120, 44); c.fillStyle = '#6a6350'; c.fillRect(362, 350, 120, 5);
          c.fillStyle = '#8e9a84'; c.fillRect(372, 358, 30, 14); c.fillStyle = '#7d8a74'; c.fillRect(376, 362, 30, 14);
          c.fillStyle = '#c9c6b8'; c.fillRect(430, 360, 34, 18);
        } },
        { y: 230, draw(c) {
          if (!has('guard_jacket') && !S.flags.jacket_taken) {
            c.fillStyle = '#2b3a50'; c.beginPath(); c.moveTo(592, 170); c.lineTo(610, 170); c.lineTo(616, 182); c.lineTo(613, 214);
            c.lineTo(589, 214); c.lineTo(586, 182); c.fill(); c.fillStyle = '#c9a44a'; circle(c, 595, 180, 1.6);
          }
        } },
        { y: 478, draw(c) { c.fillStyle = '#2d322e'; c.fillRect(330, 470, 120, 8); c.fillRect(510, 470, 120, 8); } },
      ];
    },
  },

  yard: {
    name: 'The Yard',
    view: { x: 0, y: 20, w: 960, h: 570 }, zoom: 1.3,
    colliders: [
      { x: 0, y: 0, w: 960, h: 150 }, { x: 0, y: 580, w: 960, h: 20 },
      { x: 0, y: 0, w: 22, h: 300 }, { x: 0, y: 382, w: 22, h: 218 }, { x: 940, y: 0, w: 20, h: 600 },
      { x: 218, y: 470, w: 94, h: 22 },  // bench
      { x: 590, y: 232, w: 72, h: 24 },  // weights bench
      { x: 446, y: 150, w: 12, h: 26 },  // hoop pole
    ],
    exits: [{ x: 0, y: 300, w: 30, h: 82, to: 'corridor', spawn: { x: 915, y: 350, dir: 'left' } }],
    darkness: 0.22, nightDark: 0.86,
    lights: [], // daylight
    nightLights: [{ x: 30, y: 340, r: 80, a: 0.5, color: '140,20,10' }],
    bg(c, rng) {
      // beyond the fence
      const sky = c.createLinearGradient(0, 0, 0, 150); sky.addColorStop(0, '#1d2421'); sky.addColorStop(1, '#2c3530');
      c.fillStyle = sky; c.fillRect(0, 0, W, 150);
      c.fillStyle = '#4a4f4a'; c.fillRect(0, 34, W, 70); // outer wall
      c.fillStyle = '#3c413c'; for (let x = 0; x < W; x += 48) c.fillRect(x, 34, 2, 70);
      c.fillStyle = '#2a2f2b'; c.fillRect(0, 30, W, 6);
      // asphalt
      c.fillStyle = '#2f3431'; c.fillRect(0, 150, W, 450);
      speckle(c, 0, 150, W, 450, 9000, ['rgba(0,0,0,.25)', 'rgba(255,255,255,.04)', 'rgba(60,70,60,.25)'], rng, 1.6);
      stains(c, 0, 150, W, 450, 26, rng);
      // grass patches
      for (let i = 0; i < 14; i++) {
        const gx = rng() * W, gy = 160 + rng() * 420, r = 14 + rng() * 34;
        const g = c.createRadialGradient(gx, gy, 0, gx, gy, r);
        g.addColorStop(0, 'rgba(70,90,58,.55)'); g.addColorStop(1, 'rgba(70,90,58,0)');
        c.fillStyle = g; c.fillRect(gx - r, gy - r, r * 2, r * 2);
        speckle(c, gx - r / 2, gy - r / 2, r, r, 40, ['#4f6643', '#3e5236'], rng, 1.5);
      }
      // cracks
      c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 1;
      for (let i = 0; i < 12; i++) {
        let x = rng() * W, y = 160 + rng() * 420; c.beginPath(); c.moveTo(x, y);
        for (let j = 0; j < 5; j++) { x += (rng() - 0.5) * 40; y += (rng() - 0.3) * 20; c.lineTo(x, y); } c.stroke();
      }
      // court lines
      c.strokeStyle = 'rgba(200,190,150,.18)'; c.lineWidth = 2;
      c.strokeRect(330, 152, 250, 150); c.beginPath(); c.arc(455, 152, 60, 0, Math.PI); c.stroke();
      // building wall on the left w/ door
      c.fillStyle = '#1a1e1b'; c.fillRect(0, 150, 22, 450);
      c.fillStyle = '#0a0c0b'; c.fillRect(0, 300, 22, 82);
      c.fillStyle = '#5a5340'; c.fillRect(0, 296, 24, 4);
      // drain grate (south-east)
      c.fillStyle = '#1a1c1b'; c.fillRect(858, 528, 46, 30);
      c.fillStyle = '#4a4e4b'; c.fillRect(860, 530, 42, 26);
      c.fillStyle = '#0c0d0c'; for (let i = 0; i < 6; i++) c.fillRect(863 + i * 6.5, 532, 3.5, 22);
      [[862, 532], [899, 532], [862, 553], [899, 553]].forEach(([x, y]) => { c.fillStyle = '#6a4a30'; circle(c, x, y, 1.8); });
      const dg = c.createRadialGradient(880, 543, 10, 880, 543, 40); dg.addColorStop(0, 'rgba(10,15,12,.3)'); dg.addColorStop(1, 'rgba(10,15,12,0)');
      c.fillStyle = dg; c.fillRect(840, 503, 80, 80);
    },
    props(t) {
      const p = [
        { y: 150, draw(c) { // fence
          c.strokeStyle = 'rgba(150,160,150,.35)'; c.lineWidth = 0.8;
          for (let x = 0; x < W; x += 10) { c.beginPath(); c.moveTo(x, 104); c.lineTo(x + 20, 150); c.moveTo(x + 20, 104); c.lineTo(x, 150); c.stroke(); }
          c.fillStyle = '#545b55'; for (let x = 20; x < W; x += 120) c.fillRect(x, 94, 4, 58);
          c.fillStyle = '#3c423d'; c.fillRect(0, 148, W, 4); c.fillRect(0, 102, W, 3);
          c.strokeStyle = 'rgba(170,175,170,.5)'; c.lineWidth = 1;
          for (let x = 0; x < W; x += 14) { c.beginPath(); c.arc(x, 96, 6, 0, Math.PI * 2); c.stroke(); }
        } },
        { y: 60, draw(c) { // watchtower
          c.fillStyle = '#2a2f2b'; c.fillRect(812, 10, 10, 96); c.fillRect(872, 10, 10, 96);
          c.fillStyle = '#3d443e'; c.fillRect(800, 0, 94, 38); c.fillStyle = '#1b201c'; c.fillRect(808, 8, 78, 18);
          c.fillStyle = S.night ? '#111' : 'rgba(240,230,190,.7)'; c.fillRect(836, 28, 20, 8);
        } },
        { y: 176, draw(c) { // hoop
          c.fillStyle = '#4a504b'; c.fillRect(448, 112, 8, 64);
          c.fillStyle = '#c9c6b8'; c.fillRect(430, 104, 44, 26); c.strokeStyle = '#8a3a2a'; c.lineWidth = 2; c.strokeRect(444, 112, 16, 12);
          c.strokeStyle = '#9a4a2a'; c.beginPath(); c.ellipse(452, 132, 9, 3, 0, 0, Math.PI * 2); c.stroke();
        } },
        { y: 492, draw(c) { // bench
          c.fillStyle = 'rgba(0,0,0,.35)'; ellipse(c, 265, 494, 50, 6);
          c.fillStyle = '#5a4a36'; c.fillRect(218, 470, 94, 10); c.fillStyle = '#4a3c2c'; c.fillRect(218, 478, 94, 4);
          c.fillStyle = '#333'; c.fillRect(224, 480, 5, 12); c.fillRect(300, 480, 5, 12);
        } },
        { y: 256, draw(c) { // weights
          c.fillStyle = '#3a3d3b'; c.fillRect(592, 236, 68, 16); c.fillStyle = '#2a2c2b'; c.fillRect(600, 250, 4, 8); c.fillRect(648, 250, 4, 8);
          c.fillStyle = '#777'; c.fillRect(584, 226, 84, 3); c.fillStyle = '#222'; c.fillRect(584, 220, 8, 15); c.fillRect(660, 220, 8, 15);
        } },
      ];
      return p;
    },
  },
};

// Pre-render static backgrounds at 2x resolution.
const STATIC = {};
// Higher resolution on sharp screens, because the camera zooms in.
const STATIC_SCALE = Math.min(3, Math.max(2, Math.ceil((window.devicePixelRatio || 1) * 1.5)));
function buildStatics() {
  let seed = 7;
  for (const id in ROOMS) {
    const cv = document.createElement('canvas'); cv.width = W * STATIC_SCALE; cv.height = H * STATIC_SCALE;
    const c = cv.getContext('2d'); c.scale(STATIC_SCALE, STATIC_SCALE);
    ROOMS[id].bg(c, mulberry(seed += 101));
    STATIC[id] = cv;
  }
}
buildStatics();
