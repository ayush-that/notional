// NOTIONAL: the game itself. Owns the renderer and the world, runs the phases (title, briefing, night, the
// dawn flight, the light table, the staff map, the debrief), turns input into orders, and exposes the debug
// hook that lets the whole thing be driven from a script.
import * as THREE from 'three/webgpu';
import { createRenderer, createPost, fitToWindow } from './render/renderer';
import { createNoiseTextures } from './lib/noise-textures.js';
import { createWind } from './lib/shading.js';
import { g, LAYER } from './lib/globals.js';
import { createAtmosphere } from './render/atmosphere';
import { createLighting } from './render/lighting';
import { Sky } from './render/sky';
import { skyState, findRisingTime } from './core/astro';
import { World } from './world/world';
import { MISSIONS, type MissionDef, type ToolId } from './sim/missions';
import { MissionClock } from './sim/clock';
import { Night, type Placed } from './sim/night';
import { TOOLS } from './sim/tools';
import { INTERPRETER } from './sim/interpreter.config';
import { NavGrid } from './sim/nav';
import { Input } from './core/input';
import { Player } from './player';
import { Crowd } from './entities/soldiers';
import { prototypes } from './entities/decoys';
import { createGhostMaterial } from './entities/props';
import { Recon, type PhotoResult } from './photo/recon';
import { interpret, type Interpretation } from './photo/interpreter';
import { UI, compass } from './ui/ui';
import { clockText } from './ui/dom';
import { AudioEngine } from './audio/audio';
import { loadSave, writeSave, recordResult, resetSave, type SaveData } from './core/save';
import { smoothstep, lerp, clamp, Rng } from './lib/core.js';

export type Phase = 'title' | 'briefing' | 'night' | 'dawn' | 'analysis' | 'outcome' | 'debrief';

const DAWN_SECONDS = 13;
const FAST = 10;

interface Cine {
  t: number;
  fromPos: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  fromFov: number;
  fromMinutes: number;
  toPos: THREE.Vector3;
  toQuat: THREE.Quaternion;
  toFov: number;
  shot: boolean;
  shotAt: number;
}

export class Game {
  renderer!: any;
  info!: any;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(58, 1, 0.12, 9000);
  textures!: any;
  atmosphere!: any;
  lighting!: any;
  post!: any;
  sky = new Sky();
  wind!: any;
  input!: Input;
  player = new Player();
  crowd!: Crowd;
  audio = new AudioEngine();
  ui!: UI;
  save: SaveData = loadSave();

  phase: Phase = 'title';
  missionIndex = 0;
  mission!: MissionDef;
  world!: World;
  clock!: MissionClock;
  night!: Night;
  recon!: Recon;

  tool: ToolId | null = null;
  ghost: THREE.Mesh | null = null;
  ghostRot = 0;
  ghostOk = false;
  ghostReason = '';
  ghostPos = { x: 0, z: 0 };
  selected: Placed | null = null;
  hovered: Placed | null = null;
  aimed: Placed | null = null;
  mounted = false;
  fast = false;
  endHold = 0;
  photo: PhotoResult | null = null;
  result: Interpretation | null = null;
  score = 0;
  /** Counts seconds in the current phase. */
  phaseTime = 0;
  /** Flashes on the horizon: bearing, strength, age. */
  private flashes: { x: number; z: number; strength: number; age: number }[] = [];
  private cine: Cine | null = null;
  /** 0 on the ground, 1 at the plane's height: how much the haze is thinned for the photograph. */
  private photoClarity = 0;
  private titleCam = { x: 0, z: 0, yaw: 0 };
  private cursor = { x: 0, y: 0 };
  private ghostMat: any;
  private frameCount = 0;
  private fpsAcc = 0;
  fps = 0;
  bootMs = 0;
  timeScale = 1;
  paused = false;
  hud = true;

  async init() {
    const started = performance.now();
    const params = new URLSearchParams(location.search);
    this.hud = params.get('hud') !== '0';
    const { renderer, info } = await createRenderer({ forceWebGL: params.get('renderer') === 'webgl' });
    this.renderer = renderer;
    this.info = info;
    document.body.append(renderer.domElement);
    this.camera.layers.enable(LAYER.NO_REFLECT);
    this.textures = createNoiseTextures();
    this.atmosphere = createAtmosphere({ renderer, scene: this.scene, textures: this.textures });
    this.lighting = createLighting({ scene: this.scene, camera: this.camera, renderer, atmosphere: this.atmosphere });
    this.post = createPost({ renderer, scene: this.scene, camera: this.camera });
    fitToWindow(renderer, this.camera, () => this.lighting.cameraChanged());
    this.wind = createWind({ g, textures: this.textures });
    this.input = new Input(renderer.domElement);
    this.crowd = new Crowd(48);
    this.scene.add(this.crowd.group);
    this.ghostMat = createGhostMaterial();
    this.ui = new UI(document.body, this.audio, {
      onBegin: () => { resetSave(); this.save = loadSave(); this.loadMission(0); this.enterBriefing(); },
      onContinue: () => { this.loadMission(this.nextMissionIndex()); this.enterBriefing(); },
      onPickMission: (i) => { this.loadMission(i); this.enterBriefing(); },
      onStartNight: () => this.beginNight(),
      onTool: (t) => this.setTool(t),
      onTracksAll: () => this.night.orderTracksAll(),
      onEndNight: () => this.endNight(),
      onAction: (a, id) => this.action(a, id),
      onAnalysisDone: () => this.enterOutcome(),
      onOutcomeDone: () => this.enterDebrief(),
      onNext: () => { this.loadMission(this.missionIndex + 1); this.enterBriefing(); },
      onRetry: () => { this.loadMission(this.missionIndex); this.enterBriefing(); },
      onMenu: () => this.enterTitle(),
      onHelpSeen: () => { if (!this.save.seenHelp) { this.save.seenHelp = true; writeSave(this.save); } },
    });
    this.ui.setVisible(this.hud);
    this.audio.setVolume(this.save.settings.volume);

    // Browsers only allow sound after a gesture.
    const wake = () => this.audio.start();
    addEventListener('pointerdown', wake);
    addEventListener('keydown', wake);
    this.audio.onGunFlash = (bearing, strength) => {
      if (this.sky.params.sunElevation > -2) return;
      this.flashes.push({ x: Math.sin(bearing), z: -Math.cos(bearing), strength, age: 0 });
      if (this.flashes.length > 2) this.flashes.shift();
    };
    this.player.onStep = (x, z, running) => {
      const L = this.world.layout;
      const surface = L.hardAt(x, z) > 0.5 ? (L.roadAt(x, z) > 0.5 && L.distanceToRoad(x, z).road?.kind === 'street' ? 'stone' : 'dirt') : 'grass';
      this.audio.step(surface, running);
    };
    addEventListener('mousemove', (e) => { this.cursor.x = e.clientX; this.cursor.y = e.clientY; });
    this.renderer.domElement.addEventListener('mousedown', () => {
      if (this.phase === 'night' && this.player.mode === 'fp' && !this.input.locked) this.input.lock();
    });

    const want = params.has('mission') ? Number(params.get('mission')) : this.nextMissionIndex();
    this.loadMission(want);
    this.enterTitle();

    // Compile behind the loading screen, both shadow setups, so nothing hitches at dawn.
    this.step(0);
    await this.post.scenePass.compileAsync?.(renderer);
    await renderer.compileAsync(this.scene, this.camera);
    this.lighting.setMode('wide');
    this.step(0);
    await renderer.compileAsync(this.scene, this.camera);
    this.lighting.setMode('near');
    this.atmosphere.refreshEnvironment();

    let last = performance.now();
    renderer.setAnimationLoop(() => {
      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 1 / 20);
      last = now;
      if (!this.paused) this.step(dt * this.timeScale);
      this.render();
      this.frameCount++; this.fpsAcc += dt;
      if (this.fpsAcc >= 0.5) { this.fps = this.frameCount / this.fpsAcc; this.frameCount = 0; this.fpsAcc = 0; }
    });
    this.bootMs = Math.round(performance.now() - started);
    console.log(`[notional] ready in ${this.bootMs} ms on ${info.backend}`);
  }

  // ============================================================================================ missions
  private nextMissionIndex(): number {
    for (let i = 0; i < Math.min(this.save.unlocked, MISSIONS.length); i++) if (!this.save.missions[MISSIONS[i].id]) return i;
    return Math.min(this.save.unlocked - 1, MISSIONS.length - 1);
  }

  loadMission(index: number) {
    if (this.night) this.night.dispose();
    if (this.world) this.world.dispose();
    this.missionIndex = clamp(index, 0, MISSIONS.length - 1);
    this.mission = MISSIONS[this.missionIndex];
    this.world = new World({ mission: this.mission, scene: this.scene, textures: this.textures, atmosphere: this.atmosphere, wind: this.wind, camera: this.camera });
    this.clock = new MissionClock(this.mission);
    this.sky.weather = { ...this.mission.weather };
    this.night = new Night(this.mission, this.world, this.scene, this.crowd, this.wind, this.clock, {
      onMessage: (m) => { if (this.phase === 'night') this.ui.pushMessage(m); },
      onPlace: () => this.audio.thud(),
      onGust: (s) => this.audio.gust(s),
      onFarmer: () => this.audio.note(),
      onPatrol: () => this.audio.note(),
    });
    this.recon = new Recon(this.renderer, this.scene, this.post, this.lighting, this.world);
    const s = this.mission.layout.spawn;
    this.player.place(s.x, s.z, s.heading);
    this.player.mode = 'fp';
    this.player.frozen = false;
    this.player.mounted = false;
    this.setTool(null);
    this.selected = null;
    this.hovered = null;
    this.mounted = false;
    this.fast = false;
    this.endHold = 0;
    this.photo = null;
    this.result = null;
    this.cine = null;
    this.photoClarity = 0;
    this.flashes.length = 0;
    this.post.setFilm(0);
    this.post.fade.value = 1;
    this.lighting.setMode('near');
    this.world.setFocus(s.x, s.z, false);
    this.world.settle();
  }

  enterTitle() {
    this.phase = 'title';
    this.phaseTime = 0;
    this.input.unlock();
    this.player.frozen = true;
    // A moonlit hour, if the night has a moon, and a tank going up in the field between the camp and the objective.
    const sk = (minutes: number) => skyState(this.clock.dayStartMs + minutes * 60000, this.mission.place.lat, this.mission.place.lon);
    let best = this.mission.start + 150, bestEl = -9;
    for (let m = this.mission.start + 60; m < this.mission.dawn - 150; m += 20) {
      const el = sk(m).moon.elevation * (0.3 + sk(m).moonPhase);
      if (el > bestEl) { bestEl = el; best = m; }
    }
    this.clock.minutes = best;
    const moon = sk(best).moon;
    const s = this.mission.layout.spawn;
    const zone = this.mission.layout.zones[0];
    const dir = Math.atan2(zone.x - s.x, zone.z - s.z);
    const spot = this.findSpot('sherman', s.x + Math.sin(dir) * 26, s.z + Math.cos(dir) * 26, 14);
    const p = spot ? this.night.stageDemo('sherman', spot.x, spot.z, moon.azimuth + Math.PI + 0.5) : null;
    // Stand so that the tank is between the camera and the moon.
    const bx = Math.sin(moon.azimuth), bz = -Math.cos(moon.azimuth);
    const cx = p ? p.x - bx * 15 + bz * 3 : s.x, cz = p ? p.z - bz * 15 - bx * 3 : s.z;
    this.titleCam = { x: cx, z: cz, yaw: Math.atan2((p ? p.x : s.x) - cx, (p ? p.z : s.z) - cz) + 0.24 };
    this.ui.showTitle({ unlocked: this.save.unlocked, records: this.save.missions });
  }

  enterBriefing() {
    this.phase = 'briefing';
    this.phaseTime = 0;
    this.clock.minutes = this.mission.start;
    this.input.unlock();
    this.player.frozen = true;
    const day = this.clock.dayStartMs;
    const sunrise = findRisingTime(day, this.mission.place.lat, this.mission.place.lon, -0.8, 120);
    const sun = skyState(day + this.mission.dawn * 60000, this.mission.place.lat, this.mission.place.lon).sun;
    this.ui.showBriefing(this.mission, this.world.layout, {
      sunrise: clockText(sunrise), flight: clockText(this.mission.dawn),
      elevation: (sun.elevation * 180) / Math.PI, azimuth: sun.azimuth,
    });
  }

  beginNight() {
    // Start from a clean field: the title and the briefing may have staged things on it.
    this.loadMission(this.missionIndex);
    this.phase = 'night';
    this.phaseTime = 0;
    this.night.live = true;
    this.player.frozen = false;
    this.ui.showHud(this.mission);
    this.ui.setTools(this.mission, this.night.inventory, this.tool);
    this.ui.setWatch(this.clock.minutes, this.mission.dawn);
    this.night.say(`${this.mission.operation}. The plane flies at ${clockText(this.mission.dawn)}.`, 'note');
    if (!this.save.seenHelp) this.ui.showHelp(true);
    if (this.player.mode === 'fp') this.input.lock();
  }

  endNight() {
    if (this.phase !== 'night') return;
    if (this.mounted) this.dismount();
    this.night.live = false;
    this.phase = 'dawn';
    this.phaseTime = 0;
    this.setTool(null);
    this.ui.hideAll();
    this.input.unlock();
    this.player.frozen = true;
    this.selected = null;
    const f = this.recon.frame();
    const temp = this.camera.clone();
    this.recon.poseMainCamera(temp);
    this.cine = {
      t: 0,
      fromPos: this.camera.position.clone(),
      fromQuat: this.camera.quaternion.clone(),
      fromFov: this.camera.fov,
      fromMinutes: Math.min(this.clock.minutes, this.mission.dawn),
      toPos: f.position.clone(),
      toQuat: temp.quaternion.clone(),
      toFov: f.fov,
      shot: false,
      shotAt: 0,
    };
  }

  /** Cuts the flight short: the camera goes straight to the plane's and the shutter fires. */
  skipDawn() {
    if (this.phase === 'dawn' && this.cine && !this.cine.shot) {
      this.cine.t = DAWN_SECONDS;
      this.clock.minutes = this.mission.dawn;
    }
  }

  private takePhoto() {
    const c = this.cine!;
    c.shot = true;
    c.shotAt = c.t;
    if (this.ghost) this.ghost.visible = false;
    this.photo = this.recon.capture(this.camera, 1 + Math.floor(Math.random() * 1000));
    this.audio.shutter();
    this.ui.flash();
    this.post.setFilm(1);
    this.ui.setViewfinder(1, 'EXPOSURE 18 / 36');
  }

  enterAnalysis() {
    this.phase = 'analysis';
    this.phaseTime = 0;
    const sun = skyState(this.clock.ms, this.mission.place.lat, this.mission.place.lon).sun;
    const p = this.sky.params;
    const sunVisible = p.keyIntensity >= 1.5 && Math.abs(p.keyAzimuth - p.sunAzimuth) < 1e-6;
    this.result = interpret(this.night.report(sun), this.photo!, { sunVisible });
    this.score = Math.round(this.result.deception * 100);
    void this.ui.showAnalysis(this.photo!, this.result, this.mission).then(() => this.enterOutcome());
  }

  enterOutcome() {
    if (this.phase !== 'analysis') return;
    this.phase = 'outcome';
    this.phaseTime = 0;
    void this.ui.showOutcome(this.mission, this.result!).then(() => this.enterDebrief());
  }

  enterDebrief() {
    if (this.phase !== 'outcome') return;
    this.phase = 'debrief';
    this.phaseTime = 0;
    const opened = recordResult(this.save, this.missionIndex, this.score, (INTERPRETER.score.bands.find((b) => this.score >= b.min) ?? INTERPRETER.score.bands[INTERPRETER.score.bands.length - 1]).name);
    this.audio.stamp();
    this.ui.showDebrief(this.mission, this.result!, this.score, opened, this.missionIndex === MISSIONS.length - 1);
  }

  // ============================================================================================ orders
  setTool(tool: ToolId | null) {
    this.tool = tool;
    if (this.ghost) { this.ghost.removeFromParent(); this.ghost = null; }
    if (tool && TOOLS[tool].kind !== 'action') {
      const proto = prototypes().get(tool as any);
      const geo = proto ? proto.geometry : (this.night as any).geo.props[tool];
      this.ghost = new THREE.Mesh(geo, this.ghostMat);
      this.ghost.userData.uTint = new THREE.Vector3(0.55, 0.95, 0.55);
      this.ghost.renderOrder = 20;
      this.ghost.visible = false;
      this.scene.add(this.ghost);
    }
    if (this.phase === 'night') this.ui.setTools(this.mission, this.night.inventory, this.tool);
  }

  private action(a: 'pump' | 'net' | 'redrape' | 'tracks' | 'remove' | 'sound' | 'drive', id: number) {
    if (this.phase !== 'night') return;
    const p = this.night.byId(id);
    if (!p) return;
    if (a === 'pump') this.night.orderPump(id);
    else if (a === 'net') { if (!this.night.orderNet(id)) this.night.orderRedrape(id); }
    else if (a === 'redrape') this.night.orderRedrape(id);
    else if (a === 'tracks') this.night.orderTracks(id);
    else if (a === 'sound') this.night.toggleSound(id);
    else if (a === 'remove') { this.night.remove(p); if (this.selected === p) this.selected = null; }
  }

  private mount() {
    this.night.mountDozer();
    this.mounted = true;
    this.player.mounted = true;
    this.setTool(null);
    this.audio.click();
  }

  private dismount() {
    this.night.dismountDozer();
    this.mounted = false;
    this.player.mounted = false;
    this.player.x = this.night.dozer.x + 2.4;
    this.player.z = this.night.dozer.z;
  }

  /** A spot near (x, z) where this tool can go. */
  private findSpot(type: ToolId, x: number, z: number, radius: number): { x: number; z: number } | null {
    const rng = new Rng(Math.round(x * 31 + z * 17) + 3);
    for (let i = 0; i < 80; i++) {
      const a = rng.next() * Math.PI * 2, r = Math.sqrt(rng.next()) * radius;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (this.night.canPlace(type, px, pz, 0).ok) return { x: px, z: pz };
    }
    return null;
  }

  // ============================================================================================ picking
  private groundPoint(ray: THREE.Ray, maxDist: number): { x: number; z: number } | null {
    const L = this.world.layout;
    const p = new THREE.Vector3();
    let prev = 0;
    for (let t = 0.5; t <= maxDist; t += 0.5) {
      p.copy(ray.origin).addScaledVector(ray.direction, t);
      if (p.y <= L.heightAt(p.x, p.z) + 0.05) {
        // Refine between the last two samples.
        let a = prev, b = t;
        for (let i = 0; i < 6; i++) {
          const m = (a + b) / 2;
          p.copy(ray.origin).addScaledVector(ray.direction, m);
          if (p.y <= L.heightAt(p.x, p.z) + 0.05) b = m; else a = m;
        }
        p.copy(ray.origin).addScaledVector(ray.direction, b);
        return { x: p.x, z: p.z };
      }
      prev = t;
    }
    return null;
  }

  private viewRay(ndcX: number, ndcY: number): THREE.Ray {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    return rc.ray;
  }

  /** The placed thing under the pointer (top view) or under the crosshair (on foot). */
  private pick(ndcX: number, ndcY: number, onFoot: boolean): Placed | null {
    const ray = this.viewRay(ndcX, ndcY);
    let best: Placed | null = null, bestScore = Infinity;
    const v = new THREE.Vector3();
    for (const p of this.night.placed) {
      if (onFoot) {
        v.set(p.x - ray.origin.x, p.y + 1 - ray.origin.y, p.z - ray.origin.z);
        const along = v.dot(ray.direction);
        if (along < 0.5 || along > 32) continue;
        const perp = Math.sqrt(Math.max(0, v.lengthSq() - along * along));
        if (perp < p.radius * 0.75 + 0.4 && along < bestScore) { bestScore = along; best = p; }
      } else {
        v.set(p.x, p.y + 1, p.z).project(this.camera);
        const d = Math.hypot((v.x - ndcX) * innerWidth * 0.5, (v.y - ndcY) * innerHeight * 0.5);
        if (d < 30 && d < bestScore) { bestScore = d; best = p; }
      }
    }
    return best;
  }

  // ============================================================================================ the night
  private stepNight(dt: number) {
    const { input, player, night, ui } = this;
    const L = this.world.layout;
    const onFoot = player.mode === 'fp';

    // Time.
    this.fast = input.down('KeyT') && !this.mounted;
    const simDt = dt * (this.fast ? FAST : 1);
    const minutes = simDt * this.mission.pace;
    this.clock.minutes = Math.min(this.mission.dawn, this.clock.minutes + minutes);
    if (this.clock.minutes >= this.mission.dawn) { this.endNight(); return; }

    // Tools and view.
    if (input.hit('Tab')) {
      player.mode = onFoot ? 'top' : 'fp';
      if (onFoot) input.unlock(); else input.lock();
      this.audio.paper();
    }
    if (input.hit('KeyC')) ui.foldBoard();
    if (input.hit('KeyH')) { ui.showHelp(false); input.unlock(); }
    if (input.hit('Escape')) { this.setTool(null); this.selected = null; }
    this.mission.tools.forEach((t, i) => {
      if (input.hit(i < 9 ? `Digit${i + 1}` : i === 9 ? 'Digit0' : 'Minus')) this.setTool(this.tool === t ? null : t);
    });
    if (input.hit('KeyR')) this.ghostRot += input.down('ShiftLeft') ? -Math.PI / 8 : Math.PI / 8;
    if (onFoot && this.tool && input.wheel) this.ghostRot += input.wheel * (Math.PI / 16);
    if (input.hit('KeyF')) { if (this.mounted) this.dismount(); else if (Math.hypot(night.dozer.x - player.x, night.dozer.z - player.z) < 5) this.mount(); }

    // Driving the bulldozer.
    if (this.mounted) {
      const throttle = (input.down('KeyW') || input.down('ArrowUp') ? 1 : 0) - (input.down('KeyS') || input.down('ArrowDown') ? 1 : 0);
      const steer = (input.down('KeyD') || input.down('ArrowRight') ? 1 : 0) - (input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0);
      night.drive(throttle, steer, simDt);
      player.x = night.dozer.x - Math.sin(night.dozer.yaw) * 0.6;
      player.z = night.dozer.z - Math.cos(night.dozer.yaw) * 0.6;
      player.top.x = night.dozer.x; player.top.z = night.dozer.z;
    }
    player.update(dt, input, L);

    // Where the pointer is.
    const ndcX = onFoot ? 0 : (this.cursor.x / innerWidth) * 2 - 1;
    const ndcY = onFoot ? 0 : 1 - (this.cursor.y / innerHeight) * 2;
    this.aimed = onFoot && !this.mounted ? this.pick(0, 0, true) : null;
    this.hovered = onFoot ? null : this.pick(ndcX, ndcY, false);

    // The placement ghost.
    let placeAt: { x: number; z: number } | null = null;
    if (this.tool && TOOLS[this.tool].kind !== 'action' && !this.mounted) {
      const ray = this.viewRay(ndcX, ndcY);
      placeAt = this.groundPoint(ray, onFoot ? 26 : 900);
      if (placeAt && onFoot) {
        const d = Math.hypot(placeAt.x - player.x, placeAt.z - player.z);
        if (d < 3.2) { const k = 3.2 / Math.max(d, 0.01); placeAt = { x: player.x + (placeAt.x - player.x) * k, z: player.z + (placeAt.z - player.z) * k }; }
      }
      if (placeAt) {
        const rot = (onFoot ? player.yaw : 0) + this.ghostRot;
        const check = night.canPlace(this.tool, placeAt.x, placeAt.z, rot);
        this.ghostOk = check.ok;
        this.ghostReason = check.reason;
        this.ghostPos = placeAt;
        if (this.ghost) {
          this.ghost.visible = true;
          this.ghost.position.set(placeAt.x, L.heightAt(placeAt.x, placeAt.z) + 0.05, placeAt.z);
          this.ghost.rotation.y = rot;
          (this.ghost.userData.uTint as THREE.Vector3).set(check.ok ? 0.55 : 1.0, check.ok ? 0.95 : 0.3, check.ok ? 0.55 : 0.25);
        }
      } else if (this.ghost) this.ghost.visible = false;
    } else if (this.ghost) this.ghost.visible = false;

    // Orders by key.
    const target = this.selected ?? this.aimed ?? this.hovered;
    if (input.hit('KeyB')) { if (target) { if (night.orderTracks(target.id)) ui.toast('Bulldozer sent.'); } else night.orderTracksAll(); }
    if (input.hit('KeyP') && target) night.orderPump(target.id);
    if (input.hit('KeyN') && target) { if (!night.orderNet(target.id)) night.orderRedrape(target.id); }
    if ((input.hit('Delete') || input.hit('Backspace')) && this.selected) { night.remove(this.selected); this.selected = null; }
    if (input.hit('Enter')) this.endHold += dt;
    else this.endHold = 0;
    if (this.endHold > 1.1) { this.endHold = 0; this.endNight(); return; }

    // The mouse button.
    const clicked = input.hitMouse(0);
    if (clicked && !this.mounted) {
      if (this.tool === 'net') {
        const t = onFoot ? this.aimed : this.hovered;
        if (t && t.kind === 'decoy') { if (!night.orderNet(t.id)) night.orderRedrape(t.id); }
        else this.audio.deny();
      } else if (this.tool && placeAt) {
        if (this.ghostOk) {
          const p = night.place(this.tool, placeAt.x, placeAt.z, (onFoot ? player.yaw : 0) + this.ghostRot);
          if (p && TOOLS[this.tool].kind === 'decoy' && !this.night.left(this.tool)) { this.setTool(null); }
        } else {
          this.audio.deny();
          ui.toast(this.ghostReason, 'warn');
        }
      } else if (!onFoot) {
        this.selected = this.hovered;
        if (this.selected) this.audio.click();
      }
    }

    // By hand.
    const inter = onFoot && !this.mounted ? night.interaction(player.x, player.z) : { kind: null, target: null };
    if (inter.kind && input.down('KeyE')) {
      const still = night.work(inter.kind, inter.target, minutes);
      if (inter.kind === 'pump' && Math.floor(this.clock.minutes * 2) !== Math.floor((this.clock.minutes - minutes) * 2)) this.audio.pump();
      if (!still && inter.kind !== 'farmer' && inter.kind !== 'sound') this.audio.click();
    } else if (inter.kind === 'sound' && input.hit('KeyE') && inter.target) {
      night.toggleSound(inter.target.id);
      this.audio.click();
    }

    night.lamps = this.sky.params.lamps;
    night.update(simDt, minutes);
    this.crowd.update(simDt, (x, z) => L.heightAt(x, z));

    // The HUD.
    ui.setWatch(this.clock.minutes, this.mission.dawn);
    ui.setTools(this.mission, night.inventory, this.tool);
    ui.setFastForward(this.fast);
    ui.setAim(onFoot && !this.mounted);
    if (this.mounted) ui.setPrompt('<kbd>W</kbd><kbd>S</kbd> drive &nbsp; <kbd>A</kbd><kbd>D</kbd> steer &nbsp; <kbd>F</kbd> climb down');
    else if (this.tool === 'net') ui.setPrompt(this.aimed || this.hovered ? `<kbd>Click</kbd> Drape a net over the ${TOOLS[(this.aimed ?? this.hovered)!.type].short.toLowerCase()}` : 'Aim at a decoy to drape a net over it');
    else if (this.tool && placeAt) ui.setPrompt(this.ghostOk ? `<kbd>Click</kbd> Put down ${TOOLS[this.tool].name} &nbsp; <kbd>R</kbd> turn` : `<span class="bad">${this.ghostReason}</span>`, true);
    else if (inter.kind === 'pump' && inter.target) ui.setPrompt(`<kbd>E</kbd> Pump up the ${TOOLS[inter.target.type].short.toLowerCase()} (${Math.round(inter.target.pressure * 100)} %)`);
    else if (inter.kind === 'net' && inter.target) ui.setPrompt('<kbd>E</kbd> Peg the net down');
    else if (inter.kind === 'redrape' && inter.target) ui.setPrompt('<kbd>E</kbd> Pull the net back over');
    else if (inter.kind === 'farmer') ui.setPrompt('<kbd>E</kbd> Talk to the farmer');
    else if (inter.kind === 'dozer') ui.setPrompt('<kbd>F</kbd> Climb on the bulldozer');
    else if (inter.kind === 'sound' && inter.target) ui.setPrompt(`<kbd>E</kbd> ${inter.target.active ? 'Silence' : 'Start'} the sound truck`);
    else if (onFoot && !input.locked) ui.setPrompt('<kbd>Click</kbd> to look around &nbsp; <kbd>Tab</kbd> plan from above');
    else if (this.aimed && TOOLS[this.aimed.type].needsTracks && !L.isHard(this.aimed.x, this.aimed.z) && this.aimed.status !== 'ordered') ui.setPrompt(`<kbd>B</kbd> Cut tracks to this ${TOOLS[this.aimed.type].short.toLowerCase()}`);
    else ui.setPrompt(null);
    const sel = onFoot ? null : this.selected;
    if (sel) {
      const def = TOOLS[sel.type];
      const hasTracks = !def.needsTracks || L.isHard(sel.x, sel.z) || night.trails.some((t) => t.points.some((pt) => Math.hypot(pt[0] - sel.x, pt[1] - sel.z) < INTERPRETER.tells.noTracks.radius));
      ui.setCard(sel, { pressure: sel.pressure, hasTracks, onHard: L.isHard(sel.x, sel.z), netsLeft: night.left('net'), busy: '' });
    } else ui.setCard(null, { pressure: 1, hasTracks: true, onHard: true, netsLeft: 0, busy: '' });
  }

  // ============================================================================================ the flight
  private stepDawn(dt: number) {
    const c = this.cine!;
    c.t += dt;
    // The night runs on to the hour of the flight while the camera climbs.
    this.clock.minutes = lerp(c.fromMinutes, this.mission.dawn, smoothstep(0, 3.6, c.t));
    const u = smoothstep(0, 1, c.t / DAWN_SECONDS);
    const mid = c.fromPos.clone().lerp(c.toPos, 0.5);
    mid.y += 70;
    // Quadratic Bezier from the field to the plane's camera.
    const a = c.fromPos.clone().lerp(mid, u), b = mid.clone().lerp(c.toPos, u);
    this.camera.position.copy(a.lerp(b, u));
    this.camera.quaternion.slerpQuaternions(c.fromQuat, c.toQuat, smoothstep(0.05, 0.95, u));
    this.camera.fov = lerp(c.fromFov, c.toFov, u);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const height = this.camera.position.y - this.world.heightAt(this.camera.position.x, this.camera.position.z);
    const wide = height > 60;
    const ph = this.mission.layout.photo;
    if (wide) this.lighting.setWideFocus(ph.x, ph.z, ph.half * 2 + 90, this.world.bounds.minY, this.world.bounds.maxY + 20);
    this.world.setFocus(wide ? ph.x : this.camera.position.x, wide ? ph.z : this.camera.position.z, wide);
    this.post.setFilm(smoothstep(0.42, 0.93, u));
    this.photoClarity = smoothstep(0.25, 1, u);
    this.ui.setViewfinder(smoothstep(0.5, 0.9, u), `RECONNAISSANCE FLIGHT · ${clockText(this.mission.dawn)} · THE CAMERA LOOKS DOWN`);
    this.night.lamps = this.sky.params.lamps;
    this.night.update(0, 0);
    this.crowd.update(0, (x, z) => this.world.heightAt(x, z));
    if (!c.shot && c.t >= DAWN_SECONDS) this.takePhoto();
    if (c.shot && c.t >= c.shotAt + 1.1) { this.cine = null; this.enterAnalysis(); }
    if (!c.shot && this.input.hit('Space')) this.skipDawn();
  }

  // ============================================================================================ frame
  step(dt: number) {
    this.phaseTime += dt;
    const { player, world, mission, clock } = this;
    const s = skyState(clock.ms, mission.place.lat, mission.place.lon);
    const wide = this.phase === 'night' ? player.mode === 'top' : this.phase === 'dawn' || this.phase === 'analysis' || this.phase === 'outcome' || this.phase === 'debrief';
    // The planning view lifts the night so the field can be read like a map.
    this.sky.exposureBoost = this.phase === 'night' && wide ? lerp(1, 2.3, 1 - smoothstep(-6, 2, (s.sun.elevation * 180) / Math.PI)) : 1;
    const p = this.sky.update(s.sun, s.moon, s.moonPhase);
    p.exposure *= this.sky.exposureBoost;
    p.fogDensity *= lerp(1, 0.3, this.photoClarity);
    p.valleyDensity *= lerp(1, 0.45, this.photoClarity);
    this.atmosphere.apply(p);
    this.lighting.apply(p);
    this.renderer.toneMappingExposure = p.exposure;
    this.wind.uniforms.time.value += dt;

    // Guns on the horizon: a flash, a flicker, gone.
    const u = this.atmosphere.uniforms;
    const dark = 1 - smoothstep(-8, -1, p.sunElevation);
    this.flashes.forEach((f, i) => {
      f.age += dt;
      const k = Math.max(0, 1 - f.age / 0.45) * (0.6 + 0.4 * Math.sin(f.age * 60));
      const v = i === 0 ? u.flashA.value : u.flashB.value;
      v.set(f.x, f.z, f.strength * k * dark * 2.2, 0.03);
    });
    this.flashes = this.flashes.filter((f) => f.age < 0.5);

    let wideFocus: { x: number; z: number; size: number } | null = null;
    switch (this.phase) {
      case 'title': {
        // A slow drift around the hero view.
        const t = this.phaseTime;
        const sway = Math.sin(t * 0.11) * 1.6;
        const cx = this.titleCam.x + Math.cos(this.titleCam.yaw) * sway, cz = this.titleCam.z - Math.sin(this.titleCam.yaw) * sway;
        this.camera.position.set(cx, world.heightAt(cx, cz) + 1.55 + Math.sin(t * 0.23) * 0.05, cz);
        this.camera.up.set(0, 1, 0);
        this.camera.rotation.set(0.1, this.titleCam.yaw + Math.PI + Math.sin(t * 0.09) * 0.035, 0, 'YXZ');
        this.camera.fov = 50;
        this.camera.updateProjectionMatrix();
        this.camera.updateMatrixWorld();
        this.night.lamps = p.lamps;
        this.night.update(dt, 0);
        this.crowd.update(dt, (x, z) => world.heightAt(x, z));
        break;
      }
      case 'briefing': {
        const sp = mission.layout.spawn, z = mission.layout.zones[0];
        const t = this.phaseTime;
        const yaw = Math.atan2(z.x - sp.x, z.z - sp.z);
        const cx = sp.x - Math.sin(yaw) * 34 + Math.sin(t * 0.07) * 4, cz = sp.z - Math.cos(yaw) * 34;
        this.camera.position.set(cx, world.heightAt(cx, cz) + 24, cz);
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(sp.x + (z.x - sp.x) * 0.5, world.heightAt(sp.x, sp.z) + 2, sp.z + (z.z - sp.z) * 0.5);
        this.camera.fov = 50;
        this.camera.updateProjectionMatrix();
        this.camera.updateMatrixWorld();
        this.night.update(0, 0);
        this.crowd.update(dt, (x, zz) => world.heightAt(x, zz));
        break;
      }
      case 'night': {
        this.stepNight(dt);
        if ((this.phase as Phase) !== 'night') break;
        player.apply(this.camera, world.layout);
        this.camera.updateMatrixWorld();
        const f = player.focus();
        if (player.mode === 'top') wideFocus = { x: f.x, z: f.z, size: player.top.height * 2 * Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect * 1.2 + 30 };
        break;
      }
      case 'dawn':
        this.stepDawn(dt);
        break;
      default:
        // The light table, the staff map, the debrief: the field stays where the flight left it.
        this.night.update(0, 0);
        this.crowd.update(0, (x, z) => world.heightAt(x, z));
        if (this.phase === 'debrief') {
          this.camera.position.y += dt * 0.25;
          this.camera.updateMatrixWorld();
        }
    }
    if ((this.phase as Phase) === 'night' && player.mode === 'top') {
      const f = player.focus();
      wideFocus = { x: f.x, z: f.z, size: player.top.height * 2 * Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect * 1.2 + 30 };
    }
    if (this.phase !== 'dawn') {
      const w = wide || (this.phase === 'night' && player.mode === 'top');
      if (w !== (this.lighting.mode === 'wide')) this.lighting.setMode(w ? 'wide' : 'near');
      if (wideFocus) this.lighting.setWideFocus(wideFocus.x, wideFocus.z, wideFocus.size, world.bounds.minY, world.bounds.maxY + 18);
      if (this.phase !== 'analysis' && this.phase !== 'outcome' && this.phase !== 'debrief') {
        const f = this.phase === 'night' ? player.focus() : { x: this.camera.position.x, z: this.camera.position.z };
        world.setFocus(f.x, f.z, w);
      }
      world.update();
    }
    this.atmosphere.update(dt, p);
    this.updateAudio(dt);
    this.updateOverlay();
    this.input.endFrame();
  }

  private updateOverlay() {
    if (this.phase !== 'night' || this.player.mode !== 'top' || !this.hud) { this.ui.overlay.clear(); return; }
    const g = this.ghost && this.ghost.visible && this.tool ? { type: this.tool, x: this.ghostPos.x, z: this.ghostPos.z, rot: this.ghost.rotation.y, ok: this.ghostOk } : null;
    this.ui.overlay.draw({
      camera: this.camera,
      layout: this.world.layout,
      mission: this.mission,
      placed: this.night.placed,
      squads: this.night.squads.map((s) => ({ x: s.x, z: s.z, busy: s.state !== 'camp' })),
      dozer: { x: this.night.dozer.x, z: this.night.dozer.z },
      selected: this.selected,
      hovered: this.hovered,
      ghost: g,
      cursor: this.cursor,
      height: this.player.top.height,
    });
  }

  private updateAudio(dt: number) {
    const st = this.sky.params;
    const night = 1 - smoothstep(-7, 0, st.sunElevation);
    const dawn = smoothstep(-9, -1, st.sunElevation) * (1 - smoothstep(2, 8, st.sunElevation));
    const L = this.world.layout;
    const inField = this.phase === 'night' || this.phase === 'title' || this.phase === 'dawn';
    const cam = this.camera.position;
    const yaw = Math.atan2(this.camera.getWorldDirection(new THREE.Vector3()).x, this.camera.getWorldDirection(new THREE.Vector3()).z);
    this.audio.update(dt, {
      night, dawn, wind: this.night.gust * (0.4 + this.mission.weather.wind),
      x: cam.x, z: cam.z, yaw,
      hiss: this.night.placed.filter((p) => p.status === 'inflating').map((p) => ({ x: p.x, z: p.z })),
      fires: [],
      dozer: { x: this.night.dozer.x, z: this.night.dozer.z, running: this.night.dozer.state !== 'idle' && Math.abs(this.night.dozer.speed) + (this.night.dozer.state === 'auto' ? 1 : 0) > 0, mounted: this.mounted },
      trucks: this.night.placed.filter((p) => p.type === 'soundtruck' && p.active).map((p) => ({ x: p.x, z: p.z })),
      water: L.river ? clamp(1 - Math.hypot(L.river.pts[0][0] - cam.x, 0) / 80, 0, 1) : 0,
      field: inField ? 1 : 0.25,
    });
  }

  render() {
    this.lighting.beforeRender();
    this.post.render();
  }

  stats() {
    return {
      phase: this.phase, mission: this.mission.id, fps: Math.round(this.fps * 10) / 10,
      calls: this.renderer.info.render.drawCalls, triangles: this.renderer.info.render.triangles, backend: this.info.backend,
      grass: this.world.grass.count, clock: this.clock.format(), minutes: Math.round(this.clock.minutes),
      sun: Math.round(this.sky.params.sunElevation * 10) / 10, key: Math.round(this.sky.params.keyIntensity * 100) / 100,
      placed: this.night.placed.length, squads: this.night.squads.map((s) => s.state),
    };
  }

  // ============================================================================================ automation
  /** Runs the night forward without drawing, in small steps, so the simulation stays stable. */
  fastForward(minutes: number) {
    const step = 0.25;
    for (let m = 0; m < minutes && this.clock.minutes < this.mission.dawn; m += step) {
      const dt = step / this.mission.pace;
      this.clock.minutes = Math.min(this.mission.dawn, this.clock.minutes + step);
      this.night.update(dt, step);
      this.crowd.update(dt, (x, z) => this.world.heightAt(x, z));
      this.wind.uniforms.time.value += dt;
    }
  }

  /**
   * Stages a competent solution for the mission's claim: the vehicles spread about the objective, the
   * bivouac a force of that size leaves, tracks cut to everything that stands in the open. For testing the
   * whole game end to end; a person would do better and with more care.
   */
  solve(quality: 'good' | 'sloppy' = 'good'): { placed: number; missing: string[] } {
    const { night, mission } = this;
    const L = this.world.layout;
    const rng = new Rng(mission.layout.seed * 13 + 1);
    const missing: string[] = [];
    const zone = mission.layout.zones[0];
    const route = mission.hazards.patrol?.route ?? [];
    const distToRoute = (x: number, z: number) => {
      let best = Infinity;
      for (let i = 1; i < route.length; i++) {
        const ax = route[i - 1][0], az = route[i - 1][1], bx = route[i][0], bz = route[i][1];
        const dx = bx - ax, dz = bz - az;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
      return best;
    };
    const want: ToolId[] = [];
    const c = mission.claim;
    for (let i = 0; i < c.battalions * INTERPRETER.unit.battalions; i++) want.push('sherman');
    for (let i = 0; i < c.mechCompanies * INTERPRETER.unit.mechCompanies; i++) want.push('halftrack');
    for (let i = 0; i < c.truckCompanies * INTERPRETER.unit.truckCompanies; i++) want.push('truck');
    for (let i = 0; i < c.batteries * INTERPRETER.unit.batteries; i++) want.push('howitzer');
    for (let i = 0; i < c.flights * INTERPRETER.unit.flights; i++) want.push('cub');
    // A little more than the claim, as a commander would.
    const extra = quality === 'good' ? 2 : 0;
    for (let i = 0; i < extra; i++) want.push('sherman');
    const placed: Placed[] = [];
    const spread = quality === 'good' ? 13 : 8;
    const placeNear = (type: ToolId, cx: number, cz: number, r: number, tries = 220): Placed | null => {
      for (let i = 0; i < tries; i++) {
        const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * r;
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        const rot = rng.next() * Math.PI * 2;
        if (!night.canPlace(type, x, z, rot).ok) continue;
        if (distToRoute(x, z) < 11) continue;
        if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < spread)) continue;
        const p = night.place(type, x, z, rot);
        if (p) { placed.push(p); return p; }
      }
      return null;
    };
    // Trucks first: howitzers go beside them.
    for (const type of ['truck', 'sherman', 'halftrack', 'howitzer', 'cub'] as ToolId[]) {
      for (const t of want.filter((w) => w === type)) {
        if (night.left(type) <= 0) { missing.push(type); continue; }
        let spot: { x: number; z: number } | null = null;
        if (type === 'cub') {
          const strip = mission.layout.yards?.find((y) => y.kind === 'strip');
          if (strip) spot = { x: strip.x + (rng.next() - 0.5) * (strip.w - 24), z: strip.z + (rng.next() - 0.5) * (strip.d - 12) };
        } else if (type === 'howitzer' && placed.length) {
          const trucks = placed.filter((p) => p.type === 'truck');
          const near = trucks.length ? trucks[Math.floor(rng.next() * trucks.length)] : placed[0];
          spot = { x: near.x + 7 + rng.next() * 4, z: near.z + (rng.next() - 0.5) * 8 };
        } else if (type === 'truck' || type === 'halftrack') {
          // On the road or the square, where a column would stand.
          const road = L.roads[Math.floor(rng.next() * L.roads.length)];
          const k = Math.floor(road.pts.length * (0.25 + rng.next() * 0.5));
          spot = { x: road.pts[k][0] + (rng.next() - 0.5) * 3, z: road.pts[k][1] + (rng.next() - 0.5) * 3 };
          if (Math.hypot(spot.x - zone.x, spot.z - zone.z) > zone.r) spot = null;
        }
        const p = spot ? (night.canPlace(type, spot.x, spot.z, 0).ok && distToRoute(spot.x, spot.z) > 8 && !placed.some((q) => Math.hypot(q.x - spot!.x, q.z - spot!.z) < spread) ? night.place(type, spot.x, spot.z, rng.next() * 6.28) : null) : null;
        if (!p) {
          const q = placeNear(type, zone.x, zone.z, zone.r * (type === 'sherman' ? 0.85 : 0.6));
          if (!q) missing.push(type);
        } else placed.push(p);
      }
    }
    // The bivouac.
    const need: Record<string, number> = { campfire: 0, latrine: 0, laundry: 0, fuel: 0 };
    for (const key of ['battalions', 'mechCompanies', 'truckCompanies', 'batteries', 'flights'] as const) {
      for (const e of Object.keys(need)) need[e] += c[key] * ((INTERPRETER.supportPer[key] as any)[e] ?? 0);
    }
    for (const e of Object.keys(need)) {
      for (let i = 0; i < need[e] + (quality === 'good' ? 1 : 0); i++) {
        if (night.left(e as ToolId) <= 0) { if (i === 0) missing.push(e); continue; }
        if (!placeNear(e as ToolId, zone.x, zone.z, zone.r * 0.7, 120)) missing.push(e);
      }
    }
    if (quality === 'good' && night.left('net') > 0) {
      for (const p of placed) if (p.type === 'sherman' && rng.chance(0.5)) night.orderNet(p.id);
    }
    night.orderTracksAll();
    return { placed: placed.length, missing };
  }

  /** A one-line summary of the interpretation, for automated checks. */
  summary() {
    const r = this.result;
    if (!r) return null;
    return {
      score: this.score, confidence: Math.round(r.confidence * 100), match: Math.round(r.match * 100), estimate: r.estimate,
      tells: r.tells.map((t) => ({ kind: t.kind, label: t.label, severity: Math.round(t.severity * 100) })),
      counted: r.counted, support: r.support, hidden: r.hidden, sound: r.sound, shadowsUsable: r.shadowsUsable, notes: r.notes,
    };
  }
}

export { compass, NavGrid };
