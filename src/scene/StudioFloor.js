import * as THREE from 'three';

function createContactTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cx, size * 0.04, cx, cx, size * 0.48);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.34)');
  grad.addColorStop(0.45, 'rgba(15, 23, 42, 0.14)');
  grad.addColorStop(0.78, 'rgba(15, 23, 42, 0.03)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class StudioFloor {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);

    // 1. Infinite Cyclorama White Studio Dome
    const domeGeo = new THREE.SphereGeometry(65, 40, 28);
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {},
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
          float keyGlow = clamp(dot(vDir, normalize(vec3(-0.55, 0.55, 0.4))), 0.0, 1.0);
          vec3 floorTone = vec3(0.925, 0.941, 0.962);
          vec3 midTone   = vec3(0.976, 0.980, 0.988);
          vec3 topTone   = vec3(1.0, 1.0, 1.0);
          vec3 col = mix(floorTone, midTone, smoothstep(0.32, 0.56, h));
          col = mix(col, topTone, smoothstep(0.52, 0.88, h));
          col += vec3(0.025) * pow(keyGlow, 2.0);
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `,
    });
    this.cyclorama = new THREE.Mesh(domeGeo, domeMat);
    this.group.add(this.cyclorama);

    // 2. Crisp Soft Shadow Catcher
    const shadowGeo = new THREE.PlaneGeometry(36, 36);
    shadowGeo.rotateX(-Math.PI * 0.5);
    const shadowMat = new THREE.ShadowMaterial({
      color: new THREE.Color('#1E293B'),
      opacity: 0.14,
      transparent: true,
      depthWrite: false,
    });
    this.shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowPlane.position.y = 0.001;
    this.shadowPlane.receiveShadow = true;
    this.group.add(this.shadowPlane);

    // 3. Height-Reactive Contact AO Shadow
    this.contactTexture = createContactTexture();
    const contactGeo = new THREE.PlaneGeometry(3.5, 3.5);
    contactGeo.rotateX(-Math.PI * 0.5);
    const contactMat = new THREE.MeshBasicMaterial({
      map: this.contactTexture,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.contactShadow = new THREE.Mesh(contactGeo, contactMat);
    this.contactShadow.position.y = 0.002;
    this.group.add(this.contactShadow);

    // 4. Seamless Planar Reflection (alpha-cleared RenderTarget)
    this.mirrorRT = new THREE.WebGLRenderTarget(512, 512, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
    });
    this.mirrorCamera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    this.mirrorMatrix = new THREE.Matrix4();
    this.mirrorScene = new THREE.Scene();

    const reflGeo = new THREE.PlaneGeometry(18, 18);
    reflGeo.rotateX(-Math.PI * 0.5);
    this.reflMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMirrorMap: { value: this.mirrorRT.texture },
        uMirrorMatrix: { value: this.mirrorMatrix },
        uDiePos: { value: new THREE.Vector3(0, 1, 0) },
        uOpacity: { value: 0.22 },
      },
      vertexShader: `
        uniform mat4 uMirrorMatrix;
        varying vec4 vProj;
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vProj = uMirrorMatrix * worldPos;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMirrorMap;
        uniform vec3 uDiePos;
        uniform float uOpacity;
        varying vec4 vProj;
        varying vec3 vWorldPos;

        void main() {
          vec2 uv = (vProj.xy / max(vProj.w, 0.0001)) * 0.5 + 0.5;
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;

          float off = 0.0042;
          vec4 s0 = texture2D(uMirrorMap, uv);
          vec4 s1 = texture2D(uMirrorMap, uv + vec2( off,  off));
          vec4 s2 = texture2D(uMirrorMap, uv + vec2(-off,  off));
          vec4 s3 = texture2D(uMirrorMap, uv + vec2( off, -off));
          vec4 s4 = texture2D(uMirrorMap, uv + vec2(-off, -off));
          vec4 refl = s0 * 0.36 + (s1 + s2 + s3 + s4) * 0.16;

          float distXZ = length(vWorldPos.xz - uDiePos.xz);
          float radialFade = 1.0 - smoothstep(1.2, 4.4, distXZ);
          float heightFade = 1.0 - smoothstep(1.0, 5.4, max(uDiePos.y, 1.0));
          float alpha = refl.a * uOpacity * radialFade * heightFade;

          if (alpha < 0.002) discard;
          gl_FragColor = vec4(refl.rgb, alpha);
        }
      `,
    });
    this.reflectionPlane = new THREE.Mesh(reflGeo, this.reflMaterial);
    this.reflectionPlane.position.y = 0.0005;
    this.group.add(this.reflectionPlane);
  }

  update(diePos, renderer, mainCamera, orbitTarget, dieMesh, isTransmissive = false) {
    // Keep shadow catcher & floor reflection centered beneath the die anywhere on the floor
    this.shadowPlane.position.set(diePos.x, 0.001, diePos.z);
    this.reflectionPlane.position.set(diePos.x, 0.0005, diePos.z);

    // Contact AO shadow follows die XZ and tightens near floor
    const heightAboveFloor = Math.max(0, diePos.y - 1.0);
    const scale = 1.0 + heightAboveFloor * 0.22;
    this.contactShadow.position.set(diePos.x + 0.08, 0.002, diePos.z + 0.08);
    this.contactShadow.scale.set(scale, 1, scale);
    this.contactShadow.material.opacity = THREE.MathUtils.clamp(0.76 - heightAboveFloor * 0.22, 0.08, 0.76);

    // Sync reflection uniforms & mirror camera
    this.reflMaterial.uniforms.uDiePos.value.copy(diePos);
    this.reflMaterial.uniforms.uOpacity.value = isTransmissive ? 0.15 : 0.22;

    this.mirrorCamera.fov = mainCamera.fov;
    this.mirrorCamera.aspect = mainCamera.aspect;
    this.mirrorCamera.near = mainCamera.near;
    this.mirrorCamera.far = mainCamera.far;
    this.mirrorCamera.position.set(mainCamera.position.x, -mainCamera.position.y, mainCamera.position.z);
    this.mirrorCamera.up.set(0, 1, 0);
    this.mirrorCamera.lookAt(orbitTarget.x, -orbitTarget.y, orbitTarget.z);
    this.mirrorCamera.updateProjectionMatrix();
    this.mirrorCamera.updateMatrixWorld();

    this.mirrorMatrix.multiplyMatrices(
      this.mirrorCamera.projectionMatrix,
      this.mirrorCamera.matrixWorldInverse,
    );

    // Render only the die into the alpha-cleared mirror RenderTarget
    const prevTarget = renderer.getRenderTarget();
    const prevClearColor = renderer.getClearColor(new THREE.Color());
    const prevClearAlpha = renderer.getClearAlpha();
    const prevGroupVis = this.group.visible;

    // Temporarily hide floor & non-die helpers by toggling group visibility
    const hidden = [];
    for (const child of this.scene.children) {
      if (child !== dieMesh && !child.isLight && child.visible) {
        child.visible = false;
        hidden.push(child);
      }
    }
    this.group.visible = false;

    renderer.setRenderTarget(this.mirrorRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.render(this.scene, this.mirrorCamera);

    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    this.group.visible = prevGroupVis;
    for (const child of hidden) {
      child.visible = true;
    }
  }

  dispose() {
    this.cyclorama.geometry.dispose();
    this.cyclorama.material.dispose();
    this.shadowPlane.geometry.dispose();
    this.shadowPlane.material.dispose();
    this.contactTexture.dispose();
    this.contactShadow.geometry.dispose();
    this.contactShadow.material.dispose();
    this.mirrorRT.dispose();
    this.reflectionPlane.geometry.dispose();
    this.reflMaterial.dispose();
  }
}
