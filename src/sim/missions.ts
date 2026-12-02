// The campaign: six nights in August 1944. Each mission is data: where and when it is (so the sun and moon are
// real), the lie of the land, the weather, what the Germans are to believe, and what the unit has to work with.
import type { LayoutSpec } from '../world/layout';
import type { Weather } from '../render/sky';

export type ToolId =
  | 'sherman' | 'halftrack' | 'truck' | 'howitzer' | 'cub'
  | 'campfire' | 'latrine' | 'laundry' | 'fuel' | 'net' | 'soundtruck';

export interface Claim {
  /** What the German staff should write in its evening report. */
  headline: string;
  where: string;
  battalions: number;
  mechCompanies: number;
  truckCompanies: number;
  batteries: number;
  flights: number;
}

export interface MissionDef {
  id: string;
  operation: string;
  title: string;
  subtitle: string;
  /** The night begins on this August day and ends the next morning. */
  day: number;
  place: { name: string; lat: number; lon: number };
  /** Local clock (minutes after midnight, CET summer time) when the night starts and when the plane comes. */
  start: number;
  dawn: number;
  /** Game minutes that pass per real second. */
  pace: number;
  layout: LayoutSpec;
  weather: Weather & { label: string; dawnLabel: string; windBearing: number };
  claim: Claim;
  inventory: Record<string, number>;
  tools: ToolId[];
  /** Tools the unit gains for the rest of the campaign by finishing this mission. */
  unlocks: ToolId[];
  hazards: {
    /** How fast decoys lose pressure, 1 = an ordinary night. */
    cooling: number;
    /** How hard the wind tugs at the nets, 1 = an ordinary night. */
    wind: number;
    farmer?: { at: number; from: [number, number]; to: [number, number] };
    patrol?: { times: number[]; route: [number, number][] };
  };
  briefing: { situation: string; mission: string; execution: string; notes: string[] };
  enemy: { unit: string; short: string; held: string; realThreat: string; resultGood: string; resultBad: string };
  /** Staff map: where the German unit stands, where the lie is, where the real blow falls. Longitude, latitude. */
  strategic: { german: [number, number]; phantom: [number, number]; real: [number, number]; allied: [number, number]; alliedName: string };
}

const H = (h: number, m = 0) => h * 60 + m;

export const MISSIONS: MissionDef[] = [
  {
    id: 'crossroads',
    operation: 'Operation PAPER MOON',
    title: 'The Crossroads at Saint-Lô',
    subtitle: 'Night of 5/6 August 1944',
    day: 5,
    place: { name: 'Saint-Lô sector, Normandy', lat: 49.12, lon: -1.09 },
    start: H(22, 30),
    dawn: H(31, 38),
    pace: 0.5,
    layout: {
      seed: 11,
      relief: 4.5,
      roads: [
        { name: 'Route de Saint-Lô', pts: [[-240, 26], [-130, 12], [-40, 2], [0, 0], [70, -10], [150, -24], [240, -40]], width: 6, kind: 'road' },
        { name: 'Chemin de la Haye', pts: [[14, -240], [-4, -150], [2, -70], [0, 0], [10, 80], [28, 160], [36, 240]], width: 3.8, kind: 'lane', sideHedges: true },
        { name: 'Chemin de la Ferme', pts: [[0, 0], [-22, -18], [-48, -40], [-72, -56], [-110, -66]], width: 3.4, kind: 'lane' },
      ],
      fields: { spacing: 96 },
      buildings: [
        { type: 'longhouse', x: -86, z: -64, rot: 0.45 },
        { type: 'barn', x: -70, z: -78, rot: -0.15 },
        { type: 'stable', x: -96, z: -48, rot: 1.15 },
      ],
      yards: [{ x: -80, z: -60, w: 36, d: 28, rot: 0.3, kind: 'yard' }],
      spawn: { x: -66, z: -46, heading: 0.95 },
      camp: { x: -80, z: -60 },
      photo: { x: 0, z: 0, half: 140 },
      zones: [{ name: 'The crossroads', x: 0, z: 0, r: 105 }],
    },
    weather: { fog: 0.18, cloud: 0.15, wind: 0.2, wet: 0, label: 'Clear, full moon, light airs', dawnLabel: 'Clear, mist in the hollows', windBearing: 250 },
    claim: {
      headline: 'One tank battalion is massing at the crossroads',
      where: 'the crossroads',
      battalions: 1, mechCompanies: 0, truckCompanies: 0, batteries: 0, flights: 0,
    },
    inventory: { sherman: 12, campfire: 8, latrine: 3, laundry: 2, fuel: 3, dozer: 1 },
    tools: ['sherman', 'campfire', 'latrine', 'laundry', 'fuel'],
    unlocks: ['halftrack', 'truck', 'net'],
    hazards: {
      cooling: 1,
      wind: 0.4,
      farmer: { at: H(27, 20), from: [150, -100], to: [-10, -30] },
    },
    briefing: {
      situation:
        'The division is to break through east of the Vire at first light. Panzer-Lehr holds a mobile reserve near Saint-Lô and will send it wherever it believes the next attack will come. A full moon tonight: the fields are bright and every hedgerow throws a shadow.',
      mission:
        'Make the German air reconnaissance report a tank battalion massing at the crossroads, four kilometres west of their line.',
      execution:
        'Inflate the Shermans in the fields around the crossroads. Drive the bulldozer to each one so that tracks lead to it from a road. A battalion bivouacs: it cooks, it digs, it washes its clothes and it parks its fuel where the camera can see it.',
      notes: [
        'The moon is almost full. It rises late and stands high in the south through the small hours. The plane flies at 07:38, with the sun low in the east-north-east.',
        'Rubber cools with the night air and the tanks sag. A man with a pump is never wasted.',
        'A farmer from the village crosses the fields around 03:20. See him first and he will keep his mouth shut.',
      ],
    },
    enemy: {
      unit: 'Panzer-Lehr-Division', short: 'Pz.Lehr',
      held: 'Its mobile reserve is held at Saint-Lô instead of moving east',
      realThreat: 'the 29th Division crossing the Vire at dawn',
      resultGood: 'Panzer-Lehr keeps its reserve at Saint-Lô, facing a rubber battalion.',
      resultBad: 'Panzer-Lehr discounts the crossroads and turns its reserve on the real crossing.',
    },
    strategic: { german: [-1.02, 49.13], phantom: [-1.27, 49.14], real: [-0.9, 49.02], allied: [-0.72, 48.98], alliedName: '29th Infantry Division' },
  },
  {
    id: 'river',
    operation: 'Operation NIGHT SHADE',
    title: 'The Bridge at Tessy',
    subtitle: 'Night of 10/11 August 1944',
    day: 10,
    place: { name: 'Vire valley, Normandy', lat: 48.97, lon: -1.07 },
    start: H(22, 45),
    dawn: H(31, 46),
    pace: 0.45,
    layout: {
      seed: 23,
      relief: 5,
      roads: [
        { name: 'Route de Vire', pts: [[-240, 14], [-140, 4], [-50, 0], [0, 2], [46, 0], [110, 6], [240, -8]], width: 6, kind: 'road' },
        { name: 'Chemin de la Rive', pts: [[-44, -240], [-36, -130], [-30, -50], [-30, 0], [-26, 70], [-38, 150], [-46, 240]], width: 3.6, kind: 'lane', sideHedges: true },
        { name: 'Chemin du Pont', pts: [[104, -240], [112, -120], [106, -40], [104, 5], [110, 90], [124, 240]], width: 3.6, kind: 'lane' },
        { name: 'Chemin de la Ferme', pts: [[-30, -50], [-80, -72], [-128, -66]], width: 3.4, kind: 'lane' },
      ],
      river: { pts: [[70, -250], [44, -140], [56, -60], [46, 0], [34, 70], [50, 150], [38, 250]], width: 26 },
      bridges: [{ x: 46, z: 0.5, rot: Math.PI / 2, length: 40, width: 7 }],
      fields: { spacing: 100 },
      buildings: [
        { type: 'longhouse', x: -134, z: -72, rot: 0.2 },
        { type: 'barn', x: -150, z: -58, rot: 1.3 },
        { type: 'stable', x: -122, z: -88, rot: -0.3 },
      ],
      yards: [{ x: -136, z: -66, w: 34, d: 26, rot: 0.2, kind: 'yard' }],
      spawn: { x: -118, z: -58, heading: 1.35 },
      camp: { x: -136, z: -66 },
      photo: { x: -30, z: 6, half: 140 },
      zones: [{ name: 'West bridgehead', x: -45, z: 10, r: 100 }],
    },
    weather: { fog: 0.6, cloud: 0.3, wind: 0.15, wet: 0.1, label: 'Mist in the valley, waning moon', dawnLabel: 'Mist burning off, low sun', windBearing: 230 },
    claim: {
      headline: 'Two tank battalions and a supply column are massing at the bridge',
      where: 'the west bridgehead',
      battalions: 2, mechCompanies: 0, truckCompanies: 1, batteries: 0, flights: 0,
    },
    inventory: { sherman: 22, truck: 10, halftrack: 4, net: 8, campfire: 14, latrine: 6, laundry: 4, fuel: 6, dozer: 1 },
    tools: ['sherman', 'halftrack', 'truck', 'net', 'campfire', 'latrine', 'laundry', 'fuel'],
    unlocks: ['soundtruck'],
    hazards: {
      cooling: 1.2,
      wind: 0.5,
      farmer: { at: H(26, 40), from: [-150, 120], to: [-60, 30] },
    },
    briefing: {
      situation:
        'The bridge at Tessy is the only crossing for ten kilometres. The Germans hold the east bank and watch it from the air. Our engineers will throw a bridge across four kilometres downstream at first light, but only if the garrison at Tessy stays put and the 2. Panzer reserve is not sent there.',
      mission:
        'Make the Germans believe two tank battalions and a supply column are massing to force the bridge at Tessy.',
      execution:
        'Two battalions need twice the evidence. Trucks and half-tracks belong on the road and in the lanes, tanks in the fields with tracks leading to them. The mist will hide a good deal, but it will also hide your work from the camera: keep the vehicles clear of the river meadows.',
      notes: [
        'The moon is past full and does not rise until nearly midnight. The first hours are dark.',
        'Camouflage netting hides a sagging tank from the camera. Drape it loosely: a net that is too neat hides the tank as well.',
        'Nothing may stand in the water. A tank in the Vire is a tank that never arrived.',
      ],
    },
    enemy: {
      unit: '2. Panzer-Division', short: '2. Pz.',
      held: 'Its reconnaissance battalion is kept at the Tessy bridge',
      realThreat: 'the engineers bridging the Vire downstream',
      resultGood: 'The 2. Panzer reconnaissance battalion digs in at Tessy, watching the wrong bank.',
      resultBad: 'The bridge garrison is thinned to reinforce the real crossing.',
    },
    strategic: { german: [-0.92, 49.02], phantom: [-1.07, 48.97], real: [-1.16, 48.88], allied: [-0.85, 48.85], alliedName: '35th Infantry Division' },
  },
  {
    id: 'town',
    operation: 'Operation TIN TOWN',
    title: 'The Square at Elven',
    subtitle: 'Night of 14/15 August 1944',
    day: 14,
    place: { name: 'Morbihan, Brittany', lat: 47.73, lon: -2.59 },
    start: H(22, 45),
    dawn: H(31, 59),
    pace: 0.42,
    layout: {
      seed: 37,
      relief: 2.6,
      roads: [
        { name: 'Grande Rue', pts: [[-240, 10], [-120, 6], [-40, 2], [0, 0], [50, -4], [130, -12], [240, -20]], width: 7, kind: 'street' },
        { name: "Rue de l'Église", pts: [[10, -240], [6, -120], [2, -50], [0, 0], [-4, 50], [-10, 130], [-14, 240]], width: 6, kind: 'street' },
        { name: 'Chemin du Moulin', pts: [[50, -4], [90, -50], [150, -90], [240, -110]], width: 3.6, kind: 'lane' },
        { name: 'Chemin de la Gare', pts: [[-4, 50], [-70, 80], [-150, 100], [-240, 104]], width: 3.6, kind: 'lane' },
      ],
      yards: [{ x: 0, z: 0, w: 46, d: 40, rot: 0, kind: 'square' }],
      fields: { spacing: 112, skip: (x, z) => Math.abs(x) < 118 && Math.abs(z) < 118 },
      buildings: [
        { type: 'church', x: 36, z: -31, rot: 0 },
        { type: 'cafe', x: -31, z: 27, rot: 0 },
        { type: 'house', x: -34, z: -27, rot: 0 },
        { type: 'house', x: 34, z: 28, rot: 0 },
        { type: 'house', x: 62, z: -30, rot: -0.2 },
        { type: 'ruin', x: -66, z: -24, rot: 0.1 },
        { type: 'house', x: -70, z: 30, rot: 0.05 },
        { type: 'longhouse', x: 96, z: 22, rot: -0.12 },
        { type: 'house', x: 22, z: -74, rot: 1.5 },
        { type: 'house', x: -24, z: -70, rot: 1.6 },
        { type: 'cottage', x: 24, z: 78, rot: 1.5 },
        { type: 'house', x: -30, z: 84, rot: 1.62 },
        { type: 'longhouse', x: 118, z: -6, rot: -0.1 },
        { type: 'house', x: -122, z: 16, rot: 0.05 },
        { type: 'cottage', x: -98, z: -8, rot: 0.04 },
      ],
      spawn: { x: 6, z: 12, heading: 2.6 },
      camp: { x: 14, z: 10 },
      photo: { x: 0, z: 0, half: 140 },
      zones: [{ name: 'The square', x: 0, z: 0, r: 90 }],
    },
    weather: { fog: 0.25, cloud: 0.75, wind: 0.3, wet: 0, label: 'Overcast, last-quarter moon', dawnLabel: 'High cloud, soft sun', windBearing: 270 },
    claim: {
      headline: 'A regimental group with a tank battalion is halted in the town',
      where: 'the town square',
      battalions: 1, mechCompanies: 1, truckCompanies: 2, batteries: 0, flights: 0,
    },
    inventory: { sherman: 12, truck: 18, halftrack: 8, soundtruck: 2, net: 6, campfire: 14, latrine: 7, laundry: 3, fuel: 6, dozer: 1 },
    tools: ['sherman', 'halftrack', 'truck', 'soundtruck', 'net', 'campfire', 'latrine', 'laundry', 'fuel'],
    unlocks: ['howitzer', 'cub'],
    hazards: {
      cooling: 1.1,
      wind: 0.6,
      patrol: { times: [H(25, 10), H(28, 30)], route: [[150, -14], [50, -4], [0, 0], [-40, 2], [-110, 6]] },
    },
    briefing: {
      situation:
        'The 17th SS-Panzergrenadier-Division is falling back through Brittany and halts each night in a town. If it believes a regimental group is holding Elven it will march north to clear it, and leave the road to Vannes open. A German patrol still walks the Grande Rue twice a night.',
      mission:
        'Fill the square and the streets with the look of a regimental group: a tank battalion, a mechanised company and two truck companies.',
      execution:
        'Vehicles on cobbles and in the square need no tracks. Tanks belong in the fields at the edge of town with tracks to the streets. Run the sound trucks: they drown the hiss of the inflators and the listening posts hear engines where the camera sees armour.',
      notes: [
        'The patrol comes through at 01:10 and again at 04:30. Inflate when it is at the far end of its beat, or mask the noise.',
        'High cloud at dawn: shadows will be faint, and a sagging tank is harder to spot. Do not rely on it.',
        'A town is tight. Vehicles jammed nose to tail are a parade, not a bivouac. Leave room.',
      ],
    },
    enemy: {
      unit: '17. SS-Panzergrenadier-Division', short: '17. SS',
      held: 'The division turns north against Elven instead of holding the Vannes road',
      realThreat: 'the 4th Armored Division driving on Vannes',
      resultGood: 'The 17. SS marches north to clear a town full of rubber.',
      resultBad: 'The division ignores Elven and blocks the Vannes road.',
    },
    strategic: { german: [-2.95, 47.78], phantom: [-2.59, 47.73], real: [-2.76, 47.66], allied: [-2.2, 47.78], alliedName: '4th Armored Division' },
  },
  {
    id: 'forest',
    operation: 'Operation DARK WOOD',
    title: 'The Clearing at Mortain',
    subtitle: 'Night of 18/19 August 1944',
    day: 18,
    place: { name: 'Mortain, Normandy', lat: 48.65, lon: -0.94 },
    start: H(22, 30),
    dawn: H(31, 56),
    pace: 0.4,
    layout: {
      seed: 41,
      relief: 6,
      roads: [
        { name: 'Route de Mortain', pts: [[-240, 124], [-120, 106], [-20, 98], [90, 112], [240, 132]], width: 6, kind: 'road' },
        { name: 'Laie forestière', pts: [[-20, 98], [-10, 62], [8, 32], [28, 4], [40, -26]], width: 3.6, kind: 'lane' },
        { name: "Chemin de l'Aérodrome", pts: [[-120, 106], [-132, 62], [-112, 24]], width: 3.4, kind: 'lane' },
        { name: 'Chemin du Bois', pts: [[90, 112], [120, 70], [150, 30], [170, -30]], width: 3.4, kind: 'lane' },
      ],
      forest: [
        { x: 30, z: -120, rx: 250, rz: 96, rot: 0.12 },
        { x: 205, z: 20, rx: 80, rz: 150, rot: 0 },
      ],
      clearings: [{ name: 'The clearing', x: 20, z: 18, r: 60 }, { name: 'The strip', x: -80, z: 62, r: 46 }],
      yards: [{ x: -78, z: 62, w: 118, d: 16, rot: 0.1, kind: 'strip' }],
      fields: { spacing: 104 },
      buildings: [
        { type: 'hangar', x: -140, z: 44, rot: 1.5 },
        { type: 'cottage', x: -30, z: 112, rot: 0.1 },
        { type: 'barn', x: 104, z: 128, rot: -0.2 },
      ],
      spawn: { x: -14, z: 70, heading: 0.4 },
      camp: { x: -18, z: 90 },
      photo: { x: 0, z: 20, half: 140 },
      zones: [{ name: 'The clearing', x: 20, z: 18, r: 85 }, { name: 'The airstrip', x: -78, z: 62, r: 55 }],
    },
    weather: { fog: 0.2, cloud: 0.35, wind: 0.95, wet: 0, label: 'No moon, strong wind', dawnLabel: 'Clear and windy, hard shadows', windBearing: 290 },
    claim: {
      headline: 'An artillery park and a tank battalion are hidden at the forest edge, with air support',
      where: 'the clearing',
      battalions: 1, mechCompanies: 0, truckCompanies: 1, batteries: 2, flights: 1,
    },
    inventory: { sherman: 12, truck: 10, howitzer: 10, cub: 3, net: 18, soundtruck: 2, campfire: 12, latrine: 5, laundry: 3, fuel: 6, dozer: 1 },
    tools: ['sherman', 'halftrack', 'truck', 'howitzer', 'cub', 'soundtruck', 'net', 'campfire', 'latrine', 'laundry', 'fuel'],
    unlocks: [],
    hazards: { cooling: 1.0, wind: 1.6 },
    briefing: {
      situation:
        'There is no moon tonight and the wind is getting up. The 116. Panzer-Division is gathering for a counter-stroke at Mortain and will strike wherever it thinks the guns are. The clearing at the forest edge is where a real artillery park would sit.',
      mission:
        'Show two batteries of 105mm howitzers, a tank battalion, a truck company and a flight of Piper Cubs at the forest edge.',
      execution:
        'Each howitzer needs a truck close by to tow it. The Cubs need the mown strip: two of them, side by side, read as a flight. There is no moon to see by, so use the map view. Net everything that can be netted, and then watch the wind.',
      notes: [
        'No moon: the night is dark for you and for the enemy. The dawn light will be hard and clear, and shadows long.',
        'The wind will work at the nets all night. A net that has slipped is worse than no net at all.',
        'Trees shade the west side of the clearing until the sun is well up. What sits in the shade the camera will not see clearly.',
      ],
    },
    enemy: {
      unit: '116. Panzer-Division', short: '116. Pz.',
      held: 'The division strikes into the clearing instead of the road junction',
      realThreat: 'the 30th Infantry Division holding the Mortain road',
      resultGood: 'The 116. Panzer attacks a clearing full of howitzers that are not there.',
      resultBad: 'The division finds the road junction and cuts it.',
    },
    strategic: { german: [-1.12, 48.74], phantom: [-0.95, 48.66], real: [-0.78, 48.6], allied: [-0.66, 48.56], alliedName: '30th Infantry Division' },
  },
  {
    id: 'railyard',
    operation: 'Operation RAILHEAD',
    title: 'The Yard at Avranches',
    subtitle: 'Night of 22/23 August 1944',
    day: 22,
    place: { name: 'Avranches, Normandy', lat: 48.68, lon: -1.36 },
    start: H(22, 30),
    dawn: H(32, 3),
    pace: 0.38,
    layout: {
      seed: 53,
      relief: 2.2,
      rails: [
        { kind: 'main', pts: [[-250, 6], [-100, 2], [60, 0], [250, -6]] },
        { kind: 'siding', pts: [[-134, -9], [-60, -10], [16, -8], [46, -1.5]] },
        { kind: 'siding', pts: [[-134, -18], [-60, -19], [6, -17], [38, -9]] },
        { kind: 'siding', pts: [[-124, -27], [-60, -28], [-14, -26], [20, -18]] },
      ],
      roads: [
        { name: 'Route du Dépôt', pts: [[70, -240], [66, -120], [62, -30], [60, 0], [58, 70], [64, 160], [70, 240]], width: 6, kind: 'road' },
        { name: 'Rue de la Gare', pts: [[58, 40], [0, 46], [-90, 50], [-240, 44]], width: 5, kind: 'street' },
        { name: 'Chemin des Champs', pts: [[62, -30], [120, -70], [240, -90]], width: 3.6, kind: 'lane' },
      ],
      // The gravel yard round the sidings, and the station forecourt the unit camps on.
      yards: [{ x: -45, z: -14, w: 176, d: 42, rot: 0, kind: 'yard' }, { x: 22, z: 30, w: 28, d: 20, rot: 0, kind: 'yard' }],

      fields: { spacing: 108 },
      buildings: [
        { type: 'longhouse', x: 22, z: 17, rot: 0 },
        { type: 'shed', x: -82, z: -46, rot: 0 },
        { type: 'watertower', x: -22, z: 15, rot: 0 },
        { type: 'signalbox', x: 50, z: -14, rot: 0 },
        { type: 'house', x: 80, z: 34, rot: 0.3 },
        { type: 'house', x: -40, z: 62, rot: 0.05 },
        { type: 'cottage', x: -104, z: 64, rot: 0 },
        { type: 'ruin', x: 84, z: -52, rot: 0.4 },
      ],
      spawn: { x: 12, z: 34, heading: -2.6 },
      camp: { x: 22, z: 30 },
      photo: { x: -25, z: -10, half: 140 },
      zones: [{ name: 'The rail yard', x: -40, z: -12, r: 100 }],
    },
    weather: { fog: 0.45, cloud: 0.45, wind: 0.35, wet: 0.8, label: 'Rain earlier, wet ground, no moon', dawnLabel: 'Clearing, mist, wet ground', windBearing: 260 },
    claim: {
      headline: 'A railhead is unloading two tank battalions with a supply column',
      where: 'the rail yard',
      battalions: 2, mechCompanies: 1, truckCompanies: 1, batteries: 1, flights: 0,
    },
    inventory: { sherman: 22, truck: 17, halftrack: 8, howitzer: 5, net: 12, soundtruck: 2, campfire: 18, latrine: 8, laundry: 4, fuel: 8, dozer: 1 },
    tools: ['sherman', 'halftrack', 'truck', 'howitzer', 'cub', 'soundtruck', 'net', 'campfire', 'latrine', 'laundry', 'fuel'],
    unlocks: [],
    hazards: {
      cooling: 1.7,
      wind: 0.7,
      patrol: { times: [H(24, 40), H(27, 50), H(30, 30)], route: [[60, -110], [60, -30], [60, 0], [58, 40], [0, 46], [-90, 50]] },
    },
    briefing: {
      situation:
        'Patton is across the Seine and the last railhead in German hands is at Avranches. If the 3. Fallschirmjäger-Division believes armour is unloading there it will hold the yard and the town. If it does not, it will withdraw south in good order and fight again at the Loire.',
      mission:
        'Stage a railhead: two tank battalions, a mechanised company, two truck companies and a battery, unloading from the sidings.',
      execution:
        'The yard is gravel: vehicles standing in it need no tracks, but everything that leaves the yard for the fields does. Wet ground shows tracks well, and a cold wet night takes the pressure out of rubber fast. Keep a squad pumping.',
      notes: [
        'No moon at all. The mist will thicken toward dawn. The wet ground is dark, so ruts and tracks read clearly.',
        'The patrol walks the road three times tonight. Sound trucks at the yard edge will cover the noise.',
        'Fuel and ammunition come off the train before the tanks do. The camera expects to see them.',
      ],
    },
    enemy: {
      unit: '3. Fallschirmjäger-Division', short: '3. FJ',
      held: 'The division holds the Avranches railhead instead of withdrawing south',
      realThreat: 'the 3rd Army crossing the Seine',
      resultGood: 'The 3. Fallschirmjäger holds the yard, and is cut off when the 3rd Army crosses.',
      resultBad: 'The division withdraws in good order and fights again at the Loire.',
    },
    strategic: { german: [-1.45, 48.62], phantom: [-1.36, 48.69], real: [-1.3, 47.75], allied: [-0.2, 48.75], alliedName: '3rd Army' },
  },
  {
    id: 'ferdinand',
    operation: 'Operation FERDINAND',
    title: 'The Road to Saint-Malo',
    subtitle: 'Night of 27/28 August 1944',
    day: 27,
    place: { name: 'Côtes-d\'Armor, Brittany', lat: 48.45, lon: -2.05 },
    start: H(22, 30),
    dawn: H(32, 12),
    pace: 0.36,
    layout: {
      seed: 67,
      relief: 4,
      roads: [
        { name: 'Route de Saint-Malo', pts: [[-240, -30], [-120, -14], [-30, -4], [0, 0], [90, 12], [170, 20], [240, 36]], width: 6.5, kind: 'road' },
        { name: 'Chemin de la Haie', pts: [[-20, -240], [-10, -140], [2, -70], [0, 0], [-8, 90], [-24, 170], [-30, 240]], width: 3.8, kind: 'lane', sideHedges: true },
        { name: 'Chemin du Hameau', pts: [[0, 0], [34, -22], [70, -44], [112, -50]], width: 3.4, kind: 'lane' },
        { name: "Chemin de l'Aérodrome", pts: [[-8, 90], [-60, 104], [-130, 100]], width: 3.4, kind: 'lane' },
      ],
      fields: { spacing: 92 },
      yards: [{ x: -96, z: 116, w: 124, d: 16, rot: -0.06, kind: 'strip' }],
      clearings: [{ name: 'The strip', x: -96, z: 116, r: 44 }],
      buildings: [
        { type: 'longhouse', x: 82, z: -56, rot: 0.3 },
        { type: 'barn', x: 96, z: -42, rot: -0.3 },
        { type: 'house', x: 62, z: -62, rot: 0.5 },
        { type: 'cottage', x: 116, z: -64, rot: 0.1 },
        { type: 'hangar', x: -160, z: 104, rot: 1.6 },
        { type: 'ruin', x: -30, z: 30, rot: 0.2 },
      ],
      spawn: { x: 66, z: -40, heading: -2.2 },
      camp: { x: 80, z: -46 },
      photo: { x: -30, z: 38, half: 140 },
      zones: [{ name: 'The crossroads', x: 0, z: 0, r: 100 }, { name: 'The airstrip', x: -96, z: 116, r: 55 }],
    },
    weather: { fog: 0.3, cloud: 0.3, wind: 0.8, wet: 0.2, label: 'Half moon setting, fresh wind', dawnLabel: 'Clear, sharp light', windBearing: 280 },
    claim: {
      headline: 'An armoured division is concentrated on the road to Saint-Malo',
      where: 'the crossroads',
      battalions: 2, mechCompanies: 1, truckCompanies: 1, batteries: 2, flights: 1,
    },
    inventory: { sherman: 24, truck: 18, halftrack: 8, howitzer: 10, cub: 3, net: 20, soundtruck: 3, campfire: 21, latrine: 9, laundry: 5, fuel: 10, dozer: 1 },
    tools: ['sherman', 'halftrack', 'truck', 'howitzer', 'cub', 'soundtruck', 'net', 'campfire', 'latrine', 'laundry', 'fuel'],
    unlocks: [],
    hazards: {
      cooling: 1.3,
      wind: 1.25,
      farmer: { at: H(26, 10), from: [150, 110], to: [20, 30] },
      patrol: { times: [H(25, 30), H(29, 20)], route: [[170, 20], [90, 12], [0, 0], [-30, -4], [-120, -14]] },
    },
    briefing: {
      situation:
        'Brest has fallen and the last German divisions in Brittany are pulling back on Saint-Malo. The 9. Panzer-Division is coming up from the south to cover them. If it believes an armoured division is already astride the road north of Dinan, it will stop where it is and the garrison will be left alone to surrender.',
      mission:
        'Show an armoured division concentrated on the road: two tank battalions, a mechanised company, two truck companies, two batteries and a flight.',
      execution:
        'Everything you have learned. The crossroads, the hamlet and the fields around them are the concentration area; the strip to the south-west is the airfield. This is the last night. The whole unit is yours.',
      notes: [
        'The moon sets soon after midnight. The wind is fresh and will have the nets off by dawn if you neglect them.',
        'A farmer crosses the fields at 02:10. The patrol comes down the road at 01:30 and again at 05:20.',
        'The plane flies at 08:12. Every tell you leave tonight is a tell the division will carry into the surrender talks.',
      ],
    },
    enemy: {
      unit: '9. Panzer-Division', short: '9. Pz.',
      held: 'The division halts south of Dinan instead of covering the retreat',
      realThreat: 'the 2nd French Armored Division closing on Saint-Malo',
      resultGood: 'The 9. Panzer halts, and the Saint-Malo garrison surrenders a week early.',
      resultBad: 'The 9. Panzer reaches the coast and the siege goes on into the autumn.',
    },
    strategic: { german: [-1.45, 48.18], phantom: [-2.05, 48.45], real: [-2.02, 48.65], allied: [-1.55, 48.55], alliedName: '2nd French Armored Division' },
  },
];
