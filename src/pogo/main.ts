import * as THREE from 'three';
import './pogo.css';
import { ROOM, isInGarden, zoneAt } from '../level.ts';
import type { SavedRun } from '../sim.ts';
import { createStage } from '../stage.ts';
import { formatTime, loadRun, recordRun, saveRun } from '../storage.ts';
import { buildPlatform } from '../visuals.ts';
import { COURSE, COURSE_PIECES, COURSE_SPAWN, COURSE_SUMMIT } from './course.ts';
import { GYM, STATIONS, type GymPiece } from './gym.ts';
import { DEFAULT_TUNING, PogoSim, STEP, type Grade, type PogoEvent, type PogoInput, type Tuning } from './sim.ts';
import { playBoing, playCrash, playLand, unlockAudio } from './sound.ts';
import { buildPogo } from './view.ts';

const TUNING_KEY = 'dont-fall:pogo-tuning:v2';
const LOOK_SPEED = 0.0024;
/** Drops smaller than this are part of normal bouncing. */
const REPORTED_FALL = 5;

const isGym = new URLSearchParams(location.search).has('palestra');
document.body.dataset.mode = isGym ? 'gym' : 'course';

const SLIDERS: { key: keyof Tuning; label: string; min: number; max: number; step: number }[] = [
  { key: 'gravity', label: 'Gravità', min: 12, max: 40, step: 1 },
  { key: 'hop', label: 'Saltello da fermo', min: 4, max: 11, step: 0.1 },
  { key: 'kick', label: 'Spinta della molla', min: 2, max: 10, step: 0.1 },
  { key: 'momentum', label: 'Slancio conservato', min: 0.55, max: 0.8, step: 0.01 },
  { key: 'lean', label: 'Inclinazione', min: 12, max: 40, step: 1 },
  { key: 'airControl', label: 'Controllo in volo', min: 0, max: 20, step: 1 },
  { key: 'window', label: 'Finestra perfetto (ms)', min: 60, max: 320, step: 10 },
];

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const pieces: GymPiece[] = isGym ? GYM : COURSE_PIECES;
const sim = await PogoSim.create(pieces, isGym ? STATIONS[0]!.spawn : COURSE_SPAWN);
const { renderer, scene, camera, follow } = createStage($('app'), 62);

for (const piece of pieces) {
  const view = buildPlatform(piece);
  view.position.set(piece.top[0], piece.top[1] - piece.size[1] / 2, piece.top[2]);
  view.rotation.z = piece.tilt ?? 0;
  scene.add(view);
}

const pogo = buildPogo();
scene.add(pogo.root);
const landingMark = new THREE.Mesh(
  new THREE.CircleGeometry(0.4, 28).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false }),
);
scene.add(landingMark);
/** Closes in on the landing mark; green means a press right now is perfect. */
const ring = new THREE.Mesh(
  new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }),
);
scene.add(ring);
const RING_TIME = 0.55;

let playing = false;
let station = 0;
let yaw = 0;
let pitch = 0.3;
let zoom = 8;
let cameraDistance = zoom;
let dragging = false;
let jumpQueued = false;
let timingTimer = 0;
let run: SavedRun = newRun();
let lastGround = 0;
let moved = false;
let won = false;
let confirmRestart = false;
let sinceSave = 0;
let messageTimer = 0;
const keys = new Set<string>();

function newRun(): SavedRun {
  return { pos: [...COURSE_SPAWN], time: 0, falls: 0, maxHeight: 0, stars: [] };
}

function feet(): [number, number, number] {
  return [sim.com.x, sim.height, sim.com.z];
}

function saveProgress(): void {
  if (isGym || won || !moved) return;
  run.pos = feet();
  recordRun('pogo', run, null);
  saveRun('pogo', run);
}

/** Puts a run on stage; one saved in mid-air goes on falling. */
function loadCourse(next: SavedRun): void {
  run = next;
  won = false;
  moved = false;
  yaw = Math.atan2(run.pos[0] - COURSE[0]!.top[0], run.pos[2] - COURSE[0]!.top[2]);
  sim.teleport(run.pos);
  sim.phase = 'air';
  lastGround = run.pos[1];
  $('hint').textContent = '';
  $('result').textContent = '';
  $('bounce').textContent = '';
}

/** Timer, falls and summit: everything the climb adds to plain bouncing. */
function trackCourse(input: PogoInput, events: PogoEvent[]): void {
  if (won) return;
  moved ||= input.jump || input.hold || input.x !== 0 || input.z !== 0;
  if (moved) run.time += STEP;
  run.maxHeight = Math.max(run.maxHeight, sim.height);
  if (isInGarden(feet())) {
    run.falls++;
    sim.teleport(COURSE_SPAWN);
    lastGround = 0;
    message('Sei finito in giardino. Si riparte dal tappeto');
  } else if (events.some((event) => event.type === 'land' || event.type === 'tumble')) {
    const drop = lastGround - sim.height;
    if (drop > REPORTED_FALL) {
      run.falls++;
      message(`Sei caduto di ${drop.toFixed(0)} metri`);
    }
    lastGround = sim.height;
    if (sim.phase === 'spring' && Math.abs(sim.height - COURSE_SUMMIT) < 0.6) win();
  }
  sinceSave += STEP;
  if (sinceSave > 1) {
    sinceSave = 0;
    saveProgress();
  }
}

function win(): void {
  won = true;
  const { isRecord, best } = recordRun('pogo', run, run.time);
  saveRun('pogo', null);
  const record = isRecord ? 'Nuovo record!' : `Record: ${formatTime(best ?? run.time)}`;
  $('title').textContent = 'Sei sulla Luna!';
  $('result').textContent = `${formatTime(run.time)} · ${run.falls} cadute · ${record}`;
  $('play-label').textContent = 'Rigioca';
  setPlaying(false);
  document.exitPointerLock();
}

function message(text: string): void {
  $('hint').textContent = text;
  clearTimeout(messageTimer);
  messageTimer = window.setTimeout(() => { $('hint').textContent = ''; }, 2600);
}

function pause(): void {
  saveProgress();
  confirmRestart = false;
  $('restart').textContent = 'Ricomincia da capo';
  $('play-label').textContent = 'Continua';
  setPlaying(false);
}

function setPlaying(value: boolean): void {
  playing = value;
  document.body.dataset.screen = value ? 'playing' : 'paused';
  keys.clear();
  jumpQueued = false;
}

function lockPointer(): void {
  void Promise.resolve(renderer.domElement.requestPointerLock()).catch(() => undefined);
}

function play(): void {
  if (won) {
    loadCourse(newRun());
    $('title').textContent = 'Pogo';
  }
  unlockAudio();
  setPlaying(true);
  lockPointer();
}

function goTo(index: number): void {
  const { name, hint, spawn, yaw: facing } = STATIONS[index]!;
  if (index !== station) yaw = facing;
  station = index;
  sim.teleport(spawn);
  $('station').textContent = `${index + 1}. ${name}`;
  $('hint').textContent = hint;
  $('bounce').textContent = '';
}

const GRADES: Record<Grade, string> = { perfect: 'Perfetto!', good: 'Buono', early: 'Presto' };

function showTiming(grade: Grade): void {
  $('timing').textContent = GRADES[grade];
  $('timing').dataset.grade = grade;
  clearTimeout(timingTimer);
  timingTimer = window.setTimeout(() => { $('timing').textContent = ''; }, 700);
}

function handle(event: PogoEvent): void {
  switch (event.type) {
    case 'press': showTiming(event.grade); break;
    case 'launch': playBoing(event.quality, sim.chain); break;
    case 'land': playLand(event.speed); break;
    case 'apex': $('bounce').textContent = `Ultimo rimbalzo ${event.height.toFixed(1)} m`; break;
    case 'tumble': playCrash(); break;
    case 'bump': playLand(12); break;
  }
}

function readInput(): PogoInput {
  const held = (...codes: string[]): number => (codes.some((code) => keys.has(code)) ? 1 : 0);
  const forward = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown');
  const right = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
  const input: PogoInput = {
    x: -Math.sin(yaw) * forward + Math.cos(yaw) * right,
    z: -Math.cos(yaw) * forward - Math.sin(yaw) * right,
    jump: jumpQueued,
    hold: keys.has('Space'),
  };
  jumpQueued = false;
  return input;
}

function draw(alpha: number, dt: number): void {
  const pos = sim.prevCom.clone().lerp(sim.com, alpha);
  const up = sim.prevUp.clone().lerp(sim.up, alpha).normalize();
  pogo.root.position.copy(pos);
  pogo.root.quaternion
    .setFromUnitVectors(new THREE.Vector3(0, 1, 0), up)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI));
  pogo.setCompression(sim.compression);

  const drop = sim.castDistance(pos, new THREE.Vector3(0, -1, 0), ROOM.height);
  landingMark.position.set(pos.x, pos.y - drop + 0.035, pos.z);

  const landing = sim.landing;
  ring.visible = landing !== null && landing.time < RING_TIME;
  if (landing) {
    ring.position.copy(landingMark.position).setY(landingMark.position.y + 0.02);
    ring.scale.setScalar(0.45 + landing.time * 4);
    ring.material.color.set(landing.perfect ? 0x5fe04a : 0xfff4e0);
  }

  const target = pos.clone().setY(pos.y + 0.6);
  const direction = new THREE.Vector3(
    Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch),
  );
  const clear = Math.max(0.6, sim.castDistance(target, direction, zoom + 0.4) - 0.4);
  cameraDistance = clear < cameraDistance ? clear : THREE.MathUtils.lerp(cameraDistance, clear, Math.min(1, dt * 6));
  camera.position.copy(target).addScaledVector(direction, cameraDistance);
  camera.lookAt(target);
  pogo.root.visible = cameraDistance > 1.3;

  follow(pos.x, pos.y, pos.z);

  $('height').textContent = Math.max(0, sim.height).toFixed(1);
  if (!isGym) {
    $('timer').textContent = formatTime(run.time);
    $('station').textContent = zoneAt(sim.height);
  }
  $('chain').textContent = sim.chain > 1 ? `Catena x${sim.chain}` : '';
}

function buildSliders(): void {
  $('sliders').replaceChildren(...SLIDERS.map(({ key, label, min, max, step }) => {
    const row = document.createElement('label');
    const input = document.createElement('input');
    const output = document.createElement('output');
    Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step) });
    input.value = String(sim.tuning[key]);
    output.textContent = input.value;
    input.addEventListener('input', () => {
      sim.tuning[key] = Number(input.value);
      output.textContent = input.value;
      saveTuning();
    });
    row.append(label, input, output);
    return row;
  }));
}

function saveTuning(): void {
  try {
    localStorage.setItem(TUNING_KEY, JSON.stringify(sim.tuning));
  } catch {
    // Storage can be blocked; the values still apply until the page is closed.
  }
}

function loadTuning(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(TUNING_KEY) ?? '{}') as Partial<Tuning>;
    for (const { key, min, max } of SLIDERS) {
      const value = saved[key];
      if (typeof value === 'number') sim.tuning[key] = THREE.MathUtils.clamp(value, min, max);
    }
  } catch {
    sim.tuning = { ...DEFAULT_TUNING };
  }
}

$('play').addEventListener('click', play);
$('defaults').addEventListener('click', () => {
  sim.tuning = { ...DEFAULT_TUNING };
  saveTuning();
  buildSliders();
});
$('copy').addEventListener('click', () => {
  const text = SLIDERS.map(({ key }) => `${key}: ${sim.tuning[key]}`).join(', ');
  navigator.clipboard.writeText(text).then(
    () => { $('copy').textContent = 'Copiati!'; },
    () => { $('copy').textContent = text; },
  );
});

$('restart').addEventListener('click', () => {
  if (confirmRestart) {
    saveRun('pogo', null);
    loadCourse(newRun());
    play();
  } else {
    confirmRestart = true;
    $('restart').textContent = 'Sicuro? Premi ancora';
  }
});

addEventListener('blur', () => { if (playing) pause(); });
addEventListener('pagehide', () => { if (playing) saveProgress(); });
addEventListener('keydown', (event) => {
  if (!playing) return;
  if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
  if (event.repeat) return;
  keys.add(event.code);
  if (event.code === 'Space') jumpQueued = true;
  if (event.code === 'Escape') pause();
  if (!isGym) return;
  if (event.code === 'KeyR') goTo(station);
  const digit = /^(?:Digit|Numpad)([1-5])$/.exec(event.code);
  if (digit) goTo(Number(digit[1]) - 1);
});
addEventListener('keyup', (event) => keys.delete(event.code));
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && playing) pause();
});
renderer.domElement.addEventListener('pointerdown', () => {
  dragging = true;
  if (playing && !document.pointerLockElement) lockPointer();
});
addEventListener('pointerup', () => { dragging = false; });
addEventListener('mousemove', (event) => {
  if (!playing || !(document.pointerLockElement || dragging)) return;
  yaw -= event.movementX * LOOK_SPEED;
  pitch = THREE.MathUtils.clamp(pitch + event.movementY * LOOK_SPEED, -0.9, 1.35);
});
addEventListener('wheel', (event) => {
  if (playing) zoom = THREE.MathUtils.clamp(zoom + event.deltaY * 0.008, 3, 14);
}, { passive: true });

let last = performance.now();
let pending = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (playing) pending += dt;
  while (playing && pending >= STEP) {
    pending -= STEP;
    const input = readInput();
    const events = sim.step(input);
    events.forEach(handle);
    if (!isGym) trackCourse(input, events);
  }
  draw(pending / STEP, dt);
  renderer.render(scene, camera);
}

if (import.meta.env.DEV) Object.assign(window, { sim });
if (isGym) {
  $('title').textContent = 'Palestra del pogo';
  loadTuning();
  buildSliders();
  goTo(0);
} else {
  const saved = loadRun('pogo');
  $('title').textContent = 'Pogo';
  loadCourse(saved ?? newRun());
  if (saved) $('play-label').textContent = `Continua da ${Math.max(0, saved.pos[1]).toFixed(0)} m`;
}
renderer.setAnimationLoop(frame);
