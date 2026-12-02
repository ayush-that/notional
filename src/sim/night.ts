// One night in the field: what has been put down, who is doing what, the bulldozer and its tracks, the
// weather working on rubber and netting, the farmer and the patrol. The simulation owns all of it; the UI
// and the 3D view only read from here and send orders in.
import * as THREE from 'three/webgpu';
import { Fn, attribute, positionGeometry, positionWorld, vertexColor, hash, floor, time, sin, float } from 'three/tsl';
import type { MissionDef, ToolId } from './missions';
import type { Claim } from './missions';
import { TOOLS, CLASS_OF, type VehicleClass } from './tools';
import { NavGrid, type Vec2 } from './nav';
import { prototypes, createDecoyMaterial, createVehicleMaterial, buildBundle } from '../entities/decoys';
import { buildCampfire, buildLatrine, buildLaundry, buildFuel, buildFuelNet, buildFire, buildNetOver, createNetMaterial, createFireMaterial, createGhostMaterial, TrackRibbon } from '../entities/props';
import { Crowd, type SoldierState, type Pose } from '../entities/soldiers';
import { Rng, clamp, smoothstep, lin } from '../lib/core.js';
import { sdRect, distToPolyline } from '../world/layout';
import type { World } from '../world/world';
import type { MissionClock } from './clock';

export interface Placed {
  id: number;
  type: ToolId;
  kind: 'decoy' | 'prop' | 'vehicle';
  x: number;
  z: number;
  y: number;
  rot: number;
  radius: number;
  /** Decoys only: waiting for a squad, filling, or up. */
  status: 'ordered' | 'inflating' | 'up';
  inflate: number;
  pressure: number;
  leak: number;
  /** Netting. */
  netRequested: boolean;
  netted: boolean;
  netLoose: number;
  netOff: boolean;
  /** Sound trucks only. */
  active: boolean;
  /** Set when a patrol has found it. */
  found: boolean;
  /** A warning that the net is working loose has been given. */
  warned: boolean;
  squad: number;
  mesh: THREE.Object3D;
  state: THREE.Vector2;
  net: THREE.Mesh | null;
  netState: THREE.Vector3;
  poles: THREE.Mesh | null;
  fire: THREE.Mesh | null;
  fireState: THREE.Vector4;
}

export interface LightSource { x: number; y: number; z: number; color: number; intensity: number; range: number }

export interface Message { at: number; text: string; tone: 'note' | 'warn' | 'good' }

export interface VehicleReport {
  id: number; type: string; cls: VehicleClass; x: number; z: number; rot: number; height: number; length: number; width: number;
  /** 0 not yet up, 1 fully inflated. */
  inflate: number; pressure: number; netted: boolean; netOff: boolean; needsTracks: boolean;
  onHard: boolean; inWater: boolean; slope: number; underTree: boolean; inBuilding: boolean; onStrip: boolean;
}

export interface TrailReport { id: number; pts: Vec2[]; length: number }
export interface PropReport { type: ToolId; x: number; z: number }
export interface Occluder { x: number; z: number; r: number; h: number }

export interface SceneReport {
  vehicles: VehicleReport[];
  trails: TrailReport[];
  props: PropReport[];
  nets: { id: number; x: number; z: number; holds: boolean }[];
  occluders: Occluder[];
  /** Roads and hard standing as points with a half-width, so the interpreter can ask what is near a road. */
  roads: { x: number; z: number; r: number }[];
  sun: { azimuth: number; elevation: number; dirX: number; dirY: number; dirZ: number };
  claim: Claim;
  photo: { x: number; z: number; half: number };
  soundTrucks: { x: number; z: number; active: boolean }[];
  ground: { patrolExposed: boolean; patrolSuspicious: boolean; farmerExposed: boolean; farmerTalked: boolean };
}

interface Man extends SoldierState { tx: number; tz: number; tyaw: number; tpose: Pose }

type JobKind = 'inflate' | 'pump' | 'net' | 'redrape';
interface Job { kind: JobKind; target: Placed; priority: boolean; minutes: number; progress: number }

interface Squad {
  id: number;
  men: Man[];
  x: number; z: number; yaw: number;
  state: 'camp' | 'toJob' | 'working' | 'toCamp';
  job: Job | null;
  path: Vec2[];
  pathIndex: number;
  bundle: THREE.Mesh | null;
  think: number;
}

interface Dozer {
  x: number; z: number; yaw: number; speed: number;
  state: 'idle' | 'auto' | 'manual';
  route: Vec2[]; routeIndex: number;
  /** 'out' to the decoy, 'back' to the road. */
  leg: 'road' | 'out' | 'back';
  target: Placed | null;
  queue: Placed[];
  mesh: THREE.Mesh;
  driver: SoldierState;
  trail: TrackRibbon | null;
  /** Where the current off-road run started, so the machine can go back the way it came. */
  trailStart: Vec2 | null;
  /** The way out to the vehicle, kept so the machine can come back by it. */
  outPath: Vec2[] | null;
  /** After the last job, take the machine home. */
  goHome: boolean;
}

interface Walker {
  state: 'none' | 'walking' | 'probing' | 'leaving' | 'gone';
  men: Man[];
  x: number; z: number; yaw: number;
  path: Vec2[]; pathIndex: number;
  index: number;
  target: Placed | null;
  pause: number;
}

export interface NightEvents {
  onMessage?: (m: Message) => void;
  onPlace?: (p: Placed) => void;
  onRemove?: (p: Placed) => void;
  onHiss?: (p: Placed | null) => void;
  onGust?: (strength: number) => void;
  onFarmer?: () => void;
  onPatrol?: () => void;
}

function createPropMaterial(wind: any) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const part = attribute('aPart', 'float');
  const p = positionGeometry;
  const tone = hash(floor(positionWorld.x.mul(5)).add(floor(positionWorld.y.mul(7)).mul(13)).add(floor(positionWorld.z.mul(5)).mul(29)));
  m.colorNode = vertexColor().rgb.mul(tone.mul(0.14).add(0.93));
  // Washing on the line stirs in the wind.
  m.positionNode = Fn(() => {
    const q = p.toVar();
    const hang = float(2.1).sub(p.y).max(0).mul(part);
    q.x.addAssign(sin(time.mul(1.9).add(p.x.mul(2.3))).mul(0.16).mul(hang).mul(wind.uniforms.strength));
    q.z.addAssign(sin(time.mul(1.3).add(p.x.mul(3.1))).mul(0.1).mul(hang).mul(wind.uniforms.strength));
    return q;
  })();
  return m;
}

let shared: { props: Record<string, THREE.BufferGeometry>; propMat: any; fireMat: any; netMat: any; ghostMat: any } | null = null;

export class Night {
  placed: Placed[] = [];
  inventory: Record<string, number>;
  squads: Squad[] = [];
  dozer!: Dozer;
  trails: TrackRibbon[] = [];
  messages: Message[] = [];
  lights: LightSource[] = [];
  /** 0..1, how hard it is blowing right now. */
  gust = 0.2;
  /** Degrees Celsius. */
  temperature = 15;
  farmer: Walker = { state: 'none', men: [], x: 0, z: 0, yaw: 0, path: [], pathIndex: 0, index: 0, target: null, pause: 0 };
  patrol: Walker = { state: 'none', men: [], x: 0, z: 0, yaw: 0, path: [], pathIndex: 0, index: 0, target: null, pause: 0 };
  farmerExposed = false;
  farmerTalked = false;
  patrolExposed = false;
  patrolSuspicious = false;
  /** Jobs the squads have finished tonight, by kind. */
  tally: Record<string, number> = { inflate: 0, pump: 0, net: 0, redrape: 0 };
  /** What the bulldozer did and when, one line per leg. */
  dozerLog: string[] = [];
  /** Game minutes of the night so far. */
  minutes = 0;
  /** 1 at night, 0 by day: set by the app each frame from the sky. */
  lamps = 1;
  /** True while the night is being played (not on the title or the briefing). */
  live = false;
  /** True until something has been put down or the clock has moved: the field is as the mission found it. */
  fresh = true;

  private nextId = 1;
  private rng: Rng;
  private nav: NavGrid;
  private navDozer: NavGrid;
  private jobs: Job[] = [];
  private gustClock = 0;
  private gustPeak = 0;
  private gustLeft = 0;
  private geo: { props: Record<string, THREE.BufferGeometry>; propMat: any; fireMat: any; netMat: any; ghostMat: any };
  private decoyMat: any;
  private vehicleMat: any;
  private group = new THREE.Group();
  private windDir: Vec2;
  private patrolNext = 0;
  private demoTime = 0;
  private demoJob: Job | null = null;
  private farmerDone = false;
  private nightOver = false;

  constructor(
    private mission: MissionDef,
    private world: World,
    private scene: THREE.Scene,
    private crowd: Crowd,
    private wind: any,
    private clock: MissionClock,
    private events: NightEvents = {},
  ) {
    this.rng = new Rng(mission.layout.seed * 977 + 5);
    this.inventory = { ...mission.inventory };
    this.nav = new NavGrid(world.layout, 2, 0.7, 1);
    this.navDozer = new NavGrid(world.layout, 2, 1.5, 5);
    const b = (mission.weather.windBearing * Math.PI) / 180;
    // Wind is named for where it comes from; it blows the other way.
    this.windDir = [-Math.sin(b), Math.cos(b)];
    if (!shared) {
      shared = {
        props: { campfire: buildCampfire(), latrine: buildLatrine(), laundry: buildLaundry(), fuel: buildFuel(), fuelNet: buildFuelNet(), fire: buildFire() },
        propMat: createPropMaterial(wind),
        fireMat: createFireMaterial(),
        netMat: createNetMaterial(),
        ghostMat: createGhostMaterial(),
      };
    }
    this.geo = shared;
    this.decoyMat = decoyMaterialOnce();
    this.vehicleMat = vehicleMaterialOnce();
    this.group.name = 'night';
    scene.add(this.group);
    this.crowd.clear();

    // The squads wait at the camp.
    const squads = mission.id === 'ferdinand' ? 8 : mission.id === 'railyard' || mission.id === 'forest' ? 6 : mission.id === 'crossroads' ? 4 : 5;
    const camp = mission.layout.camp;
    for (let i = 0; i < squads; i++) {
      const men: Man[] = [];
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + i;
        const x = camp.x + Math.cos(a) * (2.2 + i * 0.9), z = camp.z + Math.sin(a) * (2.2 + i * 0.9);
        const s = this.crowd.add('us', 'idle', x, z, a + Math.PI) as Man;
        s.tx = x; s.tz = z; s.tyaw = a + Math.PI; s.tpose = 'idle';
        men.push(s);
      }
      this.squads.push({ id: i, men, x: camp.x, z: camp.z, yaw: 0, state: 'camp', job: null, path: [], pathIndex: 0, bundle: null, think: i * 0.4 });
    }

    // The bulldozer, parked at the camp.
    const dx = camp.x + 7, dz = camp.z + 4;
    const proto = prototypes().get('dozer')!;
    const mesh = new THREE.Mesh(proto.geometry, this.vehicleMat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.position.set(dx, world.heightAt(dx, dz), dz);
    mesh.rotation.y = 0.6;
    this.group.add(mesh);
    const driver = this.crowd.add('us', 'sit', dx, dz, 0.6);
    driver.active = false;
    this.dozer = { x: dx, z: dz, yaw: 0.6, speed: 0, state: 'idle', route: [], routeIndex: 0, leg: 'road', target: null, queue: [], mesh, driver, trail: null, trailStart: null, outPath: null, goHome: false };
  }

  /**
   * For the title scene: put a decoy down and stand a squad round it, heaving it up and letting it settle
   * again, so the first thing anyone sees is four men lifting a tank.
   */
  stageDemo(type: ToolId, x: number, z: number, rot: number): Placed | null {
    const p = this.place(type, x, z, rot);
    if (!p) return null;
    const sq = this.squads[0];
    const job = this.jobs.find((j) => j.target === p);
    if (!job) return p;
    this.jobs.splice(this.jobs.indexOf(job), 1);
    this.demoJob = job;
    sq.job = job;
    p.squad = sq.id;
    sq.state = 'working';
    sq.x = x; sq.z = z;
    p.status = 'inflating';
    this.arrangeWorkers(sq, p, 'inflate');
    for (const m of sq.men) { m.x = m.tx; m.z = m.tz; m.yaw = m.tyaw; m.pose = 'lift'; }
    return p;
  }

  // ---------------------------------------------------------------------------------------------- queries
  byId(id: number): Placed | undefined {
    return this.placed.find((p) => p.id === id);
  }

  left(type: ToolId): number {
    return this.inventory[type] ?? 0;
  }

  /** Can this tool go here? Returns the reason when it cannot. */
  canPlace(type: ToolId, x: number, z: number, rot = 0, ignore?: Placed): { ok: boolean; reason: string } {
    const def = TOOLS[type];
    if (def.kind === 'action') return { ok: false, reason: '' };
    if (this.left(type) <= 0) return { ok: false, reason: `No ${def.short.toLowerCase()}s left` };
    const L = this.world.layout;
    const r = def.radius;
    if (Math.abs(x) > 160 || Math.abs(z) > 160) return { ok: false, reason: 'Outside the area of operations' };
    if (L.isWater(x, z)) return { ok: false, reason: 'In the water' };
    if (L.wetAt(x, z) > 0.5) return { ok: false, reason: 'Too wet' };
    if (L.slopeAt(x, z) > 0.06) return { ok: false, reason: 'Too steep' };
    for (const b of L.buildings) {
      if (sdRect(x, z, b.x, b.z, b.w + r * 1.6, b.d + r * 1.6, b.rot) < 0) return { ok: false, reason: 'Inside a building' };
    }
    // Corners of the footprint must be clear of hedges, water and buildings.
    const c = Math.cos(rot), s = Math.sin(rot);
    for (const [lx, lz] of [[-def.width / 2, -def.length / 2], [def.width / 2, -def.length / 2], [-def.width / 2, def.length / 2], [def.width / 2, def.length / 2], [0, 0]]) {
      const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
      if (L.bankAt(wx, wz) > 0.4) return { ok: false, reason: 'In the hedgerow' };
      if (L.isWater(wx, wz)) return { ok: false, reason: 'In the water' };
      if (L.isBlocked(wx, wz) && !L.isHard(wx, wz)) return { ok: false, reason: 'Blocked' };
    }
    if (type === 'cub' && L.fieldAt(x, z) !== 3) return { ok: false, reason: 'The Cub needs the mown strip' };
    for (const p of this.placed) {
      if (p === ignore) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < (p.radius + r) * 0.8) return { ok: false, reason: 'Too close to another' };
    }
    return { ok: true, reason: '' };
  }

  /** The placed thing nearest to a point, within `reach` metres. */
  nearest(x: number, z: number, reach: number, filter?: (p: Placed) => boolean): Placed | null {
    let best: Placed | null = null, bestD = reach;
    for (const p of this.placed) {
      if (filter && !filter(p)) continue;
      const d = Math.hypot(p.x - x, p.z - z) - p.radius * 0.5;
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  // ---------------------------------------------------------------------------------------------- placing
  place(type: ToolId, x: number, z: number, rot: number): Placed | null {
    const check = this.canPlace(type, x, z, rot);
    if (!check.ok) return null;
    const def = TOOLS[type];
    this.inventory[type] = this.left(type) - 1;
    const y = this.world.heightAt(x, z);
    this.fresh = false;
    const p: Placed = {
      id: this.nextId++, type, kind: def.kind === 'action' ? 'prop' : def.kind, x, z, y, rot, radius: def.radius,
      status: def.kind === 'decoy' ? 'ordered' : 'up', inflate: def.kind === 'decoy' ? 0.04 : 1, pressure: 1,
      leak: 0.75 + this.rng.next() * 0.65,
      netRequested: false, netted: false, netLoose: 0, netOff: false, active: true, found: false, warned: false, squad: -1,
      mesh: null as any, state: new THREE.Vector2(def.kind === 'decoy' ? 0.04 : 1, 0), net: null, netState: new THREE.Vector3(),
      poles: null, fire: null, fireState: new THREE.Vector4(1, this.windDir[0], this.windDir[1], this.rng.next()),
    };
    const proto = prototypes().get(type as any);
    if (proto) {
      const mesh = new THREE.Mesh(proto.geometry, proto.decoy ? this.decoyMat : this.vehicleMat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.userData.uState = p.state;
      p.mesh = mesh;
    } else {
      const mesh = new THREE.Mesh(this.geo.props[type], this.geo.propMat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      p.mesh = mesh;
      if (type === 'campfire') {
        const fire = new THREE.Mesh(this.geo.props.fire, this.geo.fireMat);
        fire.userData.uFire = p.fireState;
        fire.renderOrder = 5;
        p.fire = fire;
        this.group.add(fire);
        fire.position.set(x, y, z);
      }
      if (type === 'fuel') {
        const net = new THREE.Mesh(this.geo.props.fuelNet, this.geo.netMat);
        net.userData.uNet = p.netState;
        net.castShadow = true; net.receiveShadow = true;
        p.net = net;
        this.group.add(net);
        net.position.set(x, y, z);
        net.rotation.y = rot;
      }
    }
    p.mesh.position.set(x, y, z);
    p.mesh.rotation.y = rot;
    this.group.add(p.mesh);
    this.placed.push(p);
    if (def.kind === 'decoy') this.jobs.push({ kind: 'inflate', target: p, priority: false, minutes: def.inflateMinutes, progress: 0 });
    this.events.onPlace?.(p);
    return p;
  }

  remove(p: Placed) {
    const i = this.placed.indexOf(p);
    if (i < 0) return;
    this.placed.splice(i, 1);
    this.inventory[p.type] = this.left(p.type) + 1;
    p.mesh.removeFromParent();
    p.net?.removeFromParent();
    p.poles?.removeFromParent();
    p.fire?.removeFromParent();
    p.net?.geometry.dispose();
    p.poles?.geometry.dispose();
    this.jobs = this.jobs.filter((j) => j.target !== p);
    for (const sq of this.squads) if (sq.job?.target === p) this.release(sq, 'toCamp');
    this.dozer.queue = this.dozer.queue.filter((q) => q !== p);
    if (this.dozer.target === p) this.dozer.target = null;
    if (this.farmer.target === p) this.farmer.target = null;
    if (this.patrol.target === p) this.patrol.target = null;
    this.events.onRemove?.(p);
  }

  // ---------------------------------------------------------------------------------------------- orders
  orderPump(id: number): boolean {
    const p = this.byId(id);
    if (!p || p.kind !== 'decoy' || p.status !== 'up' || p.found) return false;
    if (this.jobs.some((j) => j.kind === 'pump' && j.target === p) || this.squads.some((s) => s.job?.target === p && s.job.kind === 'pump')) return false;
    this.jobs.push({ kind: 'pump', target: p, priority: true, minutes: 1.5, progress: 0 });
    return true;
  }

  orderNet(id: number): boolean {
    const p = this.byId(id);
    if (!p || p.kind !== 'decoy' || p.status !== 'up' || p.netted) return false;
    if (this.left('net') <= 0) { this.say('No nets left.', 'warn'); return false; }
    if (this.jobs.some((j) => (j.kind === 'net' || j.kind === 'redrape') && j.target === p)) return false;
    this.jobs.push({ kind: 'net', target: p, priority: true, minutes: 2.5, progress: 0 });
    return true;
  }

  orderRedrape(id: number): boolean {
    const p = this.byId(id);
    if (!p || !p.netOff) return false;
    if (this.jobs.some((j) => j.kind === 'redrape' && j.target === p)) return false;
    this.jobs.push({ kind: 'redrape', target: p, priority: true, minutes: 2, progress: 0 });
    return true;
  }

  orderTracks(id: number): boolean {
    const p = this.byId(id);
    if (!p || !TOOLS[p.type].needsTracks) return false;
    if (this.byRoad(p.x, p.z)) { this.say('It stands by the road. It needs no tracks.', 'note'); return false; }
    if (this.dozer.target === p || this.dozer.queue.includes(p) || this.hasTracks(p)) return false;
    this.dozer.queue.push(p);
    return true;
  }

  /** True if a vehicle here would be taken to have driven in by road: on made-up ground or on the verge beside it. */
  byRoad(x: number, z: number): boolean {
    const L = this.world.layout;
    if (L.isHard(x, z)) return true;
    const near = L.distanceToRoad(x, z);
    return !!near.road && near.d - near.road.half < 5;
  }

  /** Does a trail already pass close by this vehicle? */
  hasTracks(p: Placed): boolean {
    const reach = 4;
    for (const t of this.trails) for (const pt of t.points) if (Math.hypot(pt[0] - p.x, pt[1] - p.z) < reach) return true;
    const d = this.dozer;
    return !!d.trail && d.trail.points.some((pt) => Math.hypot(pt[0] - p.x, pt[1] - p.z) < reach);
  }

  /** Sends the bulldozer to every vehicle that is standing in the open without tracks. */
  orderTracksAll(): number {
    let n = 0;
    const L = this.world.layout;
    for (const p of this.placed) {
      if (!TOOLS[p.type].needsTracks || this.byRoad(p.x, p.z)) continue;
      if (this.dozer.target === p || this.dozer.queue.includes(p) || this.hasTracks(p)) continue;
      this.dozer.queue.push(p);
      n++;
    }
    if (n) this.say(`Bulldozer: cutting tracks to ${n} vehicle${n > 1 ? 's' : ''}.`, 'note');
    return n;
  }

  toggleSound(id: number): boolean {
    const p = this.byId(id);
    if (!p || p.type !== 'soundtruck') return false;
    p.active = !p.active;
    return true;
  }

  say(text: string, tone: Message['tone'] = 'note') {
    const m: Message = { at: this.clock.minutes, text, tone };
    this.messages.push(m);
    if (this.messages.length > 60) this.messages.shift();
    this.events.onMessage?.(m);
  }

  // ---------------------------------------------------------------------------------------------- by hand
  /** What the player could do here with the interact key. */
  interaction(x: number, z: number): { kind: 'pump' | 'net' | 'redrape' | 'sound' | 'farmer' | 'dozer' | null; target: Placed | null } {
    if (this.farmer.state === 'walking' && Math.hypot(this.farmer.x - x, this.farmer.z - z) < 4.5) return { kind: 'farmer', target: null };
    if (this.dozer.state !== 'manual' && Math.hypot(this.dozer.x - x, this.dozer.z - z) < 4.2) return { kind: 'dozer', target: null };
    const p = this.nearest(x, z, 3.6);
    if (!p) return { kind: null, target: null };
    if (p.type === 'soundtruck') return { kind: 'sound', target: p };
    if (p.kind !== 'decoy') return { kind: null, target: p };
    if (p.netOff) return { kind: 'redrape', target: p };
    if (p.status === 'up' && p.netted && p.netLoose > 0.25) return { kind: 'net', target: p };
    if (p.status === 'up' && p.pressure < 0.97 && !p.found) return { kind: 'pump', target: p };
    return { kind: null, target: p };
  }

  /** The player works on something by hand for `minutes` of game time. Returns true while there is still work. */
  work(kind: string, target: Placed | null, minutes: number): boolean {
    if (kind === 'pump' && target) {
      target.pressure = Math.min(1, target.pressure + minutes / 1.2);
      return target.pressure < 1;
    }
    if (kind === 'net' && target) {
      target.netLoose = Math.max(0, target.netLoose - minutes / 0.8);
      return target.netLoose > 0;
    }
    if (kind === 'redrape' && target) {
      target.netLoose = Math.max(0, target.netLoose - minutes / 1.6);
      if (target.netLoose <= 0) {
        target.netOff = false;
        this.say('Net re-draped and pegged down.', 'good');
        return false;
      }
      return true;
    }
    if (kind === 'farmer') {
      if (!this.farmerTalked && this.farmer.state === 'walking') {
        this.farmerTalked = true;
        this.farmer.state = 'leaving';
        this.farmer.path = (this.nav.findPath(this.farmer.x, this.farmer.z, this.mission.hazards.farmer!.from[0], this.mission.hazards.farmer!.from[1]) ?? []).slice();
        this.farmer.pathIndex = 0;
        this.say('The farmer looks at the tanks, then at you. "Many tanks," he says, and walks home.', 'good');
      }
      return false;
    }
    return false;
  }

  mountDozer() {
    if (this.dozer.state === 'manual') return;
    this.dozer.state = 'manual';
    this.dozer.route = [];
    this.dozer.target = null;
    this.dozer.driver.active = true;
  }

  dismountDozer() {
    if (this.dozer.state !== 'manual') return;
    this.dozer.state = 'idle';
    this.dozer.speed = 0;
    this.dozer.driver.active = false;
  }

  /** Steers the bulldozer by hand. */
  drive(throttle: number, steer: number, dt: number) {
    const d = this.dozer;
    const target = throttle * 4.2;
    d.speed += (target - d.speed) * Math.min(1, dt * 3);
    const turn = steer * 1.25 * (Math.abs(d.speed) > 0.3 ? Math.sign(d.speed) : 1) * Math.min(1, Math.abs(d.speed) / 1.2 + 0.35);
    d.yaw -= turn * dt;
    const nx = d.x + Math.sin(d.yaw) * d.speed * dt, nz = d.z + Math.cos(d.yaw) * d.speed * dt;
    const L = this.world.layout;
    if (!L.isBlocked(nx + 1.1, nz) && !L.isBlocked(nx - 1.1, nz) && !L.isBlocked(nx, nz + 1.1) && !L.isBlocked(nx, nz - 1.1) && !L.isWater(nx, nz)) {
      d.x = nx; d.z = nz;
    } else {
      d.speed *= 0.3;
    }
  }

  // ---------------------------------------------------------------------------------------------- the night
  /**
   * @param dt     real seconds
   * @param minutes  game minutes that passed
   */
  update(dt: number, minutes: number) {
    if (minutes > 0) this.fresh = false;
    this.minutes = this.clock.minutes - this.mission.start;
    this.updateWeather(dt, minutes);
    this.updateSquads(dt, minutes);
    this.updateDozer(dt);
    // The farmer and the patrol only walk while the night is being played.
    if (this.live) {
      this.updateFarmer(dt);
      this.updatePatrol(dt);
    }
    this.updateLights();
    for (const p of this.placed) this.syncVisual(p);
    if (!this.nightOver && this.clock.minutes >= this.mission.dawn) this.nightOver = true;
  }

  private updateWeather(dt: number, minutes: number) {
    const w = this.mission.weather;
    // Gusts: a slow swell, plus squalls that build and die.
    this.gustClock -= dt;
    if (this.gustClock <= 0) {
      if (this.gustLeft > 0) {
        this.gustLeft = 0;
        this.gustClock = (40 + this.rng.next() * 80) / (0.4 + w.wind);
      } else {
        this.gustLeft = 5 + this.rng.next() * 9;
        this.gustPeak = 0.45 + this.rng.next() * 0.55;
        this.gustClock = this.gustLeft;
        if (w.wind > 0.45) this.events.onGust?.(this.gustPeak * w.wind);
      }
    }
    const swell = 0.22 + 0.12 * Math.sin(this.minutes * 0.21) + 0.08 * Math.sin(this.minutes * 0.53 + 1.3);
    const squall = this.gustLeft > 0 ? Math.sin((1 - this.gustLeft / Math.max(0.1, this.gustClock + this.gustLeft)) * Math.PI) : 0;
    this.gust = clamp(swell + squall * this.gustPeak * (0.5 + w.wind * 0.7), 0, 1.4);
    this.wind.uniforms.strength.value = 0.2 + w.wind * 0.5 + this.gust * (0.35 + w.wind * 0.9);

    // The air cools through the night, fastest in the small hours, and warms a little at dawn.
    const f = clamp((this.clock.minutes - this.mission.start) / (this.mission.dawn - this.mission.start), 0, 1);
    this.temperature = 16.5 - 9 * smoothstep(0.0, 0.86, f) + 0.8 * smoothstep(0.9, 1, f);
    const cooling = 0.35 + 1.0 * Math.sin(clamp(f / 0.9, 0, 1) * Math.PI);
    const hazard = this.mission.hazards;
    for (const p of this.placed) {
      if (p.kind !== 'decoy') continue;
      if (p.status === 'up' && !p.found) {
        p.pressure = Math.max(0.12, p.pressure - minutes * (0.012 + 0.04 * cooling) * hazard.cooling * p.leak / 60);
      }
      if (p.netted && !p.netOff) {
        // A steady pull, and a hard one in a squall. In a calm night a pegged net holds; in a gale it will not.
        p.netLoose += (minutes / 60) * hazard.wind * 0.1 * (0.4 + 1.6 * this.gust * this.gust);
        if (p.netLoose >= 1) {
          p.netLoose = 1;
          p.netOff = true;
          this.say(`The wind has taken the net off a ${TOOLS[p.type].short.toLowerCase()}.`, 'warn');
        } else if (p.netLoose >= 0.6 && !p.warned) {
          p.warned = true;
          this.say(`A net over a ${TOOLS[p.type].short.toLowerCase()} is working loose. Peg it down.`, 'warn');
        }
      }
    }
  }

  // ---------------------------------------------------------------------------------------------- squads
  private release(sq: Squad, next: Squad['state']) {
    if (sq.job) {
      const t = sq.job.target;
      if (t.squad === sq.id) t.squad = -1;
      sq.job = null;
    }
    sq.state = next;
    if (sq.bundle) sq.bundle.visible = false;
    if (next === 'toCamp') {
      const camp = this.mission.layout.camp;
      sq.path = this.nav.findPath(sq.x, sq.z, camp.x + (sq.id - 1.5) * 2.2, camp.z + 3 + sq.id) ?? [];
      sq.pathIndex = 0;
    }
  }

  private takeJob(sq: Squad): Job | null {
    if (!this.jobs.length) return null;
    let best: Job | null = null, bestScore = Infinity;
    for (const j of this.jobs) {
      const d = Math.hypot(j.target.x - sq.x, j.target.z - sq.z);
      // Orders from the player come first; then inflation; then pumping, worst first.
      const score = d + (j.priority ? -1000 : 0) + (j.kind === 'inflate' ? -300 : 0) + (j.kind === 'pump' ? (j.target.pressure - 1) * 900 : 0);
      if (score < bestScore) { bestScore = score; best = j; }
    }
    if (!best) return null;
    // Only one squad to a job.
    this.jobs.splice(this.jobs.indexOf(best), 1);
    return best;
  }

  /** The decoy that most needs pumping and has no squad on it, as a job, or null. */
  private worstPump(): Job | null {
    let worst: Placed | null = null;
    for (const p of this.placed) {
      if (p.kind !== 'decoy' || p.status !== 'up' || p.found || p.squad >= 0 || p.pressure > 0.8) continue;
      if (!worst || p.pressure < worst.pressure) worst = p;
    }
    return worst ? { kind: 'pump', target: worst, priority: false, minutes: 1.5, progress: 0 } : null;
  }

  /** Gives the squad a job and sends it there from where it stands. False if there is no way to get there. */
  private startJob(sq: Squad, job: Job): boolean {
    const t = job.target;
    const path = this.nav.findPath(sq.x, sq.z, t.x, t.z);
    if (!path) return false;
    sq.job = job;
    t.squad = sq.id;
    sq.state = 'toJob';
    sq.path = path;
    sq.pathIndex = 0;
    if (job.kind === 'inflate') {
      if (!sq.bundle) {
        sq.bundle = new THREE.Mesh(bundleGeometry(TOOLS[t.type].length), this.geo.propMat);
        sq.bundle.castShadow = true;
        this.group.add(sq.bundle);
      }
      sq.bundle.visible = true;
    }
    if (job.kind === 'net') this.inventory.net = Math.max(0, (this.inventory.net ?? 0) - 1);
    return true;
  }

  /** After a job: take the next one from here if there is one, otherwise walk back to camp. */
  private afterJob(sq: Squad) {
    this.release(sq, 'toCamp');
    for (let tries = 0; tries < 4; tries++) {
      const job = this.takeJob(sq);
      if (job) {
        if (this.startJob(sq, job)) return;
        this.jobs.push(job);
        continue;
      }
      const pump = this.worstPump();
      if (!pump || !this.startJob(sq, pump)) return;
      return;
    }
  }

  private updateSquads(dt: number, minutes: number) {
    for (const sq of this.squads) {
      sq.think -= dt;
      if (sq.state === 'camp' && sq.think <= 0) {
        sq.think = 0.6 + this.rng.next() * 0.5;
        // Men waiting at the camp sit down.
        for (const m of sq.men) if (m.tpose === 'idle') m.tpose = 'sit';
        const job = this.takeJob(sq);
        if (job) {
          if (!this.startJob(sq, job)) this.jobs.push(job);
        } else {
          // Nothing ordered: go and pump whatever is going soft, worst first.
          const pump = this.worstPump();
          if (pump) this.startJob(sq, pump);
        }
      }
      if (sq.state === 'toJob' || sq.state === 'toCamp') {
        const arrived = this.walkAlong(sq, dt, sq.state === 'toJob' ? 2.8 : 1.75);
        if (sq.bundle && sq.bundle.visible) {
          sq.bundle.position.set(sq.x, this.world.heightAt(sq.x, sq.z) + 1.5, sq.z);
          sq.bundle.rotation.y = sq.yaw;
        }
        if (arrived) {
          if (sq.state === 'toCamp') {
            sq.state = 'camp';
            for (const m of sq.men) { m.tpose = 'sit'; m.tyaw = Math.atan2(this.mission.layout.camp.x - m.tx, this.mission.layout.camp.z - m.tz); }
          } else if (sq.job) {
            sq.state = 'working';
            if (sq.bundle) sq.bundle.visible = false;
            const t = sq.job.target;
            if (sq.job.kind === 'inflate') {
              t.status = 'inflating';
              this.events.onHiss?.(t);
            }
            this.arrangeWorkers(sq, t, sq.job.kind);
          }
        }
      } else if (sq.state === 'working' && sq.job) {
        const job = sq.job, t = job.target;
        job.progress += minutes;
        if (job === this.demoJob) {
          // The title scene: the tank rises and sinks, and the men never stop heaving.
          this.demoTime += dt;
          t.inflate = 0.3 + 0.66 * (0.5 - 0.5 * Math.cos(this.demoTime * 0.55));
        } else if (job.kind === 'inflate') {
          t.inflate = clamp(0.04 + 0.96 * (job.progress / job.minutes), 0, 1);
          if (job.progress >= job.minutes) {
            t.inflate = 1; t.status = 'up'; t.pressure = 1;
            this.events.onHiss?.(null);
            this.say(`${TOOLS[t.type].short} up.`, 'good');
            this.tally.inflate++;
            this.afterJob(sq);
          }
        } else if (job.kind === 'pump') {
          t.pressure = Math.min(1, t.pressure + minutes / job.minutes);
          if (job.progress >= job.minutes || t.pressure >= 1) { this.tally.pump++; this.afterJob(sq); }
        } else {
          // Net or re-drape.
          if (job.kind === 'redrape') t.netLoose = Math.max(0, 1 - job.progress / job.minutes);
          if (job.progress >= job.minutes) {
            if (job.kind === 'net') this.drapeNet(t);
            else { t.netOff = false; t.netLoose = 0; }
            this.tally[job.kind]++;
            this.afterJob(sq);
          }
        }
      }
      // Men move to where the squad wants them.
      for (const m of sq.men) this.stepMan(m, dt);
    }
  }

  /** Sets the four men around the thing they are working on. */
  private arrangeWorkers(sq: Squad, t: Placed, kind: JobKind) {
    const def = TOOLS[t.type];
    const c = Math.cos(t.rot), s = Math.sin(t.rot);
    const local = (lx: number, lz: number): [number, number] => [t.x + lx * c + lz * s, t.z - lx * s + lz * c];
    sq.men.forEach((m, i) => {
      if (kind === 'pump') {
        // One man on the pump at the side, the others standing by.
        if (i === 0) {
          const [x, z] = local(def.width / 2 + 0.55, 0.2);
          m.tx = x; m.tz = z; m.tyaw = Math.atan2(t.x - x, t.z - z); m.tpose = 'pump';
        } else {
          const [x, z] = local(def.width / 2 + 2.2 + i * 0.5, -1.6 + i * 1.3);
          m.tx = x; m.tz = z; m.tyaw = Math.atan2(t.x - x, t.z - z); m.tpose = 'idle';
        }
        return;
      }
      const sx = i % 2 ? 1 : -1, sz = i < 2 ? 1 : -1;
      const [x, z] = local(sx * (def.width / 2 + 0.45), sz * (def.length / 2 - 0.9));
      m.tx = x; m.tz = z; m.tyaw = Math.atan2(t.x - x, t.z - z); m.tpose = 'lift';
    });
  }

  private drapeNet(t: Placed) {
    const def = TOOLS[t.type];
    const proto = prototypes().get(t.type as any)!;
    const c = Math.cos(t.rot), s = Math.sin(t.rot);
    const ground = (lx: number, lz: number) => this.world.heightAt(t.x + lx * c + lz * s, t.z - lx * s + lz * c) - t.y;
    const built = buildNetOver(proto.geometry, def.length, def.width, ground, t.id * 13 + 1);
    const net = new THREE.Mesh(built.net, this.geo.netMat);
    net.userData.uNet = t.netState;
    net.castShadow = true; net.receiveShadow = true;
    net.position.set(t.x, t.y, t.z);
    net.rotation.y = t.rot;
    const poles = new THREE.Mesh(built.poles, this.geo.propMat);
    poles.position.set(t.x, t.y, t.z);
    poles.rotation.y = t.rot;
    poles.castShadow = true;
    this.group.add(net, poles);
    t.net = net; t.poles = poles;
    t.netted = true; t.netOff = false; t.netLoose = 0;
    this.say(`Net draped over a ${def.short.toLowerCase()}.`, 'good');
  }

  private walkAlong(sq: Squad, dt: number, speed: number): boolean {
    if (sq.pathIndex >= sq.path.length) return true;
    const [tx, tz] = sq.path[sq.pathIndex];
    const dx = tx - sq.x, dz = tz - sq.z;
    const d = Math.hypot(dx, dz);
    const step = speed * dt;
    if (d <= step) {
      sq.x = tx; sq.z = tz; sq.pathIndex++;
      return sq.pathIndex >= sq.path.length;
    }
    sq.x += (dx / d) * step; sq.z += (dz / d) * step;
    sq.yaw = Math.atan2(dx, dz);
    // Men walk two by two, the bundle between them.
    const c = Math.cos(sq.yaw), s = Math.sin(sq.yaw);
    sq.men.forEach((m, i) => {
      const side = i % 2 ? 0.5 : -0.5, back = i < 2 ? 0.95 : -0.95;
      m.tx = sq.x + side * c + back * s;
      m.tz = sq.z - side * s + back * c;
      m.tyaw = sq.yaw;
      m.tpose = sq.bundle && sq.bundle.visible ? 'carry' : 'walk';
    });
    return false;
  }

  private stepMan(m: Man, dt: number) {
    const dx = m.tx - m.x, dz = m.tz - m.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.12) {
      const speed = m.tpose === 'carry' ? 3.0 : m.tpose === 'walk' ? 2.9 : 2.3;
      const step = Math.min(d, speed * dt);
      m.x += (dx / d) * step; m.z += (dz / d) * step;
      m.yaw = Math.atan2(dx, dz);
      m.phase += (step / 1.5) * Math.PI * 2;
      m.pose = d > 0.35 ? (m.tpose === 'carry' ? 'carry' : 'walk') : m.tpose;
    } else {
      m.pose = m.tpose;
      // Turn to face the work.
      let dy = m.tyaw - m.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      m.yaw += dy * Math.min(1, dt * 6);
    }
  }

  // ---------------------------------------------------------------------------------------------- bulldozer
  private roadPointFor(p: Placed): Vec2 {
    const L = this.world.layout;
    const near = L.distanceToRoad(p.x, p.z);
    if (!near.road) return [p.x, p.z];
    const dx = p.x - near.px, dz = p.z - near.pz;
    const d = Math.hypot(dx, dz) || 1;
    // The edge of the road, on the side the vehicle is on.
    return [near.px + (dx / d) * Math.max(0, near.road.half - 1.2), near.pz + (dz / d) * Math.max(0, near.road.half - 1.2)];
  }

  private updateDozer(dt: number) {
    const d = this.dozer;
    const L = this.world.layout;
    if (d.state === 'idle' && d.queue.length) {
      d.target = d.queue.shift()!;
      this.logDozer(`job #${d.target.id} (${d.queue.length} waiting)`);
      d.state = 'auto';
      d.goHome = false;
      d.leg = 'road';
      const [rx, rz] = this.roadPointFor(d.target);
      // If it is standing in a field, go back the way it came before setting out along the road.
      const from = d.trailStart ?? [d.x, d.z];
      d.route = this.navDozer.findPath(from[0], from[1], rx, rz, true) ?? this.navDozer.findPath(from[0], from[1], rx, rz) ?? [[rx, rz]];
      d.routeIndex = 0;
      if (d.trail) { this.endTrail(); }
    }
    if (d.state === 'auto') {
      const arrived = this.driveRoute(d, dt);
      if (arrived) {
        if (!d.target) {
          // Home.
          d.state = 'idle';
          d.goHome = false;
          d.route = [];
        } else if (d.leg === 'road') {
          this.logDozer(`out to #${d.target.id}`);
          d.leg = 'out';
          // The last leg uses the foot-soldiers' grid: the machine squeezes through to the vehicle.
          const path = this.pathTo(d.target);
          d.route = path;
          d.routeIndex = 0;
          d.outPath = [[d.x, d.z], ...path];
        } else if (d.leg === 'out') {
          // Another vehicle close by in the same field? Cut on to it before going back to the road.
          const near = this.nearbyTarget(d);
          if (near) {
            this.logDozer(`on to #${near.id}`);
            d.queue.splice(d.queue.indexOf(near), 1);
            d.target = near;
            const path = this.pathTo(near);
            d.route = path;
            d.routeIndex = 0;
            d.outPath = [...(d.outPath ?? []), ...path];
          } else {
            this.logDozer('back to the road');
            d.leg = 'back';
            d.route = (d.outPath ?? []).slice().reverse();
            d.routeIndex = 0;
          }
        } else {
          this.logDozer('done');
          d.target = null;
          d.state = 'idle';
          d.route = [];
          d.goHome = true;
        }
      }
    } else if (d.state === 'idle' && d.goHome) {
      const camp = this.mission.layout.camp;
      if (Math.hypot(d.x - camp.x, d.z - camp.z) < 12) d.goHome = false;
      else {
        d.state = 'auto';
        d.leg = 'road';
        d.route = this.navDozer.findPath(d.x, d.z, camp.x + 7, camp.z + 4) ?? [[camp.x + 7, camp.z + 4]];
        d.routeIndex = 0;
      }
    }
    // Tracks: laid whenever the machine is off the road, and lifted when it reaches one.
    const off = !L.isHard(d.x, d.z);
    const moving = d.state === 'auto' || (d.state === 'manual' && Math.abs(d.speed) > 0.2);
    if (off && moving) {
      if (!d.trail) {
        d.trail = new TrackRibbon(L);
        this.group.add(d.trail.mesh);
        d.trail.begin(d.x, d.z);
        d.trailStart = [d.x, d.z];
      }
      d.trail.add(d.x, d.z);
    } else if (d.trail && (!off || !moving) && !off) {
      this.endTrail();
    }
    const y = L.heightAt(d.x, d.z);
    d.mesh.position.set(d.x, y, d.z);
    d.mesh.rotation.y = d.yaw;
    // The driver sits on the machine when it is moving.
    d.driver.active = d.state !== 'idle';
    d.driver.x = d.x - Math.sin(d.yaw) * 0.78; d.driver.z = d.z - Math.cos(d.yaw) * 0.78;
    d.driver.yaw = d.yaw;
    d.driver.pose = 'sit';
  }

  /** The way from where the machine stands to a vehicle, stopping a little short of it. */
  private pathTo(t: Placed): Vec2[] {
    const path = this.nav.findPath(this.dozer.x, this.dozer.z, t.x, t.z) ?? [[t.x, t.z]];
    const last = path[path.length - 1];
    const px = path.length > 1 ? path[path.length - 2] : [this.dozer.x, this.dozer.z];
    const len = Math.hypot(last[0] - px[0], last[1] - px[1]) || 1;
    const k = Math.max(0, 1 - (t.radius * 0.72) / len);
    path[path.length - 1] = [px[0] + (last[0] - px[0]) * k, px[1] + (last[1] - px[1]) * k];
    return path;
  }

  /** The nearest vehicle still waiting for tracks that is close enough to reach without going back to the road. */
  private nearbyTarget(d: Dozer): Placed | null {
    let best: Placed | null = null, bestD = 48;
    for (const p of d.queue) {
      if (!TOOLS[p.type].needsTracks || this.byRoad(p.x, p.z)) continue;
      const dist = Math.hypot(p.x - d.x, p.z - d.z);
      if (dist < bestD) { bestD = dist; best = p; }
    }
    return best;
  }

  private logDozer(text: string) {
    const m = this.clock.minutes;
    this.dozerLog.push(`${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')} ${text} @${Math.round(this.dozer.x)},${Math.round(this.dozer.z)}`);
    if (this.dozerLog.length > 600) this.dozerLog.shift();
  }

  private endTrail() {
    const d = this.dozer;
    if (!d.trail) return;
    if (d.trail.length > 3) this.trails.push(d.trail);
    else d.trail.dispose();
    d.trail = null;
    d.trailStart = null;
  }

  private driveRoute(d: Dozer, dt: number): boolean {
    if (d.routeIndex >= d.route.length) return true;
    const [tx, tz] = d.route[d.routeIndex];
    const dx = tx - d.x, dz = tz - d.z;
    const dist = Math.hypot(dx, dz);
    const speed = d.leg === 'road' ? 7.5 : 5.5;
    if (dist < 0.5) {
      d.x = tx; d.z = tz; d.routeIndex++;
      return d.routeIndex >= d.route.length;
    }
    let dy = Math.atan2(dx, dz) - d.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    const maxTurn = 2.6 * dt;
    d.yaw += Math.max(-maxTurn, Math.min(maxTurn, dy));
    // Nearly stopped for a sharp turn, and never a step past the waypoint: a tracked machine can pivot,
    // and this keeps it from circling a point it cannot quite reach.
    const align = Math.max(0.08, Math.cos(Math.min(Math.abs(dy), Math.PI / 2)));
    const go = Math.min(speed * dt * align, dist);
    d.x += Math.sin(d.yaw) * go; d.z += Math.cos(d.yaw) * go;
    return false;
  }

  // ---------------------------------------------------------------------------------------------- farmer
  private spawnWalker(w: Walker, kind: 'farmer' | 'german', count: number, x: number, z: number) {
    w.men = [];
    for (let i = 0; i < count; i++) {
      const m = this.crowd.add(kind, 'walk', x - i * 1.3, z, 0) as Man;
      m.tx = m.x; m.tz = m.z; m.tyaw = 0; m.tpose = 'walk';
      w.men.push(m);
    }
    w.x = x; w.z = z; w.pathIndex = 0; w.target = null; w.pause = 0;
  }

  private walkFile(w: Walker, dt: number, speed: number): boolean {
    if (w.pathIndex >= w.path.length) return true;
    const [tx, tz] = w.path[w.pathIndex];
    const dx = tx - w.x, dz = tz - w.z;
    const d = Math.hypot(dx, dz);
    const step = speed * dt;
    if (d <= step) { w.x = tx; w.z = tz; w.pathIndex++; return w.pathIndex >= w.path.length; }
    w.x += (dx / d) * step; w.z += (dz / d) * step;
    w.yaw = Math.atan2(dx, dz);
    w.men.forEach((m, i) => {
      // Single file, each man a stride behind the one in front.
      m.tx = w.x - Math.sin(w.yaw) * i * 1.5; m.tz = w.z - Math.cos(w.yaw) * i * 1.5;
      m.tyaw = w.yaw; m.tpose = 'walk';
    });
    return false;
  }

  private retire(w: Walker) {
    for (const m of w.men) m.active = false;
    w.men = [];
    w.state = 'gone';
  }

  private updateFarmer(dt: number) {
    const f = this.farmer;
    const hz = this.mission.hazards.farmer;
    if (!hz) return;
    if (f.state === 'none' && !this.farmerDone && this.clock.minutes >= hz.at) {
      this.spawnWalker(f, 'farmer', 1, hz.from[0], hz.from[1]);
      f.path = this.nav.findPath(hz.from[0], hz.from[1], hz.to[0], hz.to[1]) ?? [hz.to];
      f.state = 'walking';
      this.say('A lantern in the fields: a farmer is crossing toward the crossroads.', 'warn');
      this.events.onFarmer?.();
    }
    if (f.state === 'walking') {
      const arrived = this.walkFile(f, dt, 1.15);
      // What would a farmer notice? A tank that is still blowing up, or one that has gone soft.
      let seen: Placed | null = null;
      for (const p of this.placed) {
        if (p.kind !== 'decoy') continue;
        const d = Math.hypot(p.x - f.x, p.z - f.z);
        if ((p.status === 'inflating' && d < 11) || (p.status === 'up' && p.pressure < 0.5 && d < 9 && !p.netted)) { seen = p; break; }
      }
      if (seen) {
        f.state = 'probing';
        f.target = seen;
        f.pause = 2.2;
        f.path = this.nav.findPath(f.x, f.z, seen.x, seen.z) ?? [];
        f.pathIndex = 0;
        this.say('The farmer has stopped. He is looking at the tanks.', 'warn');
      } else if (arrived) {
        // He crossed the fields and saw nothing out of the way.
        f.state = 'leaving';
        f.path = this.nav.findPath(f.x, f.z, hz.from[0], hz.from[1]) ?? [];
        f.pathIndex = 0;
      }
    } else if (f.state === 'probing') {
      if (f.pause > 0) {
        f.pause -= dt;
        for (const m of f.men) { m.tpose = 'idle'; m.tyaw = Math.atan2(f.target!.x - m.x, f.target!.z - m.z); }
      } else if (this.walkFile(f, dt, 1.0) || (f.target && Math.hypot(f.target.x - f.x, f.target.z - f.z) < 5)) {
        this.farmerExposed = true;
        this.say('The farmer has seen a rubber tank. He is going home to tell the village.', 'warn');
        f.state = 'leaving';
        f.path = this.nav.findPath(f.x, f.z, hz.from[0], hz.from[1]) ?? [];
        f.pathIndex = 0;
      }
    } else if (f.state === 'leaving') {
      if (this.walkFile(f, dt, 1.25)) { this.farmerDone = true; this.retire(f); }
    }
    for (const m of f.men) this.stepMan(m, dt);
  }

  // ---------------------------------------------------------------------------------------------- patrol
  private masked(x: number, z: number): boolean {
    for (const p of this.placed) {
      if (p.type === 'soundtruck' && p.active && Math.hypot(p.x - x, p.z - z) < 38) return true;
    }
    return false;
  }

  private updatePatrol(dt: number) {
    const w = this.patrol;
    const hz = this.mission.hazards.patrol;
    if (!hz) return;
    if (w.state === 'none' && this.patrolNext < hz.times.length && this.clock.minutes >= hz.times[this.patrolNext]) {
      const route = hz.route;
      this.spawnWalker(w, 'german', 3, route[0][0], route[0][1]);
      w.index = this.patrolNext++;
      w.path = [];
      for (let i = 1; i < route.length; i++) {
        const seg = this.nav.findPath(route[i - 1][0], route[i - 1][1], route[i][0], route[i][1]);
        if (seg) w.path.push(...seg);
      }
      w.state = 'walking';
      this.say('A German patrol is coming down the road. Three men, one torch.', 'warn');
      this.events.onPatrol?.();
    }
    if (w.state === 'walking') {
      const arrived = this.walkFile(w, dt, 1.3);
      // Something to hear? An inflator hissing, or men carrying a roll, within earshot and not drowned out.
      let noise: Placed | null = null;
      for (const p of this.placed) {
        if (p.kind !== 'decoy' || p.status !== 'inflating') continue;
        if (Math.hypot(p.x - w.x, p.z - w.z) < 16 && !this.masked(p.x, p.z)) { noise = p; break; }
      }
      if (!noise) {
        for (const sq of this.squads) {
          if (sq.state !== 'toJob' || !sq.bundle?.visible || !sq.job) continue;
          if (Math.hypot(sq.x - w.x, sq.z - w.z) < 18 && !this.masked(sq.x, sq.z)) { noise = sq.job.target; break; }
        }
      }
      if (noise) {
        w.state = 'probing';
        w.target = noise;
        w.pause = 1.2;
        w.path = this.nav.findPath(w.x, w.z, noise.x, noise.z) ?? [];
        w.pathIndex = 0;
        this.patrolSuspicious = true;
        this.say('The patrol has heard something. They are coming over to look.', 'warn');
      } else if (arrived) {
        w.state = 'leaving';
      }
    } else if (w.state === 'probing') {
      if (w.pause > 0) {
        w.pause -= dt;
        for (const m of w.men) { m.tpose = 'idle'; m.tyaw = Math.atan2(w.target!.x - m.x, w.target!.z - m.z); }
      } else {
        this.walkFile(w, dt, 1.45);
      }
    } else if (w.state === 'leaving') {
      this.retire(w);
      return;
    }
    // A patrol that walks right up to a decoy finds out what it is made of.
    if (w.state === 'walking' || w.state === 'probing') {
      for (const p of this.placed) {
        if (p.kind !== 'decoy' || p.found || p.status === 'ordered') continue;
        if (Math.hypot(p.x - w.x, p.z - w.z) < p.radius * 0.75 + 1.6) {
          p.found = true;
          p.pressure = 0.12;
          p.netOff = p.netted;
          p.netLoose = p.netted ? 1 : 0;
          this.patrolExposed = true;
          this.say(`The patrol has found the ${TOOLS[p.type].short.toLowerCase()}. A bayonet, and it is flat.`, 'warn');
          w.state = 'leaving';
          break;
        }
      }
    }
    for (const m of w.men) this.stepMan(m, dt);
  }

  // ---------------------------------------------------------------------------------------------- visuals
  private syncVisual(p: Placed) {
    if (p.kind === 'decoy') {
      // Sag shows below about 85 per cent pressure and is severe by 40.
      const sag = p.status === 'up' ? clamp((0.88 - p.pressure) / 0.5, 0, 1) : 0;
      p.state.set(p.inflate, sag);
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      p.netState.set(p.netOff ? 1 : p.netLoose, this.windDir[0] * c - this.windDir[1] * s, this.windDir[0] * s + this.windDir[1] * c);
    } else if (p.fire) {
      // By day the fire is embers and smoke; at night it burns.
      p.fireState.x = 0.22 + 0.78 * this.lamps;
    }
  }

  private updateLights() {
    const out: LightSource[] = [];
    for (const p of this.placed) {
      if (p.fire) out.push({ x: p.x, y: p.y + 0.7, z: p.z, color: 0xff8a3c, intensity: 26 * p.fireState.x * (0.85 + 0.15 * Math.sin(this.minutes * 40 + p.id)), range: 16 });
    }
    if (this.farmer.state === 'walking' || this.farmer.state === 'probing') {
      const m = this.farmer.men[0];
      if (m) out.push({ x: m.x + Math.sin(m.yaw) * 0.4, y: this.world.heightAt(m.x, m.z) + 0.9, z: m.z + Math.cos(m.yaw) * 0.4, color: 0xffc27a, intensity: 9, range: 11 });
    }
    if (this.patrol.state === 'walking' || this.patrol.state === 'probing') {
      const m = this.patrol.men[0];
      if (m) out.push({ x: m.x + Math.sin(m.yaw) * 0.5, y: this.world.heightAt(m.x, m.z) + 1.1, z: m.z + Math.cos(m.yaw) * 0.5, color: 0xdfe8ff, intensity: 22, range: 18 });
    }
    this.lights = out;
  }

  // ---------------------------------------------------------------------------------------------- report
  /** Everything the photo interpreter is allowed to know, as plain data. */
  report(sun: { azimuth: number; elevation: number }): SceneReport {
    const L = this.world.layout;
    const vehicles: VehicleReport[] = [];
    const props: PropReport[] = [];
    const nets: SceneReport['nets'] = [];
    for (const p of this.placed) {
      if (p.kind === 'prop') {
        props.push({ type: p.type, x: p.x, z: p.z });
        if (p.type === 'fuel') nets.push({ id: p.id, x: p.x, z: p.z, holds: true });
        continue;
      }
      const def = TOOLS[p.type];
      const height = p.type === 'soundtruck' ? 2.9 : def.height;
      let underTree = false;
      for (const t of L.trees) if ((t.x - p.x) ** 2 + (t.z - p.z) ** 2 < 4.2 * 4.2) { underTree = true; break; }
      let inBuilding = false;
      for (const b of L.buildings) if (sdRect(p.x, p.z, b.x, b.z, b.w, b.d, b.rot) < 0) inBuilding = true;
      vehicles.push({
        id: p.id, type: p.type, cls: CLASS_OF[p.type] ?? 'none', x: p.x, z: p.z, rot: p.rot, height, length: def.length, width: def.width,
        inflate: p.status === 'up' ? 1 : p.inflate, pressure: p.status === 'up' ? p.pressure : 1, netted: p.netted && !p.netOff, netOff: p.netOff,
        needsTracks: def.needsTracks && p.status !== 'ordered', onHard: this.byRoad(p.x, p.z), inWater: L.isWater(p.x, p.z), slope: L.slopeAt(p.x, p.z),
        underTree, inBuilding, onStrip: L.fieldAt(p.x, p.z) === 3,
      });
      if (p.netted) nets.push({ id: p.id, x: p.x, z: p.z, holds: !p.netOff });
    }
    // The bulldozer is a vehicle too, and a real one.
    const d = this.dozer;
    vehicles.push({
      id: -1, type: 'dozer', cls: 'none', x: d.x, z: d.z, rot: d.yaw, height: 2.3, length: 4.4, width: 2.4, inflate: 1, pressure: 1, netted: false, netOff: false,
      needsTracks: false, onHard: L.isHard(d.x, d.z), inWater: false, slope: L.slopeAt(d.x, d.z), underTree: false, inBuilding: false, onStrip: false,
    });
    const trails: TrailReport[] = this.trails.map((t, i) => ({ id: i, pts: t.points.slice(), length: t.length }));
    if (d.trail && d.trail.length > 3) trails.push({ id: trails.length, pts: d.trail.points.slice(), length: d.trail.length });
    const occluders: Occluder[] = [];
    const roads: SceneReport['roads'] = [];
    for (const r of L.roads) for (let i = 0; i < r.pts.length; i += 2) roads.push({ x: r.pts[i][0], z: r.pts[i][1], r: r.half });
    for (const y of L.spec.yards ?? []) {
      if (y.kind === 'strip') continue;
      const c = Math.cos(y.rot ?? 0), sn = Math.sin(y.rot ?? 0);
      for (let a = -y.w / 2; a <= y.w / 2; a += 3) for (let b = -y.d / 2; b <= y.d / 2; b += 3) roads.push({ x: y.x + a * c + b * sn, z: y.z - a * sn + b * c, r: 2.2 });
    }
    for (const r of L.rails) for (let i = 0; i < r.pts.length; i += 2) roads.push({ x: r.pts[i][0], z: r.pts[i][1], r: 2.6 });
    for (const t of L.trees) occluders.push({ x: t.x, z: t.z, r: 3.4 * t.scale, h: 13 * t.scale });
    for (const h of L.hedges) for (let i = 0; i < h.pts.length; i += 2) occluders.push({ x: h.pts[i][0], z: h.pts[i][1], r: 1.9, h: 3.6 });
    for (const b of L.buildings) occluders.push({ x: b.x, z: b.z, r: Math.max(b.w, b.d) * 0.55, h: b.h + 2.5 });
    const el = sun.elevation;
    return {
      vehicles, trails, props, nets, occluders, roads,
      sun: { azimuth: sun.azimuth, elevation: el, dirX: Math.sin(sun.azimuth) * Math.cos(el), dirY: Math.sin(el), dirZ: -Math.cos(sun.azimuth) * Math.cos(el) },
      claim: this.mission.claim,
      photo: { ...this.mission.layout.photo },
      soundTrucks: this.placed.filter((p) => p.type === 'soundtruck').map((p) => ({ x: p.x, z: p.z, active: p.active })),
      ground: { patrolExposed: this.patrolExposed, patrolSuspicious: this.patrolSuspicious, farmerExposed: this.farmerExposed, farmerTalked: this.farmerTalked },
    };
  }

  /** Is there a road within `r` of this point? Used by the interpreter through the layout. */
  nearRoad(x: number, z: number, r: number): boolean {
    return distToPolyline(x, z, this.world.layout.roads.flatMap((rd) => rd.pts)) < r || this.world.layout.hardAt(x, z) > 0.5;
  }

  dispose() {
    this.group.removeFromParent();
    for (const t of this.trails) t.dispose();
    this.trails = [];
    this.placed = [];
    this.crowd.clear();
  }
}

// Materials and rolled bundles are built once and shared by every mission.
let decoyMaterial: any = null;
let vehicleMaterial: any = null;
const bundleGeos = new Map<number, THREE.BufferGeometry>();

function decoyMaterialOnce() {
  if (!decoyMaterial) decoyMaterial = createDecoyMaterial();
  return decoyMaterial;
}
function vehicleMaterialOnce() {
  if (!vehicleMaterial) vehicleMaterial = createVehicleMaterial();
  return vehicleMaterial;
}
function bundleGeometry(length: number) {
  const key = Math.round(length * 10);
  let g = bundleGeos.get(key);
  if (!g) {
    g = buildBundle(length);
    bundleGeos.set(key, g);
  }
  return g;
}
