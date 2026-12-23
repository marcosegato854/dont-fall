import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HAZARDS, PLATFORMS, PROPS, ROOF, ROOM, ROUTE, SHORTCUTS, SPAWN, STARS, SUMMIT, type PlatformDef } from '../src/level.ts';
import { MAX_STAMINA, Simulation, STEP, type Input } from '../src/sim.ts';
import { travel } from './bot.ts';

const IDLE: Input = { x: 0, z: 0, jumpPressed: false, jumpHeld: false, sprint: false };

const byId = (id: string): PlatformDef => PLATFORMS.find((def) => def.id === id)!;

function settle(sim: Simulation, seconds: number): void {
  for (let i = 0; i < seconds / STEP; i++) sim.step(IDLE);
}

test('the whole route can be climbed on foot, from the rug to the moon', async () => {
  const sim = await Simulation.create();
  const trip = travel(sim, ROUTE, { fromFloor: true });
  const where = sim.pos.map((v) => v.toFixed(1)).join(', ');
  assert.ok(trip.ok && sim.won, `failed after platform ${trip.reached} (${ROUTE[trip.reached]?.kind}), now at ${where}`);
  assert.ok(sim.pos[1] > SUMMIT - 0.2);
  console.log(`summit ${SUMMIT.toFixed(0)} m in ${trip.seconds.toFixed(0)}s, lowest stamina ${trip.lowestStamina.toFixed(0)}`);
});

test('every shortcut can be completed', async () => {
  const sim = await Simulation.create();
  for (const { from, via, to } of SHORTCUTS) {
    sim.reset();
    sim.teleport(byId(from).top);
    const trip = travel(sim, [byId(from), ...via, byId(to)]);
    assert.ok(trip.ok, `shortcut from ${from}: failed after step ${trip.reached}`);
  }
});

test('every star can be collected without getting stuck', async () => {
  const sim = await Simulation.create();
  for (const [i, star] of STARS.entries()) {
    const from = byId(star.from);
    sim.reset();
    sim.teleport(from.top);
    if (star.perch) {
      assert.ok(travel(sim, [from, star.perch]).ok, `star ${i}: perch out of reach`);
      assert.ok(travel(sim, [star.perch, from]).ok, `star ${i}: no way back`);
    } else if (from.bounce) {
      sim.teleport([from.top[0], from.top[1] + 1, from.top[2]]);
      sim.step(IDLE);
      assert.ok(travel(sim, [from, byId('over-bed')], { through: star.pos, bouncing: true }).ok, `star ${i}`);
    } else if (from.id === 'drum') {
      const teddy = PROPS.find((def) => def.kind === 'teddy')!;
      assert.ok(travel(sim, [from, teddy]).ok, `star ${i}`);
      sim.teleport(teddy.top);
      settle(sim, 0.1);
    } else {
      settle(sim, 0.2);
    }
    assert.ok(sim.stars.has(i), `star ${i} not collected`);
  }
});

test('falling off the house leads back to the rug, falling through the skylight to the bedroom', async () => {
  const sim = await Simulation.create();
  sim.teleport([ROOF.half + 3, ROOF.top, 0]);
  const events: string[] = [];
  for (let i = 0; i < 3 / STEP; i++) events.push(...sim.step(IDLE).map((event) => event.type));
  assert.ok(events.includes('garden'));
  assert.ok(Math.hypot(sim.pos[0] - SPAWN[0], sim.pos[2] - SPAWN[2]) < 0.1);
  sim.teleport([3, ROOF.top + 20, 5]);
  settle(sim, 4);
  assert.ok(sim.pos[1] < ROOM.height);
});

test('a saved run resumes where it was left', async () => {
  const sim = await Simulation.create();
  sim.teleport(ROUTE[5]!.top);
  settle(sim, 1);
  sim.stars.add(3);
  sim.runTime = 42;
  const run = JSON.parse(JSON.stringify(sim.save()));
  sim.reset();
  sim.load(run);
  settle(sim, 0.5);
  assert.equal(sim.ground?.def, ROUTE[5]);
  assert.deepEqual([sim.runTime, [...sim.stars]], [42, [3]]);
});

test('gravity is weaker in space', async () => {
  const sim = await Simulation.create();
  const jumpFrom = (def: PlatformDef): number => {
    sim.teleport(def.top);
    settle(sim, 0.3);
    const floor = sim.pos[1];
    let top = 0;
    for (let i = 0; i < 90; i++) {
      sim.step({ ...IDLE, jumpPressed: i === 0, jumpHeld: true });
      top = Math.max(top, sim.pos[1] - floor);
    }
    return top;
  };
  assert.ok(jumpFrom(ROUTE[ROUTE.length - 1]!) > jumpFrom(ROUTE[0]!) * 1.5);
});

test('cookies drop the player and then come back', async () => {
  const sim = await Simulation.create();
  const cookie = sim.platforms.find((platform) => platform.def.crumbles)!;
  sim.teleport(cookie.def.top);
  settle(sim, 0.5);
  assert.equal(sim.ground, cookie);
  settle(sim, 1);
  assert.ok(cookie.broken);
  assert.ok(sim.pos[1] < cookie.def.top[1] - 1);
  settle(sim, 3);
  assert.equal(cookie.broken, false);
});

test('standing still on a moving platform keeps the player on it', async () => {
  const sim = await Simulation.create();
  const wagon = sim.platforms.find((platform) => platform.def.motion)!;
  sim.teleport([wagon.pos[0], wagon.def.top[1], wagon.pos[2]]);
  settle(sim, 9);
  assert.equal(sim.ground, wagon);
  assert.ok(Math.abs(sim.pos[2] - wagon.pos[2]) < 0.3);
});

test('tapping jump goes lower than holding it', async () => {
  const sim = await Simulation.create();
  const apex = (held: boolean): number => {
    sim.reset();
    settle(sim, 0.5);
    let top = 0;
    for (let i = 0; i < 60; i++) {
      sim.step({ ...IDLE, jumpPressed: i === 0, jumpHeld: held || i < 4 });
      top = Math.max(top, sim.pos[1]);
    }
    return top;
  };
  const tap = apex(false);
  const hold = apex(true);
  assert.ok(hold > 2.1, `held jump reached ${hold}`);
  assert.ok(tap < hold * 0.6, `tap ${tap}, hold ${hold}`);
});

test('the player rests exactly on the surface, even half over an edge', async () => {
  const sim = await Simulation.create();
  const cube = ROUTE.find((def) => def.kind === 'cube')!;
  const edge = cube.top[0] - cube.size[0] / 2;
  for (const x of [cube.top[0], edge + 0.05]) {
    sim.teleport([x, cube.top[1], cube.top[2]]);
    settle(sim, 5);
    assert.ok(sim.grounded);
    assert.ok(Math.abs(sim.pos[1] - cube.top[1]) < 0.05, `x ${x}: feet at ${sim.pos[1]}`);
  }
});
test('stamina: hops are cheap, full jumps are not, and only rest restores it', async () => {
  const sim = await Simulation.create();
  const cost = (holdSteps: number): number => {
    sim.reset();
    settle(sim, 0.5);
    for (let i = 0; i < 20; i++) sim.step({ ...IDLE, jumpPressed: i === 0, jumpHeld: i < holdSteps });
    return MAX_STAMINA - sim.stamina;
  };
  const hop = cost(2);
  const full = cost(60);
  assert.ok(hop < 10 && full > hop * 2, `hop ${hop}, full ${full}`);
  settle(sim, 3);
  assert.equal(sim.stamina, MAX_STAMINA);
});

test('running out of stamina locks sprint and full jumps until rested', async () => {
  const sim = await Simulation.create();
  sim.teleport([0, 0, 20]);
  settle(sim, 0.2);
  for (let i = 0; i < 6 / STEP && !sim.exhausted; i++) {
    sim.step({ ...IDLE, x: Math.floor(i / 60) % 2 ? 1 : -1, sprint: true });
  }
  assert.ok(sim.exhausted);
  const floor = sim.pos[1];
  let top = 0;
  for (let i = 0; i < 25; i++) {
    sim.step({ ...IDLE, jumpPressed: i === 0, jumpHeld: true, sprint: true });
    top = Math.max(top, sim.pos[1] - floor);
  }
  assert.ok(top > 0.5 && top < 1.2, `exhausted jump reached ${top}`);
  settle(sim, 1.5);
  assert.equal(sim.exhausted, false);
});

test('a hammer knocks the player off a plank', async () => {
  const sim = await Simulation.create();
  const plank = ROUTE.find((def) => def.kind === 'plank')!;
  assert.ok(HAZARDS.some((hazard) => hazard.kind === 'hammer' && hazard.pivot[0] === plank.top[0]));
  sim.teleport(plank.top);
  let hit = false;
  for (let i = 0; i < 4 / STEP; i++) hit = sim.step(IDLE).some((event) => event.type === 'hit') || hit;
  assert.ok(hit);
  assert.ok(sim.pos[1] < plank.top[1] - 2);
});
