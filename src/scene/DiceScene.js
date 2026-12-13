import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as CANNON from 'cannon-es';
import { DIE_SIZE, FACE_ORDER, createDieGeometry } from './createDieGeometry.js';
import { createStudioEnvMap } from './createStudioEnv.js';
import { FaceTextureManager } from './createFaceTextures.js';
import { StudioFloor } from './StudioFloor.js';
import { RollEffects } from './RollEffects.js';
import { getPresetById } from '../presets.js';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

export class DiceScene {
  constructor({ canvas, onImpact, onRollStart, onRollComplete }) {
    this.canvas = canvas;
    this.onImpact = onImpact;
    this.onRollStart = onRollStart;
    this.onRollComplete = onRollComplete;

    this.state = {
      preset: getPresetById('porcelain'),
      displayMode: 'single',
      faceEmoticons: new Map(),
      drawerOpen: false,
    };

    this.isRolling = false;
    this.rollElapsed = 0;
    this.settleTimer = 0;
    this.lastImpactAt = 0;
    this.currentTopFace = 6;

    // Smooth camera & orientation targets
    this.cameraGoalPos = new THREE.Vector3();
    this.cameraGoalTarget = new THREE.Vector3(0, 0.72, 0);
    this.cameraGlideActive = false;
    this.poseTween = null;

    this.#initRenderer();
    this.#initSceneAndLights();
    this.#initDie();
    this.#initPhysics();
    this.#initControlsAndEvents();

    this.resize();
    this.#applyHeroFramingImmediate();

    this.clock = new THREE.Clock();
    this.rafId = 0;
    this.#animate();
  }

  #initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  #initSceneAndLights() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#F5F7FA');

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 120);
    this.camera.position.set(4.1, 4.35, 4.1);

    this.envMap = createStudioEnvMap(this.renderer);
    this.scene.environment = this.envMap;

    // 3-Point Photographic Studio Lighting
    this.hemiLight = new THREE.HemisphereLight('#FFFFFF', '#E8EDF5', 0.52);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#FFFDF9', 1.85);
    this.keyLight.position.set(-5.5, 10.5, 4.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 26;
    this.keyLight.shadow.camera.left = -6.5;
    this.keyLight.shadow.camera.right = 6.5;
    this.keyLight.shadow.camera.top = 6.5;
    this.keyLight.shadow.camera.bottom = -6.5;
    this.keyLight.shadow.radius = 4.2;
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight('#EBF3FF', 0.65);
    this.fillLight.position.set(6.0, 5.5, 4.0);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight('#FFFFFF', 0.95);
    this.rimLight.position.set(2.0, 6.2, -7.2);
    this.scene.add(this.rimLight);

    this.studioFloor = new StudioFloor(this.scene);
    this.effects = new RollEffects(this.scene);
  }

  #initDie() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textureManager = new FaceTextureManager(maxAniso);
    this.dieGeometry = createDieGeometry(DIE_SIZE, 0.27, 32);

    this.materials = this.textureManager.faces.map(
      (slot) =>
        new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#FFFFFF'),
          map: slot.map,
          bumpMap: slot.bumpMap,
          bumpScale: 0.032,
          roughnessMap: slot.roughnessMap,
          roughness: 1.0,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          envMapIntensity: 1.15,
          transmission: 0.0,
          thickness: 0.0,
          ior: 1.5,
          attenuationColor: new THREE.Color('#FFFFFF'),
          attenuationDistance: 10.0,
        }),
    );

    this.dieMesh = new THREE.Mesh(this.dieGeometry, this.materials);
    this.dieMesh.position.set(0, DIE_SIZE * 0.5, 0);
    this.dieMesh.castShadow = true;
    this.dieMesh.receiveShadow = true;
    this.scene.add(this.dieMesh);
  }

  #initPhysics() {
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -28, 0),
    });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = false;

    const floorPhysMat = new CANNON.Material('floor');
    const diePhysMat = new CANNON.Material('die');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(floorPhysMat, diePhysMat, {
        restitution: 0.42,
        friction: 0.36,
      }),
    );

    const floorBody = new CANNON.Body({ mass: 0, material: floorPhysMat });
    floorBody.addShape(new CANNON.Plane());
    floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(floorBody);

    // 4 Invisible soft arena walls (positions updated on resize)
    this.wallBodies = {
      posX: this.#createWall(floorPhysMat, [0, -Math.PI / 2, 0]),
      negX: this.#createWall(floorPhysMat, [0, Math.PI / 2, 0]),
      posZ: this.#createWall(floorPhysMat, [0, Math.PI, 0]),
      negZ: this.#createWall(floorPhysMat, [0, 0, 0]),
    };

    const half = DIE_SIZE * 0.5;
    this.dieBody = new CANNON.Body({
      mass: 1.5,
      material: diePhysMat,
      shape: new CANNON.Box(new CANNON.Vec3(half, half, half)),
      position: new CANNON.Vec3(0, half, 0),
      linearDamping: 0.08,
      angularDamping: 0.14,
    });
    this.world.addBody(this.dieBody);

    this.dieBody.addEventListener('collide', (event) => {
      if (!this.isRolling) return;
      const now = performance.now();
      if (now - this.lastImpactAt < 48) return;

      const relVel = Math.abs(event.contact.getImpactVelocityAlongNormal());
      if (relVel < 1.35) return;

      this.lastImpactAt = now;
      const intensity = THREE.MathUtils.clamp((relVel - 1.2) / 14.5, 0.08, 1.0);
      const pos = new THREE.Vector3(this.dieBody.position.x, this.dieBody.position.y, this.dieBody.position.z);

      if (pos.y < 1.65) {
        this.effects.triggerImpact(pos, intensity);
      }
      this.onImpact?.(intensity, this.state.preset.audioProfile);
    });
  }

  #createWall(material, euler) {
    const body = new CANNON.Body({ mass: 0, material });
    body.addShape(new CANNON.Plane());
    body.quaternion.setFromEuler(euler[0], euler[1], euler[2]);
    this.world.addBody(body);
    return body;
  }

  #initControlsAndEvents() {
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.enablePan = false;
    this.controls.minPolarAngle = 0.22;
    this.controls.maxPolarAngle = Math.PI * 0.5 - 0.13;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 15.0;

    // Cancel automatic camera glide if user grabs orbit manually
    this.controls.addEventListener('start', () => {
      this.cameraGlideActive = false;
    });

    // Click/tap directly on the 3D die triggers a roll
    this.raycaster = new THREE.Raycaster();
    this.pointerDownPos = null;

    this.onPointerDown = (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    this.onPointerUp = (e) => {
      if (!this.pointerDownPos) return;
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      this.pointerDownPos = null;
      if (Math.hypot(dx, dy) > 6) return;

      const rect = this.canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.raycaster.setFromCamera(ndc, this.camera);
      const hits = this.raycaster.intersectObject(this.dieMesh, false);
      if (hits.length > 0 && !this.isRolling) {
        this.roll();
      }
    };

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointerup', this.onPointerUp);

    this.onWindowResize = () => this.resize();
    window.addEventListener('resize', this.onWindowResize);
  }

  #computeHeroFraming() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    const aspect = width / Math.max(1, height);
    const isPortrait = aspect < 0.88;
    const isMobile = width < 768;

    const fov = isPortrait ? 40 : 34;
    const portraitDist = THREE.MathUtils.clamp(5.2 / Math.max(aspect, 0.36), 8.6, 12.2);
    const baseDist = isPortrait ? portraitDist : aspect < 1.2 ? 7.3 : 6.45;

    // Offset target slightly so die sits comfortably above bottom dock & clear of open drawer
    let targetOffsetX = 0;
    let targetOffsetY = isPortrait ? 0.42 : 0.62;
    if (this.state.drawerOpen) {
      if (isMobile) {
        targetOffsetY = -0.75; // Shifts die cleanly into upper studio area above bottom sheet
      } else {
        targetOffsetX = 0.92; // Shifts die left away from right glass drawer
      }
    }

    const dir = new THREE.Vector3(0.62, 0.63, 0.62).normalize();
    return { fov, baseDist, dir, targetOffsetX, targetOffsetY, aspect };
  }

  #applyHeroFramingImmediate() {
    const { fov, baseDist, dir, targetOffsetX, targetOffsetY } = this.#computeHeroFraming();
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();

    this.controls.target.set(targetOffsetX, targetOffsetY, 0);
    this.camera.position.copy(this.controls.target).addScaledVector(dir, baseDist);
    this.controls.update();
  }

  setDrawerOpen(open) {
    this.state.drawerOpen = Boolean(open);
    if (!this.isRolling) {
      const { fov, baseDist, dir, targetOffsetX, targetOffsetY } = this.#computeHeroFraming();
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();

      const center = new THREE.Vector3(
        this.dieBody.position.x + targetOffsetX,
        targetOffsetY,
        this.dieBody.position.z,
      );
      this.cameraGoalTarget.copy(center);
      this.cameraGoalPos.copy(center).addScaledVector(dir, baseDist);
      this.cameraGlideActive = true;
    }
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const aspect = width / Math.max(1, height);

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);

    const { fov } = this.#computeHeroFraming();
    this.camera.fov = fov;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    if (!this.isRolling) {
      this.#applyHeroFramingImmediate();
    }

    // Update arena bounds based on viewport aspect so die stays comfortably framed
    const arenaX = THREE.MathUtils.clamp(aspect * 2.1, 1.85, 3.6);
    const arenaZ = THREE.MathUtils.clamp(2.4, 2.0, 3.2);
    this.wallBodies.posX.position.set(arenaX, 0, 0);
    this.wallBodies.negX.position.set(-arenaX, 0, 0);
    this.wallBodies.posZ.position.set(0, 0, arenaZ);
    this.wallBodies.negZ.position.set(0, 0, -arenaZ);
  }

  applyConfiguration({ presetId, displayMode, faceEmoticons }) {
    const preset = getPresetById(presetId);
    this.state.preset = preset;
    this.state.displayMode = displayMode;
    this.state.faceEmoticons = faceEmoticons;

    this.effects.setPresetTheme(preset);

    for (let i = 0; i < FACE_ORDER.length; i++) {
      const { faceNumber } = FACE_ORDER[i];
      const emoticon = faceEmoticons.get(faceNumber);
      this.textureManager.renderFace(i, {
        faceNumber,
        preset,
        displayMode,
        emoticon,
      });

      const mat = this.materials[i];
      const slot = this.textureManager.faces[i];

      mat.color.set(preset.materialColor);
      mat.roughness = 1.0; // Driven via roughnessMap
      mat.bumpScale = preset.bumpScale;
      mat.clearcoat = preset.clearcoat;
      mat.clearcoatRoughness = preset.clearcoatRoughness;
      mat.envMapIntensity = preset.envMapIntensity;

      mat.transmission = preset.transmission;
      mat.thickness = preset.thickness;
      mat.ior = preset.ior;
      mat.attenuationColor.set(preset.attenuationColor);
      mat.attenuationDistance = preset.attenuationDistance;

      if (preset.useMaskMap === 'transmission') {
        mat.transmissionMap = slot.maskMap;
        mat.metalnessMap = null;
        mat.metalness = preset.metalness;
      } else if (preset.useMaskMap === 'metalness') {
        mat.transmissionMap = null;
        mat.metalnessMap = slot.maskMap;
        mat.metalness = 1.0; // Driven via metalnessMap
      } else {
        mat.transmissionMap = null;
        mat.metalnessMap = null;
        mat.metalness = preset.metalness;
      }

      mat.needsUpdate = true;
    }
  }

  /**
   * Smoothly rotates the die while idle so the selected face points straight up
   * for clear real-time previewing inside the studio.
   */
  previewFace(faceNumber) {
    if (this.isRolling) return;
    const entry = FACE_ORDER.find((f) => f.faceNumber === faceNumber);
    if (!entry) return;

    const alignQuat = new THREE.Quaternion().setFromUnitVectors(entry.normal.clone(), WORLD_UP);
    // Add subtle yaw toward camera so front faces remain cleanly framed
    const yawQuat = new THREE.Quaternion().setFromAxisAngle(WORLD_UP, -0.04);
    const targetQuat = yawQuat.multiply(alignQuat);

    this.poseTween = {
      startQuat: this.dieMesh.quaternion.clone(),
      endQuat: targetQuat,
      startPos: this.dieMesh.position.clone(),
      endPos: new THREE.Vector3(0, DIE_SIZE * 0.5, 0),
      age: 0,
      duration: 0.42,
    };
    this.currentTopFace = faceNumber;
  }

  roll() {
    if (this.isRolling) return;

    this.isRolling = true;
    this.rollElapsed = 0;
    this.settleTimer = 0;
    this.poseTween = null;
    this.cameraGlideActive = false;
    this.controls.enabled = false;

    const b = this.dieBody;
    // Gently pull starting position toward center if near arena edge
    b.position.x = THREE.MathUtils.clamp(b.position.x, -1.4, 1.4);
    b.position.z = THREE.MathUtils.clamp(b.position.z, -1.4, 1.4);
    b.position.y = Math.max(b.position.y, DIE_SIZE * 0.5 + 0.08);

    const randSigned = (min, max) => (Math.random() < 0.5 ? -1 : 1) * (min + Math.random() * (max - min));

    b.velocity.set(
      -b.position.x * 1.4 + (Math.random() - 0.5) * 3.4,
      11.8 + Math.random() * 2.8,
      -b.position.z * 1.4 + (Math.random() - 0.5) * 3.4,
    );
    b.angularVelocity.set(randSigned(11, 18), randSigned(10, 17), randSigned(11, 18));
    b.wakeUp();

    this.onRollStart?.();
  }

  #detectTopFace() {
    const quat = this.dieMesh.quaternion;
    let bestFace = 6;
    let bestDot = -Infinity;
    const rotated = new THREE.Vector3();

    for (const entry of FACE_ORDER) {
      rotated.copy(entry.normal).applyQuaternion(quat);
      const dot = rotated.dot(WORLD_UP);
      if (dot > bestDot) {
        bestDot = dot;
        bestFace = entry.faceNumber;
      }
    }
    return bestFace;
  }

  #finishRoll() {
    this.isRolling = false;
    this.controls.enabled = true;

    const winningFace = this.#detectTopFace();
    this.currentTopFace = winningFace;

    // Snap cleanly onto the floor plane preserving yaw
    const entry = FACE_ORDER.find((f) => f.faceNumber === winningFace) || FACE_ORDER[2];
    const rotatedNormal = entry.normal.clone().applyQuaternion(this.dieMesh.quaternion);
    const correction = new THREE.Quaternion().setFromUnitVectors(rotatedNormal.normalize(), WORLD_UP);
    const cleanQuat = correction.multiply(this.dieMesh.quaternion.clone()).normalize();

    this.dieBody.velocity.set(0, 0, 0);
    this.dieBody.angularVelocity.set(0, 0, 0);
    this.dieBody.position.y = DIE_SIZE * 0.5;
    this.dieBody.quaternion.set(cleanQuat.x, cleanQuat.y, cleanQuat.z, cleanQuat.w);

    this.dieMesh.position.set(this.dieBody.position.x, this.dieBody.position.y, this.dieBody.position.z);
    this.dieMesh.quaternion.copy(cleanQuat);

    // Trigger shimmer & smooth hero camera glide
    this.effects.triggerWinShimmer(this.dieMesh.position, cleanQuat);

    const { baseDist, dir, targetOffsetX, targetOffsetY } = this.#computeHeroFraming();
    const settledTarget = new THREE.Vector3(
      this.dieMesh.position.x + targetOffsetX,
      targetOffsetY,
      this.dieMesh.position.z,
    );
    this.cameraGoalTarget.copy(settledTarget);
    this.cameraGoalPos.copy(settledTarget).addScaledVector(dir, baseDist);
    this.cameraGlideActive = true;

    this.onRollComplete?.(winningFace);
  }

  #animate() {
    this.rafId = requestAnimationFrame(() => this.#animate());
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);

    if (this.isRolling) {
      this.rollElapsed += dt;
      this.world.step(1 / 60, dt, 4);

      this.dieMesh.position.set(
        this.dieBody.position.x,
        this.dieBody.position.y,
        this.dieBody.position.z,
      );
      this.dieMesh.quaternion.set(
        this.dieBody.quaternion.x,
        this.dieBody.quaternion.y,
        this.dieBody.quaternion.z,
        this.dieBody.quaternion.w,
      );

      // Gentle live camera follow while rolling
      const { baseDist, dir, targetOffsetX, targetOffsetY } = this.#computeHeroFraming();
      const followTarget = new THREE.Vector3(
        this.dieMesh.position.x * 0.65 + targetOffsetX,
        THREE.MathUtils.lerp(targetOffsetY, Math.max(targetOffsetY, this.dieMesh.position.y * 0.45), 0.5),
        this.dieMesh.position.z * 0.65,
      );
      const followCamPos = followTarget.clone().addScaledVector(dir, baseDist + 0.45);
      this.controls.target.lerp(followTarget, 1 - Math.exp(-5.5 * dt));
      this.camera.position.lerp(followCamPos, 1 - Math.exp(-3.5 * dt));
      this.camera.lookAt(this.controls.target);

      const linSpeed = this.dieBody.velocity.length();
      const angSpeed = this.dieBody.angularVelocity.length();

      if (
        this.rollElapsed > 0.45 &&
        linSpeed < 0.11 &&
        angSpeed < 0.16 &&
        this.dieBody.position.y < DIE_SIZE * 0.5 + 0.24
      ) {
        this.settleTimer += dt;
      } else {
        this.settleTimer = 0;
      }

      if (this.settleTimer >= 0.16 || this.rollElapsed > 3.8) {
        this.#finishRoll();
      }
    } else {
      if (this.poseTween) {
        this.poseTween.age += dt;
        const t = Math.min(1, this.poseTween.age / this.poseTween.duration);
        const eased = 1 - Math.pow(1 - t, 3);

        this.dieMesh.quaternion.slerpQuaternions(this.poseTween.startQuat, this.poseTween.endQuat, eased);
        this.dieMesh.position.lerpVectors(this.poseTween.startPos, this.poseTween.endPos, eased);

        this.dieBody.position.set(this.dieMesh.position.x, this.dieMesh.position.y, this.dieMesh.position.z);
        this.dieBody.quaternion.set(
          this.dieMesh.quaternion.x,
          this.dieMesh.quaternion.y,
          this.dieMesh.quaternion.z,
          this.dieMesh.quaternion.w,
        );

        if (t >= 1) {
          this.poseTween = null;
        }
      }

      if (this.cameraGlideActive) {
        const lerpAlpha = 1 - Math.exp(-5.2 * dt);
        this.controls.target.lerp(this.cameraGoalTarget, lerpAlpha);
        this.camera.position.lerp(this.cameraGoalPos, lerpAlpha);
        if (
          this.camera.position.distanceTo(this.cameraGoalPos) < 0.015 &&
          this.controls.target.distanceTo(this.cameraGoalTarget) < 0.015
        ) {
          this.cameraGlideActive = false;
        }
      }

      this.controls.update();
    }

    const velVec = new THREE.Vector3(
      this.dieBody.velocity.x,
      this.dieBody.velocity.y,
      this.dieBody.velocity.z,
    );
    const angSpeed = this.dieBody.angularVelocity.length();
    this.effects.update(dt, this.isRolling, this.dieMesh.position, this.dieMesh.quaternion, velVec, angSpeed);

    // Update studio contact AO + glossy floor reflection
    this.studioFloor.update(
      this.dieMesh.position,
      this.renderer,
      this.camera,
      this.controls.target,
      this.dieMesh,
      this.state.preset.transmission > 0,
    );

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onWindowResize);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.controls.dispose();
    this.dieGeometry.dispose();
    for (const mat of this.materials) mat.dispose();
    this.textureManager.dispose();
    this.studioFloor.dispose();
    this.effects.dispose();
    this.envMap.dispose();
    this.renderer.dispose();
  }
}
