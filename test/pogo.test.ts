import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COURSE, COURSE_PIECES, COURSE_SPAWN, COURSE_SUMMIT } from '../src/pogo/course.ts';
import { CHIMNEY, GYM, STAIRS, STATIONS, STONES } from '../src/pogo/gym.ts';
import { PogoSim, STEP, type Phase, type PogoInput } from '../src/pogo/sim.ts';
import { Player, shakyHand } from './pogo-bot.ts';

const IDLE: PogoInput = { x: 0, z: 0, jump: false, hold: false };
const HOLD: PogoInput = { ...IDLE, hold: true };
const PERFECT = (): number => 0.02;

/** Reads the phase without TypeScript assuming it cannot change between steps. */
const phaseOf = (sim: PogoSim): Phase => sim.phase;

function run(sim: PogoSim, seconds: number, input: PogoInput = IDLE): string[] {
  const events: string[] = [];
  for (let i = 0; i < seconds / STEP; i++) events.push(...sim.step(input).map((event) => event.type));
  return events;
}

function averageBounce(sim: PogoSim, spread: number): number {
  sim.teleport([2, 0, 15]);
  const player = new Player(sim, shakyHand(spread));
  for (let i = 0; i < 60 / STEP; i++) player.step();
  const heights = player.events.flatMap((event) => (event.type === 'apex' ? [event.height] : []));
  return heights.reduce((sum, height) => sum + height, 0) / heights.length;
}

test('holding a direction and Space is always safe on the floor', async () => {
  const sim = await PogoSim.create(GYM, STATIONS[0]!.spawn);
  for (const [x, z] of [[1, 0], [-1, 0], [0, -1], [0.7, -0.7]] as const) {
    sim.teleport([-2, 0, 14]);
    const events = run(sim, 2.5, { ...HOLD, x, z });
    assert.ok(!events.includes('tumble'));
    assert.ok((sim.com.x + 2) * x + (sim.com.z - 14) * z > 3);
  }
  run(sim, 4);
  assert.equal(sim.phase, 'rest');
  assert.ok(sim.up.y > 0.99);
});

test('better timing means higher bounces, at every skill level', async () => {
  const sim = await PogoSim.create(GYM, STATIONS[0]!.spawn);
  const held = (sim.tuning.hop ** 2) / (2 * sim.tuning.gravity);
  const heights = [0.2, 0.12, 0.07, 0.03].map((spread) => averageBounce(sim, spread));
  console.log(`held ${held.toFixed(1)} m; error 200/120/70/30 ms: ${heights.map((h) => h.toFixed(1)).join(' / ')} m`);
  assert.ok(heights[0]! > held);
  for (let i = 1; i < heights.length; i++) assert.ok(heights[i]! > heights[i - 1]! + 0.15);
});

test('mashing Space is no better than holding it', async () => {
  const sim = await PogoSim.create(GYM, STATIONS[0]!.spawn);
  let best = 0;
  for (let i = 0; i < 15 / STEP; i++) {
    for (const event of sim.step({ ...HOLD, jump: i % 8 === 0 })) {
      if (event.type === 'apex') best = Math.max(best, event.height);
    }
  }
  assert.ok(best < 1.4, `mashing reached ${best}`);
});

test('a player with average timing can cross stairs and stones', async () => {
  const sim = await PogoSim.create(GYM, STATIONS[0]!.spawn);
  for (const [station, pieces] of [[1, STAIRS], [2, STONES]] as const) {
    let seconds = 0;
    sim.teleport(STATIONS[station]!.spawn);
    for (const [i, piece] of pieces.entries()) {
      const player = new Player(sim, shakyHand(0.07, 7));
      const taken = player.goTo(piece, 40, pieces[i - 1]);
      assert.ok(taken !== null, `cube ${piece.label} not reached from ${sim.com.toArray().map((v) => v.toFixed(1))}`);
      seconds += taken;
    }
    console.log(`${STATIONS[station]!.name}: ${seconds.toFixed(0)}s`);
  }
});

test('a timed press saves a long fall, holding or missing does not', async () => {
  const sim = await PogoSim.create(GYM, STATIONS[0]!.spawn);
  const after = (height: number, mode: 'timed' | 'held'): number | 'tumble' => {
    sim.teleport([2, 0, 15]);
    sim.com.y += height;
    sim.phase = 'air';
    const player = new Player(sim, PERFECT);
    for (let i = 0; i < 6 / STEP; i++) {
      for (const event of mode === 'timed' ? player.step() : sim.step(HOLD)) {
        if (event.type === 'tumble') return 'tumble';
        if (event.type === 'apex') return event.height;
      }
    }
    return 0;
  };
  assert.notEqual(after(5, 'held'), 'tumble');
  for (const height of [12, 20, 30]) {
    const saved = after(height, 'timed');
    assert.ok(typeof saved === 'number' && saved > height * 0.5 && saved < height);
    assert.equal(after(height, 'held'), 'tumble');
  }
  run(sim, 8);
  assert.equal(phaseOf(sim), 'rest');
});

test('the chimney can be climbed by steering to each wall and pressing on time', async () => {
  const sim = await PogoSim.create(GYM, STATIONS[0]!.spawn);
  for (const spread of [0.02, 0.05]) {
    sim.teleport(STATIONS[3]!.spawn);
    const player = new Player(sim, shakyHand(spread, 3));
    let side = -1;
    let best = 0;
    for (let i = 0; i < 25 / STEP; i++) {
      const onWall = sim.phase === 'spring' && sim.height > 0.3;
      if (player.step(side).some((event) => event.type === 'launch') && onWall) side = -side;
      if (sim.phase !== 'tumble') best = Math.max(best, sim.height);
    }
    console.log(`chimney with ${spread * 1000} ms error: ${best.toFixed(1)} m`);
    assert.ok(best > CHIMNEY[1]!.top[1]);
  }
});

test('every jump of the pogo climb is within reach of a player with average timing', async () => {
  const sim = await PogoSim.create(COURSE_PIECES, COURSE_SPAWN);
  const tries = 8;
  const rates = COURSE.map((piece, i) => {
    let successes = 0;
    for (let seed = 1; seed <= tries; seed++) {
      sim.teleport(i === 0 ? COURSE_SPAWN : COURSE[i - 1]!.top);
      if (new Player(sim, shakyHand(0.06, seed * 101)).goTo(piece, 15, COURSE[i - 1]) !== null) successes++;
    }
    return successes / tries;
  });
  console.log(`pogo summit ${COURSE_SUMMIT.toFixed(0)} m, ${COURSE.length} platforms`);
  console.log('pogo success per jump:', rates.map((rate) => Math.round(rate * 100)).join(' '));
  rates.forEach((rate, i) => assert.ok(rate >= 0.5, `jump ${i} works ${rate * 100}% of the time`));
});
