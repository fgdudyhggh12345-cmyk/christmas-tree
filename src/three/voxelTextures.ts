import * as THREE from 'three';

function makePixelCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

// Deterministic pseudo-random helper for crisp repeatable voxel grain
function hash2d(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

export interface VoxelTextureSet {
  foliage: THREE.CanvasTexture;
  snow: THREE.CanvasTexture;
  stone: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  face: THREE.CanvasTexture;
  starGlow: THREE.CanvasTexture;
  dispose: () => void;
}

export function createVoxelTextures(renderer: THREE.WebGLRenderer): VoxelTextureSet {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const foliage = makePixelCanvasTexture(
    16,
    (ctx, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const r = hash2d(x, y, 1);
          const shade = r < 0.28 ? 165 : r < 0.65 ? 195 : 225;
          ctx.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Subtle top/left voxel highlight
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(0, 0, s, 1);
      ctx.fillRect(0, 0, 1, s);
    },
    maxAniso,
  );

  const snow = makePixelCanvasTexture(
    16,
    (ctx, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const r = hash2d(x, y, 2);
          const v = r < 0.18 ? 226 : r < 0.45 ? 240 : 252;
          const b = Math.min(255, v + 4);
          ctx.fillStyle = `rgb(${v}, ${v + 1 > 255 ? 255 : v + 1}, ${b})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    },
    maxAniso,
  );

  const stone = makePixelCanvasTexture(
    16,
    (ctx, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const r = hash2d(x, y, 3);
          const v = r < 0.22 ? 140 : r < 0.55 ? 180 : r < 0.85 ? 210 : 232;
          ctx.fillStyle = `rgb(${v}, ${v}, ${v + 4 > 255 ? 255 : v + 4})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    },
    maxAniso,
  );

  const bark = makePixelCanvasTexture(
    16,
    (ctx, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const r = hash2d(x, Math.floor(y / 2), 4);
          const v = r < 0.35 ? 155 : r < 0.7 ? 195 : 225;
          ctx.fillStyle = `rgb(${v}, ${Math.round(v * 0.86)}, ${Math.round(v * 0.72)})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    },
    maxAniso,
  );

  // Voxel character front face (pale warm skin with crisp pixel eyes & mouth)
  const face = makePixelCanvasTexture(
    16,
    (ctx, s) => {
      ctx.fillStyle = '#EED4C2';
      ctx.fillRect(0, 0, s, s);
      // Subtle cheek pixels
      ctx.fillStyle = '#E7B9A6';
      ctx.fillRect(2, 9, 2, 2);
      ctx.fillRect(12, 9, 2, 2);
      // Crisp dark square eyes
      ctx.fillStyle = '#1E1B18';
      ctx.fillRect(3, 5, 3, 4);
      ctx.fillRect(10, 5, 3, 4);
      // Horizontal mouth line
      ctx.fillRect(5, 11, 6, 2);
    },
    maxAniso,
  );

  // Soft golden radial halo for star (feathered cleanly to 0 before canvas border)
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 128;
  glowCanvas.height = 128;
  const gCtx = glowCanvas.getContext('2d')!;
  const grad = gCtx.createRadialGradient(64, 64, 3, 64, 64, 52);
  grad.addColorStop(0, 'rgba(255, 224, 102, 0.92)');
  grad.addColorStop(0.3, 'rgba(255, 184, 28, 0.45)');
  grad.addColorStop(0.68, 'rgba(255, 160, 0, 0.12)');
  grad.addColorStop(1, 'rgba(255, 160, 0, 0.0)');
  gCtx.fillStyle = grad;
  gCtx.fillRect(0, 0, 128, 128);
  const starGlow = new THREE.CanvasTexture(glowCanvas);
  starGlow.colorSpace = THREE.SRGBColorSpace;

  return {
    foliage,
    snow,
    stone,
    bark,
    face,
    starGlow,
    dispose: () => {
      foliage.dispose();
      snow.dispose();
      stone.dispose();
      bark.dispose();
      face.dispose();
      starGlow.dispose();
    },
  };
}
