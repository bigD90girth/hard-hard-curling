// HARD! HARD! — pure curling physics + rules. No DOM, no rendering: the game,
// the AI skip and the node tests all run this exact code.
//
// World units are metres on a horizontal sheet. x runs hack (left) to house
// (right), y is across the sheet with 0 on the centre line. The stone radius
// is deliberately chunky (arcade readability at duel scale); every other
// dimension follows a real sheet: 1.83 m house, hog line 6.40 m short of the
// tee, free guard zone between hog line and tee.

export const SHEET = {
  hackX: 2.0,
  hogX: 31.6,          // far hog line; tee is 6.40 m beyond it
  teeX: 38.0,
  backX: 39.83,
  endX: 42.4,          // stones past here are out of play
  halfWidth: 2.35,     // side lines
  houseR: 1.83,
  stoneR: 0.22,
};

export const TEAMS = ['red', 'teal'];

export function makeStone(team, x, y) {
  return {
    team, x, y, vx: 0, vy: 0, spin: 0, angle: 0,
    moving: false, dead: false, thrown: false, touched: false, id: 0,
  };
}

export function speedOf(s) { return Math.hypot(s.vx, s.vy); }

export function distToTee(s) { return Math.hypot(s.x - SHEET.teeX, s.y); }

export function inHouse(s) { return !s.dead && distToTee(s) <= SHEET.houseR + SHEET.stoneR; }

// A guard sits between the far hog line and the tee line, outside the house.
export function inFreeGuardZone(s) {
  return !s.dead && s.x > SHEET.hogX && s.x < SHEET.teeX && !inHouse(s)
    && Math.abs(s.y) <= SHEET.halfWidth;
}

export function cloneStones(stones) {
  return stones.map((s) => ({ ...s }));
}

// One physics step. opts: { friction, wear (0..1 pebble wear), sweep }
// sweep: null or { stoneId, side (-1 bends up-screen, +1 down), effort 0..1 }.
// Returns collision events [{a, b, power}] for sound / hog-line bookkeeping.
export function stepPhysics(stones, dt, opts = {}) {
  const friction = opts.friction ?? 0.55;
  const wear = opts.wear ?? 0;
  const sweep = opts.sweep ?? null;
  const events = [];

  for (const s of stones) {
    if (s.dead) continue;
    const sp = speedOf(s);
    if (sp <= 0) { s.moving = false; continue; }
    s.moving = true;
    const ux = s.vx / sp, uy = s.vy / sp;

    let mu = friction;
    let latX = 0, latY = 0;
    const sweeping = sweep && sweep.stoneId === s.id && sp > 0.25;
    if (sweeping) {
      // Directional sweeping: the brush warms one side of the running band.
      // Friction drops (stone carries) and the stone bends toward the brush.
      const eff = Math.max(0, Math.min(1, sweep.effort));
      mu *= 1 - 0.40 * eff;
      const bend = 0.09 * eff * sweep.side;
      // Lateral in screen terms: mostly across the sheet, slight forward bias
      // removed so the bend never adds energy along the travel direction.
      latY += bend;
      const along = latX * ux + latY * uy;
      latX -= along * ux; latY -= along * uy;
    }

    // Curl: rotation drags the stone sideways, and it bites harder as the
    // stone slows. Worn pebble late in an end lets it curl more still.
    const curlA = (0.105 * s.spin * (0.78 + 0.55 * laneWear(wear, s.y))) / (sp + 0.55);
    latX += -uy * curlA;
    latY += ux * curlA;

    let nvx = s.vx + (latX - ux * mu) * dt;
    let nvy = s.vy + (latY - uy * mu) * dt;
    // Friction alone must never reverse the stone.
    if (nvx * ux + nvy * uy < 0 && !sweeping) { nvx = 0; nvy = 0; }
    s.vx = nvx; s.vy = nvy;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.angle += s.spin * dt * 1.9;
    s.spin *= Math.max(0, 1 - 0.055 * dt);

    if (speedOf(s) < 0.045) { s.vx = 0; s.vy = 0; s.moving = false; }
    if (s.x > SHEET.endX || s.x < -0.6 || Math.abs(s.y) > SHEET.halfWidth + SHEET.stoneR) {
      s.dead = true; s.moving = false; s.vx = 0; s.vy = 0;
    }
  }

  // Stone-on-stone: equal masses, near-elastic, a little spin changes hands.
  for (let i = 0; i < stones.length; i++) {
    const a = stones[i];
    if (a.dead) continue;
    for (let j = i + 1; j < stones.length; j++) {
      const b = stones[j];
      if (b.dead) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      const min = SHEET.stoneR * 2;
      if (d2 >= min * min || d2 === 0) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, ny = dy / d;
      const overlap = (min - d) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap;
      b.x += nx * overlap; b.y += ny * overlap;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
      const closing = rvx * nx + rvy * ny;
      if (closing < 0) {
        const rest = 0.94;
        const impulse = -(1 + rest) * closing / 2;
        a.vx -= impulse * nx; a.vy -= impulse * ny;
        b.vx += impulse * nx; b.vy += impulse * ny;
        // Tangential rub transfers a slice of rotation.
        const tx = -ny, ty = nx;
        const rub = (rvx * tx + rvy * ty) * 0.06;
        a.spin += rub; b.spin -= rub;
        const spinSwap = (a.spin - b.spin) * 0.12;
        a.spin -= spinSwap; b.spin += spinSwap;
        a.touched = true; b.touched = true;
        a.moving = speedOf(a) > 0; b.moving = speedOf(b) > 0;
        events.push({ a: a.id, b: b.id, power: Math.abs(closing) });
      }
    }
  }
  return events;
}

export function anyMoving(stones) {
  return stones.some((s) => !s.dead && speedOf(s) > 0);
}

// Run a throw to rest (AI candidates, tests). Fixed small steps keep the
// simulation identical to what the player watches.
export function simulate(stones, opts = {}, maxSeconds = 30) {
  const dt = 1 / 240;
  let t = 0;
  while (anyMoving(stones) && t < maxSeconds) {
    stepPhysics(stones, dt, opts);
    t += dt;
  }
  // Only settle velocities when everything actually stopped; a caller may
  // simulate in slices (the aim preview does) and keep the stone rolling.
  if (!anyMoving(stones)) {
    for (const s of stones) { s.vx = 0; s.vy = 0; s.moving = false; }
  }
  return stones;
}

// Throw velocity for a target point and a weight expressed as "how far past
// the target the stone would carry on empty ice", in metres.
export function throwVelocity(fromX, fromY, aimX, aimY, carryPast, friction) {
  const dx = aimX - fromX, dy = aimY - fromY;
  const dist = Math.hypot(dx, dy);
  const v = Math.sqrt(2 * friction * Math.max(1, dist + carryPast));
  return { vx: (dx / dist) * v, vy: (dy / dist) * v, speed: v };
}

// Scoring: the team with the closest stone counts every stone nearer the tee
// than the opponent's best. Returns { team: 0|1|null, points, counting: [ids] }.
export function scoreEnd(stones) {
  const live = stones.filter(inHouse);
  if (!live.length) return { team: null, points: 0, counting: [] };
  const ranked = live
    .map((s) => ({ s, d: distToTee(s) }))
    .sort((p, q) => p.d - q.d);
  const winner = ranked[0].s.team;
  const oppBest = ranked.find((r) => r.s.team !== winner);
  const limit = oppBest ? oppBest.d : Infinity;
  const counting = ranked.filter((r) => r.s.team === winner && r.d < limit);
  return { team: winner, points: counting.length, counting: counting.map((r) => r.s.id) };
}

// Hammer after an end: the scoring team hands it over; a blank end keeps it.
export function nextHammer(hammer, scoredTeam) {
  if (scoredTeam === null || scoredTeam === undefined) return hammer;
  return 1 - scoredTeam;
}

// Free guard zone, 5-rock rule: before five stones have been delivered in the
// end, an opponent guard in the zone may not be removed from play. Compare a
// pre-throw snapshot with the settled stones; returns the violated guard ids.
export function fgzViolations(before, after, throwerTeam, stonesDeliveredBefore) {
  if (stonesDeliveredBefore >= 5) return [];
  const afterById = new Map(after.map((s) => [s.id, s]));
  const bad = [];
  for (const s of before) {
    if (s.team === throwerTeam) continue;
    if (!inFreeGuardZone(s)) continue;
    const now = afterById.get(s.id);
    if (!now || now.dead || !inFreeGuardZone(now)) bad.push(s.id);
  }
  return bad;
}

// Hog line: a delivered stone that stops short of the far hog line without
// touching another stone is removed.
export function hogViolation(stone) {
  return !stone.dead && stone.thrown && !stone.touched
    && stone.x + SHEET.stoneR < SHEET.hogX;
}

// --- R2 amplifiers: Perfect Timing, Combo, So Close (pure, tested) ---
// Release needle: green is 0.44-0.56, perfect is the 80-120ms heart of it.
export function releaseGrade(t) {
  const off = Math.abs(t - 0.50);
  if (off <= 0.025) return 'perfect';
  if (off <= 0.06) return 'clean';
  if (off <= 0.16) return 'loose';
  return 'heavy';
}
// Sweeping only bends hard while the stone still has pace; that window is
// the Perfect Timing cue the player chases with the brush.
export function sweepWindow(speed) {
  if (speed > 3.6) return 'early';
  if (speed >= 1.1) return 'perfect';
  if (speed > 0.25) return 'late';
  return 'dead';
}
// Combo: consecutive effective sweeping in the perfect window stacks a
// multiplier; letting go decays it. One repeated move cannot hold it
// forever because stamina drains while it climbs.
export function comboStep(combo, dt, effective) {
  if (effective) return Math.min(8, combo + dt * 2.4);
  return Math.max(0, combo - dt * 3.2);
}
export function comboMultiplier(combo) {
  return 1 + Math.floor(combo) * 0.25;
}
// So Close: how near the button, against the best stone already there.
// Never faked: both numbers come straight from distToTee.
export function soClose(stone, stones) {
  if (!stone || stone.dead) return null;
  const d = distToTee(stone);
  const others = stones.filter((s) => s !== stone && !s.dead && inHouse(s));
  const best = others.length ? Math.min(...others.map(distToTee)) : null;
  return { dist: d, best, gap: best === null ? null : d - best, counting: best === null || d < best };
}
// Worn-lane curl: pebble wear is not uniform, the centre lane the stones
// actually run wears first, so a stone there curls more than one wide.
export function laneWear(wear, y) {
  const lane = Math.exp(-(y * y) / 1.1);
  return Math.max(0, Math.min(1, wear * (0.35 + 0.85 * lane)));
}

// Deterministic RNG so ?seed= and screenshot staging are reproducible.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
