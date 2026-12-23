/* hdr — highlights brighter than white, on a screen that has them.

   The canvas the campus is drawn in can hold nothing past white: the sun, a
   lamp and a sheet of paper all come out the same. A WebGPU canvas can, on
   an HDR screen. So with HDR on the picture's drawn just as it always is,
   and how much brighter than white each pixel ought to be goes along with it
   in its alpha (as a photo's gain map does); each frame that's handed to a
   WebGPU canvas laid over the first one, which multiplies the two together.

   Everything up to white is the same picture, at the same brightness, as
   without: only the sun, glints on paint and glass, lamps, fire and lit
   windows are let go above it. */

import { useSyncExternalStore } from 'react';

/** The most a highlight's raised, times white; and the stops the alpha spans */
const PEAK = 4.5;
const STOPS = 2.5;
/** How bright it is (as the tone mapping sees it) where that begins, and how
    much further on it's all the way there */
const FROM = 1.15;
const SPAN = 6;

/** Times white, for a pixel this bright. (Gently at first: the sky round the
    sun is bright too, and that's glare if it's raised much.) */
export function gainFor(x: number): number {
  const over = Math.min(1, Math.max(0, (x - FROM) / SPAN));
  return 1 + (PEAK - 1) * Math.pow(over, 1.4);
}
/** …as it goes in the alpha: 1 for none at all, so a picture without it is
    just that; and back again */
export const alphaFor = (gain: number) => 1 - Math.log2(gain) / STOPS;
export const gainFrom = (alpha: number) => Math.pow(2, (1 - alpha) * STOPS);

/** The pass that works it out, from the light before it's tone-mapped */
export const GAIN = {
  uniforms: { tDiffuse: { value: null }, uExposure: { value: 1 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // (0.6: as three's ACES curve has it)
      float x = max(c.r, max(c.g, c.b)) * uExposure / 0.6;
      float over = clamp((x - ${FROM.toFixed(3)}) / ${SPAN.toFixed(3)}, 0.0, 1.0);
      float gain = 1.0 + ${(PEAK - 1).toFixed(3)} * pow(over, 1.4);
      gl_FragColor = vec4(c, 1.0 - log2(gain) / ${STOPS.toFixed(3)});
    }
  `,
};

/* --- Whether it can be shown ------------------------------------------------------- */

/** 'yes', or what's in the way: the screen (or how it's set), or the browser */
export type HdrCan = 'yes' | 'screen' | 'browser';

const RANGE = '(dynamic-range: high)';
let failed = false;
/** times the GPU's gone away */
let losses = 0;
const watching = new Set<() => void>();
const media = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(RANGE) : null);

export function hdrCan(): HdrCan {
  if (failed || typeof navigator === 'undefined' || !(navigator as WithGpu).gpu) return 'browser';
  return media()?.matches ? 'yes' : 'screen';
}
/** (the window may be dragged from one screen to another) */
export function useHdrCan(): HdrCan {
  return useSyncExternalStore(
    (fn) => {
      const m = media();
      m?.addEventListener?.('change', fn);
      watching.add(fn);
      return () => {
        m?.removeEventListener?.('change', fn);
        watching.delete(fn);
      };
    },
    hdrCan,
    () => 'browser',
  );
}
function giveUp() {
  failed = true;
  watching.forEach((fn) => fn());
}

/* --- The screen it's shown on ------------------------------------------------------- */

// WebGPU, as much of it as this uses (TypeScript doesn't have it yet)
type Texture = { createView(): unknown; destroy(): void };
type Device = {
  lost: Promise<{ reason: string; message: string }>;
  queue: {
    copyExternalImageToTexture(from: { source: HTMLCanvasElement }, to: { texture: Texture; premultipliedAlpha: boolean }, size: [number, number]): void;
    submit(buffers: unknown[]): void;
  };
  createShaderModule(d: { code: string }): unknown;
  createRenderPipeline(d: object): { getBindGroupLayout(i: number): unknown };
  createBindGroup(d: object): unknown;
  createTexture(d: { size: [number, number]; format: string; usage: number }): Texture;
  createCommandEncoder(): {
    beginRenderPass(d: object): { setPipeline(p: unknown): void; setBindGroup(i: number, g: unknown): void; draw(n: number): void; end(): void };
    finish(): unknown;
  };
  destroy(): void;
};
type Context = { configure(c: object): void; unconfigure(): void; getConfiguration?(): { toneMapping?: { mode?: string } } | null; getCurrentTexture(): Texture };
type WithGpu = Navigator & { gpu?: { requestAdapter(o?: object): Promise<{ requestDevice(): Promise<Device> } | null> } };

/** A picture's texture: copied to, read, and (as the copy asks) drawn to */
const PICTURE = 0x02 | 0x04 | 0x10;

const WGSL = /* wgsl */ `
  @group(0) @binding(0) var picture: texture_2d<f32>;
  @vertex fn corners(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let at = array(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
    return vec4f(at[i], 0.0, 1.0);
  }
  @fragment fn shown(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let c = textureLoad(picture, vec2i(at.xy), 0);
    let light = select(pow((c.rgb + 0.055) / 1.055, vec3f(2.4)), c.rgb / 12.92, c.rgb <= vec3f(0.04045)) * exp2((1.0 - c.a) * ${STOPS.toFixed(3)});
    // (sRGB's curve just carries on past 1)
    return vec4f(select(1.055 * pow(light, vec3f(1.0 / 2.4)) - 0.055, light * 12.92, light <= vec3f(0.0031308)), 1.0);
  }
`;

/** The WebGPU canvas laid over the one the campus is drawn in */
export class HdrScreen {
  readonly canvas: HTMLCanvasElement;
  private picture: Texture | null = null;
  private bound: unknown = null;
  private closed = false;
  private lost: (why: unknown) => void = () => {};
  private constructor(
    private readonly from: HTMLCanvasElement,
    private readonly device: Device,
    private readonly context: Context,
    private readonly pipeline: { getBindGroupLayout(i: number): unknown },
    canvas: HTMLCanvasElement,
  ) {
    this.canvas = canvas;
  }

  /** Laid over a canvas; null where it can't be (which the settings then say) */
  static async over(from: HTMLCanvasElement): Promise<HdrScreen | null> {
    try {
      const adapter = await (navigator as WithGpu).gpu?.requestAdapter({ powerPreference: 'high-performance' });
      const device = await adapter?.requestDevice();
      if (!device) throw new Error('no GPU for it');
      const canvas = document.createElement('canvas');
      canvas.className = 'campus-hdr';
      canvas.setAttribute('aria-hidden', 'true');
      Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' });
      const context = canvas.getContext('webgpu') as unknown as Context | null;
      if (!context) throw new Error('no WebGPU canvas');
      context.configure({ device, format: 'rgba16float', colorSpace: 'srgb', toneMapping: { mode: 'extended' }, alphaMode: 'opaque' });
      // (one that doesn't know about it leaves it out of what it says it's set to)
      if (context.getConfiguration?.()?.toneMapping?.mode !== 'extended') throw new Error('no extended range');
      const module = device.createShaderModule({ code: WGSL });
      const pipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'corners' },
        fragment: { module, entryPoint: 'shown', targets: [{ format: 'rgba16float' }] },
        primitive: { topology: 'triangle-list' },
      });
      return new HdrScreen(from, device, context, pipeline, canvas);
    } catch (err) {
      console.warn('campus: HDR is off;', err);
      giveUp();
      return null;
    }
  }

  /** Called if the GPU goes away (it's reset now and then, by a driver or
      another page): `again`, whether it's worth another go */
  onLost(fn: (again: boolean) => void) {
    this.lost = (why) => {
      if (this.closed) return;
      this.lost = () => {};
      console.warn('campus: HDR went out;', why);
      const again = ++losses <= 3;
      if (!again) giveUp();
      fn(again);
    };
    void this.device.lost.then((why) => this.lost(why.message || why.reason));
  }

  /** What's just been drawn, shown (in the same task: the canvas is cleared after) */
  show() {
    try {
      this.hand();
    } catch (err) {
      this.lost(err);
    }
  }

  private hand() {
    const { from, device, canvas } = this;
    const [w, h] = [from.width, from.height];
    if (!w || !h) return;
    if (!this.picture || canvas.width !== w || canvas.height !== h) {
      [canvas.width, canvas.height] = [w, h];
      this.picture?.destroy();
      this.picture = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: PICTURE });
      this.bound = device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: this.picture.createView() }] });
    }
    // (taken as they are: it isn't really an alpha)
    device.queue.copyExternalImageToTexture({ source: from }, { texture: this.picture, premultipliedAlpha: true }, [w, h]);
    const work = device.createCommandEncoder();
    const pass = work.beginRenderPass({ colorAttachments: [{ view: this.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bound);
    pass.draw(3);
    pass.end();
    device.queue.submit([work.finish()]);
    // (put up once there's something on it)
    if (!canvas.isConnected) from.after(canvas);
  }

  close() {
    this.closed = true;
    this.canvas.remove();
    this.picture?.destroy();
    this.context.unconfigure();
    this.device.destroy();
  }
}
