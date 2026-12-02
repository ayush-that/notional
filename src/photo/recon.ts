// The reconnaissance flight: where the plane's camera is, and the photograph it takes. The photograph is a
// real render of the scene through that camera, with the film look applied by the post chain (grain,
// vignette, scratches, orthochromatic black and white), grabbed straight off the canvas.
import * as THREE from 'three/webgpu';

export interface PhotoResult {
  canvas: HTMLCanvasElement;
  gray: Uint8Array;
  size: number;
  metresPerPixel: number;
  project(x: number, z: number): [number, number] | null;
  camera: THREE.PerspectiveCamera;
}

export class Recon {
  /** Height of the camera above the ground at the centre of the photograph. */
  altitude = 430;
  /** Pixels along each side of the photograph. */
  size = 1536;
  /** Things that must not appear in the photograph (the placement ghost, map markers). */
  hide: THREE.Object3D[] = [];

  constructor(private renderer: any, private scene: THREE.Scene, private post: any, private lighting: any, private world: any) {}

  private fov(): number {
    const ph = this.world.layout.spec.photo;
    return (2 * Math.atan((ph.half * 1.04) / this.altitude) * 180) / Math.PI;
  }

  /** Where the camera is and what it looks at: straight down, leaning a touch north. */
  frame(): { position: THREE.Vector3; target: THREE.Vector3; fov: number } {
    const ph = this.world.layout.spec.photo;
    const gy = this.world.heightAt(ph.x, ph.z);
    return {
      position: new THREE.Vector3(ph.x, gy + this.altitude, ph.z + this.altitude * 0.06),
      target: new THREE.Vector3(ph.x, gy, ph.z),
      fov: this.fov(),
    };
  }

  /** Sets the main camera to the plane's camera. The cinematic ends here, and the photograph is taken here. */
  poseMainCamera(camera: THREE.PerspectiveCamera) {
    const f = this.frame();
    camera.position.copy(f.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(f.target);
    camera.fov = f.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return f;
  }

  /**
   * Takes the photograph: the scene is rendered square, through the plane's camera, in film, and copied to a
   * 2D canvas. The renderer is put back exactly as it was.
   */
  capture(camera: THREE.PerspectiveCamera, seed: number): PhotoResult {
    const size = this.size;
    const ph = this.world.layout.spec.photo;
    const saved = {
      aspect: camera.aspect, fov: camera.fov, near: camera.near, far: camera.far,
      position: camera.position.clone(), quaternion: camera.quaternion.clone(),
      film: this.post.film.value, seed: this.post.filmSeed.value,
      ratio: this.renderer.getPixelRatio(), width: this.renderer.domElement.width, height: this.renderer.domElement.height,
    };
    const hidden = this.hide.filter((o) => o.visible);
    for (const o of hidden) o.visible = false;

    this.lighting.setMode('wide');
    this.lighting.setWideFocus(ph.x, ph.z, ph.half * 2 + 90, this.world.bounds.minY, this.world.bounds.maxY + 20);
    this.world.setFocus(ph.x, ph.z, true);
    this.poseMainCamera(camera);
    camera.aspect = 1;
    // Near and far bracket the ground from this height, so depth precision is spent where the ground is.
    camera.near = this.altitude - 60;
    camera.far = this.altitude + 90;
    camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(size, size, false);
    this.post.film.value = 1;
    this.post.filmSeed.value = seed;
    this.lighting.beforeRender();
    this.post.render();

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(this.renderer.domElement, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const gray = new Uint8Array(size * size);
    for (let i = 0; i < gray.length; i++) gray[i] = Math.round(data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114);

    // A record of the camera for the interpreter's measurements.
    const cam = camera.clone();
    const v = new THREE.Vector3();
    const ground = this.world.heightAt(ph.x, ph.z);
    const project = (x: number, z: number): [number, number] | null => {
      v.set(x, this.world.heightAt(x, z), z).project(cam);
      const px = (v.x * 0.5 + 0.5) * size, py = (1 - (v.y * 0.5 + 0.5)) * size;
      if (px < 0 || py < 0 || px >= size || py >= size || v.z > 1) return null;
      return [px, py];
    };

    // Put everything back.
    for (const o of hidden) o.visible = true;
    this.post.film.value = saved.film;
    this.post.filmSeed.value = saved.seed;
    this.renderer.setPixelRatio(saved.ratio);
    this.renderer.setSize(saved.width / saved.ratio, saved.height / saved.ratio, false);
    camera.aspect = saved.aspect; camera.fov = saved.fov; camera.near = saved.near; camera.far = saved.far;
    camera.position.copy(saved.position); camera.quaternion.copy(saved.quaternion);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.lighting.cameraChanged();

    return { canvas, gray, size, metresPerPixel: (ph.half * 2.08) / size, project, camera: cam };
  }
}
