import * as THREE from 'three';
import { ROOF } from './level.ts';
import { buildOutside, buildRoom } from './visuals.ts';

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Keeps light, sky and stars centred on what the camera is looking at. */
  follow(x: number, y: number, z: number): void;
}

const DUSK = new THREE.Color(0x33438a);
const NIGHT = new THREE.Color(0x0d1436);
const SPACE_BLACK = new THREE.Color(0x04050f);

/** The world both game modes share: bedroom, roof, city and sky. */
export function createStage(container: HTMLElement, fov: number): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  container.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const sky = DUSK.clone();
  scene.background = sky;
  // Shares the sky's colour, so the far edge of the ground melts into the horizon.
  const haze = new THREE.Fog(sky, 90, 330);
  scene.fog = haze;
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 420);
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0xb98a63, 1.7));
  const sun = new THREE.DirectionalLight(0xffe2b8, 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -22;
  sun.shadow.camera.right = sun.shadow.camera.top = 22;
  sun.shadow.camera.far = 80;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  const stars = buildStarfield();
  scene.add(sun, sun.target, buildRoom(), buildOutside(), stars);

  const resize = (): void => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  return {
    renderer, scene, camera,
    follow(x, y, z) {
      sun.target.position.set(x, y, z);
      sun.position.set(x + 9, y + 34, z + 13);
      stars.position.copy(camera.position);
      const climbed = (y - ROOF.top) / 50;
      if (climbed < 1) sky.lerpColors(DUSK, NIGHT, Math.max(0, climbed));
      else sky.lerpColors(NIGHT, SPACE_BLACK, Math.min(1, climbed - 1));
      haze.color.copy(sky);
    },
  };
}

function buildStarfield(): THREE.Points {
  const count = 900;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    // Golden-angle spiral: evenly spread without needing randomness.
    const y = 1 - (i / count) * 1.5;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = i * 2.39996 + Math.sin(i * 12.9) * 0.6;
    positions.set([Math.cos(angle) * ring * 380, y * 380, Math.sin(angle) * ring * 380], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xffffff, size: 1.8, depthWrite: false, fog: false }));
}
