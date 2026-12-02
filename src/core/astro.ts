// Real sun and moon positions, so shadows in the dawn photo point where they would have pointed.
// Low-precision formulae (NOAA for the sun, Meeus' truncated series for the moon): about a degree, which is
// far finer than anything the game shows. Azimuth is measured from north through east; the world has +X east
// and -Z north.

export interface SkyPosition {
  azimuth: number; // radians from north, clockwise
  elevation: number; // radians above the horizon
}

const RAD = Math.PI / 180;
const norm360 = (d: number) => ((d % 360) + 360) % 360;

export function julianDay(ms: number): number {
  return ms / 86400000 + 2440587.5;
}

interface Equatorial {
  ra: number; // radians
  dec: number; // radians
  eclipticLongitude: number; // radians
}

function sunEquatorial(jd: number): Equatorial {
  const T = (jd - 2451545.0) / 36525;
  const L0 = norm360(280.46646 + T * (36000.76983 + 0.0003032 * T));
  const M = norm360(357.52911 + T * (35999.05029 - 0.0001537 * T));
  const C =
    Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * M * RAD) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = (eps0 + 0.00256 * Math.cos(omega * RAD)) * RAD;
  const l = lambda * RAD;
  return {
    ra: Math.atan2(Math.cos(eps) * Math.sin(l), Math.cos(l)),
    dec: Math.asin(Math.sin(eps) * Math.sin(l)),
    eclipticLongitude: l,
  };
}

function moonEquatorial(jd: number, sunLongitude: number): Equatorial & { illuminated: number; distance: number } {
  const T = (jd - 2451545.0) / 36525;
  const Lp = norm360(218.3164477 + 481267.88123421 * T);
  const D = norm360(297.8501921 + 445267.1114034 * T);
  const M = norm360(357.5291092 + 35999.0502909 * T);
  const Mp = norm360(134.9633964 + 477198.8675055 * T);
  const F = norm360(93.272095 + 483202.0175233 * T);
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const s = (d: number) => Math.sin(d * RAD);
  const c = (d: number) => Math.cos(d * RAD);

  const lon =
    Lp +
    6.289 * s(Mp) +
    1.274 * s(2 * D - Mp) +
    0.658 * s(2 * D) +
    0.214 * s(2 * Mp) -
    0.186 * E * s(M) +
    0.114 * s(2 * F) +
    0.059 * s(2 * D - 2 * Mp) +
    0.057 * s(2 * D - M - Mp) +
    0.053 * s(2 * D + Mp) +
    0.046 * s(2 * D - M) -
    0.041 * s(M - Mp) -
    0.035 * s(D) -
    0.03 * s(M + Mp);
  const lat =
    5.128 * s(F) +
    0.28 * s(Mp + F) +
    0.277 * s(Mp - F) +
    0.173 * s(2 * D - F) +
    0.055 * s(2 * D - Mp + F) +
    0.046 * s(2 * D - Mp - F) +
    0.033 * s(2 * D + F);
  const distance =
    385000.56 -
    20905.355 * c(Mp) -
    3699.111 * c(2 * D - Mp) -
    2955.968 * c(2 * D) -
    569.925 * c(2 * Mp);

  const eps = (23.439291 - 0.0130042 * T) * RAD;
  const l = lon * RAD;
  const b = lat * RAD;
  const ra = Math.atan2(Math.sin(l) * Math.cos(eps) - Math.tan(b) * Math.sin(eps), Math.cos(l));
  const dec = Math.asin(Math.sin(b) * Math.cos(eps) + Math.cos(b) * Math.sin(eps) * Math.sin(l));
  // Elongation from the sun gives the phase; a full moon is 180 degrees away from it, a new moon 0.
  const elongation = Math.acos(Math.max(-1, Math.min(1, Math.cos(b) * Math.cos(l - sunLongitude))));
  const illuminated = (1 - Math.cos(elongation)) / 2;
  return { ra, dec, eclipticLongitude: l, illuminated, distance };
}

function toHorizontal(eq: Equatorial, jd: number, latDeg: number, lonDeg: number): SkyPosition {
  const T = (jd - 2451545.0) / 36525;
  const gmst = norm360(280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T - (T * T * T) / 38710000);
  const ha = (gmst + lonDeg) * RAD - eq.ra;
  const lat = latDeg * RAD;
  const elevation = Math.asin(Math.sin(lat) * Math.sin(eq.dec) + Math.cos(lat) * Math.cos(eq.dec) * Math.cos(ha));
  const azimuth = Math.atan2(-Math.sin(ha), Math.tan(eq.dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(ha));
  return { azimuth: ((azimuth % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), elevation };
}

export interface SkyState {
  sun: SkyPosition;
  moon: SkyPosition;
  /** 0 new moon .. 1 full moon. */
  moonPhase: number;
}

export function skyState(ms: number, latDeg: number, lonDeg: number): SkyState {
  const jd = julianDay(ms);
  const sun = sunEquatorial(jd);
  const moon = moonEquatorial(jd, sun.eclipticLongitude);
  return {
    sun: toHorizontal(sun, jd, latDeg, lonDeg),
    moon: toHorizontal(moon, jd, latDeg, lonDeg),
    moonPhase: moon.illuminated,
  };
}

/** Unit vector toward a sky position in world axes (+X east, +Y up, -Z north). */
export function skyVector(p: SkyPosition, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const c = Math.cos(p.elevation);
  out.x = Math.sin(p.azimuth) * c;
  out.y = Math.sin(p.elevation);
  out.z = -Math.cos(p.azimuth) * c;
  return out;
}

/**
 * Finds the local-clock time (minutes after local midnight) at which the sun reaches a given elevation while
 * rising, searching forward from a start time. Used to derive sunrise and the recon flight's light.
 */
export function findRisingTime(
  dayStartMs: number,
  latDeg: number,
  lonDeg: number,
  targetElevationDeg: number,
  fromLocalMinutes = 0,
): number {
  let lo = fromLocalMinutes;
  let hi = fromLocalMinutes + 24 * 60;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const e = skyState(dayStartMs + mid * 60000, latDeg, lonDeg).sun.elevation;
    if (e < targetElevationDeg * RAD) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
