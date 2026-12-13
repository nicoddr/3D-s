import * as THREE from 'three';

/**
 * Generates an infinite white photographic studio environment map with crisp
 * overhead/left key softboxes, cool fill cards, and negative-fill contrast strips
 * so clearcoat, crystal, acrylic, and brushed gold exhibit flagship reflections.
 */
export function createStudioEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#EEF2F7');

  const disposables = [];
  const track = (obj) => {
    disposables.push(obj);
    return obj;
  };

  // Bright studio dome
  const domeGeo = track(new THREE.SphereGeometry(28, 32, 24));
  const domeMat = track(
    new THREE.MeshBasicMaterial({
      color: '#F6F8FB',
      side: THREE.BackSide,
    }),
  );
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const addPanel = (w, h, colorHex, intensity, position, lookAtTarget) => {
    const geo = track(new THREE.PlaneGeometry(w, h));
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = track(new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...position);
    mesh.lookAt(...lookAtTarget);
    envScene.add(mesh);
  };

  // Primary overhead/left warm-white softbox
  addPanel(14, 10, '#FFFDF9', 3.4, [-8, 12, 6], [0, 0, 0]);
  // Large overhead top diffuser
  addPanel(16, 16, '#FFFFFF', 2.2, [0, 16, 0], [0, 0, 0]);
  // Right cool studio fill card
  addPanel(12, 9, '#E4EEFF', 1.85, [11, 5, 4], [0, 1, 0]);
  // Rear crisp rim light strip
  addPanel(16, 4.5, '#FFFFFF', 2.9, [0, 6.5, -13], [0, 1, 0]);
  // Lower bounce fill
  addPanel(20, 20, '#F1F5F9', 1.15, [0, -8, 0], [0, 0, 0]);

  // Strategic dark negative-fill cards to give clearcoat & gold crisp contrast
  addPanel(5.5, 11, '#1A212E', 0.35, [-12, 2.5, -7], [0, 1, 0]);
  addPanel(5.0, 9.5, '#202836', 0.4, [11, 2.0, -8], [0, 1, 0]);
  addPanel(10, 2.2, '#2B3445', 0.45, [0, 1.5, 13], [0, 1, 0]);

  const envRT = pmrem.fromScene(envScene, 0.035);

  for (const item of disposables) {
    item.dispose();
  }
  pmrem.dispose();

  return envRT.texture;
}
