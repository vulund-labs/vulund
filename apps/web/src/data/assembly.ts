/**
 * Demo planetary gearbox assembly shown by the inspection workspace.
 *
 * This is fixed demo data for an interactive mesh viewer. It is not a CAD
 * import pipeline: no STEP/DXF parsing, geometric analysis, measurement or
 * quoting happens anywhere in this module or from these files.
 */

export type PartCategory = 'carrier' | 'ring' | 'sun' | 'planet' | 'pin';

export interface AssemblyPart {
  /** Stable instance identifier. Repeated instances (planets, pins) stay independent. */
  id: string;
  /** glTF node name inside the bundled GLB. */
  nodeName: string;
  name: string;
  category: PartCategory;
  /** Explosion direction in the model's assembly frame (metres, unit vector not required). */
  explodeDirection: [number, number, number];
  /** Explosion distance in metres for this instance at slider = 1. */
  explodeDistance: number;
  summary: string;
}

export interface AssemblyGroup {
  id: string;
  name: string;
  partIds: string[];
}

/** Ordered top-to-bottom as they appear in the assembly tree. */
export const assemblyParts: AssemblyPart[] = [
  {
    id: 'carrier-plate',
    nodeName: 'carrier_plate',
    name: 'Carrier plate',
    category: 'carrier',
    explodeDirection: [0, 0, 1],
    explodeDistance: 0.055,
    summary: 'Planet carrier that holds the three planet pins.',
  },
  {
    id: 'ring-gear',
    nodeName: 'ring_gear_60_internal_teeth',
    name: 'Ring gear',
    category: 'ring',
    explodeDirection: [0, 0, -1],
    explodeDistance: 0.045,
    summary: 'Fixed internal ring gear with 60 teeth.',
  },
  {
    id: 'sun-gear',
    nodeName: 'sun_gear_24_teeth',
    name: 'Sun gear',
    category: 'sun',
    explodeDirection: [0, 0, 1],
    explodeDistance: 0.115,
    summary: 'Input sun gear with 24 teeth at the centre of the train.',
  },
  {
    id: 'planet-gear-1',
    nodeName: 'planet_gear_1_18_teeth',
    name: 'Planet gear 1',
    category: 'planet',
    explodeDirection: [0.866, 0.5, 0.6],
    explodeDistance: 0.075,
    summary: 'First planet gear instance, 18 teeth.',
  },
  {
    id: 'planet-pin-1',
    nodeName: 'planet_pin_1',
    name: 'Planet pin 1',
    category: 'pin',
    explodeDirection: [0.866, 0.5, -0.6],
    explodeDistance: 0.075,
    summary: 'Pin for planet 1 seated in the carrier plate.',
  },
  {
    id: 'planet-gear-2',
    nodeName: 'planet_gear_2_18_teeth',
    name: 'Planet gear 2',
    category: 'planet',
    explodeDirection: [-0.866, 0.5, 0.6],
    explodeDistance: 0.075,
    summary: 'Second planet gear instance, 18 teeth.',
  },
  {
    id: 'planet-pin-2',
    nodeName: 'planet_pin_2',
    name: 'Planet pin 2',
    category: 'pin',
    explodeDirection: [-0.866, 0.5, -0.6],
    explodeDistance: 0.075,
    summary: 'Pin for planet 2 seated in the carrier plate.',
  },
  {
    id: 'planet-gear-3',
    nodeName: 'planet_gear_3_18_teeth',
    name: 'Planet gear 3',
    category: 'planet',
    explodeDirection: [0, -1, 0.6],
    explodeDistance: 0.075,
    summary: 'Third planet gear instance, 18 teeth.',
  },
  {
    id: 'planet-pin-3',
    nodeName: 'planet_pin_3',
    name: 'Planet pin 3',
    category: 'pin',
    explodeDirection: [0, -1, -0.6],
    explodeDistance: 0.075,
    summary: 'Pin for planet 3 seated in the carrier plate.',
  },
];

export const assemblyGroups: AssemblyGroup[] = [
  { id: 'group-carrier', name: 'Carrier plate', partIds: ['carrier-plate'] },
  { id: 'group-ring', name: 'Ring gear', partIds: ['ring-gear'] },
  { id: 'group-sun', name: 'Sun gear', partIds: ['sun-gear'] },
  { id: 'group-planets', name: 'Planet gears', partIds: ['planet-gear-1', 'planet-gear-2', 'planet-gear-3'] },
  { id: 'group-pins', name: 'Planet pins', partIds: ['planet-pin-1', 'planet-pin-2', 'planet-pin-3'] },
];

export const partsById = new Map(assemblyParts.map((part) => [part.id, part]));

export const DEMO_ASSET = {
  url: '/demo/planetary.glb',
  licenseNotice: '/demo/planetary.LICENSE.txt',
} as const;
