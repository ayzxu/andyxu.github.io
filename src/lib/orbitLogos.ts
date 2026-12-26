/* orbitLogos — turns the company logos already used in the About window into
   1-bit-friendly textures. Each becomes a shape to cut out (alpha) and how
   light its face is (red); the renderer gives it thickness. */

import azukiLogo from '../assets/experiencepics/azuki/azuki-logo.png';
import endeavorLogo from '../assets/experiencepics/endeavor/endeavor.png';
import ibmLogo from '../assets/experiencepics/ibm/ibm.svg';
import mercorLogo from '../assets/experiencepics/mercor/mercor.png';

export type LogoId = 'mercor' | 'endeavor' | 'ibm' | 'azuki';

/** Texture size (square), and the clear border the side shading needs */
export const LOGO_SIZE = 256;
const PAD = 14;

type Pixel = { light: number; alpha: number };

type Recipe = {
  src: string;
  /** What to do with one source pixel (light and alpha both 0–1) */
  pixel: (p: Pixel) => Pixel;
  /** Back the shape with a plate of this lightness, filling gaps up to this
      many rows tall: thin bars would otherwise shimmer away at a distance */
  plate?: { light: number; rows: number };
};

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const RECIPES: Record<LogoId, Recipe> = {
  // A folded ribbon: stretch its shading so the folds survive in one bit
  mercor: {
    src: mercorLogo,
    pixel: ({ light, alpha }) => ({ light: 0.3 + 0.75 * smoothstep(0.34, 0.6, light), alpha }),
  },
  // White mark on a black tile: the void is the tile, so just the mark
  endeavor: {
    src: endeavorLogo,
    pixel: ({ light, alpha }) => ({ light: 1, alpha: alpha * smoothstep(0.3, 0.7, light) }),
  },
  ibm: {
    src: ibmLogo,
    pixel: ({ alpha }) => ({ light: 1, alpha }),
    plate: { light: 0.12, rows: 20 },
  },
  // White mark on a solid tile: the tile goes mid-grey under it
  azuki: {
    src: azukiLogo,
    pixel: ({ light, alpha }) => ({ light: 0.44 + 0.56 * smoothstep(0.55, 0.85, light), alpha }),
  },
};

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`logo failed to load: ${src}`));
    img.src = src;
  });

function draw(recipe: Recipe, img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = LOGO_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const room = LOGO_SIZE - PAD * 2;
  const k = room / Math.max(sw, sh);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, (LOGO_SIZE - sw * k) / 2, (LOGO_SIZE - sh * k) / 2, sw * k, sh * k);
  const image = ctx.getImageData(0, 0, LOGO_SIZE, LOGO_SIZE);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const light = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    const p = recipe.pixel({ light, alpha: d[i + 3] / 255 });
    d[i] = d[i + 1] = d[i + 2] = Math.round(255 * Math.min(1, p.light));
    d[i + 3] = Math.round(255 * p.alpha);
  }
  if (recipe.plate) {
    const { light, rows } = recipe.plate;
    for (let x = 0; x < LOGO_SIZE; x++) {
      let last = -1;
      for (let y = 0; y < LOGO_SIZE; y++) {
        const i = (y * LOGO_SIZE + x) * 4;
        if (d[i + 3] <= 127) continue;
        if (last >= 0 && y - last > 1 && y - last <= rows) {
          for (let g = last + 1; g < y; g++) {
            const j = (g * LOGO_SIZE + x) * 4;
            d[j] = d[j + 1] = d[j + 2] = Math.round(255 * light);
            d[j + 3] = 255;
          }
        }
        last = y;
      }
    }
  }
  return { canvas, ctx, image };
}

/** The part of a drawn logo that isn't empty, as fractions of its frame */
function bounds({ data }: ImageData) {
  let [x0, y0, x1, y1] = [LOGO_SIZE, LOGO_SIZE, 0, 0];
  for (let y = 0; y < LOGO_SIZE; y++) {
    for (let x = 0; x < LOGO_SIZE; x++) {
      if (data[(y * LOGO_SIZE + x) * 4 + 3] <= 127) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
    }
  }
  return { x0, y0, x1, y1 };
}

async function bake(recipe: Recipe): Promise<ImageData> {
  const img = await loadImage(recipe.src);
  const w = img.naturalWidth || LOGO_SIZE;
  const h = img.naturalHeight || LOGO_SIZE;
  const first = draw(recipe, img, 0, 0, w, h);
  // Crop to what's left after the recipe, so every logo fills its frame
  const b = bounds(first.image);
  if (b.x1 <= b.x0) return first.image;
  const k = Math.max(w, h) / (LOGO_SIZE - PAD * 2);
  const ox = (LOGO_SIZE - w / k) / 2;
  const oy = (LOGO_SIZE - h / k) / 2;
  return draw(recipe, img, (b.x0 - ox) * k, (b.y0 - oy) * k, (b.x1 - b.x0) * k, (b.y1 - b.y0) * k).image;
}

let baked: Promise<Map<LogoId, ImageData>> | null = null;

/** Let the page get on with a frame */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 24));

/** Every logo, baked once, a frame or so apart: each is a dozen ms of going
    over its pixels. One that fails to load is simply left out. */
export function loadLogos(): Promise<Map<LogoId, ImageData>> {
  baked ??= (async () => {
    const all = new Map<LogoId, ImageData>();
    for (const id of Object.keys(RECIPES) as LogoId[]) {
      try {
        all.set(id, await bake(RECIPES[id]));
      } catch (error) {
        console.warn('Orbit:', error);
      }
      await breathe();
    }
    return all;
  })();
  return baked;
}
