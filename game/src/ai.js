// The AI skip. It does not cheat with hidden aim: it builds candidate shots
// from the same five calls a human picks (draw, guard, takeout, freeze,
// raise), simulates every one on the real physics, and keeps the position it
// likes best. Difficulty changes how many candidates it tries and how much
// execution noise lands on the chosen shot.

import {
  SHEET, cloneStones, simulate, throwVelocity, distToTee, inHouse,
  inFreeGuardZone, scoreEnd,
} from './physics.js';

export const CALLS = [
  { id: 'draw', label: 'DRAW', key: '1', hint: 'settle in the house' },
  { id: 'guard', label: 'GUARD', key: '2', hint: 'cover the front' },
  { id: 'takeout', label: 'TAKEOUT', key: '3', hint: 'remove their best' },
  { id: 'freeze', label: 'FREEZE', key: '4', hint: 'snuggle up to theirs' },
  { id: 'raise', label: 'RAISE', key: '5', hint: 'tap ours in' },
];

// Where each call wants the stone to finish, given the current position.
// Returns { x, y, carry } — aim point plus metres of carry past it.
export function callTarget(callId, stones, team) {
  const opp = stones.filter((s) => !s.dead && s.team !== team && inHouse(s))
    .sort((a, b) => distToTee(a) - distToTee(b));
  const own = stones.filter((s) => !s.dead && s.team === team && !inHouse(s)
    && s.x > SHEET.hogX - 2).sort((a, b) => distToTee(a) - distToTee(b));
  switch (callId) {
    case 'guard':
      return { x: SHEET.teeX - 3.1, y: opp.length ? opp[0].y * 0.7 : 0, carry: 0 };
    case 'takeout':
      if (opp.length) return { x: opp[0].x, y: opp[0].y, carry: 6.5 };
      return { x: SHEET.teeX, y: 0, carry: 5 };
    case 'freeze':
      if (opp.length) return { x: opp[0].x - SHEET.stoneR * 2.05, y: opp[0].y, carry: 0.15 };
      return { x: SHEET.teeX - 0.4, y: 0, carry: 0 };
    case 'raise':
      if (own.length) return { x: own[0].x, y: own[0].y, carry: 3.2 };
      return { x: SHEET.teeX, y: 0, carry: 0.4 };
    case 'draw':
    default:
      // Draw to the button, or tuck behind a guard if one is standing.
      return { x: SHEET.teeX + 0.15, y: 0, carry: 0 };
  }
}

// How much the AI likes a settled position, from `team`'s side of the sheet.
export function evaluate(stones, team, ctx = {}) {
  const score = scoreEnd(stones);
  let value = 0;
  if (score.team === team) value += 3.2 + score.points * 1.7;
  else if (score.team !== null) value -= 3.2 + score.points * 1.7;

  for (const s of stones) {
    if (s.dead) continue;
    const d = distToTee(s);
    const mine = s.team === team;
    if (inHouse(s)) {
      // Closer is worth more, steeply near the button.
      const w = 2.6 / (0.35 + d);
      value += mine ? w : -w;
    } else if (inFreeGuardZone(s)) {
      // A guard only matters if it actually covers something.
      const covered = stones.some((o) => o !== s && !o.dead && inHouse(o)
        && Math.abs(o.y - s.y) < 0.55 && o.x > s.x);
      const w = covered ? 0.85 : 0.3;
      value += mine ? w : -w;
    } else if (s.x > SHEET.hogX && d < 4.5) {
      value += mine ? 0.12 : -0.12;
    }
  }
  // With hammer late, a blank is fine; without it, stealing is gold.
  if (ctx.hasHammer && score.team === null) value += 0.4;
  if (!ctx.hasHammer && score.team === team) value += 0.8;
  return value;
}

const LEVELS = [
  { name: 'CLUB', candidates: 26, noise: 0.085, calls: ['draw', 'guard', 'takeout'] },
  { name: 'PROVINCIAL', candidates: 64, noise: 0.045, calls: ['draw', 'guard', 'takeout', 'freeze'] },
  { name: 'WORLD', candidates: 140, noise: 0.018, calls: ['draw', 'guard', 'takeout', 'freeze', 'raise'] },
];
export function aiLevel(n) { return LEVELS[Math.max(0, Math.min(2, n))]; }

// Choose a shot. Returns { call, aimX, aimY, carry, spin } ready to throw,
// with execution noise for the level already applied.
export function chooseShot(stones, team, level, friction, wear, rng, ctx = {}) {
  const cfg = aiLevel(level);
  const perCall = Math.max(4, Math.floor(cfg.candidates / cfg.calls.length));
  let best = null;

  for (const callId of cfg.calls) {
    const target = callTarget(callId, stones, team);
    for (let i = 0; i < perCall; i++) {
      // Spread candidates around the call target; the first is the textbook
      // shot, the rest explore lines and weights a skip might fancy.
      const spread = i === 0 ? 0 : 1;
      const aimX = target.x + (rng() - 0.5) * 1.1 * spread;
      const aimY = target.y + (rng() - 0.5) * 1.5 * spread;
      const carry = Math.max(-1.2, target.carry + (rng() - 0.5) * 2.4 * spread);
      const spin = (aimY > 0.15 ? -1 : aimY < -0.15 ? 1 : (rng() < 0.5 ? 1 : -1))
        * (0.75 + rng() * 0.45);
      const sim = cloneStones(stones);
      const thrown = {
        team, x: SHEET.hackX, y: 0, vx: 0, vy: 0, spin, angle: 0,
        moving: true, dead: false, thrown: true, touched: false, id: 999,
      };
      const v = throwVelocity(SHEET.hackX, 0, aimX, aimY, carry, friction);
      thrown.vx = v.vx; thrown.vy = v.vy;
      sim.push(thrown);
      simulate(sim, { friction, wear });
      // A candidate that breaks the free guard zone is not a candidate.
      let value = evaluate(sim, team, ctx);
      if (ctx.delivered < 5) {
        const before = new Map(stones.map((s) => [s.id, s]));
        for (const s of sim) {
          const was = before.get(s.id);
          if (was && was.team !== team && inFreeGuardZone(was)
            && (s.dead || !inFreeGuardZone(s))) value -= 25;
        }
      }
      if (thrown.dead) value -= 0.6;
      if (!best || value > best.value) {
        best = { value, call: callId, aimX, aimY, carry, spin };
      }
    }
  }

  // Execution noise: the arm is not the brain.
  const n = cfg.noise;
  best.aimY += (rng() - 0.5) * 2 * n * 6;
  best.carry += (rng() - 0.5) * 2 * n * 9;
  best.spin *= 1 + (rng() - 0.5) * n * 2;
  return best;
}
