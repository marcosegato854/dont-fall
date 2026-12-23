import * as THREE from 'three';
import { buildPlayer } from '../visuals.ts';
import { REST_LENGTH } from './sim.ts';

const FEET = -0.55;
const COIL_TOP = -0.5;

export interface PogoView {
  root: THREE.Group;
  setCompression(compression: number): void;
}

/** Astronaut on a pogo stick, with the origin at the simulation's centre of mass. */
export function buildPogo(): PogoView {
  const root = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xc9d1db, metalness: 0.6, roughness: 0.3 });
  const red = new THREE.MeshStandardMaterial({ color: 0xe4572e, roughness: 0.6 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x2b2b36, roughness: 0.9 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number, z = 0): THREE.Mesh => {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(0, y, z);
    root.add(part);
    return part;
  };

  const astronaut = buildPlayer();
  astronaut.position.set(0, FEET, -0.24);
  for (const name of ['leftArm', 'rightArm']) astronaut.getObjectByName(name)!.rotation.x = -1.35;
  root.add(astronaut);

  add(new THREE.CylinderGeometry(0.05, 0.05, 0.95, 12), red, -0.05, 0.02);
  add(new THREE.CapsuleGeometry(0.05, 0.62, 4, 10).rotateZ(Math.PI / 2), rubber, 0.4, 0.05);
  add(new THREE.CapsuleGeometry(0.06, 0.42, 4, 10).rotateZ(Math.PI / 2), red, FEET + 0.02);

  const points = Array.from({ length: 73 }, (_, i) => {
    const k = i / 72;
    const angle = k * Math.PI * 2 * 5;
    return new THREE.Vector3(Math.cos(angle) * 0.12, -k, Math.sin(angle) * 0.12);
  });
  const coil = add(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 120, 0.03, 6), metal, COIL_TOP,
  );
  const tip = add(new THREE.SphereGeometry(0.1, 16, 12), rubber, -REST_LENGTH);

  root.traverse((object) => {
    if (object instanceof THREE.Mesh) object.castShadow = true;
  });
  return {
    root,
    setCompression(compression) {
      tip.position.y = -REST_LENGTH + compression;
      coil.scale.y = Math.max(0.08, COIL_TOP - tip.position.y);
    },
  };
}
