// The player's two ways of seeing the field: on foot at eye level, and from above as a planner.
import * as THREE from 'three/webgpu';
import type { Input } from './core/input';
import type { Layout } from './world/layout';

export type ViewMode = 'fp' | 'top';

export class Player {
  mode: ViewMode = 'fp';
  x = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  vx = 0;
  vz = 0;
  speed = 0;
  eye = 1.7;
  /** Planning view: the point on the ground at the centre of the screen, and the camera's height above it. */
  top = { x: 0, z: 0, height: 210 };
  /** Ignore input (automation, cinematics). */
  frozen = false;
  /** While true the camera is driven from outside (riding the bulldozer). */
  mounted = false;
  sensitivity = 0.0022;
  onStep: ((x: number, z: number, running: boolean) => void) | null = null;
  private bob = 0;

  place(x: number, z: number, yaw: number) {
    this.x = x; this.z = z; this.yaw = yaw; this.pitch = -0.04; this.vx = this.vz = 0;
    this.top.x = x; this.top.z = z;
  }

  update(dt: number, input: Input, layout: Layout) {
    if (this.frozen || this.mounted) {
      this.vx = this.vz = 0;
      this.speed = 0;
      return;
    }
    const f = (input.down('KeyW') || input.down('ArrowUp') ? 1 : 0) - (input.down('KeyS') || input.down('ArrowDown') ? 1 : 0);
    const r = (input.down('KeyD') || input.down('ArrowRight') ? 1 : 0) - (input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0);
    if (this.mode === 'fp') {
      this.yaw -= input.mouseDX * this.sensitivity;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - input.mouseDY * this.sensitivity));
      const run = input.down('ShiftLeft') || input.down('ShiftRight');
      const max = run ? 6.4 : 3.3;
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      let tx = (fx * f - fz * r), tz = (fz * f + fx * r);
      const len = Math.hypot(tx, tz);
      if (len > 1) { tx /= len; tz /= len; }
      const k = Math.min(1, dt * 9);
      this.vx += (tx * max - this.vx) * k;
      this.vz += (tz * max - this.vz) * k;
      const nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;
      const m = 0.38;
      const free = (x: number, z: number) => !layout.isBlocked(x + m, z) && !layout.isBlocked(x - m, z) && !layout.isBlocked(x, z + m) && !layout.isBlocked(x, z - m);
      if (free(nx, this.z)) this.x = nx; else this.vx = 0;
      if (free(this.x, nz)) this.z = nz; else this.vz = 0;
      this.speed = Math.hypot(this.vx, this.vz);
      if (this.speed > 0.4) {
        const before = Math.floor(this.bob / Math.PI);
        this.bob += this.speed * dt * 1.9;
        if (Math.floor(this.bob / Math.PI) !== before) this.onStep?.(this.x, this.z, this.speed > 4.5);
      }
    } else {
      // Planning view: pan with the keys or by dragging, zoom with the wheel. North is up.
      const pan = this.top.height * 0.75 * dt;
      this.top.x += (r * pan) + (f * 0);
      this.top.z += (-f * pan);
      if (input.buttons.has(2) || input.buttons.has(1)) {
        const k = this.top.height * 0.0016;
        this.top.x -= input.mouseDX * k;
        this.top.z -= input.mouseDY * k;
      }
      if (input.wheel) this.top.height = Math.max(60, Math.min(340, this.top.height * Math.pow(1.13, input.wheel)));
      this.top.x = Math.max(-200, Math.min(200, this.top.x));
      this.top.z = Math.max(-200, Math.min(200, this.top.z));
      this.speed = 0;
    }
  }

  /** Writes the camera transform for the current mode. */
  apply(camera: THREE.PerspectiveCamera, layout: Layout) {
    if (this.mode === 'fp') {
      const bobY = Math.sin(this.bob * 2) * 0.028 * Math.min(1, this.speed / 3.3);
      camera.position.set(this.x, layout.heightAt(this.x, this.z) + this.eye + bobY, this.z);
      camera.up.set(0, 1, 0);
      camera.rotation.set(this.pitch, this.yaw + Math.PI, 0, 'YXZ');
    } else {
      const gy = layout.heightAt(this.top.x, this.top.z);
      const tilt = 0.2;
      camera.position.set(this.top.x, gy + this.top.height, this.top.z + this.top.height * tilt);
      camera.up.set(0, 1, 0);
      camera.lookAt(this.top.x, gy, this.top.z);
    }
  }

  /** Where the camera is on the ground, for the detail systems. */
  focus(): { x: number; z: number } {
    return this.mode === 'fp' ? { x: this.x, z: this.z } : { x: this.top.x, z: this.top.z };
  }
}
