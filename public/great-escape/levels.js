'use strict';
// THE GREAT ESCAPE: level data.
// Each platform ("plat") is a walkable floor: { y: floor line, x1, x2, thin? }.
// Walls block movement and sight. Doors block both until opened.
// Door lock types: key (needs key colour) · switch (a lever opens it) · code (keypad) · card (keycard) · power (fuse box opens it).

const LEVELS = [
  // ───────────────────────────── LEVEL 1 ─────────────────────────────
  {
    name: 'THE CELL', sub: 'Grab the key, unlock your cell and sneak out.',
    w: 1560, h: 520, theme: { wall: '#39414c', paint: '#4c6658', stripe: '#6f8f7c' },
    plats: { g: { y: 440, x1: 60, x2: 1500 } },
    start: { x: 200, p: 'g' },
    ladders: [],
    walls: [],
    doors: [{ id: 'cell', x: 480, p: 'g', lock: 'key', key: 'yellow', look: 'bars' }],
    items: [{ t: 'key', key: 'yellow', x: 380, p: 'g' }],
    search: [],
    hides: [{ x: 760, p: 'g', k: 'locker' }],
    levers: [], fuses: [],
    guards: [{ p: 'g', x: 1060, sleep: true, dir: 1 }],
    cameras: [],
    checkpoints: [{ x: 600, p: 'g' }],
    exit: { x: 1440, p: 'g', label: 'CORRIDOR' },
    props: [
      { t: 'bunkbed', x: 110, x2: 290, p: 'g' }, { t: 'toilet', x: 330, p: 'g' }, { t: 'window', x: 240, p: 'g', up: 230 },
      { t: 'tally', x: 90, p: 'g' }, { t: 'poster', x: 640, p: 'g', text: 'HANG IN\nTHERE' }, { t: 'bench', x: 900, p: 'g' },
      { t: 'clock', x: 960, p: 'g' }, { t: 'chair', x: 1060, p: 'g' }, { t: 'board', x: 1290, p: 'g' }, { t: 'pipe', x1: 480, x2: 1500, p: 'g' },
    ],
    tips: [
      { x1: 0, x2: 470, p: 'g', text: 'Walk with ← → or A D. Grab the key on the floor!', until: 'key:yellow' },
      { x1: 0, x2: 470, p: 'g', text: 'Got it! Walk to the bars and press SPACE to unlock your cell.', when: 'key:yellow', until: 'open:cell' },
      { x1: 690, x2: 860, p: 'g', text: 'Lockers hide you. Press SPACE to hop in, and SPACE again to get out.' },
      { x1: 900, x2: 1250, p: 'g', text: 'Shh… he\'s asleep. Just walk past him to the exit.' },
      { x1: 1250, x2: 1500, p: 'g', text: 'Walk into the EXIT to escape!' },
    ],
  },

  // ───────────────────────────── LEVEL 2 ─────────────────────────────
  {
    name: 'THE GUARD PATROL', sub: 'Guards only see what\'s in front of them. Stay out of the light.',
    w: 2600, h: 600, theme: { wall: '#363e4a', paint: '#4a5d6e', stripe: '#6c8499' },
    plats: { g: { y: 520, x1: 60, x2: 2540 }, u: { y: 300, x1: 60, x2: 2540 } },
    start: { x: 120, p: 'g' },
    ladders: [{ x: 1250, a: 'g', b: 'u' }, { x: 2250, a: 'g', b: 'u' }],
    walls: [{ x: 1350, p: 'g' }, { x: 1150, p: 'u' }],
    doors: [{ id: 'red', x: 2380, p: 'g', lock: 'key', key: 'red' }],
    items: [{ t: 'key', key: 'red', x: 1800, p: 'u' }],
    search: [],
    hides: [
      { x: 560, p: 'g', k: 'locker' }, { x: 950, p: 'g', k: 'crate' },
      { x: 1400, p: 'u', k: 'locker' }, { x: 1720, p: 'u', k: 'crate' }, { x: 2080, p: 'u', k: 'plant' },
    ],
    levers: [], fuses: [],
    guards: [
      { p: 'g', x: 800, x1: 420, x2: 1150, speed: 55, wait: 1.6, dir: -1 },
      { p: 'u', x: 1900, x1: 1550, x2: 1950, speed: 60, wait: 1.4, dir: 1 },
    ],
    cameras: [],
    checkpoints: [{ x: 1205, p: 'u' }, { x: 2300, p: 'g' }],
    exit: { x: 2480, p: 'g', label: 'BLOCK B' },
    props: [
      { t: 'poster', x: 260, p: 'g', text: 'WANTED\n:(' }, { t: 'bench', x: 300, p: 'g' }, { t: 'cooler', x: 700, p: 'g' },
      { t: 'clock', x: 1080, p: 'g' }, { t: 'pipe', x1: 60, x2: 1350, p: 'g' },
      { t: 'sofa', x: 500, p: 'u' }, { t: 'tv', x: 520, p: 'u' }, { t: 'vend', x: 900, p: 'u' }, { t: 'sign', x: 640, p: 'u', text: 'STAFF LOUNGE' },
      { t: 'shelf', x: 1620, p: 'u' }, { t: 'poster', x: 2330, p: 'u', text: 'NO\nRUNNING' },
      { t: 'shower', x: 1500, p: 'g' }, { t: 'shower', x: 1650, p: 'g' }, { t: 'shower', x: 1800, p: 'g' }, { t: 'sign', x: 1650, p: 'g', text: 'SHOWERS' },
      { t: 'bucket', x: 2000, p: 'g' },
    ],
    tips: [
      { x1: 0, x2: 420, p: 'g', text: 'Wait for the guard to turn around, then sneak behind him. The ring over his head fills up just before he turns. Lockers and crates hide you.' },
      { x1: 1150, x2: 1350, p: 'u', text: 'The red key is up here. Use the crate to dodge the guard.', until: 'key:red' },
      { x1: 2200, x2: 2540, p: 'g', text: 'Unlock the red door with SPACE.', when: 'key:red', until: 'open:red' },
    ],
  },

  // ───────────────────────────── LEVEL 3 ─────────────────────────────
  {
    name: 'SECURITY BLOCK', sub: 'Cameras sweep back and forth. Watch them, then cross when they look away.',
    w: 2800, h: 600, theme: { wall: '#343a46', paint: '#5a4f6a', stripe: '#7f6f95' },
    plats: { g: { y: 520, x1: 60, x2: 2740 }, u: { y: 300, x1: 60, x2: 1700 } },
    start: { x: 120, p: 'g' },
    ladders: [{ x: 900, a: 'g', b: 'u' }, { x: 1650, a: 'g', b: 'u' }],
    walls: [{ x: 1000, p: 'u' }],
    doors: [
      { id: 'gate', x: 1000, p: 'g', lock: 'switch' },
      { id: 'blue', x: 2000, p: 'g', lock: 'key', key: 'blue' },
    ],
    items: [{ t: 'key', key: 'blue', x: 1130, p: 'u' }],
    search: [],
    hides: [
      { x: 330, p: 'g', k: 'crate' }, { x: 790, p: 'g', k: 'locker' }, { x: 470, p: 'u', k: 'plant' },
      { x: 1290, p: 'g', k: 'locker' }, { x: 1560, p: 'g', k: 'crate' }, { x: 1880, p: 'g', k: 'shadow' }, { x: 1290, p: 'u', k: 'plant' },
      { x: 2260, p: 'g', k: 'shadow' }, { x: 2480, p: 'g', k: 'locker' },
    ],
    levers: [
      { id: 'L1', x: 230, p: 'u', opens: ['gate'] },
      { id: 'L2', x: 2140, p: 'g', camsOff: ['c5', 'c6'] },
    ],
    fuses: [],
    guards: [
      { p: 'g', x: 2500, x1: 2360, x2: 2640, speed: 55, wait: 1.5, dir: -1 },
    ],
    cameras: [
      { id: 'c1', x: 600, p: 'g', a1: 0.3, a2: 0.7, speed: 0.55, pause: 0.9 },
      { id: 'c3', x: 1400, p: 'g', a1: 0.28, a2: 0.72, speed: 0.6, pause: 0.8 },
      { id: 'c4', x: 1380, p: 'u', a1: 0.3, a2: 0.7, speed: 0.5, pause: 0.9, start: 0.5 },
      { id: 'c5', x: 2350, p: 'g', a1: 0.38, a2: 0.62, speed: 0.4, pause: 0.6 },
      { id: 'c6', x: 2580, p: 'g', a1: 0.36, a2: 0.64, speed: 0.4, pause: 0.6, start: 0.5 },
    ],
    checkpoints: [{ x: 1060, p: 'g' }, { x: 2040, p: 'g' }],
    exit: { x: 2690, p: 'g', label: 'WING D' },
    props: [
      { t: 'sign', x: 500, p: 'g', text: 'SMILE! YOU\'RE ON CAMERA' }, { t: 'shelf', x: 160, p: 'g' }, { t: 'pipe', x1: 60, x2: 2000, p: 'g' },
      { t: 'monitors', x: 820, p: 'u' }, { t: 'desk', x: 820, p: 'u' }, { t: 'chair', x: 870, p: 'u' },
      { t: 'shelf', x: 1520, p: 'u' }, { t: 'poster', x: 1220, p: 'g', text: 'KEEP\nOUT' }, { t: 'cooler', x: 1800, p: 'g' },
      { t: 'sign', x: 2400, p: 'g', text: 'MAIN ATRIUM', up: 300 }, { t: 'window', x: 2230, p: 'g', up: 330 }, { t: 'window', x: 2620, p: 'g', up: 330 },
    ],
    tips: [
      { x1: 0, x2: 420, p: 'g', text: 'Cameras need a moment to lock on. Time it: dash through the beam as it swings toward you. Don\'t let it follow you!' },
      { x1: 820, x2: 990, p: 'g', text: 'The gate is locked. Climb up and find the lever.', until: 'open:gate' },
      { x1: 1650, x2: 1990, p: 'g', text: 'The blue key is upstairs.', until: 'key:blue' },
      { x1: 2010, x2: 2200, p: 'g', text: 'That lever cuts power to the cameras here.', until: 'lever:L2' },
    ],
  },

  // ───────────────────────────── LEVEL 4 ─────────────────────────────
  {
    name: 'MAXIMUM SECURITY', sub: 'Guards, cameras and locks all at once. Find the code and get the power off.',
    w: 3000, h: 820, theme: { wall: '#323843', paint: '#3f5e5a', stripe: '#5f8a83' },
    plats: { f0: { y: 740, x1: 60, x2: 2940 }, f1: { y: 520, x1: 60, x2: 2940 }, f2: { y: 300, x1: 1000, x2: 2300 } },
    start: { x: 120, p: 'f0' },
    ladders: [{ x: 200, a: 'f0', b: 'f1' }, { x: 1250, a: 'f0', b: 'f1' }, { x: 2200, a: 'f1', b: 'f2' }],
    walls: [{ x: 900, p: 'f1' }, { x: 2300, p: 'f1' }],
    doors: [
      { id: 'pad', x: 1100, p: 'f0', lock: 'code', code: '3071' },
      { id: 'power', x: 2100, p: 'f0', lock: 'power' },
    ],
    items: [{ t: 'note', x: 780, p: 'f1', code: '3071', text: "REMINDER TO ALL STAFF\n\nThe Block B door code is\n3 0 7 1\n\nDo NOT write it down.\n— Warden" }],
    search: [],
    hides: [
      { x: 380, p: 'f0', k: 'locker' }, { x: 760, p: 'f0', k: 'crate' },
      { x: 380, p: 'f1', k: 'plant' }, { x: 640, p: 'f1', k: 'locker' },
      { x: 1440, p: 'f0', k: 'shadow' }, { x: 1850, p: 'f0', k: 'locker' },
      { x: 1500, p: 'f1', k: 'crate' }, { x: 1750, p: 'f1', k: 'locker' }, { x: 2050, p: 'f1', k: 'plant' },
      { x: 1450, p: 'f2', k: 'plant' }, { x: 1650, p: 'f2', k: 'locker' }, { x: 1950, p: 'f2', k: 'crate' },
      { x: 2560, p: 'f0', k: 'barrel' }, { x: 2720, p: 'f0', k: 'locker' },
    ],
    levers: [],
    fuses: [{ id: 'F1', x: 1150, p: 'f2', rows: 3, cols: 3, seed: 7, opens: ['power'], camsOff: ['c4'] }],
    guards: [
      { p: 'f0', x: 700, x1: 500, x2: 970, speed: 60, wait: 1.5, dir: 1 },
      { p: 'f0', x: 1800, x1: 1550, x2: 1975, speed: 62, wait: 1.3, dir: -1 },
      { p: 'f1', x: 1700, x1: 1550, x2: 1900, speed: 58, wait: 1.5, dir: 1 },
      { p: 'f2', x: 1500, x1: 1320, x2: 1780, speed: 58, wait: 1.4, dir: 1 },
      { p: 'f0', x: 2650, x1: 2525, x2: 2820, speed: 64, wait: 1.3, dir: 1 },
    ],
    cameras: [
      { id: 'c2', x: 580, p: 'f1', a1: 0.36, a2: 0.64, speed: 0.4, pause: 0.8 },
      { id: 'c3', x: 1700, p: 'f0', a1: 0.3, a2: 0.7, speed: 0.6, pause: 0.8, start: 0.5 },
      { id: 'c4', x: 2450, p: 'f0', a1: 0.3, a2: 0.7, speed: 0.7, pause: 0.5 },
    ],
    checkpoints: [{ x: 1265, p: 'f0' }, { x: 2150, p: 'f2' }, { x: 2250, p: 'f0' }],
    exit: { x: 2880, p: 'f0', label: 'YARD' },
    props: [
      { t: 'pipe', x1: 60, x2: 2940, p: 'f0' }, { t: 'poster', x: 300, p: 'f0', text: 'MAX\nSECURITY' }, { t: 'bench', x: 900, p: 'f0' },
      { t: 'shelf', x: 160, p: 'f1' }, { t: 'window', x: 300, p: 'f1', up: 330 }, { t: 'sign', x: 500, p: 'f1', text: 'RECORDS', up: 330 },
      { t: 'cooler', x: 1300, p: 'f1' }, { t: 'poster', x: 2150, p: 'f1', text: 'THINK\nSAFE' },
      { t: 'monitors', x: 2000, p: 'f2' }, { t: 'desk', x: 2000, p: 'f2' }, { t: 'sign', x: 1350, p: 'f2', text: 'POWER ROOM' }, { t: 'generator', x: 1270, p: 'f2' },
      { t: 'vend', x: 1300, p: 'f0' }, { t: 'bucket', x: 2000, p: 'f0' },
      { t: 'sofa', x: 2500, p: 'f1' }, { t: 'tv', x: 2520, p: 'f1' }, { t: 'sign', x: 2600, p: 'f1', text: 'GUARD ROOM' },
    ],
    tips: [
      { x1: 0, x2: 480, p: 'f0', text: 'The Block B door needs a code. Somebody upstairs wrote it down…', until: 'code:3071' },
      { x1: 1100, x2: 1300, p: 'f0', text: 'The far door has no power. The fuse box is on the top floor.', until: 'fuse:F1' },
      { x1: 1000, x2: 1300, p: 'f2', text: 'Fix the fuse box. Rotate the wires to link ⚡ to the door.', until: 'fuse:F1' },
    ],
  },

  // ───────────────────────────── LEVEL 5 ─────────────────────────────
  {
    name: 'THE FINAL ESCAPE', sub: 'The most guarded wing in the prison. Freedom is on the other side.',
    w: 3400, h: 820, theme: { wall: '#2f3540', paint: '#5e4646', stripe: '#8a6363' },
    plats: { f0: { y: 740, x1: 60, x2: 3340 }, f1: { y: 520, x1: 60, x2: 3340 }, f2: { y: 300, x1: 60, x2: 2500 } },
    start: { x: 150, p: 'f2' },
    ladders: [{ x: 2400, a: 'f1', b: 'f2' }, { x: 1900, a: 'f0', b: 'f1' }],
    walls: [{ x: 1300, p: 'f1' }, { x: 1800, p: 'f0' }],
    doors: [
      { id: 'card', x: 1200, p: 'f2', lock: 'card' },
      { id: 'power', x: 3000, p: 'f0', lock: 'power' },
      { id: 'gate', x: 3200, p: 'f0', lock: 'code', code: '8246' },
    ],
    items: [{ t: 'note', x: 3250, p: 'f1', code: '8246', text: "Shift notes:\n\nThe outer gate code got changed AGAIN.\nIt's 8 2 4 6 now.\n\nSomebody fix the power in the basement, the gate's dead without it." }],
    search: [
      { x: 700, p: 'f2', k: 'bin', gives: null, text: 'Just old socks. Gross.' },
      { x: 1010, p: 'f2', k: 'desk', gives: { t: 'card' } },
    ],
    hides: [
      { x: 300, p: 'f2', k: 'locker' }, { x: 600, p: 'f2', k: 'plant' }, { x: 880, p: 'f2', k: 'crate' },
      { x: 1500, p: 'f2', k: 'locker' }, { x: 1820, p: 'f2', k: 'shadow' }, { x: 2050, p: 'f2', k: 'crate' },
      { x: 1650, p: 'f1', k: 'locker' }, { x: 2200, p: 'f1', k: 'crate' }, { x: 2560, p: 'f1', k: 'plant' }, { x: 2900, p: 'f1', k: 'locker' }, { x: 3120, p: 'f1', k: 'crate' }, { x: 3195, p: 'f1', k: 'shadow' },
      { x: 2250, p: 'f0', k: 'locker' }, { x: 2650, p: 'f0', k: 'crate' }, { x: 2880, p: 'f0', k: 'barrel' },
    ],
    levers: [],
    fuses: [{ id: 'F1', x: 2090, p: 'f0', rows: 3, cols: 4, seed: 21, opens: ['power'], camsOff: ['c4'] }],
    guards: [
      { p: 'f2', x: 700, x1: 450, x2: 940, speed: 62, wait: 1.3, dir: -1 },
      { p: 'f2', x: 1900, x1: 1580, x2: 2115, speed: 64, wait: 1.2, dir: 1 },
      { p: 'f1', x: 1800, x1: 1500, x2: 2100, speed: 60, wait: 1.4, dir: 1 },
      { p: 'f1', x: 2900, x1: 2735, x2: 3150, speed: 64, wait: 1.2, dir: -1 },
      { p: 'f0', x: 2600, x1: 2400, x2: 2850, speed: 70, wait: 1.2, dir: 1 },
      { p: 'f0', x: 1100, sleep: true, dir: 1 },
    ],
    cameras: [
      { id: 'c2', x: 2100, p: 'f2', a1: 0.3, a2: 0.7, speed: 0.6, pause: 0.7, start: 0.5 },
      { id: 'c3', x: 2620, p: 'f0', a1: 0.3, a2: 0.7, speed: 0.65, pause: 0.6, start: 0.3 },
      { id: 'c4', x: 3110, p: 'f0', a1: 0.28, a2: 0.72, speed: 0.9, pause: 0.3 },
    ],
    checkpoints: [{ x: 1250, p: 'f2' }, { x: 2450, p: 'f1' }, { x: 1960, p: 'f0' }, { x: 3150, p: 'f0' }],
    exit: { x: 3290, p: 'f0', label: 'FREEDOM', final: true },
    props: [
      { t: 'bunkbed', x: 90, x2: 230, p: 'f2', single: true }, { t: 'window', x: 160, p: 'f2', up: 190 }, { t: 'tally', x: 250, p: 'f2' },
      { t: 'poster', x: 470, p: 'f2', text: 'LIGHTS\nOUT 10PM' }, { t: 'desk', x: 1010, p: 'f2' }, { t: 'pipe', x1: 60, x2: 2500, p: 'f2' },
      { t: 'sign', x: 1700, p: 'f2', text: 'WING E' }, { t: 'shelf', x: 2300, p: 'f2' },
      { t: 'bed', x: 300, p: 'f1' }, { t: 'bed', x: 600, p: 'f1' }, { t: 'bed', x: 900, p: 'f1' }, { t: 'sign', x: 600, p: 'f1', text: 'INFIRMARY' }, { t: 'cooler', x: 1150, p: 'f1' },
      { t: 'poster', x: 2000, p: 'f1', text: 'SEE\nSOMETHING?' }, { t: 'clock', x: 2750, p: 'f1' }, { t: 'shelf', x: 3000, p: 'f1' },
      { t: 'table', x: 300, p: 'f0' }, { t: 'table', x: 650, p: 'f0' }, { t: 'table', x: 1400, p: 'f0' }, { t: 'chair', x: 1100, p: 'f0' }, { t: 'sign', x: 800, p: 'f0', text: 'CAFETERIA' },
      { t: 'generator', x: 1990, p: 'f0' }, { t: 'sign', x: 2700, p: 'f0', text: 'SALLY PORT' }, { t: 'pipe', x1: 1800, x2: 3340, p: 'f0' },
    ],
    tips: [
      { x1: 0, x2: 1199, p: 'f2', text: 'The door out needs a keycard. One of these desks might have it.', until: 'card' },
      { x1: 2300, x2: 2500, p: 'f1', text: 'Someone left notes at the far end of this floor.', until: 'code:8246' },
      { x1: 1900, x2: 2150, p: 'f0', text: 'Fix the fuse box to power the last doors.', until: 'fuse:F1' },
    ],
  },
];

// ───────────────────────────── GOALS ─────────────────────────────
// Step-by-step objectives shown in the goal bar, with an arrow pointing at (x, p).
// A goal is finished when its "done" condition is true ("a|b" means either; on:FLOOR; past:FLOOR:X = on FLOOR at or beyond X).
// The current goal is the first one that isn't finished.
const GOALS = [
  [ // 1 · The Cell
    { text: 'Grab the key on the floor', x: 380, p: 'g', done: 'key:yellow' },
    { text: 'Walk to the bars and unlock your cell', x: 480, p: 'g', done: 'open:cell' },
    { text: 'Sneak past the sleeping guard to the exit', x: 1440, p: 'g' },
  ],
  [ // 2 · The Guard Patrol
    { text: 'Sneak past the guard and climb the ladder', x: 1250, p: 'g', done: 'on:u|key:red' },
    { text: 'Grab the red key (hide from the guard up here)', x: 1800, p: 'u', done: 'key:red' },
    { text: 'Climb down the ladder at the far end', x: 2250, p: 'u', done: 'past:g:2150|open:red' },
    { text: 'Unlock the red door', x: 2380, p: 'g', done: 'open:red' },
    { text: 'Walk into the exit', x: 2480, p: 'g' },
  ],
  [ // 3 · Security Block
    { text: 'Climb the ladder', x: 900, p: 'g', done: 'on:u|lever:L1' },
    { text: 'Pull the lever to open the gate', x: 230, p: 'u', done: 'lever:L1' },
    { text: 'Climb back down', x: 900, p: 'u', done: 'on:g|past:u:1000|key:blue' },
    { text: 'Go through the gate and climb the next ladder', x: 1650, p: 'g', done: 'past:u:1000|key:blue' },
    { text: 'Grab the blue key', x: 1130, p: 'u', done: 'key:blue' },
    { text: 'Climb back down', x: 1650, p: 'u', done: 'past:g:1000|open:blue' },
    { text: 'Unlock the blue door', x: 2000, p: 'g', done: 'open:blue' },
    { text: 'Pull the lever to switch off the cameras', x: 2140, p: 'g', done: 'lever:L2' },
    { text: 'Sneak past the guard to the exit', x: 2690, p: 'g' },
  ],
  [ // 4 · Maximum Security
    { text: 'Climb up to find the door code', x: 200, p: 'f0', done: 'on:f1|code:3071' },
    { text: 'Read the note with the door code', x: 780, p: 'f1', done: 'code:3071' },
    { text: 'Climb back down', x: 200, p: 'f1', done: 'on:f0|open:pad' },
    { text: 'Type the code into the keypad', x: 1080, p: 'f0', done: 'open:pad' },
    { text: 'Climb the ladder', x: 1250, p: 'f0', done: 'on:f1|on:f2|fuse:F1' },
    { text: 'Climb to the top floor', x: 2200, p: 'f1', done: 'on:f2|fuse:F1' },
    { text: 'Fix the fuse box to restore power', x: 1150, p: 'f2', done: 'fuse:F1' },
    { text: 'Climb down', x: 2200, p: 'f2', done: 'on:f1|on:f0' },
    { text: 'Climb down again', x: 1250, p: 'f1', done: 'on:f0' },
    { text: 'Go through the power door to the exit', x: 2880, p: 'f0' },
  ],
  [ // 5 · The Final Escape
    { text: 'Search the desk for a keycard', x: 1010, p: 'f2', done: 'card' },
    { text: 'Swipe the keycard at the door', x: 1200, p: 'f2', done: 'open:card' },
    { text: 'Climb down the ladder', x: 2400, p: 'f2', done: 'on:f1|on:f0|code:8246' },
    { text: 'Read the note with the gate code', x: 3250, p: 'f1', done: 'code:8246' },
    { text: 'Climb down the ladder', x: 1900, p: 'f1', done: 'on:f0' },
    { text: 'Fix the fuse box to power the door', x: 2090, p: 'f0', done: 'fuse:F1' },
    { text: 'Type the gate code into the keypad', x: 3200, p: 'f0', done: 'open:gate' },
    { text: 'Run to FREEDOM!', x: 3290, p: 'f0' },
  ],
];
LEVELS.forEach((L, i) => { L.goals = GOALS[i] || []; });
