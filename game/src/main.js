// HARD! HARD! — directional-sweeping curling.
//
// The signature mechanic: while your stone runs, where you hold the brush
// steers it. Brush above the stone and it bends up the sheet; brush below
// and it bends down. Sweeping also carries the stone farther, and the
// sweepers pay for every metre in stamina. Pebble wears as an end goes on,
// so the last stones curl more than the first ones did.
//
// Match: 8 ends, 8 stones a side, hammer, free guard zone (5-rock rule).
// Ladder: 6 named rinks, ice gets quicker and the AI skip gets sharper.
// Practice: 12 called shots. Cameras: overhead, broadcast, house, chase.

import {
  SHEET, makeStone, stepPhysics, anyMoving, scoreEnd, nextHammer,
  fgzViolations, hogViolation, throwVelocity, mulberry32, distToTee, inHouse,
  releaseGrade, sweepWindow, comboStep, soClose,
} from './physics.js';
import { CALLS, callTarget, chooseShot, aiLevel } from './ai.js';
import { draw, W, H, worldFromScreen, sx, sy } from './render.js';
import { SoundBank } from './audio.js';

const RINKS = [
  { name: 'Pondside Curling Club', skip: 'Marta Ellingsen', friction: 0.62, iceLabel: 'KEEN', ai: 0, seed: 11 },
  { name: 'Fjordlight Arena', skip: 'Tomas Berg', friction: 0.58, iceLabel: 'KEEN+', ai: 0, seed: 23 },
  { name: 'Granite Falls', skip: 'Ailsa MacRae', friction: 0.54, iceLabel: 'FAST', ai: 1, seed: 37 },
  { name: 'Aurora Dome', skip: 'Jussi Korhonen', friction: 0.50, iceLabel: 'FAST+', ai: 1, seed: 41 },
  { name: 'Kestrel Olympic Ice', skip: 'Ruth Calloway', friction: 0.46, iceLabel: 'CHAMPIONSHIP', ai: 2, seed: 53 },
  { name: 'The House at World\'s End', skip: 'Ingrid Voss', friction: 0.43, iceLabel: 'GLASS', ai: 2, seed: 67 },
].map((r) => ({ ...r, aiLabel: aiLevel(r.ai).name }));

// 12 called practice shots: a layout, a call, and how success is judged.
const PRACTICE = [
  { title: 'DRAW TO THE BUTTON', call: 'draw', goal: 'finish in the house', setup: [] },
  { title: 'CENTRE GUARD', call: 'guard', goal: 'stop in the free guard zone, centre', setup: [] },
  { title: 'COME AROUND', call: 'draw', goal: 'draw into the house past their guard', setup: [[1, 34.6, 0.1]] },
  { title: 'HIT AND STAY', call: 'takeout', goal: 'remove theirs, keep yours in the house', setup: [[1, 38.1, 0.2]] },
  { title: 'FREEZE ON THEIRS', call: 'freeze', goal: 'finish touching their counting stone', setup: [[1, 38.0, -0.3]] },
  { title: 'RAISE THE GUARD', call: 'raise', goal: 'tap your guard into the house', setup: [[0, 35.4, 0.5]] },
  { title: 'DOUBLE TROUBLE', call: 'takeout', goal: 'clear both of theirs from the house', setup: [[1, 37.7, 0.45], [1, 38.5, 0.5]] },
  { title: 'CORNER GUARD', call: 'guard', goal: 'guard the side, off centre', setup: [] },
  { title: 'BEND IT AROUND', call: 'draw', goal: 'bend around the wall into the house', setup: [[1, 35.2, -0.7], [1, 35.2, 0.0], [1, 35.2, 0.7]] },
  { title: 'PEEL THE GUARD', call: 'takeout', goal: 'remove their guard from play', setup: [[1, 34.8, 0.0], [1, 38.2, 0.1]] },
  { title: 'LAST ROCK DRAW', call: 'draw', goal: 'out-count theirs for the end', setup: [[1, 38.3, 0.35], [0, 37.6, -0.8]] },
  { title: 'THE VOSS SPECIAL', call: 'freeze', goal: 'freeze dead on the button stone', setup: [[1, 38.0, 0.05], [1, 36.9, -1.0]] },
];

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 20261228);
const rng = mulberry32(seed);
const shotMode = params.get('shot');

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = W;
canvas.height = H;
const statusEl = document.getElementById('status');
const sound = new SoundBank();

const store = {
  get unlocked() { return Math.min(5, Number(localStorage.getItem('hardhard-unlocked') || 0)); },
  set unlocked(v) { localStorage.setItem('hardhard-unlocked', String(v)); },
  get cleared() {
    try { return JSON.parse(localStorage.getItem('hardhard-cleared') || '[]'); }
    catch { return []; }
  },
  set cleared(v) { localStorage.setItem('hardhard-cleared', JSON.stringify(v)); },
};

let nextId = 1;
const st = {
  mode: 'menu',
  phase: 'aim',
  rinks: RINKS,
  rinkIdx: Math.min(store.unlocked, 5),
  unlocked: store.unlocked,
  cleared: store.cleared,
  rink: null,
  twoPlayer: false,
  names: ['RED', 'TEAL'],
  end: 1,
  scores: [0, 0],
  hammer: 0,
  stones: [],
  thrown: [0, 0],
  delivered: 0,
  turn: 0,
  humanTurn: true,
  aim: { call: 'draw', x: SHEET.teeX, y: 0, carry: 0, spin: 1 },
  stamina: [100, 100],
  wear: 0,
  runningId: null,
  sweeping: false,
  sweepSide: 1,
  sweepEffort: 0,
  trail: [],
  particles: [],
  message: '',
  banner: null,
  bannerUntil: 0,
  camera: 'overhead',
  time: 0,
  help: false,
  paused: false,
  muted: false,
  charge: { t: 0 },
  counting: [],
  practice: null,
  uiButtons: [],
  staged: false,
  combo: 0,
  perfectWindow: false,
  soClose: null,
  bestDist: null,
  snapshot: null,
  aiTimer: 0,
  settleTimer: 0,
};
st.rink = RINKS[st.rinkIdx];

const mouse = { x: W / 2, y: H / 2, down: false, seen: false };
const keys = new Set();

function say(msg) {
  st.message = msg;
  if (statusEl) statusEl.textContent = msg;
}

function banner(title, sub, hint, seconds = 2.6) {
  st.banner = { title, sub, hint };
  st.bannerUntil = st.time + seconds;
}

function isHuman(team) {
  return st.twoPlayer || team === 0 || st.mode === 'practice';
}

function addStone(team, x, y, opts = {}) {
  const s = makeStone(team, x, y);
  s.id = nextId++;
  Object.assign(s, opts);
  st.stones.push(s);
  return s;
}

function setCall(callId) {
  st.aim.call = callId;
  const target = callTarget(callId, st.stones, st.turn);
  st.aim.x = target.x;
  st.aim.y = target.y;
  st.aim.carry = target.carry;
  // Default turn curls the stone back toward the centre line.
  st.aim.spin = target.y > 0.2 ? -1 : 1;
  const call = CALLS.find((c) => c.id === callId);
  say(`${call.label} called — ${call.hint}. Mouse aims, UP/DN weight, hold SPACE to throw.`);
}

function startEnd() {
  st.stones = [];
  st.thrown = [0, 0];
  st.delivered = 0;
  st.wear = 0;
  st.trail = [];
  st.counting = [];
  st.stamina = [Math.min(100, st.stamina[0] + 45), Math.min(100, st.stamina[1] + 45)];
  // Non-hammer throws first.
  st.turn = 1 - st.hammer;
  beginTurn();
}

function startMatch() {
  st.mode = 'match';
  st.end = 1;
  st.scores = [0, 0];
  st.hammer = 0;
  st.stamina = [100, 100];
  st.banner = null;
  say(`End 1 at ${st.rink.name}. You have the hammer — ${st.rink.skip} throws first.`);
  startEnd();
}

function startPractice() {
  st.mode = 'practice';
  st.practice = { index: 0, made: 0 };
  st.scores = [0, 0];
  st.end = 1;
  st.hammer = 0;
  loadPracticeShot();
}

function loadPracticeShot() {
  const p = PRACTICE[st.practice.index];
  st.stones = [];
  st.thrown = [0, 0];
  st.delivered = 6; // practice shots ignore the free guard zone
  st.wear = 0.35;
  st.trail = [];
  st.counting = [];
  st.turn = 0;
  st.stamina = [100, 100];
  for (const [team, x, y] of p.setup) addStone(team, x, y, { thrown: true });
  setCall(p.call);
  st.phase = 'aim';
  st.humanTurn = true;
  say(`Practice ${st.practice.index + 1}/12: ${p.title} — ${p.goal}.`);
}

function beginTurn() {
  st.phase = 'aim';
  st.humanTurn = isHuman(st.turn);
  st.runningId = null;
  st.sweeping = false;
  st.stamina[st.turn] = Math.min(100, st.stamina[st.turn] + 16);
  // Suggest a call the way a skip would: protect a lead, chase a deficit.
  const score = scoreEnd(st.stones);
  let suggestion = 'draw';
  if (score.team === st.turn && st.delivered >= 4) suggestion = 'guard';
  if (score.team !== null && score.team !== st.turn && st.delivered >= 6) suggestion = 'takeout';
  if (st.delivered < 2) suggestion = st.hammer === st.turn ? 'guard' : 'draw';
  setCall(suggestion);
  if (!st.humanTurn) {
    st.aiTimer = 1.1;
    say(`${st.rink.skip} is reading the house…`);
  }
}

function throwStone(aim, quality = 1) {
  st.snapshot = st.stones.map((s) => ({ ...s }));
  const stone = addStone(st.turn, SHEET.hackX, 0, { thrown: true, spin: aim.spin });
  const carry = aim.carry + (quality - 1) * 3.2;
  const v = throwVelocity(SHEET.hackX, 0, aim.x, aim.y, carry, st.rink.friction);
  // A sloppy release wobbles off line as well as off weight.
  const wobble = (1 - quality) * (rng() - 0.5) * 0.05;
  const cos = Math.cos(wobble), sin = Math.sin(wobble);
  stone.vx = v.vx * cos - v.vy * sin;
  stone.vy = v.vx * sin + v.vy * cos;
  stone.moving = true;
  st.runningId = stone.id;
  st.thrown[st.turn]++;
  st.delivered++;
  st.wear = Math.min(1, st.delivered / 16);
  st.phase = 'running';
  st.sweeping = false;
  sound.ensure();
  say(quality > 0.97 ? 'Clean release. Now steer it with the brush!'
    : quality > 0.9 ? 'Away it goes — brush beside it to bend the line.'
      : 'Heavy-handed release! Sweep to save the line.');
}

function aiThrow() {
  const choice = chooseShot(
    st.stones.filter((s) => !s.dead), st.turn, st.rink.ai,
    st.rink.friction, st.wear, rng,
    { delivered: st.delivered, hasHammer: st.hammer === st.turn },
  );
  st.aim = { call: choice.call, x: choice.aimX, y: choice.aimY, carry: choice.carry, spin: choice.spin };
  const call = CALLS.find((c) => c.id === choice.call);
  say(`${st.rink.skip} calls ${call.label}.`);
  sound.shout('hard');
  throwStone(st.aim, 1);
}

function settleStone() {
  const stone = st.stones.find((s) => s.id === st.runningId);
  st.runningId = null;
  st.sweeping = false;

  if (st.mode === 'practice') {
    judgePractice(stone);
    return;
  }

  // Free guard zone: restore the position, remove the thrown stone.
  const violations = fgzViolations(st.snapshot || [], st.stones, st.turn, st.delivered - 1);
  if (violations.length) {
    const thrownId = stone ? stone.id : -1;
    st.stones = (st.snapshot || []).map((s) => ({ ...s }));
    st.thrown[st.turn]--; // the stone is handed back... no: it is burned
    st.thrown[st.turn]++;
    void thrownId;
    banner('FREE GUARD ZONE', 'That guard was protected. Position restored, stone burned.', '', 2.8);
    say('Free guard zone violation — guard restored, thrown stone removed.');
    sound.crowd(false);
  } else if (stone && hogViolation(stone)) {
    stone.dead = true;
    say('Short of the hog line — stone removed. More weight next time.');
    banner('HOGGED', 'It never crossed the far hog line.', '', 2.0);
  } else if (stone && stone.dead) {
    say('Through the house and out. That one had too much on it.');
  } else if (stone && inHouse(stone)) {
    say(`In the house, ${distToTee(stone).toFixed(2)} m from the button.`);
    sound.crowd(distToTee(stone) < 0.5);
  } else {
    say('Stone at rest.');
  }

  const score = scoreEnd(st.stones);
  st.counting = score.counting;
  st.soClose = soClose(stone, st.stones);
  if (st.soClose) {
    st.bestDist = st.bestDist === null ? st.soClose.dist : Math.min(st.bestDist, st.soClose.dist);
    if (st.soClose.gap !== null && st.soClose.gap > 0 && st.soClose.gap < 0.45) {
      say(`SO CLOSE — ${st.soClose.dist.toFixed(2)} m from the button, best is ${st.soClose.best.toFixed(2)} m.`);
    }
  }

  if (st.delivered >= 16) {
    finishEnd(score);
    return;
  }
  st.turn = 1 - st.turn;
  st.phase = 'settle';
  st.settleTimer = 0.85;
}

function finishEnd(score) {
  if (score.team !== null) {
    st.scores[score.team] += score.points;
    const who = score.team === 0 ? (st.twoPlayer ? 'PLAYER 1' : 'YOU') : st.names[1];
    banner(`END ${st.end}: ${who} +${score.points}`,
      `${st.names[0]} ${st.scores[0]} — ${st.scores[1]} ${st.names[1]}`,
      st.end >= 8 ? '' : 'hammer changes hands', 3.2);
    sound.crowd(score.points >= 3);
  } else {
    banner(`END ${st.end}: BLANK`, 'No score. Hammer stays where it is.',
      `${st.names[0]} ${st.scores[0]} — ${st.scores[1]} ${st.names[1]}`, 3.2);
  }
  st.hammer = nextHammer(st.hammer, score.team);
  st.phase = 'settle';
  st.settleTimer = 3.0;
  st.endPending = true;
}

function finishMatch() {
  st.phase = 'over';
  const [a, b] = st.scores;
  if (a === b) {
    banner('TIED MATCH', `${a} — ${b}. The skips shake hands.`, 'R for a rematch · ESC for the ladder', 999);
  } else if (a > b) {
    banner(st.twoPlayer ? 'PLAYER 1 WINS' : 'YOU WIN THE RINK',
      `${st.rink.name} falls ${a} — ${b}.`,
      st.twoPlayer ? 'R for a rematch' : 'the next rink is open · ESC for the ladder', 999);
    sound.crowd(true);
    if (!st.twoPlayer) {
      const cleared = store.cleared;
      cleared[st.rinkIdx] = true;
      store.cleared = cleared;
      st.cleared = cleared;
      if (st.rinkIdx >= st.unlocked && st.unlocked < 5) {
        st.unlocked = st.rinkIdx + 1;
        store.unlocked = st.unlocked;
      }
    }
  } else {
    banner(`${st.rink.skip.toUpperCase()} TAKES IT`,
      `${b} — ${a} at ${st.rink.name}. The ice was honest; the calls were not.`,
      'R for a rematch · ESC for the ladder', 999);
    sound.crowd(false);
  }
}

function judgePractice(stone) {
  const p = PRACTICE[st.practice.index];
  const live = st.stones.filter((s) => !s.dead);
  const oppInHouse = live.filter((s) => s.team === 1 && inHouse(s)).length;
  const ownInHouse = live.filter((s) => s.team === 0 && inHouse(s)).length;
  let made = false;
  switch (st.practice.index) {
    case 0: made = stone && inHouse(stone); break;
    case 1: made = stone && !stone.dead && stone.x > SHEET.hogX && stone.x < SHEET.teeX - 1.4 && Math.abs(stone.y) < 0.7; break;
    case 2: made = stone && inHouse(stone); break;
    case 3: made = oppInHouse === 0 && ownInHouse >= 1; break;
    case 4: made = stone && !stone.dead && live.some((s) => s.team === 1
      && Math.hypot(s.x - stone.x, s.y - stone.y) < 0.62); break;
    case 5: made = ownInHouse >= 1; break;
    case 6: made = oppInHouse === 0; break;
    case 7: made = stone && !stone.dead && stone.x > SHEET.hogX && stone.x < SHEET.teeX
      && Math.abs(stone.y) > 0.7 && Math.abs(stone.y) < 1.9; break;
    case 8: made = stone && inHouse(stone); break;
    case 9: made = !live.some((s) => s.team === 1 && s.x > SHEET.hogX && s.x < SHEET.teeX - 1.2 && Math.abs(s.y) < 0.8); break;
    case 10: { const s = scoreEnd(st.stones); made = s.team === 0; break; }
    case 11: made = stone && !stone.dead && live.some((s) => s.team === 1
      && Math.hypot(s.x - stone.x, s.y - stone.y) < 0.62); break;
    default: made = false;
  }
  if (made) st.practice.made++;
  banner(made ? 'SHOT MADE ✓' : 'NOT THIS TIME',
    `${p.title} — ${st.practice.made} made so far`,
    st.practice.index >= 11 ? 'click for the ladder' : 'click for the next shot', 999);
  if (made) sound.crowd(true);
  st.phase = 'practiceDone';
}

// ---------------------------------------------------------------- update
function update(dt) {
  st.time += dt;
  if (st.banner && st.time > st.bannerUntil) st.banner = null;
  for (const t of st.trail) t.life -= dt * 0.22;
  st.trail = st.trail.filter((t) => t.life > 0);
  for (const p of st.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 2.2 * dt; p.life -= dt * 1.6;
  }
  st.particles = st.particles.filter((p) => p.life > 0);
  if (st.paused || st.help || st.staged) return;

  if (st.phase === 'aim' && !st.humanTurn && st.mode === 'match') {
    st.aiTimer -= dt;
    if (st.aiTimer <= 0) aiThrow();
  }

  if (st.phase === 'charge') {
    st.charge.t += dt / 1.15;
    if (st.charge.t >= 1.12) releaseThrow();
  }

  if (st.phase === 'settle') {
    st.settleTimer -= dt;
    if (st.settleTimer <= 0) {
      if (st.endPending) {
        st.endPending = false;
        if (st.end >= 8) finishMatch();
        else { st.end++; startEnd(); }
      } else {
        beginTurn();
      }
    }
  }

  if (st.phase === 'running') {
    const run = st.stones.find((s) => s.id === st.runningId);
    // Sweeping input: hold mouse (or A/D) beside the stone. Which side of
    // the stone the brush sits on is the direction of the bend.
    let sweeping = false;
    let side = st.sweepSide;
    let effort = 0;
    const humanSweeps = isHuman(st.turn);
    if (run && humanSweeps) {
      if (mouse.down && mouse.seen) {
        const w = worldFromScreen(mouse.x, mouse.y);
        const dy = w.y - run.y;
        side = dy < 0 ? -1 : 1;
        effort = Math.min(1, 0.35 + Math.abs(dy) * 0.55);
        sweeping = true;
      } else if (keys.has('a') || keys.has('d')) {
        side = keys.has('a') ? -1 : 1;
        effort = 0.85;
        sweeping = true;
      }
    } else if (run && !humanSweeps) {
      // The AI sweeps its own stone toward the called line, imperfectly.
      const dy = st.aim.y - run.y;
      if (Math.abs(dy) > 0.25 && Math.hypot(run.vx, run.vy) < 3.4) {
        sweeping = true;
        side = dy < 0 ? -1 : 1;
        effort = 0.55 + st.rink.ai * 0.18;
      }
    }
    const staminaFactor = 0.30 + 0.70 * (st.stamina[st.turn] / 100);
    st.sweeping = sweeping && st.stamina[st.turn] > 1;
    st.sweepSide = side;
    st.sweepEffort = st.sweeping ? effort * staminaFactor : 0;
    if (st.sweeping) {
      st.stamina[st.turn] = Math.max(0, st.stamina[st.turn] - dt * 15 * effort);
      if (run && rng() < 0.75) {
        st.trail.push({
          x: run.x + 0.35, y: run.y + side * 0.34,
          ang: Math.atan2(run.vy, run.vx) * 0.4, life: 1,
        });
      }
    }

    // Physics at a slightly brisk clock so a draw takes ~7 seconds, not 11.
    const steps = 4;
    const sdt = (dt * 1.45) / steps;
    for (let i = 0; i < steps; i++) {
      const events = stepPhysics(st.stones, sdt, {
        friction: st.rink.friction,
        wear: st.wear,
        sweep: st.sweeping && run
          ? { stoneId: run.id, side, effort: st.sweepEffort }
          : null,
      });
      for (const ev of events) {
        if (ev.power > 0.25) {
          sound.clack(ev.power);
          const hit = st.stones.find((s) => s.id === ev.b);
          if (hit) {
            for (let k = 0; k < 8; k++) {
              st.particles.push({
                x: hit.x, y: hit.y,
                vx: (rng() - 0.5) * 1.6, vy: (rng() - 0.5) * 1.6 - 0.4,
                r: 1.6 + rng() * 2, life: 0.8,
              });
            }
          }
        }
      }
    }
    const runSpeed = run && !run.dead ? Math.hypot(run.vx, run.vy) : 0;
    st.perfectWindow = st.sweeping && sweepWindow(runSpeed) === 'perfect';
    st.combo = comboStep(st.combo, dt, st.perfectWindow);
    sound.update(runSpeed, st.sweepEffort);
    if (!anyMoving(st.stones)) {
      sound.update(0, 0);
      settleStone();
    }
  } else {
    sound.update(0, 0);
  }
}

function releaseThrow() {
  if (st.phase !== 'charge') return;
  const t = st.charge.t;
  // Green zone is 0.44–0.56 of the needle sweep.
  const off = Math.abs(t - 0.50);
  const grade = releaseGrade(t);
  const quality = grade === 'perfect' ? 1 : Math.max(0.72, 1 - off * 0.85);
  if (grade === 'perfect') { st.combo = Math.min(8, st.combo + 1); }
  throwStone(st.aim, quality);
}

// ---------------------------------------------------------------- input
function canvasPos(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - rect.left) * (W / rect.width),
    y: (ev.clientY - rect.top) * (H / rect.height),
  };
}

canvas.addEventListener('pointermove', (ev) => {
  const p = canvasPos(ev);
  mouse.x = p.x; mouse.y = p.y; mouse.seen = true;
  if (st.phase === 'aim' && st.humanTurn && st.mode !== 'menu' && !mouse.down) {
    const w = worldFromScreen(p.x, p.y);
    if (w.x > SHEET.hogX - 4 && p.y < 396) {
      st.aim.x = Math.max(SHEET.hogX - 2, Math.min(SHEET.backX + 0.6, w.x));
      st.aim.y = Math.max(-2.1, Math.min(2.1, w.y));
    }
  }
});

canvas.addEventListener('pointerdown', (ev) => {
  const p = canvasPos(ev);
  mouse.x = p.x; mouse.y = p.y; mouse.seen = true;
  sound.ensure();
  if (st.help) { st.help = false; return; }

  const btn = st.uiButtons.find((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
  if (btn) {
    sound.ui();
    handleButton(btn.id);
    return;
  }
  if (st.phase === 'practiceDone') {
    st.banner = null;
    if (st.practice.index >= 11) { st.mode = 'menu'; st.phase = 'aim'; }
    else { st.practice.index++; loadPracticeShot(); }
    return;
  }
  mouse.down = true;
  if (st.phase === 'aim' && st.humanTurn && st.mode !== 'menu') {
    st.phase = 'charge';
    st.charge.t = 0;
  }
});

window.addEventListener('pointerup', () => {
  const wasDown = mouse.down;
  mouse.down = false;
  if (wasDown && st.phase === 'charge') releaseThrow();
});

function handleButton(id) {
  if (id === 'play') startMatch();
  else if (id === 'practice') startPractice();
  else if (id === 'twoplayer') {
    st.twoPlayer = !st.twoPlayer;
    say(st.twoPlayer ? 'Two players, one sheet. Red throws first end.' : 'Back to playing the skip.');
  } else if (id.startsWith('rink:')) {
    st.rinkIdx = Number(id.slice(5));
    st.rink = RINKS[st.rinkIdx];
    say(`${st.rink.name} — skip ${st.rink.skip}, ice ${st.rink.iceLabel}, AI ${st.rink.aiLabel}.`);
  } else if (id.startsWith('call:') && st.phase === 'aim' && st.humanTurn) {
    setCall(id.slice(5));
  }
}

window.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  keys.add(k);
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) ev.preventDefault();
  sound.ensure();

  if (k === 'h') st.help = !st.help;
  if (k === 'p') st.paused = !st.paused;
  if (k === 'm') { st.muted = !st.muted; sound.setMuted(st.muted); }
  if (k === 'c') {
    const cams = ['overhead', 'broadcast', 'house', 'chase'];
    st.camera = cams[(cams.indexOf(st.camera) + 1) % cams.length];
    say(`Camera: ${st.camera}.`);
  }
  if (k === 'escape') { st.mode = 'menu'; st.phase = 'aim'; st.banner = null; }
  if (k === 'r' && st.mode !== 'menu') {
    if (st.mode === 'practice') startPractice(); else startMatch();
  }
  if (st.mode === 'menu' && (k === 'enter' || k === ' ')) startMatch();

  if (st.phase === 'aim' && st.humanTurn && st.mode !== 'menu') {
    const call = CALLS.find((c) => c.key === k);
    if (call) setCall(call.id);
    if (k === 'arrowup' || k === 'w') st.aim.carry = Math.min(9, st.aim.carry + 0.35);
    if (k === 'arrowdown' || k === 's') st.aim.carry = Math.max(-4.5, st.aim.carry - 0.35);
    if (k === 'arrowleft') st.aim.y = Math.max(-2.1, st.aim.y - 0.08);
    if (k === 'arrowright') st.aim.y = Math.min(2.1, st.aim.y + 0.08);
    if (k === 'q') { st.aim.spin = -Math.abs(st.aim.spin || 1); say('Turn flipped: curls up the sheet.'); }
    if (k === 'e') { st.aim.spin = Math.abs(st.aim.spin || 1); say('Turn flipped: curls down the sheet.'); }
    if (k === ' ' && !ev.repeat) { st.phase = 'charge'; st.charge.t = 0; }
  }
});

window.addEventListener('keyup', (ev) => {
  const k = ev.key.toLowerCase();
  keys.delete(k);
  if (k === ' ' && st.phase === 'charge') releaseThrow();
});

// ---------------------------------------------------------------- staging
// Deterministic screenshot scenes: ?shot=cover|aim|house|ladder
function stageShot(kind) {
  st.staged = true;
  st.rinkIdx = 2;
  st.rink = RINKS[2];
  st.names = ['RED', 'TEAL'];
  if (kind === 'ladder') {
    st.mode = 'menu';
    st.unlocked = 3;
    st.cleared = [true, true, false];
    st.end = 1; st.scores = [0, 0]; st.hammer = 0;
    st.thrown = [0, 0]; st.delivered = 0;
    say('The ladder: six rinks, quicker ice, sharper skips.');
    return;
  }
  st.mode = 'match';
  st.end = 6;
  st.scores = [4, 3];
  st.hammer = 0;
  st.turn = 0;
  st.humanTurn = true;
  st.stamina = [62, 78];
  st.wear = 0.55;
  // A lived-in end: guards up, stones in the house for both teams.
  addStone(1, 34.7, -0.55, { thrown: true, angle: 0.6 });
  addStone(0, 35.6, 0.8, { thrown: true, angle: 2.1 });
  addStone(1, 37.35, -1.0, { thrown: true, angle: 1.2 });
  addStone(0, 38.65, 0.8, { thrown: true, angle: 2.8 });
  addStone(1, 38.15, -0.15, { thrown: true, angle: 0.2 });
  addStone(0, 37.15, 1.1, { thrown: true, angle: 1.7 });
  addStone(1, 39.35, 1.2, { thrown: true, angle: 2.4 });
  st.thrown = [4, 4];
  st.delivered = 8;
  st.counting = scoreEnd(st.stones).counting;

  if (kind === 'cover') {
    st.phase = 'running';
    const run = addStone(0, 32.7, 0.85, { thrown: true, spin: 1, angle: 0.9 });
    run.vx = 3.1; run.vy = 0.12; run.moving = true;
    st.runningId = run.id;
    st.thrown = [5, 4];
    st.delivered = 9;
    st.sweeping = true;
    st.sweepSide = 1;
    st.sweepEffort = 0.85;
    st.combo = 4;
    st.perfectWindow = true;
    st.soClose = { dist: 0.42, best: 0.31, gap: 0.11, counting: false };
    st.wear = 0.68;
    st.aim = { call: 'draw', x: SHEET.teeX, y: 0.1, carry: 0, spin: 1 };
    for (let i = 0; i < 30; i++) {
      st.trail.push({
        x: 32.7 - i * 0.52, y: 0.85 + 0.34 + Math.sin(i * 0.5) * 0.05 + i * 0.014,
        ang: 0.05, life: 1 - i * 0.026,
      });
    }
    say('End 6, hammer red. Brush below the stone — bending it down toward the button. HARD! HARD!');
  } else if (kind === 'aim') {
    st.phase = 'aim';
    st.aim = { call: 'takeout', x: 38.15, y: -0.15, carry: 6.5, spin: -1 };
    say('TAKEOUT called — remove their best. Mouse aims, UP/DN weight, hold SPACE to throw.');
  } else if (kind === 'house') {
    st.phase = 'settle';
    st.camera = 'house';
    st.counting = scoreEnd(st.stones).counting;
    say('House cam: teal counting one, red needs the freeze.');
  }
}

if (shotMode) stageShot(shotMode);
else say('Pick a rink. Brush beside the running stone to bend it.');

window.render_game_to_text = () => JSON.stringify({
  mode: st.mode, phase: st.phase, end: st.end, scores: st.scores,
  hammer: st.hammer, turn: st.turn, delivered: st.delivered,
  stones: st.stones.filter((s) => !s.dead).map((s) => ({
    team: s.team, x: +s.x.toFixed(2), y: +s.y.toFixed(2),
  })),
  camera: st.camera, message: st.message,
});
window.advanceTime = (ms) => {
  const steps = Math.max(1, Math.round(ms / 16.7));
  for (let i = 0; i < steps; i++) update(1 / 60);
  draw(ctx, st);
};
void sx; void sy;

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw(ctx, st);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
