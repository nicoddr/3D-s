import * as THREE from 'three';

const PARTICLE_COUNT = 56;
const RING_POOL_SIZE = 4;

const CORNER_OFFSETS = [
  new THREE.Vector3(0.85, 0.85, 0.85),
  new THREE.Vector3(-0.85, 0.85, -0.85),
  new THREE.Vector3(0.85, -0.85, -0.85),
  new THREE.Vector3(-0.85, -0.85, 0.85),
];

export class RollEffects {
  constructor(scene) {
    this.scene = scene;
    this.emitAccumulator = 0;
    this.cornerCursor = 0;

    // 1. Spin Trail Particles
    this.particles = Array.from({ length: PARTICLE_COUNT }, () => ({
      active: false,
      age: 0,
      life: 0.45,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      baseSize: 18,
    }));

    this.pPositions = new Float32Array(PARTICLE_COUNT * 3);
    this.pAlphas = new Float32Array(PARTICLE_COUNT);
    this.pSizes = new Float32Array(PARTICLE_COUNT);

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPositions, 3));
    pGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.pAlphas, 1));
    pGeo.setAttribute('aSize', new THREE.BufferAttribute(this.pSizes, 1));

    this.pMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color('#CFD8E6') },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        attribute float aAlpha;
        attribute float aSize;
        uniform float uPixelRatio;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (6.0 / max(-mvPos.z, 1.0));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.002) discard;
          float d = length(gl_PointCoord - vec2(0.5));
          float soft = smoothstep(0.5, 0.04, d);
          gl_FragColor = vec4(uColor, soft * vAlpha);
        }
      `,
    });

    this.points = new THREE.Points(pGeo, this.pMaterial);
    this.points.frustumCulled = false;
    scene.add(this.points);

    // 2. Floor Impact Shockwave Rings
    const ringGeo = new THREE.PlaneGeometry(1, 1);
    ringGeo.rotateX(-Math.PI * 0.5);
    this.rings = Array.from({ length: RING_POOL_SIZE }, () => {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uProgress: { value: 1.0 },
          uOpacity: { value: 0.0 },
          uColor: { value: new THREE.Color('#B4C2D6') },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv * 2.0 - 1.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uProgress;
          uniform float uOpacity;
          uniform vec3 uColor;
          varying vec2 vUv;
          void main() {
            float r = length(vUv);
            float radius = mix(0.22, 0.92, uProgress);
            float band = smoothstep(radius - 0.075, radius, r) * (1.0 - smoothstep(radius, radius + 0.075, r));
            float alpha = band * uOpacity * (1.0 - uProgress);
            if (alpha < 0.002) discard;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.position.y = 0.004;
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, mat, active: false, age: 0, duration: 0.58, startScale: 2.0, endScale: 4.8 };
    });
    this.ringCursor = 0;

    // 3. Winning Face Specular Shimmer
    const shimmerGeo = new THREE.PlaneGeometry(1.56, 1.56);
    shimmerGeo.rotateX(-Math.PI * 0.5);
    this.shimmerMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0.0 },
        uOpacity: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uProgress;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float diag = (vUv.x * 0.72 + vUv.y * 0.68);
          float bandCenter = mix(-0.35, 1.75, uProgress);
          float band = exp(-pow((diag - bandCenter) / 0.14, 2.0));
          float edgeMask = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x)
                         * smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
          float alpha = band * edgeMask * uOpacity * 0.34;
          if (alpha < 0.002) discard;
          gl_FragColor = vec4(1.0, 1.0, 1.0, alpha);
        }
      `,
    });
    this.shimmerMesh = new THREE.Mesh(shimmerGeo, this.shimmerMat);
    this.shimmerMesh.visible = false;
    scene.add(this.shimmerMesh);
    this.shimmerState = { active: false, age: 0, duration: 0.92 };
  }

  setPresetTheme(preset) {
    this.pMaterial.uniforms.uColor.value.set(preset.particleTint);
    for (const r of this.rings) {
      r.mat.uniforms.uColor.value.set(preset.shockwaveTint);
    }
  }

  triggerImpact(worldPos, intensity = 0.7) {
    const slot = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % RING_POOL_SIZE;

    slot.active = true;
    slot.age = 0;
    slot.duration = 0.5 + intensity * 0.2;
    slot.startScale = 1.9;
    slot.endScale = 3.8 + intensity * 1.9;
    slot.mesh.position.set(worldPos.x, 0.004, worldPos.z);
    slot.mesh.scale.setScalar(slot.startScale);
    slot.mesh.visible = true;
    slot.mat.uniforms.uProgress.value = 0;
    slot.mat.uniforms.uOpacity.value = 0.35 + intensity * 0.35;
  }

  triggerWinShimmer(diePos, dieQuat) {
    // Extract yaw around Y so shimmer aligns cleanly with the top horizontal face
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(dieQuat);
    forward.y = 0;
    let yaw = 0;
    if (forward.lengthSq() > 1e-4) {
      yaw = Math.atan2(forward.x, forward.z);
    }

    this.shimmerMesh.position.set(diePos.x, diePos.y + 1.006, diePos.z);
    this.shimmerMesh.rotation.set(0, yaw, 0);
    this.shimmerMesh.visible = true;
    this.shimmerState.active = true;
    this.shimmerState.age = 0;
    this.shimmerMat.uniforms.uProgress.value = 0;
    this.shimmerMat.uniforms.uOpacity.value = 1;
  }

  #spawnParticle(diePos, dieQuat, dieVel, angSpeed) {
    const slot = this.particles.find((p) => !p.active);
    if (!slot) return;

    const localCorner = CORNER_OFFSETS[this.cornerCursor % CORNER_OFFSETS.length];
    this.cornerCursor++;

    const worldCorner = localCorner.clone().applyQuaternion(dieQuat).add(diePos);
    slot.active = true;
    slot.age = 0;
    slot.life = 0.34 + Math.random() * 0.24;
    slot.pos.copy(worldCorner);
    slot.vel.set(
      (Math.random() - 0.5) * 1.2 - dieVel.x * 0.08,
      0.35 + Math.random() * 0.85,
      (Math.random() - 0.5) * 1.2 - dieVel.z * 0.08,
    );
    slot.baseSize = 14 + Math.min(angSpeed, 18) * 0.65;
  }

  update(dt, isRolling, diePos, dieQuat, dieVel, angSpeed) {
    // Emit spin trail particles during high-speed tumble
    if (isRolling && angSpeed > 5.5) {
      const rate = Math.min(60, (angSpeed - 4.5) * 4.5);
      this.emitAccumulator += dt * rate;
      while (this.emitAccumulator >= 1) {
        this.emitAccumulator -= 1;
        this.#spawnParticle(diePos, dieQuat, dieVel, angSpeed);
      }
    } else {
      this.emitAccumulator = 0;
    }

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p.active) {
        this.pAlphas[i] = 0;
        this.pSizes[i] = 0;
        continue;
      }

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.pAlphas[i] = 0;
        this.pSizes[i] = 0;
        continue;
      }

      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(0.95);

      const t = p.age / p.life;
      this.pPositions[i * 3] = p.pos.x;
      this.pPositions[i * 3 + 1] = p.pos.y;
      this.pPositions[i * 3 + 2] = p.pos.z;
      this.pAlphas[i] = Math.sin(t * Math.PI) * 0.52;
      this.pSizes[i] = p.baseSize * (1.0 - t * 0.5);
    }

    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aAlpha.needsUpdate = true;
    this.points.geometry.attributes.aSize.needsUpdate = true;

    // Update impact shockwaves
    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += dt;
      const t = Math.min(1, r.age / r.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      r.mat.uniforms.uProgress.value = eased;
      r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.startScale, r.endScale, eased));
      if (t >= 1) {
        r.active = false;
        r.mesh.visible = false;
      }
    }

    // Update winning face shimmer
    if (this.shimmerState.active) {
      this.shimmerState.age += dt;
      const t = Math.min(1, this.shimmerState.age / this.shimmerState.duration);
      const eased = 1 - Math.pow(1 - t, 2);
      this.shimmerMat.uniforms.uProgress.value = eased;
      this.shimmerMat.uniforms.uOpacity.value = Math.sin(t * Math.PI);
      if (t >= 1) {
        this.shimmerState.active = false;
        this.shimmerMesh.visible = false;
      }
    }
  }

  dispose() {
    this.points.geometry.dispose();
    this.pMaterial.dispose();
    if (this.rings[0]) this.rings[0].mesh.geometry.dispose();
    for (const r of this.rings) r.mat.dispose();
    this.shimmerMesh.geometry.dispose();
    this.shimmerMat.dispose();
  }
}
