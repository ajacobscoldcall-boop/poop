// The brine's mirror. Seen at a shallow angle, the surface of a brine pool
// reflects what is beyond it, like a lake. This draws the scene a second
// time from a camera flipped below the surface, for the surface to show.

import * as THREE from 'three';

/** Things that must not appear in the reflection (haze, snow, the surface itself) go on this layer. */
export const NO_REFLECT_LAYER = 1;

export class Mirror {
  readonly texture: THREE.Texture;
  /** Takes a world position to its place in the reflected picture. */
  readonly matrix = new THREE.Matrix4();
  private target: THREE.WebGLRenderTarget;
  private camera = new THREE.PerspectiveCamera();
  // Only what is above the surface can be reflected in it.
  private clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.05)];
  private none: THREE.Plane[] = [];

  constructor() {
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.texture = this.target.texture;
    this.camera.up.set(0, -1, 0);
  }

  setSize(width: number, height: number): void {
    // Half resolution is plenty: the ripples blur it anyway.
    this.target.setSize(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2)));
  }

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    main: THREE.PerspectiveCamera,
    lookAt: THREE.Vector3,
  ): void {
    const cam = this.camera;
    cam.fov = main.fov;
    cam.aspect = main.aspect;
    cam.near = main.near;
    cam.far = main.far;
    cam.updateProjectionMatrix();
    cam.position.set(main.position.x, -main.position.y, main.position.z);
    cam.lookAt(lookAt.x, -lookAt.y, lookAt.z);
    cam.updateMatrixWorld();
    this.matrix
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix)
      .multiply(cam.matrixWorldInverse);

    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; // reuse the main view's shadows
    renderer.clippingPlanes = this.clip;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    renderer.clippingPlanes = this.none;
    renderer.shadowMap.autoUpdate = shadows;
  }
}
