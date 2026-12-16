'use strict';
// ============================================================================
// THE ESCAPE - game: state, story, AI dialogue, UI, loop
// ============================================================================

const STAGES = { 1: 'SURVIVE', 2: 'PLAN', 3: 'ESCAPE' };
const NAMES = { rick: 'Rick', mike: 'Mike', james: 'Officer James' };
const ROLES = { rick: 'The Experienced Prisoner', mike: 'The Unpredictable Prisoner', james: 'The Prison Guard' };
const CONE_LEN = 170, CONE_HALF = 0.55;
const NIGHT_SECONDS = 150;

let S = null;            // game state
let screen = 'title';    // title | play | ending
let P = null;            // player shortcut (S.player)
const keys = new Set();
const touchVec = { x: 0, y: 0 };
let touchSneak = false;
let aiOnline = null;
let lastTime = performance.now();
let gameTime = 0;

function has(k) { return !!S && S.inventory.includes(k); }

function newState() {
  return {
    stage: 1, room: 'cell', night: false, nightUnlocked: false, nightTimer: NIGHT_SECONDS, betrayed: false,
    player: { x: 480, y: 400, dir: 'up', phase: 0, moving: false, stepT: 0 },
    health: 100, suspicion: 10,
    rapport: { rick: 5, mike: 25, james: 20 },
    inventory: [], flags: {}, searched: {}, met: {}, ev: {},
    chats: { rick: [], mike: [], james: [] },
    memories: { rick: [], mike: [], james: [] },
    events: [], npcs: [], timers: [], particles: [],
    modal: null, banner: null, shake: 0, transitioning: false,
    visited: { cell: true }, convos: 0, startedAt: performance.now(), ended: false, interactCd: 0,
    mood: {}, jamesStopCd: 20, moved: false, interacted: false, saveT: 0, nightBonus: 0,
  };
}
const trust = () => Math.round((S.rapport.rick + S.rapport.mike) / 2);

// ============================================================================
// PLAN / STORY STATE
// ============================================================================
const drainReady = () => S.flags.drain_route && has('wrench');
const laundryReady = () => has('keycard') && (S.flags.laundry_route || has('guard_jacket'));
const truthReady = () => !!S.flags.check_file;
const planReady = () => drainReady() || laundryReady() || truthReady();

function pushEvent(text) { S.events.push(text); if (S.events.length > 12) S.events.shift(); }
function remember(id, text) { if (S.memories[id].includes(text)) return; S.memories[id].push(text); if (S.memories[id].length > 14) S.memories[id].shift(); }

function checkStage() {
  if (S.stage === 1 && S.met.rick && S.met.mike) {
    S.stage = 2;
    banner('STAGE 2 · PLAN', 'Find your way out.');
    setTimeout(() => toast('Tip: press J for your journal: routes, clues and what people remember about you.', 'warn'), 4500);
    Sound.sting();
  }
  updateHUD();
}

// ============================================================================
// NPCs
// ============================================================================
function npc(id, look, o) {
  return Object.assign({ id, look: LOOKS[look], x: 0, y: 0, dir: 'down', ang: Math.PI / 2, phase: 0, moving: false,
    path: null, pi: 0, wait: 0, speed: 40, talk: null, cone: false, chase: false, lost: 0, idleT: 0, name: NAMES[id] || o.name }, o,
    o.path && o.x === undefined ? { x: o.path[0][0], y: o.path[0][1] } : {});
}

function spawnNPCs() {
  const r = S.room, n = [];
  if (!S.night) {
    if (r === 'corridor') n.push(npc('james', 'james', { x: 520, y: 330, path: [[300, 330], [820, 330]], speed: 42, talk: 'james' }));
    if (r === 'yard') {
      n.push(npc('rick', 'rick', { x: 196, y: 486, dir: 'right', talk: 'rick' }));
      n.push(npc('mike', 'mike', { x: 628, y: 292, dir: 'down', talk: 'mike' }));
      n.push(npc('brick', 'brick', { path: [[440, 420], [700, 470], [560, 540]], speed: 28, name: 'Brick' }));
      n.push(npc('inmate1', 'inmate1', { path: [[120, 230], [300, 205], [240, 330]], speed: 34, name: 'Inmate' }));
      n.push(npc('inmate2', 'inmate2', { path: [[760, 330], [880, 250], [720, 210]], speed: 30, name: 'Inmate' }));
    }
  } else {
    if (r === 'corridor') n.push(npc('james', 'james', { x: 860, y: 345, path: [[130, 345], [870, 345]], speed: 52, cone: true, ang: Math.PI }));
    if (r === 'yard' && S.betrayed) n.push(npc('hale', 'guard', { path: [[760, 560], [910, 470], [760, 470]], speed: 48, cone: true, name: 'Officer Hale' }));
    if (r === 'laundry' && S.betrayed) n.push(npc('ortiz', 'guard', { x: 590, y: 345, dir: 'left', ang: Math.PI, cone: true, sweep: true, name: 'Officer Ortiz' }));
  }
  S.npcs = n;
}

const DIR_ANG = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };
function angToDir(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return Math.abs(c) > Math.abs(s) ? (c > 0 ? 'right' : 'left') : (s > 0 ? 'down' : 'up');
}
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }

function updateNPC(n, dt) {
  n.moving = false;
  let tx = null, ty = null, speed = n.speed;
  if (n.chase) { tx = P.x; ty = P.y; speed = 92; }
  else if (n.path) {
    if (n.id === 'james' && !S.night && S.suspicion >= 60) { tx = clamp(P.x, 260, 860); ty = 330; if (Math.abs(tx - n.x) < 60) tx = null; }
    else if (n.wait > 0) { n.wait -= dt; if (n.cone && n.wait > 0.4) n.targetAng = (n.targetAng ?? n.ang) + Math.sin(gameTime * 1.5) * dt * 0.8; }
    else { [tx, ty] = n.path[n.pi]; if (dist(n.x, n.y, tx, ty) < 3) { n.pi = (n.pi + 1) % n.path.length; n.wait = 1.2 + Math.random() * 2; tx = null; } }
  } else if (n.sweep) {
    n.idleT += dt; if (n.idleT > 2.6) { n.idleT = 0; n.targetAng = [Math.PI, Math.PI * 0.75, -Math.PI * 0.8][(Math.random() * 3) | 0]; }
  } else {
    // idle: face the player when close, otherwise glance around
    n.idleT -= dt;
    if (dist(n.x, n.y, P.x, P.y) < 130) n.dir = angToDir(Math.atan2(P.y - n.y, P.x - n.x));
    else if (n.idleT <= 0) { n.idleT = 2 + Math.random() * 3; n.dir = ['down', 'left', 'right', 'down'][(Math.random() * 4) | 0]; }
  }
  if (tx !== null) {
    const dx = tx - n.x, dy = ty - n.y, d = Math.hypot(dx, dy);
    const step0 = Math.min(d, speed * dt);
    // Walkers stop rather than walk into the player (chasing guards still close in).
    const blockedByPlayer = !n.chase && d > 0 && dist(n.x + dx / d * step0, n.y + dy / d * step0, P.x, P.y) < 22 &&
      dist(n.x + dx / d * step0, n.y + dy / d * step0, P.x, P.y) < dist(n.x, n.y, P.x, P.y);
    if (blockedByPlayer) { n.targetAng = Math.atan2(P.y - n.y, P.x - n.x); n.dir = angToDir(n.targetAng); }
    else if (d > 1) {
      const step = Math.min(d, speed * dt);
      n.x += dx / d * step; n.y += dy / d * step; n.moving = true;
      n.targetAng = Math.atan2(dy, dx); n.dir = angToDir(n.targetAng);
    }
  }
  if (n.targetAng !== undefined) n.ang += angDiff(n.targetAng, n.ang) * Math.min(1, dt * 5);
  if (n.cone) n.dir = angToDir(n.ang);
  if (n.moving) n.phase += dt * 8;

  if (n.cone && S.night && !S.modal) {
    const px = P.x, py = P.y - 18;
    const dx = px - n.x, dy = py - (n.y - 20), d = Math.hypot(dx, dy);
    const range = CONE_LEN * (P.sneak ? 0.6 : 1);
    const seen = d < 24 || (d < range && Math.abs(angDiff(Math.atan2(dy, dx), n.ang)) < CONE_HALF);
    n.heardCd = Math.max(0, (n.heardCd || 0) - dt);
    if (!seen && !n.chase && P.moving && !P.sneak && d < 120 && n.heardCd <= 0) {
      // Running footsteps carry: the guard stops and turns toward the sound.
      n.heardCd = 4; n.wait = Math.max(n.wait, 1.6); n.targetAng = Math.atan2(dy, dx);
      toast(`${n.name} heard footsteps…`, 'warn');
    }
    if (seen) {
      if (!n.chase) { Sound.alert(); toast(`${n.name} spotted you!`, 'bad'); }
      n.chase = true; n.lost = 0; n.targetAng = Math.atan2(dy, dx);
      addSuspicion(55 * dt, null, true);
      if (dist(n.x, n.y, P.x, P.y) < 20) endGame(S.betrayed && n.id !== 'james' ? 'caught_betrayal' : 'caught_spotted');
    } else if (n.chase) {
      n.lost += dt; if (n.lost > 2.2) { n.chase = false; toast(`${n.name} lost sight of you.`); }
    }
  }
}

// ============================================================================
// INTERACTIONS
// ============================================================================
const FLAVOR_CELLS = [
  'A man is doing push-ups and counting in Latin. He loses count at "septem" and starts over.',
  '"Psst. New guy. Don\'t eat the Thursday meatloaf. It\'s not meat. It\'s not even loaf."',
  'Someone has built a tiny chess set out of bread. It\'s very good. He does not look up.',
  '"You got gum? No? Then we got nothing to talk about." The inmate rolls over.',
];

function interactionsFor(room) {
  const list = [];
  const add = (x, y, label, act) => list.push({ x, y, label, act });
  if (room === 'cell') {
    add(392, 292, (S.stage >= 2 && planReady() && !S.night) ? 'Lie down and wait for lights-out' : 'Search the bunk', useBunk);
    add(606, 264, 'Search the desk', () => {
      if (!S.searched.desk) { S.searched.desk = true; giveItem('spoon'); narrate({ text: 'A bent spoon. Flat enough to turn a screw.' }); }
      else narrate({ text: 'A crossword. 12 across: "Way out (6)". Unsolved.' });
    });
    add(598, 318, 'Check the sink', () => {
      if (!S.searched.sink) { S.searched.sink = true; giveItem('cigarettes'); narrate({ text: 'Cigarettes, hidden behind the pipe. In here, that\'s money.' }); }
      else narrate({ text: 'The tap coughs out brown water, thinks about it, then stops.' });
    });
    add(598, 396, 'Inspect the toilet', () => narrate({ text: 'You consider the toilet. The toilet considers you. Nobody wins.' }));
    add(512, 214, 'Inspect the vent', useVent);
    add(420, 214, 'Read the scratches', () => narrate({ text: 'Hundreds of tally marks. Under them, carved small:\n"THEY KNOW I DON\'T BELONG HERE."' }));
  } else if (room === 'corridor') {
    if (!S.night) {
      add(100, 252, 'Look into Cell 13', () => narrate({ text: FLAVOR_CELLS[(Math.random() * FLAVOR_CELLS.length) | 0] }));
      add(340, 252, 'Look into Cell 15', () => narrate({ text: FLAVOR_CELLS[(Math.random() * FLAVOR_CELLS.length) | 0] }));
    }
    add(472, 252, 'Read the notice board', () => narrate({ title: 'NOTICE BOARD', text: 'YARD TIME 10:00 - 16:00.  LIGHTS OUT 22:00.\nMAINTENANCE: Generator test tonight 02:00. Expect a brief power interruption in Block C.\nJANITORIAL: Do NOT leave the cart unattended. (Again.)\nCHAPEL: Bingo is cancelled. Forever. You know why.' }));
    add(701, 252, 'Laundry door', useLaundryDoor);
    if (!has('wrench') && !S.flags.wrench_taken) add(567, 390, 'Search the janitor\'s cart', useCart);
  } else if (room === 'laundry') {
    if (!has('guard_jacket') && !S.flags.jacket_taken) add(600, 240, 'Take the guard jacket', useJacket);
    add(610, 342, 'Service exit', useServiceDoor);
    add(445, 285, 'Look at the washers', () => narrate({ text: 'One machine is labelled "OUT OF ORDER SINCE 2009". It is running.' }));
  } else if (room === 'yard') {
    add(880, 522, 'Inspect the drain grate', useDrain);
    add(300, 166, 'Climb the fence', useFence);
    add(452, 192, 'Shoot a hoop', () => { narrate({ text: Math.random() < 0.25 ? 'Swish. Nobody saw it. Of course nobody saw it.' : 'You shoot. You miss by a distance that is honestly impressive. Somewhere, Rick laughs.' }); });
  }
  for (const n of S.npcs) {
    if (n.talk) list.push({ x: n.x, y: n.y - 6, label: `Talk to ${n.name}`, act: () => openDialogue(n.talk), npc: n });
    else if (!S.night && n.id === 'brick') list.push({ x: n.x, y: n.y - 6, label: 'Talk to Brick', act: () => narrate({ text: 'Brick looks at you the way a dog looks at a sandwich. He cracks his knuckles, one at a time, all ten. Conversation over.' }), npc: n });
    else if (!S.night && n.id.startsWith('inmate')) list.push({ x: n.x, y: n.y - 6, label: 'Talk to inmate', act: () => narrate({ text: ['"Rick\'s the one who knows things. Don\'t waste his time."', '"Mike? Nice guy. Real nice. Too nice, if you ask me."', '"Officer James wrote me up for whistling. WHISTLING."', '"Twelve years and I still don\'t know what the Thursday meatloaf is."'][(Math.random() * 4) | 0] }), npc: n });
  }
  return list;
}

function useBunk() {
  if (S.stage >= 2 && planReady() && !S.night) {
    const routes = [];
    if (drainReady()) routes.push('the storm drain');
    if (laundryReady()) routes.push('the laundry exit');
    if (truthReady()) routes.push('Officer James\'s promise');
    narrate({
      title: 'LIGHTS OUT?',
      text: `You're holding on to ${routes.join(', ')}. The notice board said the generator test is tonight at 02:00. Once you lie down, there's no going back.`,
      choices: [
        { label: 'Wait for lights-out', fx: 'begins STAGE 3', act: startNight },
        { label: 'Not yet', act: () => {} },
      ],
    });
    return;
  }
  if (!S.searched.bunk) {
    S.searched.bunk = true; giveItem('note');
    narrate({ title: 'A NOTE IN THE MATTRESS', text: '"The old man in the yard knows the way out. Bring him smokes. Don\'t trust the one who smiles. -D"' });
  } else if (S.stage >= 2) narrate({ text: 'Not tired yet. You don\'t have a way out yet either.' });
  else narrate({ text: 'Lumpy. It smells like the last guy\'s regrets.' });
}

function useVent() {
  if (S.searched.vent) return narrate({ text: 'Empty now. Just dust and the faint sound of someone snoring three cells away.' });
  if (!has('spoon')) return narrate({ text: 'Screwed shut. There\'s paper inside. You need something flat.' });
  S.searched.vent = true; giveItem('case_file');
  Sound.sting();
  narrate({
    title: 'RELEASE AUTHORIZATION · INMATE #4471',
    text: 'Status: APPROVED. 23 days ago.\nStamped in red: HOLD - BY ORDER OF THE WARDEN.\n\nYou were supposed to be free.',
  });
}

function useCart() {
  const james = S.npcs.find((n) => n.id === 'james');
  S.flags.wrench_taken = true;
  giveItem('wrench');
  if (james && !S.night) {
    const dx = P.x - james.x, dy = P.y - james.y, d = Math.hypot(dx, dy);
    const facing = Math.cos(angDiff(Math.atan2(dy, dx), DIR_ANG[james.dir])) > 0.2;
    if (d < 320 && facing) {
      addSuspicion(20, 'James saw that');
      remember('james', 'Caught 4471 rummaging in the janitor\'s cart');
      pushEvent('Officer James caught 4471 messing with the janitor\'s cart');
      return narrate({ title: 'OFFICER JAMES', text: '"HEY. 4471. Hands off the cart."\nYou\'ve already palmed the wrench, but he\'s looking at you now. Really looking.' });
    }
  }
  narrate({ text: 'A heavy wrench. Nobody\'s watching. Into your waistband it goes.' });
}

function useLaundryDoor() {
  if (!has('keycard')) return narrate({ text: S.night ? 'The card reader glows on battery backup. Still locked. Still needs a card.' : 'A steel door. LAUNDRY - STAFF ONLY. The card reader blinks red at you, smugly.' });
  const james = S.npcs.find((n) => n.id === 'james');
  if (james && !S.night && dist(james.x, james.y, P.x, P.y) < 260) addSuspicion(10, 'James noticed');
  Sound.door();
  changeRoom('laundry', { x: 480, y: 452, dir: 'up' });
}

function useJacket() {
  S.flags.jacket_taken = true; giveItem('guard_jacket');
  narrate({ text: 'A staff jacket, a size too big, smelling of coffee and authority. You roll it up tight. In the dark, this could make you somebody else.' });
}

function useServiceDoor() {
  if (!S.night) return narrate({ title: 'SERVICE EXIT', text: 'Beyond this door: the staff car park and the gate. The alarm panel beside it glows a steady red. Not while the power\'s on.' });
  if (!has('guard_jacket')) return narrate({ title: 'SERVICE EXIT', text: 'The alarm panel is dead. The door gives. Outside, the staff gate is lit by a battery lamp and a bored officer. In prison greens you\'d be spotted in a heartbeat. You need to look like staff.' });
  endGame('escape_laundry');
}

function useDrain() {
  if (!S.night) {
    if (!S.flags.drain_route) return narrate({ text: 'An old iron storm grate. Somewhere far below, water gurgles. The bolts are rusted orange.' });
    return narrate({ title: 'THE DRAIN', text: 'Rick was right: the bolts are rusted solid, and the tower spotlight sweeps this corner every twenty seconds. Not in daylight. Not with the power on.' });
  }
  if (!has('wrench')) return narrate({ text: 'You pull at the bolts until your fingers bleed. They don\'t move. You need a wrench.' });
  if (!has('map_sketch')) {
    addHealth(-35, 'Lost in the tunnels');
    if (S.health <= 0) return endGame('caught_health');
    return endGame('escape_drain_lost');
  }
  endGame('escape_drain');
}

function useFence() {
  narrate({
    title: 'THE FENCE',
    text: S.night ? 'Razor wire, twelve feet up, and even with the power out the tower crew has flashlights.' : 'Twelve feet of chain-link and razor wire, in broad daylight, under an armed tower.',
    choices: [
      { label: 'Climb it anyway', fx: 'very risky', act: () => { addHealth(-30, 'Razor wire'); endGame('caught_fence'); } },
      { label: 'Back away slowly', act: () => {} },
    ],
  });
}

function giveItem(k) {
  if (has(k)) return;
  S.inventory.push(k); Sound.pickup();
  toast(`Found: ${ITEM_INFO[k].name}`);
  renderInventory(k);
  updateHUD();
}
function takeItem(k) {
  const i = S.inventory.indexOf(k); if (i < 0) return false;
  S.inventory.splice(i, 1); renderInventory(); updateHUD(); return true;
}

// ============================================================================
// STATS
// ============================================================================
function addSuspicion(v, why, silent) {
  if (!v) return;
  S.suspicion = clamp(S.suspicion + v, 0, 100);
  if (!silent) { toast(`${v > 0 ? '+' : ''}${Math.round(v)} Suspicion${why ? ' · ' + why : ''}`, v > 0 ? 'warn' : ''); flashStat('suspicion'); if (v >= 8) Sound.alert(); }
  updateHUD();
}
function addHealth(v, why) {
  if (!v) return;
  S.health = clamp(S.health + v, 0, 100);
  toast(`${v > 0 ? '+' : ''}${v} Health${why ? ' · ' + why : ''}`, v < 0 ? 'bad' : '');
  flashStat('health'); if (v < 0) { S.shake = 0.4; Sound.thud(); }
  updateHUD();
}
function addRapport(id, v) {
  if (!v) return;
  S.rapport[id] = clamp(S.rapport[id] + v, 0, 100);
  const label = id === 'james' ? 'respect' : 'trust';
  toast(`${NAMES[id]}: ${v > 0 ? '+' : ''}${v} ${label}`, v < 0 ? 'bad' : '');
  if (id !== 'james') flashStat('trust');
  if (D.open && D.id === id) $('dlgRap').style.width = S.rapport[id] + '%';
  updateHUD();
}

// ============================================================================
// EVENTS
// ============================================================================
function schedule(delay, fn) { S.timers.push({ t: delay, fn }); }

function onEnterRoom() {
  Sound.setAmbience(S.room, S.night);
  S.visited[S.room] = true;
  if (S.night) return;
  if (S.stage !== 2) return;
  if (S.room === 'yard') {
    if (!S.ev.brick) schedule(1.5, eventBrick);
    else if (S.met.rick && !S.ev.ricksick) schedule(2, eventRickSick);
  } else if (S.room === 'cell') {
    if (S.suspicion >= 50 && !S.ev.shakedown) schedule(0.6, eventShakedown);
    else if (!S.ev.mail) schedule(1, eventMail);
  } else if (S.room === 'corridor') {
    if (S.ev.brick && S.met.mike && !S.ev.package) schedule(1.2, eventPackage);
    else if (S.suspicion >= 35 && !S.ev.drill) schedule(1.5, eventDrill);
  }
}

function eventBrick() {
  if (S.room !== 'yard' || S.night) return;
  S.ev.brick = true;
  const choices = [
    { label: 'Stand your ground', fx: '−health, +respect', act: () => {
      addHealth(-20, 'Fight'); addRapport('rick', 10); addRapport('mike', 5); addSuspicion(8, 'Fighting');
      pushEvent('4471 fought Brick in the yard and didn\'t back down');
      remember('rick', 'Stood up to Brick in the yard instead of backing down');
      remember('james', 'Got into a fight with Brick in the yard');
      narrate({ text: 'He swings. You duck the first one and eat the second. But you don\'t go down, and you get one good shot in. Brick blinks, surprised, and walks off rubbing his jaw. Across the yard, Rick raises an eyebrow.' });
    } },
  ];
  if (has('cigarettes')) choices.push({ label: 'Hand over your cigarettes', fx: 'lose cigarettes', act: () => {
    takeItem('cigarettes'); addRapport('rick', -3);
    pushEvent('4471 paid Brick off with cigarettes');
    remember('rick', 'Paid Brick off with cigarettes. Smart or soft, hard to say.');
    narrate({ text: 'Brick pockets the pack, pats your cheek a little too hard, and wanders off. Your face is intact. Your wallet isn\'t.' });
  } });
  choices.push({ label: 'Walk away', fx: '−trust', act: () => {
    addRapport('rick', -5); addRapport('mike', -2);
    pushEvent('4471 backed down from Brick in the yard');
    remember('rick', 'Backed down when Brick came at him');
    narrate({ text: 'You turn your back and walk. Brick laughs, loud, so everyone hears. A few inmates laugh with him.' });
  } });
  choices.push({ label: 'Shout for a guard', fx: '−suspicion, big −trust', act: () => {
    addSuspicion(-10, 'Cooperative'); addRapport('rick', -15); addRapport('mike', -10); addRapport('james', 8);
    pushEvent('4471 called the guards on Brick in the yard');
    remember('rick', 'Called the guards on Brick. Snitch behaviour.');
    remember('mike', 'Yelled for the guards when Brick came at him');
    remember('james', '4471 reported an attempted assault in the yard');
    narrate({ text: '"GUARD!" Two officers drag Brick away. The whole yard goes quiet and looks at you. Nobody\'s going to forget that.' });
  } });
  narrate({ title: 'TROUBLE', text: 'A shadow falls over you. Brick: six-four, neck like a fire hydrant.\n"New fish. You\'re in my sun. Rent\'s due."', choices });
}

function eventShakedown() {
  if (S.room !== 'cell' || S.night) return;
  S.ev.shakedown = true;
  const contraband = ['wrench', 'keycard', 'guard_jacket', 'cigarettes'].filter(has);
  pushEvent('Guards tossed Cell 14 in a surprise search');
  if (!contraband.length) {
    addSuspicion(-15, 'Clean search');
    return narrate({ title: 'SHAKEDOWN', text: 'Two guards burst in and tear your cell apart. They find a spoon, a note, and nothing worth writing up. Officer James looks almost disappointed.' });
  }
  const item = contraband[0];
  narrate({
    title: 'SHAKEDOWN',
    text: `"Search! Against the wall, 4471!"\nYou've been drawing attention. Two guards tear the cell apart, and one of them finds your ${ITEM_INFO[item].name.toLowerCase()}.`,
    choices: [
      { label: 'Stay calm, let them take it', fx: `lose ${ITEM_INFO[item].name}, −suspicion`, act: () => { takeItem(item); addSuspicion(-15, 'Cooperative'); remember('james', `Confiscated a ${ITEM_INFO[item].name.toLowerCase()} from 4471's cell`); } },
      { label: 'Say it belongs to Mike', fx: 'keep it, Mike will hate you', act: () => {
        addSuspicion(-5); addRapport('mike', -30);
        remember('mike', '4471 tried to pin contraband on me during a shakedown');
        pushEvent('4471 told the guards his contraband belonged to Mike');
        narrate({ text: 'The guards exchange a look, shrug, and go to toss Mike\'s cell instead. Your item stays. Somewhere down the block, you hear Mike yelling your cell number.' });
      } },
      { label: 'Argue', fx: '−health, +suspicion', act: () => { takeItem(item); addHealth(-10, 'Roughed up'); addSuspicion(10, 'Mouthing off'); remember('james', '4471 got aggressive during a cell search'); } },
    ],
  });
}

function eventPackage() {
  if (S.room !== 'corridor' || S.night) return;
  S.ev.package = true;
  narrate({
    title: 'A FAVOUR',
    text: 'Mike falls into step beside you, all teeth. "Buddy! Pal! Tiny favour." He slips a folded envelope into your hand. "Get that to Rick\'s bunk for me. No peeking. Trust me, yeah?" He\'s gone before you can answer.',
    choices: [
      { label: 'Deliver it, no questions', fx: '+Mike, +suspicion', act: () => { addRapport('mike', 12); addSuspicion(8, 'Passing packages'); remember('mike', 'Ran a package for me without asking questions'); pushEvent('4471 has been running errands for Mike'); } },
      { label: 'Peek inside', fx: '???', act: () => {
        S.flags.saw_mike_note = true; addRapport('mike', -4);
        remember('mike', 'Probably opened the envelope I gave him');
        narrate({ title: 'THE ENVELOPE', text: 'Inside, a single line in Mike\'s handwriting, addressed to nobody at Rick\'s bunk at all:\n"W - New kid in 14 asking questions. Will report. - M"\n\nIt was never for Rick. It was a test of whether you\'d open it - and a draft of a message to someone called W.' });
      } },
      { label: 'Hand it back', fx: '−Mike', act: () => { addRapport('mike', -8); remember('mike', 'Refused to do me a favour'); } },
    ],
  });
}

function eventRickSick() {
  if (S.room !== 'yard' || S.night) return;
  S.ev.ricksick = true;
  narrate({
    title: 'THE OLD MAN',
    text: 'Rick is bent double on the bench, coughing hard into his sleeve, grey in the face. The other inmates keep their distance. Nobody wants to be seen caring.',
    choices: [
      { label: 'Help him to the infirmary', fx: '+Rick, +suspicion', act: () => {
        addRapport('rick', 15); addSuspicion(5, 'Out of place');
        remember('rick', 'Got me to the infirmary when I was sick and nobody else would');
        pushEvent('4471 walked Rick to the infirmary');
        narrate({ text: 'You get his arm over your shoulder and walk him across the yard. Halfway there he mutters, "Tell anyone about this and I\'ll deny it." At the infirmary door he grips your shoulder once, hard.' });
      } },
      { label: 'Sit with him until it passes', fx: '+Rick', act: () => {
        addRapport('rick', 8);
        remember('rick', 'Sat with me while I coughed my lungs out');
        narrate({ text: 'You sit. You say nothing. Eventually the coughing stops. "Twelve years," Rick wheezes, "and the food\'s still the thing most likely to kill me."' });
      } },
      { label: 'Not your problem', fx: '−Rick', act: () => {
        addRapport('rick', -8);
        remember('rick', 'Walked right past me when I was sick');
        narrate({ text: 'You keep walking. Behind you, the coughing goes on for a long time.' });
      } },
    ],
  });
}

function eventMail() {
  if (S.room !== 'cell' || S.night) return;
  S.ev.mail = true; S.flags.letter = true;
  addHealth(10, 'Hope');
  narrate({
    title: 'MAIL CALL',
    text: 'A letter slides under the bars. Your sister\'s handwriting.\n"We know you didn\'t do it. Mr. Okafor, your lawyer, swears the appeal went through MONTHS ago, but the prison says they have "no record". Something is wrong in that place. Hold on."' +
      (has('case_file') ? '\n\nYou look at the release page in your pocket. They do have a record. Someone buried it.' : '\n\nP.S. "The man who had your cell before wrote to us once. Just three words: CHECK THE VENT. We thought it was a joke."'),
  });
}

function eventDrill() {
  if (S.room !== 'corridor' || S.night) return;
  S.ev.drill = true;
  Sound.alert();
  narrate({
    title: 'LOCKDOWN DRILL',
    text: 'A klaxon howls. Red lights. "LOCKDOWN DRILL! ALL INMATES FACE THE WALL, HANDS WHERE I CAN SEE THEM!"\nOfficer James is watching you in particular.',
    choices: [
      { label: 'Face the wall, hands up, fast', fx: '−suspicion', act: () => { addSuspicion(-8, 'Model inmate'); addRapport('james', 5); remember('james', '4471 complied quickly during the lockdown drill'); } },
      { label: 'Take your sweet time', fx: '+Mike, +suspicion', act: () => { addSuspicion(6, 'Dragging feet'); addRapport('mike', 5); addRapport('rick', 2); remember('mike', 'Took his sweet time in the lockdown drill. Respect.'); remember('james', '4471 dragged his feet in the lockdown drill'); } },
      { label: 'Sneak a look at the guard roster on the wall', fx: 'risky', act: () => {
        if (Math.random() < 0.55) {
          S.flags.roster = true; S.nightBonus = 30;
          toast('Lead: the generator test runs long. +30s at night', 'warn'); Sound.good();
          narrate({ text: 'While everyone stares at the wall, your eyes slide to the duty roster. Scrawled at the bottom: "Gen test 02:00 - est. 3 min. Backup is SLOW, call maintenance." You\'ll have longer in the dark than they think.' });
        } else {
          addSuspicion(15, 'Caught looking'); remember('james', 'Caught 4471 reading the guard roster during a drill');
          narrate({ text: '"EYES ON THE WALL, 4471!" James is right behind you. He writes something down. It isn\'t a compliment.' });
        }
      } },
    ],
  });
}

// James stops you for questioning when he's suspicious.
function checkJamesStop(dt) {
  if (S.night || S.room !== 'corridor' || S.modal || S.transitioning || S.ended) return;
  S.jamesStopCd -= dt;
  if (S.jamesStopCd > 0 || S.suspicion < 45) return;
  const j = S.npcs.find((n) => n.id === 'james');
  if (!j || dist(j.x, j.y, P.x, P.y) > 130) return;
  S.jamesStopCd = 80;
  Sound.alert(); toast('Officer James stops you for questioning.', 'warn');
  pushEvent('Officer James stopped 4471 for questioning in the corridor');
  openDialogue('james', `(Officer James steps into your path and stops you for questioning. You are deeply suspicious of inmate 4471 (suspicion ${Math.round(S.suspicion)}/100). Demand to know what they're up to. If their answers are calm and believable, ease off; if they're evasive, lying or hostile, get more suspicious.)`);
}

// ============================================================================
// JOURNAL
// ============================================================================
function openJournal() {
  if (screen !== 'play' || S.modal || S.ended) return;
  S.modal = 'journal'; keys.clear();
  const tick = (done, text, opt) => `<li class="${done ? 'done' : ''} ${opt ? 'opt' : ''}">${escapeHTML(text)}</li>`;
  const route = (title, known, ready, items, unknownText) => known
    ? `<div class="route ${ready ? 'ready' : ''}"><h3>${title}${ready ? '<span class="tag">READY</span>' : ''}</h3><ul>${items.join('')}</ul></div>`
    : `<div class="route unknown"><h3>???</h3><ul><li>${escapeHTML(unknownText)}</li></ul></div>`;
  $('jRoutes').innerHTML = [
    route('THE DRAIN', S.flags.drain_route || has('note'), drainReady(), [
      tick(S.flags.drain_route, 'Learn the way out (ask Rick)'),
      tick(has('wrench'), 'Something to turn rusted bolts'),
      tick(has('map_sketch'), "Rick's tunnel map (optional)", true),
    ], 'Someone in the yard knows the old ways out.'),
    route('THE LAUNDRY', has('keycard') || S.flags.laundry_route || S.met.mike, laundryReady() && has('guard_jacket'), [
      tick(has('keycard'), 'A staff keycard (Mike has one)'),
      tick(has('guard_jacket'), 'A disguise (laundry room)'),
      tick(S.flags.laundry_route, 'Know about the service exit', true),
    ], 'A fixer in the yard can get things.'),
    route('THE TRUTH', has('case_file') || S.flags.letter, truthReady(), [
      tick(has('case_file'), 'Proof (something hidden in your cell)'),
      tick(S.flags.check_file, 'A guard who believes you'),
    ], 'Something about your sentence doesn\'t add up.'),
  ].join('');
  $('jPeople').innerHTML = ['rick', 'mike', 'james'].map((id) => {
    const mems = S.memories[id].slice(-5);
    const warns = [];
    if (id === 'mike' && (S.flags.mike_warning || S.flags.saw_mike_note) && !S.flags.confession) warns.push('⚠ Might be reporting to the warden.');
    if (id === 'mike' && S.flags.mike_knows_plan) warns.push('⚠ Mike knows your escape plan.');
    if (id === 'mike' && S.flags.confession) warns.push('✓ Confessed. Says he won\'t sell you out.');
    if (id === 'james' && S.flags.james_hint) warns.push('Hates the warden.');
    return `<div class="person"><div class="person-top"><canvas width="88" height="88" data-who="${id}"></canvas><div style="flex:1">
      <div class="pn">${NAMES[id].toUpperCase()}</div><div class="pm">${id === 'james' ? 'RESPECT' : 'TRUST'} ${S.rapport[id]} · ${S.met[id] ? (S.mood[id] || 'neutral').toUpperCase() : 'NOT MET'}</div>
      <div class="rap"><i style="width:${S.rapport[id]}%"></i></div></div></div>
      ${mems.length ? '<ul>' + mems.map((m) => `<li>${escapeHTML(m)}</li>`).join('') + '</ul>' : '<div class="none">Nothing yet. Go talk to them.</div>'}
      ${warns.map((w) => `<div class="warn">${escapeHTML(w)}</div>`).join('')}</div>`;
  }).join('');
  document.querySelectorAll('#jPeople canvas').forEach((cv) => {
    const c = cv.getContext('2d'); const g = c.createRadialGradient(44, 34, 6, 44, 44, 60); g.addColorStop(0, '#3a443b'); g.addColorStop(1, '#151816');
    c.fillStyle = g; c.fillRect(0, 0, 88, 88); c.translate(44, 118); c.scale(1.9, 1.9); drawPerson(c, 0, 0, 'down', 0, false, LOOKS[cv.dataset.who], 0);
  });
  const clues = [];
  if (has('note') || S.searched.bunk) clues.push('Bunk note: "The old man in the yard knows every way in and out. Bring him smokes. Don\'t trust the one who smiles too much. -D"');
  if (has('case_file') || S.searched.vent) clues.push('Release page: inmate #4471, conviction vacated, release APPROVED 23 days ago. Stamped HOLD - BY ORDER OF THE WARDEN.');
  if (S.flags.letter) clues.push('Letter from your sister: your lawyer says the appeal went through months ago. The prison claims "no record".');
  if (S.flags.saw_mike_note) clues.push('Mike\'s envelope: "W - New kid in 14 asking questions. Will report. - M"');
  if (S.flags.roster) clues.push('Guard roster: the generator test runs long. You\'ll have extra time in the dark.');
  for (const k of ['james_hint', 'drain_route', 'mike_warning', 'laundry_route', 'confession', 'check_file']) if (S.flags[k]) clues.push(REVEAL_TEXT[k]);
  if (S.searched.desk) clues.push('Notice board: generator test tonight at 02:00, brief power interruption in Block C.');
  $('jClues').innerHTML = clues.length ? clues.map((c) => `<div class="clue">${escapeHTML(c)}</div>`).join('') : '<div class="none">No clues yet. Search everything.</div>';
  show('journal', true);
}
function closeJournal() { show('journal', false); if (S && S.modal === 'journal') S.modal = null; }

// ============================================================================
// SAVE / CONTINUE
// ============================================================================
const SAVE_KEY = 'the-escape-save-v1';
function saveGame() {
  if (!S || S.ended || screen !== 'play' || S.transitioning) return;
  try {
    const { npcs, particles, timers, modal, banner, transitioning, ...rest } = S;
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...rest, elapsed: performance.now() - S.startedAt }));
  } catch { /* storage full or disabled: play on without saving */ }
}
function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch {} }
function loadSave() { try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; } }

// ============================================================================
// CONTROL HINTS
// ============================================================================
let hintUntil = 0;
function showHint(html, secs) { $('hint').innerHTML = html; $('hint').classList.remove('hidden'); hintUntil = gameTime + secs; }
let hintIsIntro = false;
function updateHint() {
  if ($('hint').classList.contains('hidden')) return;
  if (gameTime > hintUntil || (hintIsIntro && S.moved && S.interacted)) { $('hint').classList.add('hidden'); hintIsIntro = false; }
}

// ============================================================================
// NIGHT (STAGE 3)
// ============================================================================
function startNight() {
  S.stage = 3; S.night = true; S.nightUnlocked = true; S.nightTimer = NIGHT_SECONDS + (S.nightBonus || 0);
  S.betrayed = !!S.flags.mike_knows_plan && S.rapport.mike < 60 && !S.flags.confession;
  fadeTo(() => {
    S.room = 'cell'; Object.assign(P, { x: 480, y: 330, dir: 'down' });
    spawnNPCs(); onEnterRoom(); updateHUD();
    banner('STAGE 3 · ESCAPE', 'The power\'s out. Run.');
    Sound.sting();
    narrate({
      title: '02:00 · LIGHTS OUT',
      text: 'Hours pass in the dark. At 02:00 the building\'s hum dies mid-breath. Generator test. Every cell lock in Block C clunks open at once - fire code.\nRed emergency lights. Distant shouting. Somewhere, a guard swearing at a radio.' +
        (S.betrayed ? '\n\nThen, under it all, more boots than there should be. Heading for exactly where you planned to go. Someone talked.' : ''),
      onClose: () => { showHint(isTouch ? 'Tap <kbd>SNEAK</kbd> to move quietly · guards hear running' : 'Hold <kbd>Shift</kbd> to sneak · guards hear running · stay out of the beams', 10); if (truthReady()) schedule(0.8, eventJamesTruth); },
    });
  });
}

function eventJamesTruth() {
  narrate({
    title: 'OFFICER JAMES',
    text: 'A flashlight stops at your door. Officer James, alone, tie loosened, a folder under his arm.\n"I checked, 4471. It\'s real. The state vacated your conviction four months ago. The warden buried it - yours and six others. Head-count money." He swallows. "There are investigators upstairs right now. Walk out with me. Front door. No running."',
    choices: [
      { label: 'Walk out with James', fx: 'trust the guard', act: () => endGame('twist') },
      { label: 'You don\'t trust him. Run.', fx: 'go it alone', act: () => {
        remember('james', '4471 refused to walk out with me');
        narrate({ text: '"Your call," he says quietly, and switches off the flashlight. "I didn\'t see you." His footsteps fade.' });
      } },
    ],
  });
}

// ============================================================================
// ENDINGS
// ============================================================================
const ENDINGS = {
  escape_drain: { cls: 'win', kicker: 'ENDING 1 · SUCCESSFUL ESCAPE', title: 'ESCAPED', text: 'The last bolt screams and gives. You drop into black water and crawl, following Rick\'s pencil lines through the dark, left, left, right, until the tunnel opens onto the river and a sky full of stars. Behind you, Greyhollow\'s lights flicker back on over an empty Cell 14.' },
  escape_drain_lost: { cls: 'win', kicker: 'ENDING 1 · SUCCESSFUL ESCAPE', title: 'ESCAPED', text: 'The bolts give and you drop into the dark with no map. You crawl for hours, lost, cut, freezing, twice doubling back on your own tracks, until you smell the river. You come out at dawn, bleeding and free.' },
  escape_laundry: { cls: 'win', kicker: 'ENDING 1 · SUCCESSFUL ESCAPE', title: 'ESCAPED', text: 'Staff jacket on, head down, you push through the dead service door into the car park. The gate officer squints at the shape of a uniform and waves. You wave back. Twenty-five years, walked off in ninety seconds.' },
  caught_suspicion: { cls: 'lose', kicker: 'ENDING 2 · CAUGHT', title: 'CAUGHT', text: 'Officer James has seen enough. At 06:00 the door opens on four guards and a transfer order: maximum security, solitary, indefinitely. Every question you asked is in his report, in neat block capitals.' },
  caught_spotted: { cls: 'lose', kicker: 'ENDING 2 · CAUGHT', title: 'CAUGHT', text: 'A flashlight finds you. Then another. Then a knee in your back and the cold click of cuffs. When the power comes back on, you\'re already on your way to solitary.' },
  caught_betrayal: { cls: 'lose', kicker: 'ENDING 2 · CAUGHT', title: 'BETRAYED', text: 'They were waiting exactly where you planned to go. As they march you past Block C in cuffs, you see Mike at his bars. For once, he isn\'t smiling. He just looks away.' },
  caught_time: { cls: 'lose', kicker: 'ENDING 2 · CAUGHT', title: 'TOO LATE', text: 'The hum returns. Every lock in Block C slams shut at once, and the window closes with them. By morning, the guards have found the cell door you left open, and they know.' },
  caught_health: { cls: 'lose', kicker: 'ENDING 2 · CAUGHT', title: 'CAUGHT', text: 'Your legs give out. You wake up in the infirmary, cuffed to the bed rail, a guard reading a newspaper in the corner. Escape plans don\'t survive the infirmary.' },
  caught_fence: { cls: 'lose', kicker: 'ENDING 2 · CAUGHT', title: 'CAUGHT', text: 'You get one hand over the razor wire before the tower spots you. The warning shot is the loudest sound you\'ve ever heard. You let go. You\'ll be hearing it in solitary for a long time.' },
  twist: { cls: 'twist', kicker: 'ENDING 3 · UNEXPECTED TWIST', title: 'THE TRUTH', text: 'James walks you past the dark control room, where two state investigators are already boxing up the warden\'s files. Your conviction was overturned months ago; the warden kept you, and six others, to keep his head-count and his funding up. At 03:40, inmate #4471 walks out the front gate. Not escaped. Released.' },
};

function endGame(key) {
  if (S.ended) return;
  S.ended = true;
  clearSave();
  if (D.open) closeDialogue(true);
  hideNarration();
  const e = ENDINGS[key];
  setTimeout(() => {
    screen = 'ending';
    $('hud').classList.add('hidden'); $('touch').classList.add('hidden');
    const el = $('ending'); el.className = 'screen ' + e.cls;
    $('endKicker').textContent = e.kicker; $('endTitle').textContent = e.title; $('endText').textContent = e.text;
    const mins = Math.max(1, Math.round((performance.now() - S.startedAt) / 60000));
    $('endStats').innerHTML = `<span>TIME <b>${mins} min</b></span><span>HEALTH <b>${Math.round(S.health)}</b></span><span>TRUST <b>${trust()}</b></span><span>SUSPICION <b>${Math.round(S.suspicion)}</b></span><span>CONVERSATIONS <b>${S.convos}</b></span>`;
    $('endEpilogue').textContent = 'The narrator is writing your epilogue…';
    e.cls === 'lose' ? Sound.bad() : Sound.sting();
    fetchEpilogue(key, e);
  }, 900);
}

async function fetchEpilogue(key, e) {
  const summary = [
    `Ending: ${e.title} (${key}) - ${e.text}`,
    `Final stats: health ${Math.round(S.health)}, guard suspicion ${Math.round(S.suspicion)}, Rick's trust ${S.rapport.rick}, Mike's trust ${S.rapport.mike}, Officer James's respect ${S.rapport.james}.`,
    `Items carried: ${S.inventory.map((k) => ITEM_INFO[k].name).join(', ') || 'none'}.`,
    `Story flags: ${Object.keys(S.flags).filter((k) => S.flags[k]).join(', ') || 'none'}. Mike was told the plan: ${!!S.flags.mike_knows_plan}. Mike betrayed the player: ${S.betrayed}.`,
    `Prison events: ${S.events.join('; ') || 'none'}.`,
    `Rick remembers: ${S.memories.rick.slice(-4).join('; ') || 'little'}.`,
    `Mike remembers: ${S.memories.mike.slice(-4).join('; ') || 'little'}.`,
    `James remembers: ${S.memories.james.slice(-4).join('; ') || 'little'}.`,
  ].join('\n');
  try {
    const res = await fetch('/api/epilogue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ summary }) });
    const body = await res.json().catch(() => null);
    if (screen !== 'ending') return;
    typeInto($('endEpilogue'), res.ok && body?.text ? body.text : OFFLINE.epilogue(key), 18);
  } catch { if (screen === 'ending') typeInto($('endEpilogue'), OFFLINE.epilogue(key), 18); }
}

function typeInto(el, text, cps = 40) {
  el.textContent = ''; let i = 0;
  const iv = setInterval(() => { i += 2; el.textContent = text.slice(0, i); if (i >= text.length) clearInterval(iv); }, 1000 / cps);
}

// ============================================================================
// ROOM TRANSITIONS
// ============================================================================
function fadeTo(fn) {
  S.transitioning = true; $('fade').classList.add('on');
  setTimeout(() => { fn(); $('fade').classList.remove('on'); setTimeout(() => { S.transitioning = false; }, 250); }, 380);
}
function changeRoom(to, spawn) {
  if (S.transitioning) return;
  Sound.door();
  fadeTo(() => {
    S.room = to; Object.assign(P, { x: spawn.x, y: spawn.y, dir: spawn.dir || P.dir });
    S.particles = []; spawnNPCs(); onEnterRoom(); updateHUD(); saveGame();
  });
}

// ============================================================================
// PLAYER
// ============================================================================
function collides(x, y) {
  const room = ROOMS[S.room];
  const bx = x - 8, by = y - 6, bw = 16, bh = 8;
  for (const c of room.colliders) if (bx < c.x + c.w && bx + bw > c.x && by < c.y + c.h && by + bh > c.y) return true;
  // NPCs only block movement *toward* them, so a character who walks into you can never trap you.
  for (const n of S.npcs) {
    const r = 15 * (n.look.scale || 1), d = dist(x, y, n.x, n.y);
    if (d < r && d < dist(P.x, P.y, n.x, n.y)) return true;
  }
  return false;
}
function staticBlocked(x, y) {
  const bx = x - 8, by = y - 6, bw = 16, bh = 8;
  return ROOMS[S.room].colliders.some((c) => bx < c.x + c.w && bx + bw > c.x && by < c.y + c.h && by + bh > c.y);
}
// Safety net: if the player ever ends up inside a wall, nudge them to the nearest free spot.
function unstick() {
  if (!staticBlocked(P.x, P.y)) return;
  for (let r = 4; r <= 160; r += 4) for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
    const x = P.x + Math.cos(a) * r, y = P.y + Math.sin(a) * r;
    if (!staticBlocked(x, y)) { P.x = x; P.y = y; return; }
  }
}
function updatePlayer(dt) {
  let vx = 0, vy = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) vx -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) vx += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) vy -= 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) vy += 1;
  vx += touchVec.x; vy += touchVec.y;
  const m = Math.hypot(vx, vy);
  P.sneak = keys.has('ShiftLeft') || keys.has('ShiftRight') || touchSneak;
  P.moving = m > 0.15 && !S.modal && !S.transitioning;
  if (!P.moving) return;
  S.moved = true;
  vx /= Math.max(1, m); vy /= Math.max(1, m);
  const sp = (P.sneak ? 75 : 150) * dt;
  const nx = P.x + vx * sp, ny = P.y + vy * sp;
  if (!collides(nx, P.y)) P.x = nx;
  if (!collides(P.x, ny)) P.y = ny;
  P.dir = Math.abs(vx) > Math.abs(vy) ? (vx > 0 ? 'right' : 'left') : (vy > 0 ? 'down' : 'up');
  P.phase += dt * 10;
  P.stepT -= dt; if (P.stepT <= 0) { P.stepT = P.sneak ? 0.55 : 0.3; if (!P.sneak) Sound.step(); }
  for (const e of ROOMS[S.room].exits) {
    if (P.x > e.x && P.x < e.x + e.w && P.y > e.y && P.y < e.y + e.h) { changeRoom(e.to, e.spawn); break; }
  }
}

let currentTarget = null;
function updateTarget() {
  currentTarget = null;
  if (S.modal || S.transitioning) { $('prompt').classList.add('hidden'); return; }
  let best = 48;
  for (const it of interactionsFor(S.room)) {
    const d = dist(P.x, P.y - 8, it.x, it.y);
    if (d < best) { best = d; currentTarget = it; }
  }
  const pr = $('prompt');
  if (currentTarget) { pr.innerHTML = `<kbd>E</kbd>${currentTarget.label}`; pr.classList.remove('hidden'); }
  else pr.classList.add('hidden');
}
function interact() {
  if (screen !== 'play') return;
  if (S.modal === 'nar') return narrationKey();
  if (S.modal || !currentTarget || S.interactCd > 0) return;
  S.interactCd = 0.35; S.interacted = true;
  currentTarget.act();
}

// ============================================================================
// UI: HUD, toasts, inventory, banner, objective
// ============================================================================
function updateHUD() {
  if (!S) return;
  const set = (k, v) => { const el = document.querySelector(`.stat[data-stat=${k}]`); el.querySelector('i').style.width = v + '%'; el.querySelector('b').textContent = Math.round(v); };
  set('health', S.health); set('trust', trust()); set('suspicion', S.suspicion);
  const susp = document.querySelector('.stat[data-stat=suspicion] i');
  susp.style.background = S.suspicion >= 70 ? 'var(--red)' : 'var(--amber)';
  $('stageName').textContent = `STAGE ${S.stage} · ${STAGES[S.stage]}`;
  $('roomName').textContent = ROOMS[S.room].name;
  $('nightTimer').classList.toggle('hidden', !S.night);
  updateObjective();
}
function flashStat(k) { const el = document.querySelector(`.stat[data-stat=${k}]`); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }

function toast(text, cls = '') {
  const t = document.createElement('div'); t.className = 'toast ' + cls; t.textContent = text;
  $('toasts').appendChild(t); setTimeout(() => t.remove(), 3800);
  while ($('toasts').children.length > 6) $('toasts').firstChild.remove();
}

function renderInventory(newKey) {
  const inv = $('inventory'); inv.innerHTML = '<div class="inv-label">ITEMS</div>';
  const n = Math.max(6, S.inventory.length);
  for (let i = 0; i < n; i++) {
    const k = S.inventory[i]; const slot = document.createElement('div'); slot.className = 'slot';
    if (k) {
      const cv = document.createElement('canvas'); cv.width = 76; cv.height = 76;
      const c = cv.getContext('2d'); c.scale(2, 2); drawItemIcon(c, k);
      slot.appendChild(cv);
      const tip = document.createElement('div'); tip.className = 'tip'; tip.textContent = `${ITEM_INFO[k].name} · ${ITEM_INFO[k].desc}`; slot.appendChild(tip);
      if (k === newKey) slot.classList.add('new');
    }
    inv.appendChild(slot);
  }
}

function banner(text, sub) { S.banner = { text, sub, t: 0 }; }

let lastObjective = '';
function objective() {
  if (S.night) {
    const r = [];
    if (S.flags.drain_route && has('wrench')) r.push('the yard drain');
    if (has('keycard') && has('guard_jacket')) r.push('the laundry service exit');
    else if (has('keycard')) r.push('the laundry (grab the guard jacket)');
    return { title: 'Escape before the power returns', text: r.length ? `Get to ${r.join(' or ')}.\nStay out of flashlight beams.` : 'You have no way out. Get back to your cell before the locks return.' };
  }
  if (S.stage === 1) {
    const found = ['note', 'cigarettes', 'spoon'].filter(has).length;
    if (found < 2 && !S.visited.corridor) return { title: 'Search your cell', text: `${found} / 3 found` };
    if (!S.visited.yard) return { title: 'Find the yard', text: 'Out the door, then east.' };
    const who = [!S.met.rick && 'Rick', !S.met.mike && 'Mike'].filter(Boolean);
    return { title: `Talk to ${who.join(' and ')}`, text: 'Type anything. They\'re listening.' };
  }
  if (planReady()) return { title: 'Wait for lights-out', text: 'You have a way out. Lie on your bunk.' };
  const hints = [];
  if (!S.flags.check_file && has('case_file')) hints.push(S.suspicion <= 40 ? '• Show Officer James the release page. Stay calm.' : '• Officer James might read the release page, but he\'s too suspicious of you now (≤40).');
  if (!S.flags.drain_route) hints.push(`• Earn Rick's trust. He knows the old ways out. (${S.rapport.rick}/40)`);
  else if (!has('wrench')) hints.push('• Find a wrench for the drain bolts. Janitor\'s cart?');
  else if (!has('map_sketch')) hints.push('• Optional: ask Rick to sketch the tunnels.');
  if (!has('keycard')) hints.push('• Mike can get things. At a price.');
  else if (!S.flags.laundry_route && !has('guard_jacket')) hints.push('• Your keycard opens the laundry. What\'s in there?');
  if (!has('case_file') && !S.searched.vent) hints.push('• There\'s still something in your cell.');
  return { title: 'Find a way out', text: hints.slice(0, 2).join('\n') };
}
function updateObjective() {
  const o = objective(); const key = o.title + o.text;
  if (key === lastObjective) return;
  const isNew = lastObjective.split('\n')[0] !== key.split('\n')[0] && !lastObjective.startsWith(o.title);
  lastObjective = key;
  $('objTitle').textContent = o.title; $('objText').textContent = o.text;
  if (isNew) { const el = $('objective'); el.classList.remove('updated'); void el.offsetWidth; el.classList.add('updated'); }
}

// ============================================================================
// NARRATION
// ============================================================================
let NAR = null; const narQueue = [];
function narrate(opts) {
  if (NAR) { narQueue.push(opts); return; }
  NAR = { ...opts, shown: 0, acc: 0 };
  S.modal = 'nar';
  $('narTitle').textContent = opts.title || '';
  $('narText').textContent = '';
  const ch = $('narChoices'); ch.innerHTML = '';
  $('narHint').textContent = opts.choices ? '' : '[E] continue';
  $('narration').classList.remove('hidden');
}
function revealChoices() {
  if (!NAR || !NAR.choices || $('narChoices').children.length) return;
  NAR.choices.forEach((c, i) => {
    const b = document.createElement('button');
    b.innerHTML = `<span class="k">${i + 1}</span>${escapeHTML(c.label)}${c.fx ? `<span class="fx">(${escapeHTML(c.fx)})</span>` : ''}`;
    b.onclick = () => chooseNarration(i);
    $('narChoices').appendChild(b);
  });
}
function narrationKey() {
  if (!NAR) return;
  if (NAR.shown < NAR.text.length) { NAR.shown = NAR.text.length; $('narText').textContent = NAR.text; revealChoices(); return; }
  if (!NAR.choices) closeNarration();
}
function chooseNarration(i) {
  if (!NAR || !NAR.choices || !NAR.choices[i]) return;
  const c = NAR.choices[i]; closeNarration(true); c.act();
}
function closeNarration(skipCb) {
  const cb = NAR && NAR.onClose;
  hideNarration();
  if (!skipCb && cb) cb();
  if (!NAR && narQueue.length) narrate(narQueue.shift());
}
function hideNarration() { NAR = null; $('narration').classList.add('hidden'); if (S && S.modal === 'nar') S.modal = null; }
function updateNarration(dt) {
  if (!NAR || NAR.shown >= NAR.text.length) return;
  NAR.acc += dt * 90;
  const n = Math.floor(NAR.acc); if (n <= 0) return;
  NAR.acc -= n; NAR.shown = Math.min(NAR.text.length, NAR.shown + n);
  $('narText').textContent = NAR.text.slice(0, NAR.shown);
  if (Math.random() < 0.3) Sound.blip();
  if (NAR.shown >= NAR.text.length) revealChoices();
}

// ============================================================================
// DIALOGUE + AI
// ============================================================================
const D = { open: false, id: null, busy: false, closing: null };
function escapeHTML(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function fmtReply(s) { return escapeHTML(s).replace(/\*([^*]+)\*/g, '<em>*$1*</em>'); }

function drawPortrait(id) {
  const c = $('portrait').getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, 128, 128);
  const g = c.createRadialGradient(64, 50, 10, 64, 64, 90); g.addColorStop(0, '#3a443b'); g.addColorStop(1, '#151816');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  c.translate(64, 168); c.scale(2.7, 2.7);
  drawPerson(c, 0, 0, 'down', 0, false, LOOKS[id], 0);
}

function openDialogue(id, customOpener) {
  D.open = true; D.id = id; S.modal = 'dialogue';
  D.interrogation = !!customOpener; D.userMsgs = 0;
  keys.clear();
  $('dlgName').textContent = NAMES[id].toUpperCase();
  $('dlgRole').textContent = ROLES[id];
  $('dlgRapLabel').textContent = id === 'james' ? 'RESPECT' : 'TRUST';
  $('dlgRap').style.width = S.rapport[id] + '%';
  setMood('neutral');
  drawPortrait(id);
  const log = $('dlgLog'); log.innerHTML = '';
  // show the last few exchanges so earlier conversations stay visible
  const past = S.chats[id].slice(-6);
  for (const m of past) {
    if (m.role === 'user' && m.content.startsWith('(')) continue;
    if (m.role === 'user') addMsg('you', 'YOU', escapeHTML(m.content), true);
    else addMsg('npc', NAMES[id].toUpperCase(), fmtReply(m.content), true);
  }
  if (past.length) addMsg('sys', '', '— earlier —');
  $('dialogue').classList.remove('hidden');
  renderChips();
  setTimeout(() => $('dlgInput').focus(), 50);
  const first = !S.chats[id].length;
  const opener = customOpener ? customOpener : first ? '(The new inmate, #4471, walks up to you for the first time.)'
    : S.night ? '(Approaches you in the dark.)' : '(Comes back over to talk to you again.)';
  aiChat(id, opener, false);
}

function closeDialogue(force) {
  if (!D.open) return;
  D.open = false; clearTimeout(D.closing);
  $('dialogue').classList.add('hidden');
  $('dlgInput').blur();
  if (S.modal === 'dialogue') S.modal = null;
  S.interactCd = 0.4;
  if (D.interrogation && D.userMsgs === 0 && !force && !S.ended) {
    addSuspicion(6, 'Walked away from James');
    remember('james', '4471 walked away in the middle of being questioned');
  }
  D.interrogation = false;
  checkStage();
  saveGame();
}

function setMood(m) { const el = $('dlgMood'); el.textContent = m; el.className = 'mood ' + m; }
function addMsg(cls, who, html, old) {
  const d = document.createElement('div'); d.className = 'msg ' + cls;
  if (old) d.style.opacity = 0.55;
  d.innerHTML = (who ? `<span class="who">${who}</span>` : '') + `<span class="body">${html}</span>`;
  $('dlgLog').appendChild(d); $('dlgLog').scrollTop = 1e6; return d;
}
function sysMsg(text, retry) {
  const d = addMsg('sys', '', escapeHTML(text));
  if (retry) { const b = document.createElement('button'); b.textContent = 'RETRY'; b.onclick = () => { b.remove(); retry(); }; d.querySelector('.body').appendChild(b); }
}
function typeReply(id, text) {
  const d = addMsg('npc', NAMES[id].toUpperCase(), '');
  const body = d.querySelector('.body'); let i = 0;
  return new Promise((res) => {
    const iv = setInterval(() => {
      i = Math.min(text.length, i + 2);
      body.innerHTML = fmtReply(text.slice(0, i)); $('dlgLog').scrollTop = 1e6;
      if (i % 4 === 0) Sound.blip();
      if (i >= text.length || !D.open) { body.innerHTML = fmtReply(text); clearInterval(iv); res(); }
    }, 22);
  });
}
function setInputEnabled(on) { $('dlgInput').disabled = !on; $('dlgSend').disabled = !on; if (on && D.open) $('dlgInput').focus(); }

function chipsFor(id) {
  const r = S.rapport[id];
  const c = [];
  if (id === 'rick') {
    if (has('cigarettes')) c.push('(Offer him your cigarettes)');
    c.push(S.chats.rick.length < 4 ? 'What are you in for?' : 'Any advice for a new guy?');
    if (r >= 30 && !S.flags.drain_route) c.push('Has anyone ever gotten out of here?');
    if (S.flags.drain_route && !has('map_sketch')) c.push('Could you sketch me the tunnels?');
    c.push('What do you think of Mike?');
  } else if (id === 'mike') {
    c.push('What\'s your deal, Mike?');
    if (!has('keycard')) c.push(has('cigarettes') ? '(Offer cigarettes for that keycard)' : 'Can you get me something?');
    c.push('What\'s behind the laundry door?');
    c.push('Got any family out there?');
  } else if (D.interrogation) {
    c.push('Just heading to the yard, Officer. Nothing going on.');
    c.push('Am I in trouble for something?');
    c.push('(Stay silent and look at the floor)');
    c.push('Back off. I haven\'t done anything.');
  } else {
    c.push('Just keeping my head down, Officer.');
    if (has('case_file')) c.push('(Quietly show him the release page)');
    c.push('How long have you worked here?');
    c.push('What\'s the warden like?');
  }
  return c.slice(0, 4);
}
function renderChips() {
  const el = $('dlgChips'); el.innerHTML = '';
  for (const t of chipsFor(D.id)) {
    const b = document.createElement('button'); b.textContent = t; b.type = 'button';
    b.onclick = () => { if (!D.busy) { aiChat(D.id, t, true); } };
    el.appendChild(b);
  }
}

function computeUnlocks(id) {
  const r = S.rapport[id];
  if (id === 'rick') return { james_hint: r >= 25, drain_route: r >= 40, mike_warning: r >= 50, map_sketch: r >= 60 && !!S.flags.drain_route && !has('map_sketch') };
  if (id === 'mike') return { laundry_route: r >= 30, keycard: (r >= 35 || has('cigarettes')) && !has('keycard') && !S.flags.gave_keycard, confession: r >= 60 };
  return { check_file: S.suspicion <= 40 && has('case_file') };
}

function buildAIState(id) {
  return {
    stageName: STAGES[S.stage], location: ROOMS[S.room].name, night: S.night,
    rapport: S.rapport[id], suspicion: Math.round(S.suspicion), health: Math.round(S.health),
    inventory: S.inventory, events: S.events.slice(-6), memories: S.memories[id],
    flags: S.flags, unlocks: computeUnlocks(id),
  };
}

const REVEAL_TEXT = {
  james_hint: 'Lead: Officer James hates the warden.',
  drain_route: 'NEW LEAD: the old storm drain in the yard.',
  mike_warning: 'Warning: Rick thinks Mike talks to the warden.',
  laundry_route: 'NEW LEAD: the laundry service exit.',
  confession: 'Mike confessed. He won\'t sell you out.',
  check_file: 'Officer James will look into your file.',
};

async function aiChat(id, message, showUser) {
  if (D.busy) return;
  D.busy = true; setInputEnabled(false);
  if (showUser) { addMsg('you', 'YOU', escapeHTML(message)); D.userMsgs = (D.userMsgs || 0) + 1; }
  const typing = document.createElement('div'); typing.className = 'typing';
  typing.innerHTML = `${NAMES[id]} is thinking<span>.</span><span>.</span><span>.</span>`;
  $('dlgLog').appendChild(typing); $('dlgLog').scrollTop = 1e6;
  const retry = () => aiChat(id, message, false);
  const offline = async (note) => {
    await new Promise((res) => setTimeout(res, 500 + Math.random() * 600)); // a beat of "thinking"
    typing.remove();
    if (note && !S.offlineNoted) { S.offlineNoted = true; sysMsg(note); }
    await handleReply(id, OFFLINE.reply(id, message), message, showUser);
  };
  try {
    if (aiOnline === false) { await offline(); return; }
    const ctrl = new AbortController(); const to = setTimeout(() => ctrl.abort(), 75000);
    const res = await fetch('/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
      body: JSON.stringify({ character: id, history: S.chats[id], message, state: buildAIState(id) }),
    });
    clearTimeout(to);
    const body = await res.json().catch(() => null);
    typing.remove();
    if (!res.ok || !body || body.error) {
      if (body?.error?.kind === 'auth') { aiOnline = false; setAIStatus(false); }
      typing.innerHTML = `${NAMES[id]} is thinking<span>.</span><span>.</span><span>.</span>`; $('dlgLog').appendChild(typing);
      await offline('📻 The AI is unavailable, so characters are using built-in dialogue.');
      return;
    }
    if (body.refusal) { sysMsg(`${NAMES[id]} just stares at you. (Try saying something else.)`); return; }
    await handleReply(id, body.data, message, showUser);
  } catch (e) {
    if (typing.isConnected) typing.remove();
    if (D.open && D.id === id) { $('dlgLog').appendChild(typing); await offline('📻 Couldn\'t reach the AI, so characters are using built-in dialogue.'); }
  } finally {
    D.busy = false; setInputEnabled(true);
    if (D.open) renderChips();
  }
}

async function handleReply(id, r, message, showUser) {
  {
    S.chats[id].push({ role: 'user', content: message }, { role: 'assistant', content: r.reply });
    if (S.chats[id].length > 40) S.chats[id].splice(0, 2);
    S.met[id] = true; S.convos += showUser ? 1 : 0;
    setMood(r.mood || 'neutral'); S.mood[id] = r.mood || 'neutral';
    if (D.open && D.id === id) await typeReply(id, r.reply);
    applyAI(id, r, message);
    if (r.end_conversation && D.open && D.id === id) {
      sysMsg(`${NAMES[id]} is done talking.`);
      D.closing = setTimeout(() => closeDialogue(), 2200);
    }
  }
}

function applyAI(id, r, message) {
  const rapportBefore = S.rapport[id];
  // take items first (so trades can be checked)
  let tookCigs = false;
  if (r.take_item && r.take_item !== 'none' && has(r.take_item)) {
    takeItem(r.take_item); toast(`${NAMES[id]} took: ${ITEM_INFO[r.take_item].name}`, id === 'james' ? 'bad' : '');
    if (r.take_item === 'cigarettes') tookCigs = true;
    pushEvent(id === 'james' ? `Officer James confiscated a ${ITEM_INFO[r.take_item].name.toLowerCase()} from 4471` : `4471 gave ${NAMES[id]} a ${ITEM_INFO[r.take_item].name.toLowerCase()}`);
  }
  addRapport(id, clamp(Math.round(r.rapport_change || 0), -15, 15));
  addSuspicion(clamp(Math.round(r.suspicion_change || 0), -10, 20), id === 'james' ? 'James' : null);
  addHealth(clamp(Math.round(r.health_change || 0), -25, 5), null);
  // memories
  const mems = (r.new_memories || []).filter((m) => typeof m === 'string' && m.trim()).slice(0, 2);
  for (const m of mems) { remember(id, m.trim().slice(0, 160)); toast(`${NAMES[id]} will remember: "${m.trim().slice(0, 70)}"`, 'mem'); }
  // reveals (validated against the game's own gates)
  const unlocks = computeUnlocks(id);
  const rv = r.reveal;
  if (rv && rv !== 'none' && !S.flags[rv]) {
    const ok = unlocks[rv] || (rv === 'check_file' && S.suspicion <= 40 && has('case_file'));
    if (ok) {
      S.flags[rv] = true; toast(REVEAL_TEXT[rv] || 'New information', 'warn'); Sound.good();
      if (rv === 'confession') S.flags.mike_knows_plan = false;
    }
  }
  // gifts
  const gi = r.give_item;
  if (gi && gi !== 'none' && !has(gi) && !S.flags['gave_' + gi]) {
    let ok = id !== 'james' && (unlocks[gi] || (gi === 'map_sketch' && S.flags.drain_route && S.rapport.rick >= 55));
    if (gi === 'keycard' && rapportBefore < 35 && !tookCigs) ok = false;
    if (ok) { S.flags['gave_' + gi] = true; giveItem(gi); toast(`${NAMES[id]} gave you: ${ITEM_INFO[gi].name}`, 'warn'); }
  }
  // plans
  if (r.player_shared_escape_plan) {
    if (id === 'mike' && !S.flags.confession) { S.flags.mike_knows_plan = true; }
    if (id === 'james') addSuspicion(20, 'You told a guard');
  }
  updateHUD();
}

// ============================================================================
// RENDER
// ============================================================================
// ---- Camera: fills the window, zooms in, follows the player ----
const cam = { x: W / 2, y: H / 2, s: 1, room: null };
function updateCamera(dt) {
  const room = ROOMS[S.room], v = room.view;
  const contain = Math.min(SW / v.w, SH / v.h), cover = Math.max(SW / v.w, SH / v.h);
  let s = Math.max(contain * room.zoom, cover * 0.7);
  s = Math.min(s, SW / 280, SH / 210);           // never zoom in so far that you can't see around you
  if (room.fitHeight) s = Math.min(s, SH / v.h);  // small rooms: always show the whole room top to bottom
  const vw = SW / s, vh = SH / s;
  const fit = (c, lo, span, view) => (span <= view ? lo + span / 2 : clamp(c, lo + view / 2, lo + span - view / 2));
  const tx = fit(P.x, v.x, v.w, vw), ty = fit(P.y - 24, v.y, v.h, vh);
  if (cam.room !== S.room || !dt) { cam.x = tx; cam.y = ty; cam.room = S.room; }
  else { const k = 1 - Math.exp(-dt * 6); cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k; }
  cam.s = s;
}
function worldTransform(c) {
  const a = DPR * cam.s;
  c.setTransform(a, 0, 0, a, DPR * (SW / 2 - cam.x * cam.s), DPR * (SH / 2 - cam.y * cam.s));
}

function render(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#050605'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!S || screen === 'title') {
    ctx.setTransform(K, 0, 0, K, (canvas.width - W * K) / 2, (canvas.height - H * K) / 2);
    drawTitleScene(t); return;
  }
  const room = ROOMS[S.room];
  updateCamera(1 / 60);
  worldTransform(ctx);
  ctx.save();
  if (S.shake > 0) ctx.translate((Math.random() - 0.5) * 8 * S.shake, (Math.random() - 0.5) * 8 * S.shake);
  ctx.drawImage(STATIC[S.room], 0, 0, W, H);

  // yard daytime spotlight on the ground
  if (S.room === 'yard' && !S.night) {
    const sx = 560 + Math.sin(t * 0.35) * 330, sy = 420 + Math.cos(t * 0.5) * 110;
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, 70); g.addColorStop(0, 'rgba(255,250,215,.16)'); g.addColorStop(1, 'rgba(255,250,215,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(sx, sy, 80, 50, 0, 0, Math.PI * 2); ctx.fill();
  }

  // depth-sorted sprites
  const sprites = room.props(t).slice();
  for (const n of S.npcs) sprites.push({ y: n.y, draw: (c) => drawPerson(c, n.x, n.y, n.dir, n.phase, n.moving, n.look, t) });
  sprites.push({ y: P.y, draw: (c) => {
    if (!P.sneak) return drawPerson(c, P.x, P.y, P.dir, P.phase, P.moving, LOOKS.player, t);
    c.save(); c.translate(P.x, P.y); c.scale(1.05, 0.84); c.translate(-P.x, -P.y); // crouched
    drawPerson(c, P.x, P.y, P.dir, P.phase * 0.7, P.moving, LOOKS.player, t); c.restore();
  } });
  sprites.sort((a, b) => a.y - b.y);
  for (const s of sprites) s.draw(ctx);

  drawParticles(t);
  drawLighting(t, room);

  // name tags & markers (drawn above the lighting so they're readable)
  ctx.font = '600 10px "IBM Plex Mono", monospace'; ctx.textAlign = 'center';
  for (const n of S.npcs) {
    const d = dist(n.x, n.y, P.x, P.y);
    const sc = n.look.scale || 1;
    if (n.chase) { ctx.fillStyle = '#e04a3a'; ctx.font = 'bold 18px Oswald, sans-serif'; ctx.fillText('!', n.x, n.y - 62 * sc); ctx.font = '600 10px "IBM Plex Mono", monospace'; }
    if (n.talk && d < 170 && !S.night) {
      const label = n.name.toUpperCase(); const w = ctx.measureText(label).width + 10;
      ctx.fillStyle = 'rgba(10,12,11,.75)'; ctx.fillRect(n.x - w / 2, n.y - 74 * sc, w, 15);
      ctx.fillStyle = n.talk === 'james' ? '#9fb1cf' : '#b6cca9'; ctx.fillText(label, n.x, n.y - 63 * sc);
    }
  }
  if (currentTarget && !S.modal) {
    const by = currentTarget.npc ? currentTarget.npc.y - 82 * (currentTarget.npc.look.scale || 1) : currentTarget.y - 26;
    const bob = Math.sin(t * 5) * 3;
    ctx.fillStyle = '#d9a441'; ctx.beginPath(); ctx.moveTo(currentTarget.x, by + 8 + bob); ctx.lineTo(currentTarget.x - 5, by + bob); ctx.lineTo(currentTarget.x + 5, by + bob); ctx.fill();
  }
  ctx.textAlign = 'left';
  ctx.restore();

  // ---- screen-space overlays (CSS pixels) ----
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const R = Math.max(SW, SH);
  const vg = ctx.createRadialGradient(SW / 2, SH / 2, R * 0.28, SW / 2, SH / 2, R * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, S.night ? 'rgba(0,0,0,.8)' : 'rgba(0,0,0,.6)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, SW, SH);
  if (S.night && S.suspicion > 60) { ctx.fillStyle = `rgba(150,20,10,${(S.suspicion - 60) / 400 * (1 + Math.sin(t * 8))})`; ctx.fillRect(0, 0, SW, SH); }

  // film grain
  ctx.fillStyle = 'rgba(255,255,255,.03)';
  for (let i = 0; i < 120; i++) ctx.fillRect(Math.random() * SW, Math.random() * SH, 1.2, 1.2);

  // stage banner
  if (S.banner) {
    const b = S.banner; const a = b.t < 0.6 ? b.t / 0.6 : b.t > 3.4 ? Math.max(0, (4 - b.t) / 0.6) : 1;
    const big = clamp(SW / 14, 34, 72);
    ctx.globalAlpha = a; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, SH / 2 - big * 1.15, SW, big * (b.sub ? 2.1 : 1.6));
    ctx.fillStyle = '#e4e7dc'; ctx.font = `700 ${big}px Oswald, Impact, sans-serif`; ctx.fillText(b.text, SW / 2, SH / 2 + big * 0.1);
    if (b.sub) { ctx.fillStyle = '#9aa594'; ctx.font = `${Math.round(big * 0.32)}px "Special Elite", monospace`; ctx.fillText(b.sub, SW / 2, SH / 2 + big * 0.62); }
    ctx.textAlign = 'left'; ctx.globalAlpha = 1;
  }
}

function punch(c, x, y, r, a) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.55, `rgba(0,0,0,${a * 0.6})`); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
}
function coneLight(c, n, a) {
  const ox = n.x, oy = n.y - 20;
  const g = c.createRadialGradient(ox, oy, 0, ox, oy, CONE_LEN);
  g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.beginPath(); c.moveTo(ox, oy); c.arc(ox, oy, CONE_LEN, n.ang - CONE_HALF, n.ang + CONE_HALF); c.closePath(); c.fill();
}
function drawLighting(t, room) {
  const dark = S.night ? room.nightDark : room.darkness;
  lctx.setTransform(1, 0, 0, 1, 0, 0);
  lctx.globalCompositeOperation = 'source-over';
  lctx.clearRect(0, 0, lightCanvas.width, lightCanvas.height);
  lctx.fillStyle = `rgba(3,5,4,${dark})`; lctx.fillRect(0, 0, lightCanvas.width, lightCanvas.height);
  worldTransform(lctx);
  lctx.globalCompositeOperation = 'destination-out';
  const lights = S.night ? room.nightLights : room.lights;
  for (const l of lights) {
    let a = l.a;
    if (l.flicker && Math.sin(t * 13.1) + Math.sin(t * 7.7 + 1) + Math.sin(t * 31) > 2.6 - l.flicker * 3) a *= 0.3;
    punch(lctx, l.x, l.y, l.r, a);
  }
  if (S.night) {
    punch(lctx, P.x, P.y - 20, 100, 0.7);
    for (const n of S.npcs) if (n.cone) { coneLight(lctx, n, 0.95); punch(lctx, n.x, n.y - 20, 40, 0.5); }
  } else if (room.lights.length === 0) {
    punch(lctx, W / 2, H / 2, 700, 0.6);
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(lightCanvas, 0, 0); ctx.restore();
  // coloured glows
  ctx.globalCompositeOperation = 'lighter';
  for (const l of lights) {
    const col = l.color || '255,215,150';
    const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r * 0.7);
    g.addColorStop(0, `rgba(${col},${l.color ? 0.28 : 0.06})`); g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g; ctx.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
  }
  if (S.night) for (const n of S.npcs) if (n.cone) {
    const ox = n.x, oy = n.y - 20; const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, CONE_LEN);
    g.addColorStop(0, n.chase ? 'rgba(255,120,90,.22)' : 'rgba(255,240,200,.16)'); g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.arc(ox, oy, CONE_LEN, n.ang - CONE_HALF, n.ang + CONE_HALF); ctx.closePath(); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
}

function updateParticles(dt) {
  const ps = S.particles;
  const outdoors = S.room === 'yard';
  const target = outdoors ? (S.night ? 0 : 140) : 45;
  while (ps.length < target) {
    ps.push(outdoors ? { x: Math.random() * W, y: Math.random() * H, vx: -40, vy: 520 + Math.random() * 200, rain: true }
      : { x: Math.random() * W, y: 150 + Math.random() * 350, vx: (Math.random() - 0.5) * 6, vy: -2 - Math.random() * 4, life: Math.random() * 8 });
  }
  if (ps.length > target) ps.length = target;
  for (const p of ps) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.rain) { if (p.y > H) { p.y = -10; p.x = Math.random() * W + 60; } }
    else { p.life -= dt; if (p.life <= 0 || p.y < 120) { p.y = 200 + Math.random() * 300; p.x = Math.random() * W; p.life = 6 + Math.random() * 6; } }
  }
}
function drawParticles() {
  for (const p of S.particles) {
    if (p.rain) { ctx.strokeStyle = 'rgba(180,200,210,.18)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 3, p.y + 12); ctx.stroke(); }
    else { ctx.fillStyle = 'rgba(230,220,190,.22)'; ctx.fillRect(p.x, p.y, 1.4, 1.4); }
  }
}

// Title screen backdrop: the prison at night, a sweeping searchlight, rain.
const titleRain = Array.from({ length: 180 }, () => ({ x: Math.random() * W, y: Math.random() * H, s: 400 + Math.random() * 300 }));
function drawTitleScene(t) {
  const sky = ctx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#0c100e'); sky.addColorStop(1, '#1b221e');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // moon haze
  const mg = ctx.createRadialGradient(760, 110, 0, 760, 110, 220); mg.addColorStop(0, 'rgba(160,180,170,.12)'); mg.addColorStop(1, 'rgba(160,180,170,0)');
  ctx.fillStyle = mg; ctx.fillRect(0, 0, W, H);
  // searchlight beam
  const a = -Math.PI / 2 + Math.sin(t * 0.4) * 0.9;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const bg = ctx.createRadialGradient(170, 300, 0, 170, 300, 700); bg.addColorStop(0, 'rgba(230,235,200,.16)'); bg.addColorStop(1, 'rgba(230,235,200,0)');
  ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(170, 300); ctx.arc(170, 300, 700, a - 0.09, a + 0.09); ctx.closePath(); ctx.fill(); ctx.restore();
  // wall + towers
  ctx.fillStyle = '#0a0d0b'; ctx.fillRect(0, 380, W, 220);
  ctx.fillStyle = '#111613'; for (let x = 0; x < W; x += 60) ctx.fillRect(x, 380, 2, 220);
  ctx.fillStyle = '#080a09'; ctx.fillRect(150, 290, 40, 100); ctx.fillRect(130, 280, 80, 26); ctx.fillRect(780, 300, 36, 90); ctx.fillRect(762, 290, 72, 22);
  ctx.fillStyle = 'rgba(240,230,190,.8)'; ctx.fillRect(162, 296, 16, 6);
  ctx.fillStyle = Math.sin(t * 3) > 0 ? '#c33' : '#400'; ctx.fillRect(796, 296, 4, 4);
  // razor wire
  ctx.strokeStyle = 'rgba(120,130,120,.5)'; ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 12) { ctx.beginPath(); ctx.arc(x, 376, 5, 0, Math.PI * 2); ctx.stroke(); }
  // windows
  for (let i = 0; i < 14; i++) { const lit = (i * 7) % 5 === 0; ctx.fillStyle = lit ? 'rgba(220,190,120,.35)' : 'rgba(40,50,45,.6)'; ctx.fillRect(240 + i * 36, 440, 10, 16); }
  // rain
  ctx.strokeStyle = 'rgba(170,190,200,.2)';
  for (const r of titleRain) {
    r.y += r.s / 60; r.x -= 1; if (r.y > H) { r.y = -10; r.x = Math.random() * W + 40; }
    ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x - 2, r.y + 12); ctx.stroke();
  }
}

// ============================================================================
// LOOP
// ============================================================================
function update(dt) {
  gameTime += dt;
  if (!S || screen !== 'play') return;
  S.interactCd = Math.max(0, S.interactCd - dt);
  S.shake = Math.max(0, S.shake - dt);
  if (S.banner) { S.banner.t += dt; if (S.banner.t > 4) S.banner = null; }
  updateNarration(dt);
  // Safety net: never leave the game paused by a window that isn't actually open.
  if ((S.modal === 'nar' && !NAR) || (S.modal === 'dialogue' && !D.open) || (S.modal === 'menu' && $('menu').classList.contains('hidden')) || (S.modal === 'journal' && $('journal').classList.contains('hidden'))) S.modal = null;
  unstick();
  updatePlayer(dt);
  for (const n of S.npcs) updateNPC(n, dt);
  updateParticles(dt);
  if (!S.modal && !S.transitioning) {
    for (const tm of S.timers) tm.t -= dt;
    const due = S.timers.filter((tm) => tm.t <= 0); S.timers = S.timers.filter((tm) => tm.t > 0);
    due.forEach((tm) => tm.fn());
  }
  if (S.night && !S.modal && !S.ended) {
    S.nightTimer -= dt;
    const s = Math.max(0, Math.ceil(S.nightTimer));
    $('nightTimer').querySelector('b').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (S.nightTimer <= 0) endGame('caught_time');
  }
  if (!S.ended) {
    if (S.suspicion >= 100) endGame(S.night ? (S.betrayed ? 'caught_betrayal' : 'caught_spotted') : 'caught_suspicion');
    else if (S.health <= 0) endGame('caught_health');
  }
  checkJamesStop(dt);
  S.saveT += dt; if (S.saveT > 10 && !S.modal) { S.saveT = 0; saveGame(); }
  updateHint();
  updateTarget();
  updateHUD();
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000); lastTime = now;
  update(dt);
  render(gameTime);
  requestAnimationFrame(frame);
}

// ============================================================================
// SCREENS / INPUT
// ============================================================================
function show(id, on) { $(id).classList.toggle('hidden', !on); }
const isTouch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

function beginPlay() {
  Sound.init();
  P = S.player;
  NAR = null; narQueue.length = 0; D.open = false; D.busy = false; lastObjective = ''; touchSneak = false;
  ['title', 'how', 'menu', 'ending', 'dialogue', 'narration', 'journal'].forEach((id) => show(id, false));
  show('hud', true); show('touch', isTouch);
  screen = 'play';
  spawnNPCs(); onEnterRoom(); renderInventory(); updateHUD();
}

function continueGame() {
  const saved = loadSave(); if (!saved) return startGame();
  S = Object.assign(newState(), saved, { npcs: [], particles: [], timers: [], modal: null, banner: null, transitioning: false, ended: false });
  S.startedAt = performance.now() - (saved.elapsed || 0);
  beginPlay();
  banner(`STAGE ${S.stage} · ${STAGES[S.stage]}`, 'Welcome back. Everyone remembers where you left off.');
}

function startGame() {
  clearSave();
  S = newState();
  Sound.init();
  playColdOpen(() => {
    beginPlay();
    hintIsIntro = true;
    showHint(isTouch ? 'Joystick to move · <kbd>E</kbd> to interact' : '<kbd>WASD</kbd> move · <kbd>E</kbd> interact', 40);
    banner('STAGE 1 · SURVIVE', '');
  });
}

// A few seconds of black screen and big words before the first frame of play.
let coldOpen = null;
function playColdOpen(done) {
  ['title', 'how', 'menu', 'ending', 'hud', 'touch'].forEach((id) => show(id, false));
  show('coldopen', true);
  const el = $('coLine');
  const beats = [
    { t: 0, text: 'CLANG.', cls: 'slam', fx: () => { Sound.door(); Sound.thud(); $('stage').classList.remove('shake'); void $('stage').offsetWidth; $('stage').classList.add('shake'); } },
    { t: 1500, text: '25 years.', cls: 'show' },
    { t: 3000, text: 'For something you didn\'t do.', cls: 'show small' },
    { t: 4700, text: 'Get out.', cls: 'slam amber', fx: () => Sound.sting() },
    { t: 6200, end: true },
  ];
  const timers = [];
  const finish = () => {
    if (!coldOpen) return;
    timers.forEach(clearTimeout); coldOpen = null;
    $('fade').classList.add('on');
    setTimeout(() => { show('coldopen', false); el.className = 'co-line'; el.textContent = ''; done(); $('fade').classList.remove('on'); }, 350);
  };
  coldOpen = { finish };
  for (const b of beats) timers.push(setTimeout(() => {
    if (b.end) return finish();
    el.className = 'co-line'; void el.offsetWidth;
    el.textContent = b.text; el.className = 'co-line ' + b.cls;
    if (b.fx) b.fx();
  }, b.t));
}
$('coldopen').onclick = () => coldOpen && coldOpen.finish();

function openMenu() { if (screen !== 'play' || S.ended) return; S.modal = S.modal || 'menu'; show('menu', true); }
function closeMenu() { show('menu', false); if (S && S.modal === 'menu') S.modal = null; }

addEventListener('keydown', (e) => {
  const inInput = document.activeElement === $('dlgInput');
  if (coldOpen && ['Escape', 'Space', 'Enter', 'KeyE'].includes(e.code)) { e.preventDefault(); coldOpen.finish(); return; }
  if (e.code === 'Escape') {
    if (!$('how').classList.contains('hidden')) { show('how', false); return; }
    if (D.open) { closeDialogue(); return; }
    if (!$('journal').classList.contains('hidden')) { closeJournal(); return; }
    if (!$('menu').classList.contains('hidden')) { closeMenu(); return; }
    if (screen === 'play' && !S.modal) openMenu();
    return;
  }
  if (inInput) return;
  if (screen === 'play' && S.modal === 'nar' && NAR?.choices && /^Digit[1-4]$/.test(e.code)) { chooseNarration(+e.code.slice(5) - 1); return; }
  if (['KeyE', 'Space', 'Enter'].includes(e.code)) { e.preventDefault(); if (!e.repeat) interact(); return; }
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (e.code === 'KeyJ' || e.code === 'Tab') { e.preventDefault(); if (screen === 'play') { if (S.modal === 'journal') closeJournal(); else openJournal(); } return; }
  if (e.code.startsWith('Arrow') || ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'].includes(e.code)) { keys.add(e.code); e.preventDefault(); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function toggleMute() { Sound.setMuted(!Sound.muted); $('btnMute').classList.toggle('off', Sound.muted); }

$('btnStart').onclick = startGame;
$('btnContinue').onclick = continueGame;
if (loadSave()) { show('btnContinue', true); $('btnStart').classList.remove('primary'); $('btnStart').textContent = 'NEW GAME'; }
$('btnJournal').onclick = () => (S && S.modal === 'journal' ? closeJournal() : openJournal());
$('jClose').onclick = closeJournal;
$('touchSneak').addEventListener('touchstart', (e) => { e.preventDefault(); touchSneak = !touchSneak; $('touchSneak').classList.toggle('on', touchSneak); }, { passive: false });
$('btnHow').onclick = () => show('how', true);
$('btnHowBack').onclick = () => show('how', false);
$('btnMute').onclick = toggleMute;
$('btnMenu').onclick = openMenu;
$('btnResume').onclick = closeMenu;
$('btnMenuHow').onclick = () => show('how', true);
$('btnRestart').onclick = () => { closeMenu(); clearSave(); fadeTo(startGame); };
$('btnAgain').onclick = () => { show('ending', false); startGame(); };
$('dlgClose').onclick = () => closeDialogue();
$('narration').onclick = (e) => { if (e.target.closest('button')) return; narrationKey(); };
$('dlgForm').onsubmit = (e) => {
  e.preventDefault();
  const v = $('dlgInput').value.trim(); if (!v || D.busy || !D.open) return;
  $('dlgInput').value = ''; aiChat(D.id, v, true);
};

// touch controls
(function setupTouch() {
  const pad = $('pad'), knob = $('knob'); let active = null;
  const move = (e) => {
    const t = [...e.changedTouches].find((x) => x.identifier === active); if (!t) return;
    const r = pad.getBoundingClientRect(); let dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2);
    const m = Math.hypot(dx, dy), max = r.width / 2 - 10; if (m > max) { dx = dx / m * max; dy = dy / m * max; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`; touchVec.x = dx / max; touchVec.y = dy / max;
  };
  pad.addEventListener('touchstart', (e) => { e.preventDefault(); active = e.changedTouches[0].identifier; move(e); }, { passive: false });
  pad.addEventListener('touchmove', (e) => { e.preventDefault(); move(e); }, { passive: false });
  const end = (e) => { if ([...e.changedTouches].some((x) => x.identifier === active)) { active = null; touchVec.x = touchVec.y = 0; knob.style.transform = ''; } };
  pad.addEventListener('touchend', end); pad.addEventListener('touchcancel', end);
  $('touchE').addEventListener('touchstart', (e) => { e.preventDefault(); interact(); }, { passive: false });
})();

// AI status on the title screen
function setAIStatus(on, detail) {
  const el = $('aiStatus');
  el.className = 'ai-status ' + (on ? 'ok' : 'off');
  el.textContent = on ? '● AI characters online' : '● Offline mode: characters use built-in dialogue';
  el.title = on ? '' : (detail || '') + ' Set ANTHROPIC_API_KEY (or run "ant auth login") and restart the server for full AI conversations.';
}
(async function checkAI() {
  const el = $('aiStatus');
  try {
    const res = await fetch('/api/status'); const s = await res.json();
    aiOnline = !!s.ai;
    setAIStatus(!!s.ai, s.message);
  } catch {
    aiOnline = false; setAIStatus(false);
  }
})();

document.addEventListener('pointerdown', () => Sound.init(), { once: true });
requestAnimationFrame(frame);
