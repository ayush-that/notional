// Everything that stands on a mission's ground: the terrain, hedgerows, trees, buildings, water. Built from the
// mission's layout, torn down and rebuilt when the mission changes.
import * as THREE from 'three/webgpu';
import { Layout, HALF } from './layout';
import { createTerrain } from './terrain';
import { Foliage } from './foliage';
import { GrassField } from './grass';
import { buildStructures, wagonSlots } from './buildings';
import { loadWorldModels, loadFoliageModels, instanceModels, type Proto, type Placement } from './models';
import { createWater } from '../lib/water.js';
import type { MissionDef } from '../sim/missions';

export class World {
  layout: Layout;
  terrain: any;
  foliage: Foliage;
  grass: GrassField;
  structures: THREE.Mesh;
  water: any = null;
  private atmosphere: any;
  /** Real models standing in for procedural buildings, the bridge and wagons; shared, never disposed here. */
  private models: THREE.Group | null = null;
  private disposed = false;
  group = new THREE.Group();
  /** Lowest ground under the planning view, for fitting the wide shadow map. */
  bounds = { minY: 0, maxY: 0 };

  constructor({ mission, scene, textures, atmosphere, wind, camera }: any) {
    this.group.name = 'world';
    this.layout = new Layout(mission.layout).build();
    this.terrain = createTerrain({ layout: this.layout, textures, atmosphere });
    this.group.add(this.terrain.mesh);
    this.structures = buildStructures(this.layout, atmosphere);
    this.group.add(this.structures);
    this.foliage = new Foliage(this.layout, atmosphere, wind);
    this.group.add(this.foliage.group);
    this.grass = new GrassField(this.layout, atmosphere, wind);
    this.group.add(this.grass.group);
    if (this.layout.river) {
      const r = this.layout.river;
      this.water = createWater({
        level: r.level, heightAt: (x: number, z: number) => this.layout.heights[this.layout.index(x, z)],
        bounds: [-HALF_WATER, -HALF_WATER, HALF_WATER, HALF_WATER], atmosphere, textures, scene, camera,
        color: 0x1a2a2c, shallow: 0x5a5440, segments: 160,
      });
      this.group.add(this.water.mesh);
    }
    this.bounds = { minY: this.layout.minY, maxY: this.layout.maxY };
    // Ground mist pools in the lowest few metres of this ground and clings to its hedge banks.
    const relief = this.layout.maxY - this.layout.minY;
    const u = atmosphere.uniforms;
    u.valleyBase.value = this.layout.minY + Math.min(4.5, Math.max(1.5, relief * 0.15));
    u.valleyFalloff.value = 1 / 2.8;
    atmosphere.setMistMap(this.terrain.maps.weights, HALF);
    this.atmosphere = atmosphere;
    scene.add(this.group);
    loadWorldModels().then((protos) => { if (!this.disposed) this.useModels(protos); });
    loadFoliageModels().then((plants) => {
      if (this.disposed) return;
      this.foliage.useModels((bush, species, variant, tier) => {
        // Beyond the middle distance the procedural closed crowns read better than any thinned card model.
        if (tier > 1) return null;
        if (bush) return plants.get(`bush_${variant % 2 ? 'b' : 'a'}${tier > 0 ? '_far' : ''}`) ?? null;
        const far = tier > 0 ? '_far' : '';
        if (species === 'poplar') return plants.get(`poplar${far}`) ?? null;
        if (species === 'oak' || species === 'beech' || species === 'birch') return plants.get(`oak_${variant % 2 ? 'b' : 'a'}${far}`) ?? null;
        return null;
      });
    });
  }

  /** Swap procedural buildings, bridges and wagons for real models where one has loaded. */
  private useModels(protos: Map<string, Proto>) {
    const L = this.layout;
    const placements: Placement[] = [];
    const skip = new Set<number>();
    L.buildings.forEach((bd, i) => {
      const key = pickBuilding(L, bd, i);
      const proto = key && protos.get(key);
      if (!proto) return;
      // Real proportions, but inside the margin where nothing may be put down beside the building.
      const scale = Math.min(1, (bd.w + 4) / proto.size.x, (bd.d + 4) / proto.size.z);
      placements.push({ key: key!, x: bd.x, y: bd.y - 0.3, z: bd.z, rot: bd.rot, scale });
      skip.add(i);
      if (!TOWN_HOUSES.includes(key!)) farmyard(L, bd, i, placements);
    });
    const bridge = protos.get('bridge');
    if (L.river && bridge) {
      for (const br of L.bridges) {
        const scale = br.length / bridge.size.x;
        placements.push({ key: 'bridge', x: br.x, y: L.river.level + 1.4 - bridge.topCentre * scale, z: br.z, rot: br.rot - Math.PI / 2, scale });
      }
    }
    const wagons = protos.has('wagon');
    if (wagons) for (const w of wagonSlots(L)) placements.push({ key: 'wagon', x: w.x, y: w.y + 0.2, z: w.z, rot: w.rot });
    if (!placements.length) return;
    this.structures.removeFromParent();
    this.structures.geometry.dispose();
    (this.structures.material as THREE.Material).dispose();
    this.structures = buildStructures(L, this.atmosphere, { buildings: skip, bridges: !!(L.river && bridge), wagons });
    this.group.add(this.structures);
    this.models = instanceModels(protos, placements);
    this.group.add(this.models);
  }

  heightAt(x: number, z: number): number {
    return this.layout.heightAt(x, z);
  }

  /**
   * Tell the detail systems where the camera is. `wide` is the view from the air (planning view, recon
   * camera): no grass blades, no full-detail trees, everything casts into the one wide shadow map.
   */
  setFocus(x: number, z: number, wide: boolean, grassRadius = 52) {
    this.foliage.setFocus(x, z, wide);
    this.foliage.setShadowMode(wide);
    this.grass.setFocus(x, z, wide ? 0 : grassRadius);
  }

  /** After a cut or a teleport: grow every grass tile that is due at once. */
  settle() {
    this.grass.flush();
  }

  update() {
    this.grass.update(2);
  }

  dispose() {
    this.disposed = true;
    this.atmosphere.setMistMap(null, HALF);
    this.group.removeFromParent();
    if (this.models) {
      this.models.removeFromParent();
      for (const m of this.models.children as THREE.InstancedMesh[]) m.dispose();
    }
    this.foliage.releaseModels();
    this.group.traverse((o: any) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
      }
    });
    this.foliage.dispose();
    this.grass.dispose();
    for (const t of [this.terrain.maps.color, this.terrain.maps.weights]) t.dispose();
  }
}

const HALF_WATER = 230;

const RURAL_HOUSES = ['fumay', 'feluy', 'romedenne'];
const TOWN_HOUSES = ['laval', 'moncontour', 'bourges', 'lemans'];
const SINGLE: Record<string, string[]> = {
  longhouse: ['tramain', 'romeree'],
  cottage: ['romedenne', 'fumay'],
  barn: ['romeree'],
  stable: ['romedenne', 'feluy'],
  church: ['church'],
  cafe: ['guingamp', 'chatelaudren'],
  ruin: ['ruin'],
  shed: ['station'],
  watertower: ['watertower'],
};

/**
 * A haystack and a cart by each barn, a well by the first farmhouse: tucked against the walls, in the margin
 * where nothing may be put down anyway, and only where the ground is free.
 */
function farmyard(L: Layout, bd: Layout['buildings'][number], i: number, out: Placement[]) {
  const c = Math.cos(bd.rot), s = Math.sin(bd.rot);
  const put = (key: string, u: number, v: number, turn: number) => {
    const x = bd.x + u * c + v * s, z = bd.z - u * s + v * c;
    const road = L.distanceToRoad(x, z);
    if (L.isWater(x, z) || (road.road && road.d < road.road.half + 2.5) || !L.inside(x, z)) return;
    out.push({ key, x, y: L.heightAt(x, z) - 0.15, z, rot: bd.rot + turn });
  };
  if (bd.type === 'barn' || bd.type === 'stable') {
    put('haystack', -bd.w / 2 - 2.2, bd.d / 2 - 1.5, 0);
    put('cart', bd.w / 2 + 1.4, 0.5, Math.PI / 2 + 0.25);
  } else if ((bd.type === 'longhouse' || bd.type === 'house') && i % 3 === 0) {
    put('well', bd.w / 2 + 1.6, -bd.d / 2 + 0.5, 0);
  }
}

/** Which real model stands for a building, or null to keep the procedural one. */
function pickBuilding(L: Layout, bd: Layout['buildings'][number], i: number): string | null {
  let list = SINGLE[bd.type];
  if (bd.type === 'house') {
    const town = (L.spec.yards ?? []).some((y: any) => y.kind === 'square' && Math.hypot(y.x - bd.x, y.z - bd.z) < 70);
    list = town ? TOWN_HOUSES : RURAL_HOUSES;
  }
  if (!list) return null;
  return list[(i + bd.variant) % list.length];
}
