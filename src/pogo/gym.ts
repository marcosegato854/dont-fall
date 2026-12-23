import { ROOF_SLABS, type PlatformDef, type Vec3 } from '../level.ts';

export interface GymPiece extends PlatformDef {
  /** Slope around the Z axis, in radians. */
  tilt?: number;
}

export interface Station {
  name: string;
  hint: string;
  spawn: Vec3;
  /** Camera yaw that faces the challenge. */
  yaw: number;
}

const RED = 0xe4572e;
const BLUE = 0x2e86ab;
const YELLOW = 0xf6ae2d;
const GREEN = 0x5fad56;
const PURPLE = 0x8e6bbf;

export const STAIRS: GymPiece[] = [
  { kind: 'cube', top: [-8, 0.6, 6], size: [3, 0.6, 3], color: GREEN, label: '1' },
  { kind: 'cube', top: [-11.5, 1.6, 6], size: [3, 1.6, 3], color: YELLOW, label: '2' },
  { kind: 'cube', top: [-15.5, 2.8, 6], size: [3, 2.8, 3], color: RED, label: '3' },
  { kind: 'cube', top: [-20, 4.4, 6], size: [3, 4.4, 3], color: PURPLE, label: '4' },
];

export const STONES: GymPiece[] = [
  { kind: 'cube', top: [8, 1, 8], size: [2, 1, 2], color: BLUE, label: 'A' },
  { kind: 'cube', top: [11.5, 1, 8], size: [1.7, 1, 1.7], color: BLUE, label: 'B' },
  { kind: 'cube', top: [15, 1.3, 8], size: [1.5, 1.3, 1.5], color: BLUE, label: 'C' },
  { kind: 'cube', top: [19, 1.6, 8], size: [1.3, 1.6, 1.3], color: BLUE, label: 'D' },
];

export const CHIMNEY: GymPiece[] = [
  { kind: 'wardrobe', top: [-13, 12, -16], size: [4, 12, 8] },
  { kind: 'wardrobe', top: [-5.5, 7, -16], size: [4, 7, 8] },
];

export const TOWER: GymPiece = { kind: 'books', top: [14, 20, -16], size: [4, 20, 4], color: PURPLE };

export const GYM: GymPiece[] = [
  ...ROOF_SLABS,
  ...STAIRS,
  ...STONES,
  ...CHIMNEY,
  TOWER,
  { kind: 'shelf', top: [2, 1.6, -4], size: [7, 0.5, 5], tilt: 0.35 },
];

export const STATIONS: Station[] = [
  { name: 'Tappeto', hint: "Tieni Spazio per rimbalzare. Per salire di più, premilo quando l'anello si chiude", spawn: [2, 0, 15], yaw: 0 },
  { name: 'Scalini', hint: 'Due o tre perfetti sul posto, poi spingiti avanti', spawn: [-3.5, 0, 6], yaw: Math.PI / 2 },
  { name: 'Appoggi piccoli', hint: "Tocchi brevi: in volo puoi correggere un po'", spawn: [4, 0, 8], yaw: -Math.PI / 2 },
  { name: 'Camino', hint: 'Salta verso una parete, premi Spazio quando la tocchi e vai verso quella opposta', spawn: [-9.2, 0, -16], yaw: 0 },
  { name: 'Torre', hint: 'Buttati: senza un colpo a tempo rotoli via, con un perfetto risali', spawn: [14, 20, -16], yaw: Math.PI * 0.75 },
];
