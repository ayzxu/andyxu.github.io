/* orbitGL — draws the orbiting things in 1-bit. The canvas is small (one pixel
   per dither cell) and scaled up with hard edges, and every fragment is
   thresholded against a Bayer matrix as it's shaded, so there is only ever
   ink, paper, or nothing.

   The scene is drawn by two of these: one canvas behind the machine and one
   in front of it. Each draws only the half of the world on its own side.

   They're made while the page is still loading, so nothing here waits for the
   graphics driver: the shaders are handed over all at once, and only asked
   after (`ready`) once it's had time to compile them. */

import type { LogoId } from './orbitLogos';
import { MESH_STRIDE, meshAtlas } from './orbitMeshes';
import { CAM_DIST, type M3, type OrbitCamera, type OrbitShape, type V3 } from './orbitScene';

/** One thing to draw: where (view space), how turned, how big (scene units) */
export type OrbitDraw = { shape: OrbitShape; at: V3; turn: M3; size: number; lift: number };

const COMMON = `#version 300 es
precision highp float;
precision highp int;
`;

/* Scene units (view space, y up) → clip space, through the film's camera */
const PROJECT = `
uniform vec3 uCam;      // px per unit, screen x, screen y
uniform vec2 uView;     // CSS px
const float CAM_DIST = ${CAM_DIST.toFixed(1)};
vec4 place(vec3 p) {
  float k = uCam.x * CAM_DIST / max(200.0, CAM_DIST - p.z);
  vec2 px = uCam.yz + vec2(p.x, -p.y) * k;
  vec2 ndc = px / uView * 2.0 - 1.0;
  return vec4(ndc.x, -ndc.y, -p.z / 4000.0, 1.0);
}`;

const BAYER = `
const float BAYER[16] = float[16](
   0.0,  8.0,  2.0, 10.0,
  12.0,  4.0, 14.0,  6.0,
   3.0, 11.0,  1.0,  9.0,
  15.0,  7.0, 13.0,  5.0
);
float threshold(vec2 cell) {
  return (BAYER[int(mod(cell.x, 4.0)) + int(mod(cell.y, 4.0)) * 4] + 0.5) / 16.0;
}`;

const MESH_VS = `${COMMON}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in float aAlbedo;
uniform mat3 uTurn;
uniform vec3 uAt;
uniform float uSize;
${PROJECT}
out vec3 vObject;
out vec3 vNormal;
out float vAlbedo;
void main() {
  vObject = aPos;
  vNormal = uTurn * aNormal;
  vAlbedo = aAlbedo;
  gl_Position = place(uTurn * aPos * uSize + uAt);
}`;

const MESH_FS = `${COMMON}
in vec3 vObject;
in vec3 vNormal;
in float vAlbedo;
uniform float uAppear;
uniform float uLift;
uniform float uDepth;
uniform int uPaint;
uniform vec3 uPaper;
out vec4 outColor;
${BAYER}

// A volleyball: six faces of three panels, each face turned against its
// neighbours
float volleyball(vec3 p) {
  vec3 n = normalize(p);
  vec3 a = abs(n);
  vec2 q;
  if (a.x >= a.y && a.x >= a.z) q = vec2(n.y, n.z) / a.x;
  else if (a.y >= a.z) q = vec2(n.z, n.x) / a.y;
  else q = vec2(n.x, n.y) / a.z;
  q = atan(q) * 1.27324;                       // even out the cube's corners
  float stripe = abs(abs(q.x) - 0.333);
  float edge = 1.0 - max(abs(q.x), abs(q.y));
  return min(stripe, edge) < 0.045 ? 0.0 : 1.0;
}

// Hand-painted: a sun going down behind its own stripes, on both sides
float paintedShoe(vec3 p, float base) {
  if (base < 0.5 || base > 0.9) return base;
  vec2 d = p.xy - vec2(-0.42, 0.02);
  float r = length(d);
  if (r < 0.27) {
    float band = 0.035 + 0.05 * smoothstep(0.15, -0.27, d.y);
    bool gap = d.y < 0.06 && mod(d.y + 1.0, 0.1) < band;
    return gap ? 0.85 : 0.04;
  }
  if (r < 0.31) return 1.0;
  // A toe cap line and an eyestay, so it reads as a sneaker
  if (abs(p.x - 0.55 - 0.1 * p.y) < 0.018) return 0.05;
  return base;
}

void main() {
  vec2 cell = floor(gl_FragCoord.xy);
  float t = threshold(cell);
  // Arrives and leaves by dissolving, a cell at a time
  if (threshold(cell.yx + vec2(1.0, 2.0)) >= uAppear) discard;

  float albedo = vAlbedo;
  if (uPaint == 1) albedo = volleyball(vObject);
  else if (uPaint == 2) albedo = paintedShoe(vObject, vAlbedo);

  vec3 n = normalize(vNormal);
  if (n.z < 0.0) n = -n;
  float key = max(0.0, dot(n, normalize(vec3(-0.55, 0.62, 0.56))));
  float fill = max(0.0, dot(n, normalize(vec3(0.8, -0.1, 0.45))));
  float lum = albedo * (0.03 + 1.22 * key * (0.55 + 0.45 * key) + 0.2 * fill);
  // A rim on the dark side, so the silhouette closes against the void
  lum += 0.55 * pow(1.0 - n.z, 2.6) * (0.35 + 0.65 * albedo);
  lum = lum * mix(0.62, 1.0, uDepth) + uLift * 0.16 * albedo;
  outColor = vec4(lum > t ? uPaper : vec3(0.0), 1.0);
}`;

/* A logo: its cut-out, stacked in layers to give it thickness. The outside
   layers are its faces; the ones between are its edge, lit by the outline's
   own slope. */
const LOGO_LAYERS = 14;
const LOGO_DEPTH = 0.17;

const LOGO_VS = `${COMMON}
uniform mat3 uTurn;
uniform vec3 uAt;
uniform float uSize;
${PROJECT}
out vec2 vUv;
flat out int vFace;
void main() {
  int corner = gl_VertexID % 6;
  vec2 q = vec2(corner == 1 || corner == 2 || corner == 4 ? 1.0 : -1.0,
                corner == 2 || corner == 4 || corner == 5 ? 1.0 : -1.0);
  float layer = float(gl_InstanceID) / ${(LOGO_LAYERS - 1).toFixed(1)};
  vFace = gl_InstanceID == ${LOGO_LAYERS - 1} ? 1 : 0;
  vUv = vec2(q.x, -q.y) * 0.5 + 0.5;
  vec3 p = vec3(q, (layer * 2.0 - 1.0) * ${LOGO_DEPTH});
  gl_Position = place(uTurn * p * uSize + uAt);
}`;

const LOGO_FS = `${COMMON}
in vec2 vUv;
flat in int vFace;
uniform sampler2D uLogo;
uniform mat3 uTurn;
uniform float uAppear;
uniform float uLift;
uniform float uDepth;
uniform vec3 uPaper;
out vec4 outColor;
${BAYER}
float inside(vec2 uv) { return texture(uLogo, uv).a; }
void main() {
  vec4 tex = texture(uLogo, vUv);
  if (tex.a < 0.5) discard;
  vec2 cell = floor(gl_FragCoord.xy);
  if (threshold(cell.yx + vec2(1.0, 2.0)) >= uAppear) discard;
  vec3 n = vec3(0.0, 0.0, 1.0);
  float albedo = tex.r;
  if (vFace == 0) {
    float e = 3.0 / 256.0;
    vec2 slope = vec2(inside(vUv - vec2(e, 0.0)) - inside(vUv + vec2(e, 0.0)),
                      inside(vUv + vec2(0.0, e)) - inside(vUv - vec2(0.0, e)));
    n = normalize(vec3(slope, 0.05));
    albedo = 0.5;
  }
  n = uTurn * n;
  float key = max(0.0, dot(n, normalize(vec3(-0.55, 0.62, 0.56))));
  float fill = max(0.0, dot(n, normalize(vec3(0.8, -0.1, 0.45))));
  float lum = albedo * (vFace == 1 ? 0.34 + 0.9 * key + 0.1 * fill : 0.02 + 0.8 * key);
  lum = lum * mix(0.62, 1.0, uDepth) + uLift * 0.16 * albedo;
  outColor = vec4(lum > threshold(cell) ? uPaper : vec3(0.0), 1.0);
}`;

const DOT_VS = `${COMMON}
layout(location=0) in vec3 aPos;
layout(location=1) in float aBody;
layout(location=2) in float aSize;
uniform mat3 uRot;
uniform float uSide;      // +1 front, -1 behind, 0 the sky
uniform float uBright;    // the body whose track is picked out, or -1
uniform float uFocal;
${PROJECT}
flat out float vOn;
void main() {
  vec3 p = uRot * aPos;
  gl_PointSize = aSize;
  vOn = 1.0;
  if (uSide == 0.0) {
    // The sky: directions, far enough off that the zoom barely moves them
    if (p.z > -0.05) { gl_Position = vec4(2.0); return; }
    vec2 px = uView * 0.5 + vec2(p.x, -p.y) / -p.z * uFocal;
    vec2 ndc = px / uView * 2.0 - 1.0;
    gl_Position = vec4(ndc.x, -ndc.y, 0.99, 1.0);
    return;
  }
  if (p.z * uSide < 0.0) { gl_Position = vec4(2.0); return; }
  bool lit = abs(aBody - uBright) < 0.5;
  if (!lit && gl_VertexID % 3 != 0) { gl_Position = vec4(2.0); return; }
  gl_Position = place(p);
  gl_Position.z = 0.98;
}`;

const DOT_FS = `${COMMON}
flat in float vOn;
uniform float uAppear;
uniform vec3 uPaper;
out vec4 outColor;
${BAYER}
void main() {
  if (threshold(floor(gl_FragCoord.xy)) >= uAppear * vOn) discard;
  outColor = vec4(uPaper, 1.0);
}`;

/** Ink is black; paper is the lit phosphor */
const PAPER: V3 = [1, 1, 1];

/** Started, not waited for: whether it compiled comes out when it's linked */
function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('shader alloc failed');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  return shader;
}

/** (KHR_parallel_shader_compile) */
const COMPLETION_STATUS = 0x91b1;

class Program {
  readonly program: WebGLProgram;
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  private readonly shaders: WebGLShader[];

  constructor(
    private readonly gl: WebGL2RenderingContext,
    vs: string,
    fs: string,
  ) {
    const program = gl.createProgram();
    if (!program) throw new Error('program alloc failed');
    this.shaders = [compile(gl, gl.VERTEX_SHADER, vs), compile(gl, gl.FRAGMENT_SHADER, fs)];
    for (const s of this.shaders) gl.attachShader(program, s);
    gl.linkProgram(program);
    this.program = program;
  }

  /** The driver's done with it (where it can say: asking it anything else waits till it has) */
  linked(canSay: boolean): boolean {
    return !canSay || !!this.gl.getProgramParameter(this.program, COMPLETION_STATUS);
  }

  /** Throws if it's no good */
  check() {
    const { gl } = this;
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      const why = [...this.shaders.map((s) => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(this.program)];
      throw new Error(why.find(Boolean) ?? 'program link failed');
    }
    for (const s of this.shaders.splice(0)) gl.deleteShader(s);
  }

  u(name: string): WebGLUniformLocation | null {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.program, name));
    return this.at.get(name) ?? null;
  }
}

const columns = (m: M3) =>
  new Float32Array([
    m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2],
  ]);

/** Floats per dot: x, y, z, which body's track it's on, size */
export const DOT_STRIDE = 5;

export class OrbitRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly mesh: Program;
  private readonly dots: Program;
  private readonly logo: Program;
  private readonly logoVao: WebGLVertexArrayObject;
  private readonly logos = new Map<LogoId, WebGLTexture>();
  private readonly trail: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number };
  private readonly meshVao: WebGLVertexArrayObject;
  private readonly tracks: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number };
  private readonly sky: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number };
  private readonly meshBuffer: WebGLBuffer;
  private readonly canSay: boolean;
  /** there's nothing on the canvas */
  private blank = true;

  constructor(
    canvas: HTMLCanvasElement,
    /** Which half of the world this canvas draws: +1 in front, -1 behind */
    private readonly side: 1 | -1,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, depth: true });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;
    this.canSay = !!gl.getExtension('KHR_parallel_shader_compile');
    this.mesh = new Program(gl, MESH_VS, MESH_FS);
    this.dots = new Program(gl, DOT_VS, DOT_FS);
    this.logo = new Program(gl, LOGO_VS, LOGO_FS);
    this.logoVao = gl.createVertexArray()!;

    this.meshVao = gl.createVertexArray()!;
    this.meshBuffer = gl.createBuffer()!;
    gl.bindVertexArray(this.meshVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshBuffer);
    const stride = MESH_STRIDE * 4;
    [[0, 3, 0], [1, 3, 12], [2, 1, 24]].forEach(([loc, n, off]) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, off);
    });

    const dotBuffer = () => {
      const vao = gl.createVertexArray()!;
      const buffer = gl.createBuffer()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      [[0, 3, 0], [1, 1, 12], [2, 1, 16]].forEach(([loc, n, off]) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, n, gl.FLOAT, false, DOT_STRIDE * 4, off);
      });
      return { vao, buffer, count: 0 };
    };
    this.tracks = dotBuffer();
    this.sky = dotBuffer();
    this.trail = dotBuffer();
    gl.bindVertexArray(null);
  }

  /** The shaders are in: time to `load` */
  get ready(): boolean {
    return [this.mesh, this.dots, this.logo].every((p) => p.linked(this.canSay));
  }
  /** What's drawn, handed over: after this it can draw */
  load() {
    for (const p of [this.mesh, this.dots, this.logo]) p.check();
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, meshAtlas().data, gl.STATIC_DRAW);
  }

  private cell = 1;

  /** `cell` is how many CSS px each canvas pixel covers */
  resize(w: number, h: number, cell: number) {
    this.cell = cell;
    const canvas = this.gl.canvas;
    const cw = Math.max(1, Math.ceil(w / cell));
    const ch = Math.max(1, Math.ceil(h / cell));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
  }

  setLogo(id: LogoId, image: ImageData) {
    const { gl } = this;
    const tex = this.logos.get(id) ?? gl.createTexture()!;
    this.logos.set(id, tex);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private fillDots(target: { buffer: WebGLBuffer; count: number }, data: Float32Array) {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    target.count = data.length / DOT_STRIDE;
  }

  setTracks(data: Float32Array) {
    this.fillDots(this.tracks, data);
  }

  setSky(data: Float32Array) {
    this.fillDots(this.sky, data);
  }

  draw(
    cam: OrbitCamera,
    rot: M3,
    identity: M3,
    bodies: OrbitDraw[],
    /** Dots left behind by what's falling in, already in view space */
    trail: Float32Array,
    opts: { appear: number; tracks: number; bright: number; focal: number; reach: number },
  ) {
    const { gl, mesh, dots, logo } = this;
    const { width, height } = gl.canvas;
    this.blank = false;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (opts.appear <= 0) return;
    // The canvas is rounded up to whole cells, so the view it covers is too.
    const vw = width * this.cell;
    const vh = height * this.cell;

    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(dots.program);
    gl.uniform3f(dots.u('uCam'), cam.k, cam.cx, cam.cy);
    gl.uniform2f(dots.u('uView'), vw, vh);
    gl.uniformMatrix3fv(dots.u('uRot'), false, columns(rot));
    gl.uniform1f(dots.u('uFocal'), opts.focal);
    gl.uniform1f(dots.u('uAppear'), opts.appear);
    gl.uniform1f(dots.u('uBright'), opts.bright);
    gl.uniform3f(dots.u('uPaper'), ...PAPER);
    if (this.side < 0 && this.sky.count) {
      gl.uniform1f(dots.u('uSide'), 0);
      gl.bindVertexArray(this.sky.vao);
      gl.drawArrays(gl.POINTS, 0, this.sky.count);
    }
    if (trail.length) {
      this.fillDots(this.trail, trail);
      gl.uniform1f(dots.u('uSide'), this.side);
      gl.uniform1f(dots.u('uBright'), -9);
      gl.uniformMatrix3fv(dots.u('uRot'), false, columns(identity));
      gl.bindVertexArray(this.trail.vao);
      gl.drawArrays(gl.POINTS, 0, this.trail.count);
      gl.uniform1f(dots.u('uBright'), opts.bright);
      gl.uniformMatrix3fv(dots.u('uRot'), false, columns(rot));
    }
    if (this.tracks.count && opts.tracks > 0) {
      gl.uniform1f(dots.u('uAppear'), opts.tracks);
      gl.uniform1f(dots.u('uSide'), this.side);
      gl.bindVertexArray(this.tracks.vao);
      gl.drawArrays(gl.POINTS, 0, this.tracks.count);
    }

    const { ranges } = meshAtlas();
    for (const kind of ['mesh', 'logo'] as const) {
      const prog = kind === 'mesh' ? mesh : logo;
      gl.useProgram(prog.program);
      gl.bindVertexArray(kind === 'mesh' ? this.meshVao : this.logoVao);
      gl.uniform3f(prog.u('uCam'), cam.k, cam.cx, cam.cy);
      gl.uniform2f(prog.u('uView'), vw, vh);
      gl.uniform1f(prog.u('uAppear'), opts.appear);
      gl.uniform3f(prog.u('uPaper'), ...PAPER);
      for (const b of bodies) {
        if (b.shape.kind !== kind || (b.at[2] >= 0 ? 1 : -1) !== this.side) continue;
        gl.uniformMatrix3fv(prog.u('uTurn'), false, columns(b.turn));
        gl.uniform3f(prog.u('uAt'), ...b.at);
        gl.uniform1f(prog.u('uSize'), b.size);
        gl.uniform1f(prog.u('uLift'), b.lift);
        gl.uniform1f(prog.u('uDepth'), Math.min(1, Math.max(0, 0.5 + b.at[2] / (2 * opts.reach))));
        if (b.shape.kind === 'mesh') {
          const { id } = b.shape;
          gl.uniform1i(prog.u('uPaint'), id === 'volleyball' ? 1 : id === 'shoe' ? 2 : 0);
          gl.drawArrays(gl.TRIANGLES, ranges[id].first, ranges[id].count);
        } else {
          const tex = this.logos.get(b.shape.id);
          if (!tex) continue;
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.uniform1i(prog.u('uLogo'), 0);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, LOGO_LAYERS);
        }
      }
    }
    gl.bindVertexArray(null);
  }

  /** Nothing to draw: the canvas emptied, once */
  wipe() {
    if (this.blank) return;
    this.blank = true;
    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT | this.gl.DEPTH_BUFFER_BIT);
  }

  /** Frees what it made. The context is left alone, since the same canvas may
      be handed straight to a new renderer (React's strict mode does this). */
  dispose() {
    const { gl } = this;
    gl.deleteProgram(this.mesh.program);
    gl.deleteProgram(this.dots.program);
    gl.deleteProgram(this.logo.program);
    gl.deleteVertexArray(this.logoVao);
    this.logos.forEach((tex) => gl.deleteTexture(tex));
    gl.deleteBuffer(this.meshBuffer);
    gl.deleteVertexArray(this.meshVao);
    for (const d of [this.tracks, this.sky, this.trail]) {
      gl.deleteBuffer(d.buffer);
      gl.deleteVertexArray(d.vao);
    }
  }
}
