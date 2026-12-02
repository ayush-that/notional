// What the unit has to work with: the tools on the clipboard, what each one is, how big it is, how long it
// takes to inflate and what it is taken to be by the enemy.
import type { ToolId } from './missions';

export type VehicleClass = 'tank' | 'mech' | 'truck' | 'gun' | 'air' | 'none';
export type Evidence = 'campfire' | 'latrine' | 'laundry' | 'fuel';

export interface ToolDef {
  id: ToolId;
  name: string;
  short: string;
  kind: 'decoy' | 'prop' | 'vehicle' | 'action';
  cls: VehicleClass;
  /** Metres. */
  length: number;
  width: number;
  height: number;
  /** Radius of the ground it needs. */
  radius: number;
  /** Game minutes for a squad to inflate it. */
  inflateMinutes: number;
  /** Whether it must have tracks leading to it when it stands off the road. */
  needsTracks: boolean;
  evidence: Evidence | null;
  /** One line on the clipboard. */
  note: string;
}

export const TOOLS: Record<ToolId, ToolDef> = {
  sherman: {
    id: 'sherman', name: 'M4 Sherman', short: 'Sherman', kind: 'decoy', cls: 'tank',
    length: 5.9, width: 2.6, height: 2.7, radius: 3.6, inflateMinutes: 14, needsTracks: true, evidence: null,
    note: 'Inflatable medium tank. Nine make a battalion.',
  },
  halftrack: {
    id: 'halftrack', name: 'M3 half-track', short: 'Half-track', kind: 'decoy', cls: 'mech',
    length: 6.1, width: 2.2, height: 2.3, radius: 3.6, inflateMinutes: 11, needsTracks: true, evidence: null,
    note: 'Mechanised infantry carrier. Five make a company.',
  },
  truck: {
    id: 'truck', name: 'GMC 2½-ton truck', short: 'Truck', kind: 'decoy', cls: 'truck',
    length: 6.4, width: 2.3, height: 2.9, radius: 3.7, inflateMinutes: 9, needsTracks: true, evidence: null,
    note: 'Supply truck. Seven make a company. Tows a howitzer.',
  },
  howitzer: {
    id: 'howitzer', name: '105 mm howitzer', short: 'Howitzer', kind: 'decoy', cls: 'gun',
    length: 5.6, width: 2.2, height: 1.9, radius: 3.2, inflateMinutes: 7, needsTracks: false, evidence: null,
    note: 'Four make a battery. Keep a truck beside each.',
  },
  cub: {
    id: 'cub', name: 'Piper Cub L-4', short: 'Piper Cub', kind: 'decoy', cls: 'air',
    length: 6.7, width: 10.7, height: 2.0, radius: 5.8, inflateMinutes: 10, needsTracks: false, evidence: null,
    note: 'Observation plane. Two make a flight. Stands on the mown strip.',
  },
  net: {
    id: 'net', name: 'Camouflage net', short: 'Net', kind: 'action', cls: 'none',
    length: 0, width: 0, height: 0, radius: 0, inflateMinutes: 0, needsTracks: false, evidence: null,
    note: 'Drape over a decoy: hides sag and the shadow it throws. The wind pulls it loose.',
  },
  campfire: {
    id: 'campfire', name: 'Campfire', short: 'Campfire', kind: 'prop', cls: 'none',
    length: 1.2, width: 1.2, height: 0.6, radius: 1.4, inflateMinutes: 0, needsTracks: false, evidence: 'campfire',
    note: 'Smoke and a glow where the men cook.',
  },
  latrine: {
    id: 'latrine', name: 'Latrine', short: 'Latrine', kind: 'prop', cls: 'none',
    length: 4.0, width: 2.2, height: 1.9, radius: 2.6, inflateMinutes: 0, needsTracks: false, evidence: 'latrine',
    note: 'A screened row of slit trenches.',
  },
  laundry: {
    id: 'laundry', name: 'Laundry line', short: 'Laundry', kind: 'prop', cls: 'none',
    length: 5.0, width: 0.6, height: 2.1, radius: 2.8, inflateMinutes: 0, needsTracks: false, evidence: 'laundry',
    note: 'Washing on a line between two poles.',
  },
  fuel: {
    id: 'fuel', name: 'Fuel dump', short: 'Fuel', kind: 'prop', cls: 'none',
    length: 3.6, width: 2.4, height: 1.2, radius: 2.6, inflateMinutes: 0, needsTracks: false, evidence: 'fuel',
    note: 'Drums and jerrycans under a net.',
  },
  soundtruck: {
    id: 'soundtruck', name: 'Sound truck', short: 'Sound truck', kind: 'vehicle', cls: 'truck',
    length: 6.4, width: 2.3, height: 2.9, radius: 3.7, inflateMinutes: 0, needsTracks: true, evidence: null,
    note: 'Broadcasts tank engines. Drowns the inflators; the listening posts hear armour.',
  },
};

export const TOOL_ORDER: ToolId[] = ['sherman', 'halftrack', 'truck', 'howitzer', 'cub', 'net', 'campfire', 'latrine', 'laundry', 'fuel', 'soundtruck'];

export const DECOY_TYPES: ToolId[] = ['sherman', 'halftrack', 'truck', 'howitzer', 'cub'];

/** Vehicles that count toward the interpreter's estimate, by class. */
export const CLASS_OF: Record<string, VehicleClass> = {
  sherman: 'tank', halftrack: 'mech', truck: 'truck', howitzer: 'gun', cub: 'air', soundtruck: 'truck', dozer: 'none',
};
