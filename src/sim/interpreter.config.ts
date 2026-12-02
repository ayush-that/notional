// Every weight the German photo interpreter uses lives in this one file: what counts as a unit, what a unit
// leaves behind it, how much each tell costs, and how the estimate and the confidence are put together.
//
// The interpreter is deterministic. Given the same scene and the same photograph it returns the same report,
// so a player can learn its reasoning. Nothing here reads the game state directly; the interpreter is handed
// a plain report (src/photo/interpreter.ts) and works only from that and from the photograph's pixels.

export const INTERPRETER = {
  // ---------------------------------------------------------------------------------------------- the unit
  // How many vehicles the interpreter takes to make one unit of each kind.
  // The keys are the same as a mission's claim (battalions, mechCompanies, ...).
  unit: {
    battalions: 9, // Shermans to a tank battalion
    mechCompanies: 5, // half-tracks to a mechanised company
    truckCompanies: 7, // trucks to a truck company
    batteries: 4, // howitzers to a battery
    flights: 2, // Piper Cubs to a flight
  },
  // How much each kind of unit matters when the estimate is compared with what the staff expected to see.
  claimWeight: { battalions: 0.5, mechCompanies: 0.15, truckCompanies: 0.15, batteries: 0.12, flights: 0.08 },

  // ---------------------------------------------------------------------------------------------- evidence
  // What a unit of each kind leaves lying about. The interpreter knows the table; the player learns it from
  // the briefing and the debrief. Support must be within `supportRadius` of the vehicles' centre of mass.
  supportPer: {
    battalions: { campfire: 5, latrine: 2, laundry: 1, fuel: 2 },
    mechCompanies: { campfire: 3, latrine: 2, laundry: 1, fuel: 0 },
    truckCompanies: { campfire: 2, latrine: 1, laundry: 0, fuel: 1 },
    batteries: { campfire: 2, latrine: 0, laundry: 0, fuel: 1 },
    flights: { campfire: 0, latrine: 0, laundry: 0, fuel: 1 },
  },
  supportRadius: 130,
  supportWeight: 0.45, // confidence lost when no support evidence at all is present for the claimed force

  // ---------------------------------------------------------------------------------------------- per-vehicle tells
  // Each tell has a weight (confidence lost at full severity) and, where it has one, a threshold.
  tells: {
    // A vehicle standing off the road with no tracks leading to it.
    noTracks: { weight: 0.2, radius: 4.5, byClass: { tank: 1, mech: 0.8, truck: 0.6, gun: 0.7, air: 0 } },
    // Rubber going soft: the silhouette slumps.
    sag: { weight: 0.2, threshold: 0.72, full: 0.4 },
    // The shadow is missing, faint, or shorter than a vehicle of that height should throw at this sun angle.
    shadow: { weight: 0.16, minContrast: 0.14, minSunElevation: 3.5, samples: [0.4, 0.65, 0.88] },
    // Placements no real unit would make.
    impossible: {
      weight: 0.22,
      maxSlope: 0.07, // rise over run: about 14 degrees
      minSpacing: 5.5, // metres between vehicle centres
      overlap: 3.0,
      primeMoverRadius: 28, // a howitzer needs a truck this close
    },
    // A camouflage net with nothing under it.
    emptyNet: { weight: 0.18 },
    // The bulldozer that cut the tracks, left where the camera can see it.
    exposedDozer: { weight: 0.16 },
    // Tracks that begin or end in open field, at no road and no vehicle.
    tracksNowhere: { weight: 0.14, roadRadius: 9, vehicleRadius: 9, minLength: 7 },
  },
  // Tells on many vehicles at once cost less than the sum of their parts: confidence is multiplied by
  // (1 - weight x severity) for each, so the tenth sagging tank hurts less than the first.
  perVehicleFloor: 0.25, // no single vehicle's tells may take confidence below this share of what is left

  // ---------------------------------------------------------------------------------------------- the picture as a whole
  // All the vehicles crammed into one small patch: a real battalion disperses.
  dispersal: { weight: 0.18, minVehicles: 6, radius: 32 },
  // Parked in a parade-ground pattern: nearest-neighbour distances too alike.
  regularity: { weight: 0.12, minVehicles: 6, tolerance: 0.12 },
  // A vehicle in deep shade, or under a tree, is counted but not trusted.
  shadePenalty: 0.012,
  netPenalty: 0.012, // a netted vehicle's type is guessed from its outline
  hiddenPenalty: 0.04, // a claimed vehicle the camera cannot see at all

  // ---------------------------------------------------------------------------------------------- other sources
  // The interpreter only sees the photograph. These come from elsewhere in the German staff's picture.
  sound: { bonus: 0.1, radius: 90, minVehicles: 6 }, // listening posts: engine noise near the armour
  patrol: { exposed: 0.5 }, // a patrol that has touched a decoy says so
  farmer: { rumour: 0.18 }, // a farmer's talk in the village

  // ---------------------------------------------------------------------------------------------- the estimate
  // How close the estimate is to the claim, times the confidence, is the deception score.
  score: {
    pass: 50,
    bands: [
      { min: 85, name: 'Master of deception', medal: 'Legion of Merit' },
      { min: 70, name: 'Believed', medal: 'Bronze Star' },
      { min: 50, name: 'Doubted', medal: 'Commendation' },
      { min: 0, name: 'Seen through', medal: 'No citation' },
    ],
  },
};

export type InterpreterConfig = typeof INTERPRETER;
