// Everything that stands on a mission's ground: the terrain, hedgerows, trees, buildings, water. Built from the
// mission's layout, torn down and rebuilt when the mission changes.
import * as THREE from 'three/webgpu';
import { Layout, HALF } from './layout';
import { createTerrain } from './terrain';
import { Foliage } from './foliage';
import { GrassField } from './grass';
import { buildStructures } from './buildings';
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
    this.atmosphere.setMistMap(null, HALF);
    this.group.removeFromParent();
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
