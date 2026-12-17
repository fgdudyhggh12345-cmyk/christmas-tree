import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { LocalNotification, SharedGift } from '../types/voxelTree';
import { GIFT_PALETTES } from '../utils/treeState';
import { createVoxelTextures, type VoxelTextureSet } from './voxelTextures';

const VOXEL = 0.42;

const _vec3 = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

interface AnimatedProp {
  group: THREE.Group;
  targetY: number;
  startTime: number;
  mode: 'ornament' | 'gift';
  phaseOffset: number;
}

interface SparkleParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

// 24 curated outer-branch coordinates (strictly outside foliage cube faces so every ornament shines cleanly)
const ORNAMENT_ANCHORS: Array<[number, number, number]> = [
  [1.2, 11.2, 2.9],
  [-2.2, 9.2, 2.9],
  [2.5, 7.2, 3.0],
  [-2.8, 5.2, 3.9],
  [1.1, 12.2, 2.2],
  [-1.6, 11.2, 2.7],
  [2.3, 9.2, 2.7],
  [-2.6, 7.2, 2.9],
  [3.0, 5.2, 3.8],
  [0.5, 5.2, 4.7],
  [2.1, 3.2, 4.5],
  [-2.1, 3.2, 4.5],
  [0.3, 11.2, -3.0],
  [-0.6, 9.2, -3.5],
  [1.3, 7.2, -3.6],
  [-4.2, 5.2, -2.2],
  [4.2, 5.2, -2.2],
  [4.6, 3.2, 1.5],
  [-4.6, 3.2, 1.5],
  [0.4, 3.2, -4.8],
  [3.8, 3.2, -3.1],
  [-3.8, 3.2, -3.1],
  [-1.3, 12.2, -2.2],
  [1.9, 12.2, -1.6],
];

// 12 curated snow-clearing positions around the front & sides of the tree base
const GIFT_ANCHORS: Array<{ x: number; z: number; rot: number; scale: number }> = [
  { x: -0.95, z: 1.75, rot: 0.25, scale: 1.12 },
  { x: -1.75, z: 1.25, rot: -0.18, scale: 0.85 },
  { x: 1.55, z: 1.35, rot: 0.42, scale: 0.92 },
  { x: 2.15, z: -0.35, rot: -0.32, scale: 1.05 },
  { x: -0.15, z: 2.05, rot: 0.12, scale: 0.88 },
  { x: 0.75, z: 1.95, rot: -0.25, scale: 0.96 },
  { x: -2.25, z: 0.35, rot: 0.55, scale: 0.9 },
  { x: 2.1, z: 0.55, rot: -0.45, scale: 0.84 },
  { x: -1.4, z: 2.15, rot: 0.08, scale: 0.82 },
  { x: 1.2, z: 2.15, rot: -0.12, scale: 0.86 },
  { x: -2.35, z: -0.55, rot: 0.36, scale: 0.94 },
  { x: 0.2, z: 2.45, rot: -0.2, scale: 0.8 },
];

export function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export interface VoxelTreeCallbacks {
  onOrnamentClick?: (id: string) => void;
  onGiftClick?: (id: string) => void;
  onStarClick?: () => void;
  onHoverChange?: (hover: { kind: 'ornament' | 'gift'; id: string } | null) => void;
}

export class VoxelTreeScene {
  public readonly isSoftwareGl: boolean;
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private dioramaGroup: THREE.Group;
  private textures: VoxelTextureSet;
  private envMap: THREE.Texture;

  private starGroup: THREE.Group;
  private starGlowSprite: THREE.Sprite;
  private starLight: THREE.PointLight;
  private characters: Array<{ group: THREE.Group; head: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  private fairyLightInstanced!: THREE.InstancedMesh;
  private fairyLightColors: THREE.Color[] = [];

  private ornamentsGroup: THREE.Group;
  private giftsGroup: THREE.Group;
  private particlesGroup: THREE.Group;
  private ornamentMap = new Map<string, AnimatedProp>();
  private giftMap = new Map<string, AnimatedProp>();
  private ornamentsHydrated = false;
  private giftsHydrated = false;
  private hitTargets: THREE.Object3D[] = [];
  private sparkles: SparkleParticle[] = [];

  // Reusable shared geometries/materials
  private cubeGeo: THREE.BoxGeometry;
  private ornamentGeo: THREE.BoxGeometry;
  private ornamentCapGeo: THREE.BoxGeometry;
  private sparkleGeo: THREE.BoxGeometry;
  private giftBoxGeo: THREE.BoxGeometry;
  private giftRibbonHGeo: THREE.BoxGeometry;
  private giftRibbonVGeo: THREE.BoxGeometry;
  private giftBowGeo: THREE.BoxGeometry;

  private callbacks: VoxelTreeCallbacks;
  private autoRotate: boolean = true;
  private spinVelocityY: number = 0;
  private targetTiltX: number = 0.04;
  private currentTiltX: number = 0.04;

  // Pointer drag state
  private isDragging: boolean = false;
  private pointerDownPos = { x: 0, y: 0 };
  private lastPointerPos = { x: 0, y: 0 };
  private dragMovedDist: number = 0;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private lastHoverRaycast = 0;

  // Loop & lifecycle
  private frameId: number = 0;
  private disposed: boolean = false;
  private clock = new THREE.Clock();
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, callbacks: VoxelTreeCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(200, container.clientWidth || 420);
    const height = Math.max(200, container.clientHeight || 420);
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.setAttribute('data-testid', 'voxel-tree-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Camera framed comfortably to show the full circular base AND the entire glowing star + halo
    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    this.camera.position.set(0, 6.2, 17.6);
    this.camera.lookAt(0, 2.75, 0);

    // Mandatory studio environment reflections (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMap;
    pmrem.dispose();

    this.textures = createVoxelTextures(this.renderer);

    // Shared geometries
    this.cubeGeo = new THREE.BoxGeometry(VOXEL, VOXEL, VOXEL);
    this.ornamentGeo = new THREE.BoxGeometry(VOXEL * 1.02, VOXEL * 1.02, VOXEL * 1.02);
    this.ornamentCapGeo = new THREE.BoxGeometry(VOXEL * 0.36, VOXEL * 0.18, VOXEL * 0.36);
    this.sparkleGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    this.giftBoxGeo = new THREE.BoxGeometry(0.56, 0.48, 0.56);
    this.giftRibbonHGeo = new THREE.BoxGeometry(0.59, 0.5, 0.13);
    this.giftRibbonVGeo = new THREE.BoxGeometry(0.13, 0.5, 0.59);
    this.giftBowGeo = new THREE.BoxGeometry(0.28, 0.12, 0.12);

    // Lighting rig (warm key + cool sky/ground fill + rim light)
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.62);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.45);
    keyLight.position.set(6, 12, 8);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 30;
    const d = 6;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.75);
    rimLight.position.set(-7, 6, -8);
    this.scene.add(rimLight);

    // Root rotating diorama
    this.dioramaGroup = new THREE.Group();
    this.dioramaGroup.rotation.y = -0.25;
    this.scene.add(this.dioramaGroup);

    this.ornamentsGroup = new THREE.Group();
    this.giftsGroup = new THREE.Group();
    this.particlesGroup = new THREE.Group();
    this.dioramaGroup.add(this.ornamentsGroup);
    this.dioramaGroup.add(this.giftsGroup);
    this.dioramaGroup.add(this.particlesGroup);

    this.starGroup = new THREE.Group();
    this.starGlowSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.textures.starGlow,
        color: 0xffd166,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.starLight = new THREE.PointLight(0xffcb47, 2.2, 8, 1.8);

    this.buildBaseAndTree();
    this.buildCharacters();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.frameId = requestAnimationFrame(this.tick);
  }

  public setCallbacks(callbacks: VoxelTreeCallbacks) {
    this.callbacks = callbacks;
  }

  public setAutoRotate(enabled: boolean) {
    this.autoRotate = enabled;
  }

  private buildBaseAndTree() {
    const stonePositions: Array<{ x: number; y: number; z: number; tint: number }> = [];
    const snowPositions: Array<{ x: number; y: number; z: number; tint: number }> = [];
    const barkPositions: Array<{ x: number; y: number; z: number }> = [];
    const foliagePositions: Array<{ x: number; y: number; z: number; color: number }> = [];
    const lightPositions: Array<{ x: number; y: number; z: number }> = [];

    // 1. Circular snow & stone voxel base (voxel grid radius 7)
    const R = 7;
    for (let gx = -R; gx <= R; gx++) {
      for (let gz = -R; gz <= R; gz++) {
        const dist = Math.sqrt(gx * gx + gz * gz);
        if (dist > 7.15) continue;

        // Layer -2: dark charcoal stone base
        stonePositions.push({ x: gx, y: -2, z: gz, tint: 0x3b424c });
        // Layer -1: lighter stone layer
        stonePositions.push({ x: gx, y: -1, z: gz, tint: 0x6b7280 });
        // Layer 0: snow floor
        const snowTint = (gx + gz) % 2 === 0 ? 0xf8fafc : 0xeff6ff;
        snowPositions.push({ x: gx, y: 0, z: gz, tint: snowTint });

        // Stepped snowy perimeter wall around back & sides (leave front open)
        if (dist >= 6.05 && dist <= 7.15) {
          const angle = Math.atan2(gx, gz); // 0 = front (+Z), +-PI = back (-Z)
          const absAngle = Math.abs(angle);
          if (absAngle > 0.92) {
            snowPositions.push({ x: gx, y: 1, z: gz, tint: 0xf1f5f9 });
            if (absAngle > 1.35 && ((gx * 3 + gz * 5) & 1) === 0) {
              snowPositions.push({ x: gx, y: 2, z: gz, tint: 0xffffff });
            }
            if (absAngle > 2.0 && ((gx + gz) % 3 === 0)) {
              snowPositions.push({ x: gx, y: 3, z: gz, tint: 0xf8fafc });
            }
          }
        }
      }
    }

    // 2. Trunk base
    for (let gy = 1; gy <= 2; gy++) {
      barkPositions.push({ x: 0, y: gy, z: 0 });
      barkPositions.push({ x: -1, y: gy, z: 0 });
      barkPositions.push({ x: 0, y: gy, z: -1 });
      barkPositions.push({ x: -1, y: gy, z: -1 });
    }

    // 3. Blocky tiered voxel Christmas tree
    // Tiers: [gy, radius]
    const tiers: Array<[number, number]> = [
      [2, 4.4],
      [3, 4.0],
      [4, 3.6],
      [5, 3.9],
      [6, 3.3],
      [7, 2.8],
      [8, 3.1],
      [9, 2.5],
      [10, 2.0],
      [11, 2.2],
      [12, 1.6],
      [13, 1.2],
      [14, 0.7],
    ];

    const pinePalette = [0x15622a, 0x1b7533, 0x114f21, 0x21843b, 0x165a28];
    const occupied = new Set<string>();

    for (const [gy, maxR] of tiers) {
      const bound = Math.ceil(maxR);
      for (let gx = -bound; gx <= bound; gx++) {
        for (let gz = -bound; gz <= bound; gz++) {
          // Chebyshev + Euclidean blend creates classic crisp voxel pine tiers
          const euclid = Math.sqrt(gx * gx + gz * gz);
          const cheb = Math.max(Math.abs(gx), Math.abs(gz));
          const metric = euclid * 0.65 + cheb * 0.35;
          if (metric > maxR) continue;
          if (gy <= 2 && Math.abs(gx) <= 1 && Math.abs(gz) <= 1) continue;

          // Subtle staggered corner notch on outer cubes
          const hash = Math.abs((gx * 73856093) ^ (gy * 19349663) ^ (gz * 83492791));
          if (metric > maxR - 0.35 && hash % 5 === 0) continue;

          occupied.add(`${gx},${gy},${gz}`);
          const isSnowFleck = metric > maxR - 0.55 && hash % 13 === 0;
          const color = isSnowFleck
            ? 0xe2f1f8
            : pinePalette[hash % pinePalette.length];
          foliagePositions.push({ x: gx, y: gy, z: gz, color });

          // Tiny warm fairy light cubes on outer exposed corners
          if (metric > maxR - 0.5 && hash % 9 === 1 && gy >= 3 && gy <= 12) {
            const lx = gx + (gx >= 0 ? 0.42 : -0.42);
            const lz = gz + (gz >= 0 ? 0.42 : -0.42);
            lightPositions.push({ x: lx, y: gy + 0.15, z: lz });
          }
        }
      }
    }
    // Top green spire block under star
    foliagePositions.push({ x: 0, y: 15, z: 0, color: 0x26853e });

    // Create InstancedMeshes
    const buildInstanced = (
      positions: Array<{ x: number; y: number; z: number; tint?: number; color?: number }>,
      material: THREE.Material,
      castShadow: boolean,
      receiveShadow: boolean,
    ) => {
      const inst = new THREE.InstancedMesh(this.cubeGeo, material, positions.length);
      inst.castShadow = castShadow && !this.isSoftwareGl;
      inst.receiveShadow = receiveShadow && !this.isSoftwareGl;
      positions.forEach((p, idx) => {
        _dummy.position.set(p.x * VOXEL, p.y * VOXEL, p.z * VOXEL);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        inst.setMatrixAt(idx, _dummy.matrix);
        if (p.tint !== undefined || p.color !== undefined) {
          _color.setHex(p.tint ?? p.color ?? 0xffffff);
          inst.setColorAt(idx, _color);
        }
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      this.dioramaGroup.add(inst);
    };

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.stone,
      roughness: 0.9,
      metalness: 0.05,
    });
    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.snow,
      roughness: 0.72,
      metalness: 0.02,
    });
    const barkMat = new THREE.MeshStandardMaterial({
      color: 0x6b4226,
      map: this.textures.bark,
      roughness: 0.92,
      metalness: 0.0,
    });
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.foliage,
      roughness: 0.78,
      metalness: 0.04,
    });

    buildInstanced(stonePositions, stoneMat, true, true);
    buildInstanced(snowPositions, snowMat, true, true);
    buildInstanced(barkPositions, barkMat, true, true);
    buildInstanced(foliagePositions, foliageMat, true, true);

    // Fairy light cubes
    const fairyGeo = new THREE.BoxGeometry(VOXEL * 0.34, VOXEL * 0.34, VOXEL * 0.34);
    const fairyMat = new THREE.MeshStandardMaterial({
      color: 0xfff3b0,
      emissive: 0xffc83d,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });
    this.fairyLightInstanced = new THREE.InstancedMesh(
      fairyGeo,
      fairyMat,
      Math.max(1, lightPositions.length),
    );
    lightPositions.forEach((p, idx) => {
      _dummy.position.set(p.x * VOXEL, p.y * VOXEL, p.z * VOXEL);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.fairyLightInstanced.setMatrixAt(idx, _dummy.matrix);
      const c = new THREE.Color(idx % 3 === 0 ? 0xffe066 : 0xfff3b0);
      this.fairyLightColors.push(c);
      this.fairyLightInstanced.setColorAt(idx, c);
    });
    this.fairyLightInstanced.instanceMatrix.needsUpdate = true;
    if (this.fairyLightInstanced.instanceColor) {
      this.fairyLightInstanced.instanceColor.needsUpdate = true;
    }
    this.fairyLightInstanced.computeBoundingSphere();
    this.dioramaGroup.add(this.fairyLightInstanced);

    // 4. Glowing Yellow Voxel Star on Top
    const starMat = new THREE.MeshStandardMaterial({
      color: 0xffe047,
      emissive: 0xffb703,
      emissiveIntensity: 1.15,
      roughness: 0.25,
      metalness: 0.2,
    });
    const starUnit = VOXEL * 0.62;
    const starBlockGeo = new THREE.BoxGeometry(starUnit, starUnit, starUnit);
    // Cross + center + corners voxel star shape
    const starOffsets: Array<[number, number, number]> = [
      [0, 0, 0],
      [0, 1, 0],
      [0, 2, 0],
      [0, -1, 0],
      [-1, 0.4, 0],
      [-2, 0.4, 0],
      [1, 0.4, 0],
      [2, 0.4, 0],
      [-1, -0.8, 0],
      [1, -0.8, 0],
    ];
    for (const [ox, oy, oz] of starOffsets) {
      const m = new THREE.Mesh(starBlockGeo, starMat);
      m.position.set(ox * starUnit * 0.88, oy * starUnit * 0.88, oz * starUnit);
      this.starGroup.add(m);
    }
    this.starGroup.position.set(0, 16.3 * VOXEL, 0);
    this.starGlowSprite.scale.set(2.8, 2.8, 1);
    this.starGlowSprite.position.set(0, 0.08, 0);
    this.starGroup.add(this.starGlowSprite);
    this.starLight.position.set(0, 0.2, 0);
    this.starGroup.add(this.starLight);
    this.dioramaGroup.add(this.starGroup);
  }

  private buildCharacters() {
    const specs = [
      { x: -1.7, z: 1.65, rotY: 0.45, tunic: 0xd92638, hat: 'pom' as const, phase: 0 },
      { x: 0.55, z: 2.15, rotY: -2.4, tunic: 0x15803d, hat: 'pom' as const, phase: 2.1 },
      { x: 1.95, z: 1.05, rotY: -0.5, tunic: 0x15803d, hat: 'santa' as const, phase: 4.2 },
    ];

    const skinMat = new THREE.MeshStandardMaterial({ color: 0xeed4c2, roughness: 0.7 });
    const faceMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.face,
      roughness: 0.65,
    });
    const bootsMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.85 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });

    const groundY = 0.5 * VOXEL;

    for (const spec of specs) {
      const charGroup = new THREE.Group();
      const tunicMat = new THREE.MeshStandardMaterial({ color: spec.tunic, roughness: 0.72 });

      // Boots (2 small cubes)
      const bootGeo = new THREE.BoxGeometry(0.11, 0.1, 0.14);
      const bootL = new THREE.Mesh(bootGeo, bootsMat);
      bootL.position.set(-0.08, 0.05, 0.01);
      const bootR = new THREE.Mesh(bootGeo, bootsMat);
      bootR.position.set(0.08, 0.05, 0.01);
      charGroup.add(bootL, bootR);

      // Tunic body
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.24), tunicMat);
      body.position.set(0, 0.22, 0);
      body.castShadow = !this.isSoftwareGl;
      charGroup.add(body);

      // Head with front face on +Z
      const headMaterials = [skinMat, skinMat, skinMat, skinMat, faceMat, skinMat];
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 0.32), headMaterials);
      head.position.set(0, 0.5, 0);
      head.castShadow = !this.isSoftwareGl;
      charGroup.add(head);

      if (spec.hat === 'santa') {
        const brim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.36), whiteMat);
        brim.position.set(0, 0.18, 0);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.28), redMat);
        cap.position.set(0, 0.28, -0.02);
        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.11), whiteMat);
        tip.position.set(0.04, 0.37, -0.09);
        head.add(brim, cap, tip);
      } else {
        const pom = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, 0.09), goldMat);
        pom.position.set(0, 0.2, 0);
        head.add(pom);
      }

      charGroup.position.set(spec.x, groundY, spec.z);
      charGroup.rotation.y = spec.rotY;
      this.dioramaGroup.add(charGroup);
      this.characters.push({
        group: charGroup,
        head,
        baseX: spec.x,
        baseY: groundY,
        baseZ: spec.z,
        phase: spec.phase,
      });
    }
  }

  public updateNotifications(notifications: LocalNotification[]) {
    const activeIds = new Set(notifications.map((n) => n.id));
    const now = this.clock.getElapsedTime();

    // Remove dismissed ornaments
    for (const [id, prop] of this.ornamentMap.entries()) {
      if (!activeIds.has(id)) {
        this.ornamentsGroup.remove(prop.group);
        this.ornamentMap.delete(id);
      }
    }

    // Add newly arrived ornaments
    for (const n of notifications) {
      if (this.ornamentMap.has(n.id)) continue;
      const anchor = ORNAMENT_ANCHORS[n.slotIndex % ORNAMENT_ANCHORS.length];
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(n.colorHex),
        emissive: new THREE.Color(n.colorHex),
        emissiveIntensity: 0.42,
        roughness: 0.25,
        metalness: 0.18,
      });
      const cube = new THREE.Mesh(this.ornamentGeo, mat);
      cube.userData = { interactKind: 'ornament', interactId: n.id };
      const cap = new THREE.Mesh(
        this.ornamentCapGeo,
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.7, roughness: 0.25 }),
      );
      cap.position.y = VOXEL * 0.52;
      group.add(cube, cap);

      const wx = anchor[0] * VOXEL;
      const wy = anchor[1] * VOXEL;
      const wz = anchor[2] * VOXEL;
      group.position.set(wx, wy, wz);
      const isInitial = !this.ornamentsHydrated;
      group.scale.setScalar(isInitial ? 1 : 0.01);
      this.ornamentsGroup.add(group);
      this.ornamentMap.set(n.id, {
        group,
        targetY: wy,
        startTime: isInitial ? now - 2 : now,
        mode: 'ornament',
        phaseOffset: n.slotIndex * 0.7,
      });
    }
    this.ornamentsHydrated = true;

    this.rebuildHitTargets();
  }

  public updateGifts(gifts: SharedGift[]) {
    const activeIds = new Set(gifts.map((g) => g.id));
    const now = this.clock.getElapsedTime();
    const groundY = 0.5 * VOXEL;

    for (const [id, prop] of this.giftMap.entries()) {
      if (!activeIds.has(id)) {
        // Trigger unwrap sparkle burst at gift location
        this.spawnSparkles(prop.group.position.clone().add(_vec3.set(0, 0.3, 0)), 0xfacc15);
        this.giftsGroup.remove(prop.group);
        this.giftMap.delete(id);
      }
    }

    for (const g of gifts) {
      if (this.giftMap.has(g.id)) continue;
      const anchor = GIFT_ANCHORS[g.slotIndex % GIFT_ANCHORS.length];
      const palette = GIFT_PALETTES[g.colorIndex % GIFT_PALETTES.length];

      const group = new THREE.Group();
      const boxMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(palette.box),
        roughness: 0.45,
        metalness: 0.08,
      });
      const ribbonMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(palette.ribbon),
        emissive: new THREE.Color(palette.ribbon),
        emissiveIntensity: 0.14,
        roughness: 0.32,
        metalness: 0.25,
      });

      const box = new THREE.Mesh(this.giftBoxGeo, boxMat);
      box.position.y = 0.24;
      box.castShadow = !this.isSoftwareGl;
      box.userData = { interactKind: 'gift', interactId: g.id };

      const rH = new THREE.Mesh(this.giftRibbonHGeo, ribbonMat);
      rH.position.y = 0.24;
      rH.userData = { interactKind: 'gift', interactId: g.id };

      const rV = new THREE.Mesh(this.giftRibbonVGeo, ribbonMat);
      rV.position.y = 0.24;
      rV.userData = { interactKind: 'gift', interactId: g.id };

      const bow1 = new THREE.Mesh(this.giftBowGeo, ribbonMat);
      bow1.position.set(0, 0.52, 0);
      bow1.rotation.y = Math.PI / 4;
      const bow2 = new THREE.Mesh(this.giftBowGeo, ribbonMat);
      bow2.position.set(0, 0.52, 0);
      bow2.rotation.y = -Math.PI / 4;

      group.add(box, rH, rV, bow1, bow2);
      const isInitial = !this.giftsHydrated;
      group.position.set(anchor.x, isInitial ? groundY : groundY + 1.8, anchor.z);
      group.rotation.y = anchor.rot;
      group.scale.setScalar(anchor.scale);
      this.giftsGroup.add(group);

      this.giftMap.set(g.id, {
        group,
        targetY: groundY,
        startTime: isInitial ? now - 2 : now,
        mode: 'gift',
        phaseOffset: g.slotIndex * 0.9,
      });
    }
    this.giftsHydrated = true;

    this.rebuildHitTargets();
  }

  public triggerSendBurst() {
    this.spawnSparkles(new THREE.Vector3(0, 2.5, 0), 0x38bdf8);
  }

  private spawnSparkles(origin: THREE.Vector3, hexColor: number) {
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: hexColor,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.sparkleGeo, mat);
      mesh.position.copy(origin);
      const angle = (i / 12) * Math.PI * 2;
      const speed = 1.2 + Math.random() * 1.4;
      const vel = new THREE.Vector3(
        Math.cos(angle) * speed,
        1.6 + Math.random() * 1.8,
        Math.sin(angle) * speed,
      );
      this.particlesGroup.add(mesh);
      this.sparkles.push({ mesh, vel, life: 0, maxLife: 0.75 });
    }
  }

  private rebuildHitTargets() {
    this.hitTargets = [];
    for (const prop of this.ornamentMap.values()) {
      prop.group.traverse((c) => {
        if (c.userData?.interactKind) this.hitTargets.push(c);
      });
    }
    for (const prop of this.giftMap.values()) {
      prop.group.traverse((c) => {
        if (c.userData?.interactKind) this.hitTargets.push(c);
      });
    }
  }

  private bindEvents() {
    const dom = this.renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.isDragging = true;
      this.dragMovedDist = 0;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.lastPointerPos = { x: e.clientX, y: e.clientY };
      dom.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (this.isDragging) {
        const dx = e.clientX - this.lastPointerPos.x;
        const dy = e.clientY - this.lastPointerPos.y;
        this.dragMovedDist += Math.hypot(dx, dy);
        this.lastPointerPos = { x: e.clientX, y: e.clientY };

        const rotDelta = dx * 0.012;
        this.dioramaGroup.rotation.y += rotDelta;
        this.spinVelocityY = rotDelta * 50;
        this.targetTiltX = THREE.MathUtils.clamp(
          this.targetTiltX + dy * 0.004,
          -0.22,
          0.35,
        );
        return;
      }

      // Throttled hover raycast
      const now = performance.now();
      if (now - this.lastHoverRaycast < 65) return;
      this.lastHoverRaycast = now;
      const hit = this.raycastFromClient(e.clientX, e.clientY);
      const overStar = this.raycastStarFromClient(e.clientX, e.clientY);
      if (hit || overStar) {
        dom.style.cursor = 'pointer';
        this.callbacks.onHoverChange?.(hit);
      } else {
        dom.style.cursor = 'grab';
        this.callbacks.onHoverChange?.(null);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      dom.releasePointerCapture?.(e.pointerId);

      // Treat short press as click on ornament/gift
      if (this.dragMovedDist < 7) {
        const hit = this.raycastFromClient(e.clientX, e.clientY);
        if (hit?.kind === 'ornament') {
          this.callbacks.onOrnamentClick?.(hit.id);
        } else if (hit?.kind === 'gift') {
          this.callbacks.onGiftClick?.(hit.id);
        } else if (this.raycastStarFromClient(e.clientX, e.clientY)) {
          this.callbacks.onStarClick?.();
        }
      }
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    this.cleanupListeners = () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }

  private cleanupListeners: () => void = () => {};

  private raycastFromClient(
    clientX: number,
    clientY: number,
  ): { kind: 'ornament' | 'gift'; id: string } | null {
    if (this.hitTargets.length === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitTargets, false);
    if (hits.length === 0) return null;
    const ud = hits[0].object.userData;
    if (ud?.interactKind && ud?.interactId) {
      return { kind: ud.interactKind, id: ud.interactId };
    }
    return null;
  }

  private raycastStarFromClient(clientX: number, clientY: number): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    return this.raycaster.intersectObject(this.starGroup, true).length > 0;
  }

  private handleResize() {
    if (this.disposed) return;
    const width = Math.max(120, this.container.clientWidth);
    const height = Math.max(120, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private tick = () => {
    if (this.disposed) return;
    const delta = Math.min(this.clock.getDelta(), 0.1);
    const elapsed = this.clock.getElapsedTime();

    // Smooth momentum spin + optional gentle idle rotation
    if (!this.isDragging) {
      this.dioramaGroup.rotation.y += this.spinVelocityY * delta;
      this.spinVelocityY = THREE.MathUtils.damp(this.spinVelocityY, 0, 3.8, delta);
      if (this.autoRotate && Math.abs(this.spinVelocityY) < 0.08) {
        this.dioramaGroup.rotation.y += delta * 0.22;
      }
    }
    this.currentTiltX = THREE.MathUtils.damp(this.currentTiltX, this.targetTiltX, 6, delta);
    this.dioramaGroup.rotation.x = this.currentTiltX;

    // Star breathing halo
    const starPulse = 1 + Math.sin(elapsed * 2.6) * 0.08;
    this.starGlowSprite.scale.set(2.8 * starPulse, 2.8 * starPulse, 1);
    this.starLight.intensity = 2.0 + Math.sin(elapsed * 3.1) * 0.35;

    // Fairy lights gentle twinkle
    for (let i = 0; i < this.fairyLightColors.length; i++) {
      const b = 0.72 + 0.28 * Math.sin(elapsed * 3.2 + i * 1.4);
      _color.copy(this.fairyLightColors[i]).multiplyScalar(b);
      this.fairyLightInstanced.setColorAt(i, _color);
    }
    if (this.fairyLightInstanced.instanceColor) {
      this.fairyLightInstanced.instanceColor.needsUpdate = true;
    }

    // Characters cute bobbing
    for (const c of this.characters) {
      c.group.position.y = c.baseY + Math.abs(Math.sin(elapsed * 2.3 + c.phase)) * 0.045;
      c.head.rotation.y = Math.sin(elapsed * 1.2 + c.phase) * 0.16;
    }

    // Ornament pop-in spring
    for (const prop of this.ornamentMap.values()) {
      const age = elapsed - prop.startTime;
      if (age < 0.55) {
        const t = age / 0.55;
        // Overshoot spring curve
        const s = 1 - Math.exp(-6.5 * t) * Math.cos(t * Math.PI * 2.4);
        prop.group.scale.setScalar(Math.max(0.01, s));
      } else {
        const pulse = 1 + Math.sin(elapsed * 2.8 + prop.phaseOffset) * 0.04;
        prop.group.scale.setScalar(pulse);
      }
    }

    // Gift drop bounce
    for (const prop of this.giftMap.values()) {
      const age = elapsed - prop.startTime;
      if (age < 0.75) {
        const t = age / 0.75;
        const bounce = Math.abs(Math.cos(t * Math.PI * 2.5)) * (1 - t) * 1.65;
        prop.group.position.y = prop.targetY + bounce;
      } else {
        prop.group.position.y = prop.targetY;
      }
    }

    // Sparkles
    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      const sp = this.sparkles[i];
      sp.life += delta;
      if (sp.life >= sp.maxLife) {
        this.particlesGroup.remove(sp.mesh);
        (sp.mesh.material as THREE.Material).dispose();
        this.sparkles.splice(i, 1);
      } else {
        sp.vel.y -= 5.2 * delta;
        sp.mesh.position.addScaledVector(sp.vel, delta);
        const alpha = 1 - sp.life / sp.maxLife;
        (sp.mesh.material as THREE.MeshBasicMaterial).opacity = alpha;
        sp.mesh.scale.setScalar(alpha);
      }
    }

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.cleanupListeners();

    this.cubeGeo.dispose();
    this.ornamentGeo.dispose();
    this.ornamentCapGeo.dispose();
    this.sparkleGeo.dispose();
    this.giftBoxGeo.dispose();
    this.giftRibbonHGeo.dispose();
    this.giftRibbonVGeo.dispose();
    this.giftBowGeo.dispose();
    this.textures.dispose();
    this.envMap.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
