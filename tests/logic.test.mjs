// Pure-logic tests: physics, scoring, free guard zone, hammer, AI legality.
// Run: node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  SHEET, makeStone, simulate, throwVelocity, scoreEnd, nextHammer,
  fgzViolations, hogViolation, inHouse, mulberry32, cloneStones,
  releaseGrade, sweepWindow, comboStep, comboMultiplier, soClose, laneWear,
} from '../game/src/physics.js';
import { chooseShot, callTarget } from '../game/src/ai.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
}
function thrown(team, aimX, aimY, carry, friction = 0.54, spin = 1) {
  const s = makeStone(team, SHEET.hackX, 0);
  s.id = 100 + team;
  s.thrown = true;
  s.spin = spin;
  const v = throwVelocity(SHEET.hackX, 0, aimX, aimY, carry, friction);
  s.vx = v.vx; s.vy = v.vy; s.moving = true;
  return s;
}

check('draw weight reaches the house and stops there', () => {
  const s = thrown(0, SHEET.teeX, 0, 0);
  simulate([s], { friction: 0.54, wear: 0.3 });
  assert.ok(inHouse(s), `stone at ${s.x},${s.y} should be in the house`);
});

check('guard weight stops in front of the house', () => {
  const s = thrown(0, SHEET.teeX - 3.1, 0, 0);
  simulate([s], { friction: 0.54, wear: 0.3 });
  assert.ok(s.x > SHEET.hogX && s.x < SHEET.teeX - 1.83, `guard at x=${s.x}`);
});

check('curl bends the stone sideways, more when pebble is worn', () => {
  const fresh = thrown(0, SHEET.teeX, 0, 0, 0.54, 1);
  simulate([fresh], { friction: 0.54, wear: 0 });
  const worn = thrown(0, SHEET.teeX, 0, 0, 0.54, 1);
  simulate([worn], { friction: 0.54, wear: 1 });
  assert.ok(fresh.y > 0.25, `fresh curl y=${fresh.y}`);
  assert.ok(worn.y > fresh.y + 0.15, `worn ${worn.y} should curl more than fresh ${fresh.y}`);
});

check('directional sweeping bends the stone toward the brush', () => {
  const up = thrown(0, SHEET.teeX, 0, 0, 0.54, 0);
  simulate([up], { friction: 0.54, wear: 0, sweep: { stoneId: up.id, side: -1, effort: 0.9 } });
  const down = thrown(0, SHEET.teeX, 0, 0, 0.54, 0);
  simulate([down], { friction: 0.54, wear: 0, sweep: { stoneId: down.id, side: 1, effort: 0.9 } });
  const plain = thrown(0, SHEET.teeX, 0, 0, 0.54, 0);
  simulate([plain], { friction: 0.54, wear: 0 });
  assert.ok(up.y < plain.y - 0.4, `brush up: y=${up.y} vs plain ${plain.y}`);
  assert.ok(down.y > plain.y + 0.4, `brush down: y=${down.y} vs plain ${plain.y}`);
  assert.ok(up.x > plain.x + 1, 'sweeping also carries the stone farther');
});

check('takeout weight removes a house stone', () => {
  const target = makeStone(1, SHEET.teeX, 0);
  target.id = 7; target.thrown = true;
  const shot = thrown(0, SHEET.teeX, 0, 7, 0.54, 0);
  const stones = [target, shot];
  simulate(stones, { friction: 0.54, wear: 0.3 });
  assert.ok(target.dead || !inHouse(target), 'target should be gone from the house');
});

check('scoring counts only stones nearer than the opponent best', () => {
  const mk = (team, x, y, id) => { const s = makeStone(team, x, y); s.id = id; return s; };
  const stones = [
    mk(0, SHEET.teeX + 0.2, 0, 1),   // red closest
    mk(0, SHEET.teeX - 0.6, 0.3, 2), // red second
    mk(1, SHEET.teeX + 1.0, 0, 3),   // teal best, farther than both reds
    mk(0, SHEET.teeX + 1.5, 0, 4),   // red but behind teal best: no count
    mk(1, SHEET.teeX - 4, 0, 5),     // guard, not in house
  ];
  const score = scoreEnd(stones);
  assert.equal(score.team, 0);
  assert.equal(score.points, 2);
  assert.deepEqual(score.counting.sort(), [1, 2]);
  assert.equal(scoreEnd([]).team, null);
});

check('hammer: scorer hands it over, blank keeps it', () => {
  assert.equal(nextHammer(0, 0), 1);
  assert.equal(nextHammer(0, 1), 0);
  assert.equal(nextHammer(1, null), 1);
  assert.equal(nextHammer(0, null), 0);
});

check('free guard zone protects opponent guards for five stones', () => {
  const guard = makeStone(1, 34.8, 0);
  guard.id = 3;
  const before = [guard];
  const removed = [{ ...guard, dead: true }];
  assert.deepEqual(fgzViolations(before, removed, 0, 3), [3]);
  assert.deepEqual(fgzViolations(before, removed, 0, 5), [], 'after five stones it is fair game');
  const ownGuard = [{ ...guard, team: 0 }];
  assert.deepEqual(fgzViolations(ownGuard, removed, 0, 2), [], 'own guard is never protected');
  const houseStone = makeStone(1, SHEET.teeX, 0);
  houseStone.id = 4;
  assert.deepEqual(
    fgzViolations([houseStone], [{ ...houseStone, dead: true }], 0, 2), [],
    'house stones are not guards',
  );
});

check('hog line removes a stone that stops short untouched', () => {
  const short = thrown(0, SHEET.teeX - 8, 0, -2);
  simulate([short], { friction: 0.54, wear: 0 });
  assert.ok(hogViolation(short), `x=${short.x} should be hogged`);
  const touched = { ...short, touched: true };
  assert.equal(hogViolation(touched), false);
});

check('AI chooses a legal shot that lands in play', () => {
  const rng = mulberry32(99);
  const guard = makeStone(0, 34.8, 0.2);
  guard.id = 1; guard.thrown = true;
  const house = makeStone(0, SHEET.teeX + 0.3, 0);
  house.id = 2; house.thrown = true;
  const before = [guard, house];
  const choice = chooseShot(cloneStones(before), 1, 2, 0.54, 0.3, rng,
    { delivered: 3, hasHammer: false });
  assert.ok(['draw', 'guard', 'takeout', 'freeze', 'raise'].includes(choice.call));
  const sim = cloneStones(before);
  const shot = thrown(1, choice.aimX, choice.aimY, choice.carry, 0.54, choice.spin);
  sim.push(shot);
  simulate(sim, { friction: 0.54, wear: 0.3 });
  assert.deepEqual(fgzViolations(before, sim, 1, 3), [], 'AI must respect the free guard zone');
});

check('call targets point at sensible places', () => {
  const opp = makeStone(1, SHEET.teeX, 0.4);
  opp.id = 5;
  const takeout = callTarget('takeout', [opp], 0);
  assert.equal(takeout.x, SHEET.teeX);
  assert.ok(takeout.carry > 4, 'takeout needs hitting weight');
  const guard = callTarget('guard', [], 0);
  assert.ok(guard.x > SHEET.hogX && guard.x < SHEET.teeX - 1.83);
});

check('perfect timing: release grades and sweep window', () => {
  assert.equal(releaseGrade(0.50), 'perfect');
  assert.equal(releaseGrade(0.55), 'clean');
  assert.equal(releaseGrade(0.75), 'heavy');
  assert.equal(sweepWindow(2.0), 'perfect');
  assert.equal(sweepWindow(4.5), 'early');
  assert.equal(sweepWindow(0.1), 'dead');
});

check('combo stacks on effective sweeping and decays when released', () => {
  let c = 0;
  for (let i = 0; i < 60; i++) c = comboStep(c, 1 / 60, true);
  assert.ok(c > 2, `combo after 1s effective: ${c}`);
  assert.ok(comboMultiplier(c) > 1.4);
  for (let i = 0; i < 120; i++) c = comboStep(c, 1 / 60, false);
  assert.equal(c, 0);
  assert.ok(comboStep(7.9, 1, true) <= 8, 'combo caps at 8');
});

check('so close reports the real gap to the best stone', () => {
  const best = makeStone(1, SHEET.teeX + 0.31, 0); best.id = 1;
  const mine = makeStone(0, SHEET.teeX + 0.42, 0); mine.id = 2;
  const sc = soClose(mine, [best, mine]);
  assert.ok(Math.abs(sc.dist - 0.42) < 0.001);
  assert.ok(Math.abs(sc.gap - 0.11) < 0.001);
  assert.equal(sc.counting, false);
  const winner = makeStone(0, SHEET.teeX + 0.1, 0); winner.id = 3;
  assert.equal(soClose(winner, [best, winner]).counting, true);
});

check('worn centre lane curls more than a wide lane', () => {
  assert.ok(laneWear(0.8, 0) > laneWear(0.8, 1.8) + 0.3);
  assert.equal(laneWear(0, 0), 0);
});

console.log(`\n${passed} tests passed`);
