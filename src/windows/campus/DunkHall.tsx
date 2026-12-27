/* DunkHall — where the dunk contest's held: a hall with a few thousand
   people round a polished floor, a scoreboard hung over it, spotlights, lit
   boards, and the judges at their table. It's there while a contest is
   (contest.ts), on whichever court you started it, with the campus not
   drawn at all; and gone after.

   What's in it is hallModels.ts's, the crowd is bowl.ts's, and moved by the
   same mood as makes their noise (stands.ts). The floor's mirrored: whoever's
   on it, the basket and the lights are drawn again from under it, and that's
   laid into its shine.

   In the hall's frame: x across, y up, z out from under the rim. */

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { boards, boardTexture, crowdUniforms, fans, fansMaterial, FLASH_FRAG, FLASH_VERT, flashes, paper, PAPER_FRAG, PAPER_VERT, rng, stepsMaterial, Terraces, wayRound, type Spot } from './bowl';
import { arena } from './arena';
import { cardUp, contest, dunkerNow, faceNow, needed, stage, subscribeContest, totalNow } from './contest';
import { propOf } from './contestJudge';
import { DUNKS } from './dunks';
import { GOOD, type Hall } from './contestDunk';
import type { View } from './contestShow';
import { buildBasket, buildBoard, buildDrone, buildFloor, buildProps, buildTable } from './hallModels';
import { stands } from './stands';

/* --- The bowl ------------------------------------------------------------------------------------------ */

const AROUND = { behind: 7.2, half: 12.4, far: 30, corner: 5 };
const ROUND = wayRound(AROUND);
const DEEP = 0.84;
const RISE = 0.44;
const FIRST = 0.95;
const ROWS = 19;
const TOP = FIRST + RISE * ROWS;
const BACK = DEEP * ROWS;
const CEILING = 17.5;

function terraces(): THREE.BufferGeometry {
  const t = new Terraces(ROUND);
  t.strip(-0.3, -0.2, -0.3, FIRST + 0.45, 0, 1, '#15161c');
  t.strip(-0.3, FIRST + 0.45, 0, FIRST + 0.45, 1, 0, '#5c626d');
  for (let i = 0; i < ROWS; i++) {
    const y = FIRST + RISE * i;
    t.strip(DEEP * i, y, DEEP * (i + 1), y, 1, 0, i % 2 ? '#40444e' : '#4a4e59');
    t.strip(DEEP * (i + 1), y, DEEP * (i + 1), y + RISE, 0, 1, '#5e1020');
  }
  // the boxes over the back of it, and the dark up to the roof
  t.strip(BACK, TOP, BACK, TOP + 0.9, 0, 1, '#17181e');
  t.strip(BACK, TOP + 0.9, BACK + 1.6, TOP + 0.9, 1, 0, '#2a2c34');
  t.strip(BACK + 1.6, TOP + 3, BACK - 0.6, TOP + 3.1, -1, 0, '#111217');
  t.strip(BACK - 0.6, TOP + 3.1, BACK - 0.6, TOP + 3.9, 0, 1, '#111217');
  t.strip(BACK - 0.6, TOP + 3.9, BACK - 0.6, CEILING + 0.5, 0, 1, '#0b0c10');
  return t.geometry();
}

/** Somebody in every seat, near enough: none in the aisles */
function seats(gap: number, rand: () => number): Spot[] {
  const out: Spot[] = [];
  const look = (x: number, z: number) => Math.atan2(-x, 3 - z);
  for (let i = 0; i < ROWS; i++)
    for (let l = 0.4 + rand() * gap; l < ROUND.length - 0.3; l += gap * (0.9 + 0.2 * rand())) {
      if (l % 14 < 0.9 || rand() < 0.03) continue;
      const [x, z] = ROUND.along(l, DEEP * (i + 0.55));
      out.push({ x, y: FIRST + RISE * i, z, yaw: look(x, z) + (rand() - 0.5) * 0.25, them: false });
    }
  return out;
}
const SHIRTS = ['#c41230', '#a50f28', '#1b1c22', '#1b1c22', '#2a2f3b', '#e9e6df', '#7c7f86', '#1b3a78', '#f2c14a', '#3a2a55', '#0f5f56'];

/** The boxes at the back: one lit room after another, and whoever's in them */
function boxesTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b0b0e';
  g.fillRect(0, 0, 1024, 192);
  const rand = rng(5);
  for (let i = 0; i < 4; i++) {
    const x = i * 256 + 8;
    const warm = g.createLinearGradient(0, 14, 0, 178);
    warm.addColorStop(0, '#c98f4a');
    warm.addColorStop(0.35, '#7a5228');
    warm.addColorStop(1, '#2a1c10');
    g.fillStyle = warm;
    g.fillRect(x, 14, 240, 164);
    g.fillStyle = '#140d08';
    for (let k = 0; k < 5; k++) {
      const px = x + 22 + k * 46 + rand() * 14;
      const h = 74 + rand() * 18;
      g.beginPath();
      g.arc(px, 178 - h, 9, 0, 7);
      g.fill();
      g.fillRect(px - 14, 178 - h + 11, 28, h);
    }
    g.fillStyle = 'rgba(255,255,255,0.07)';
    g.fillRect(x, 120, 240, 58);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/* --- The lights -------------------------------------------------------------------------------------------- */

const BEAMS = 12;
const BEAM_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vTo;
varying float vDown;
void main() {
  vDown = 1.0 - uv.y;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vTo = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const BEAM_FRAG = /* glsl */ `
uniform vec3 uColour;
uniform float uHow;
varying vec3 vN;
varying vec3 vTo;
varying float vDown;
void main() {
  // (thickest seen through its middle, and thinning out on the way down)
  float through = pow(abs(dot(normalize(vN), normalize(vTo))), 2.2);
  float a = through * pow(1.0 - vDown, 1.2) * smoothstep(0.0, 0.03, vDown) * uHow * 0.5;
  gl_FragColor = vec4(uColour * a, a);
  #include <colorspace_fragment>
}`;

/* --- The shine on the floor ----------------------------------------------------------------------------------- */

/** What's over the floor, drawn from under it, for the floor to have in it */
class Shine {
  readonly target: THREE.WebGLRenderTarget;
  readonly uniforms = { uMirror: { value: null as THREE.Texture | null }, uMirrorAt: { value: new THREE.Matrix4() }, uGloss: { value: 0 }, uTexel: { value: new THREE.Vector2() } };
  private readonly eye = new THREE.PerspectiveCamera();
  private readonly p = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly q = new THREE.Matrix4();
  private busy = false;
  constructor(
    private readonly y: number,
    size: number,
    private readonly away: THREE.Object3D[],
  ) {
    this.target = new THREE.WebGLRenderTarget(size, Math.round(size * 0.625), { type: THREE.HalfFloatType });
    this.uniforms.uMirror.value = this.target.texture;
    this.uniforms.uTexel.value.set(1 / this.target.width, 1 / this.target.height);
  }
  /** a floor's material, given it */
  on = (m: THREE.MeshStandardMaterial) => {
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uMirrorAt;\nvarying vec4 vMirror;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvMirror = uMirrorAt * modelMatrix * vec4(transformed, 1.0);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uMirror;\nuniform float uGloss;\nuniform vec2 uTexel;\nvarying vec4 vMirror;')
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
          if (uGloss > 0.0) {
            vec2 at = vMirror.xy / vMirror.w;
            // (a floor's not a mirror: smeared, more up and down than across)
            vec3 seen = vec3(0.0);
            float all = 0.0;
            for (int i = -2; i <= 2; i++) for (int j = -3; j <= 3; j++) {
              float w = exp(-float(i * i) * 0.35 - float(j * j) * 0.16);
              seen += min(texture2D(uMirror, at + vec2(float(i), float(j) * 1.7) * uTexel * 1.6).rgb, vec3(3.0)) * w;
              all += w;
            }
            float edge = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
            outgoingLight += seen / all * uGloss * (0.1 + 0.62 * edge);
          }
          #include <opaque_fragment>`,
        );
    };
    m.customProgramCacheKey = () => 'hall-floor';
  };
  draw(gl: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    if (this.busy || !cam.isPerspectiveCamera) return;
    this.busy = true;
    const { eye, p, to, q, y } = this;
    cam.updateMatrixWorld();
    p.setFromMatrixPosition(cam.matrixWorld);
    cam.getWorldDirection(to);
    eye.position.set(p.x, 2 * y - p.y, p.z);
    eye.up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    eye.up.y *= -1;
    eye.lookAt(p.x + to.x, 2 * y - (p.y + to.y), p.z + to.z);
    eye.near = cam.near;
    eye.far = cam.far;
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(cam.projectionMatrix);
    this.uniforms.uMirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(q.copy(eye.matrixWorld).invert());
    const shown = this.away.map((o) => o.visible);
    for (const o of this.away) o.visible = false;
    const [was, shadows, xr, tone] = [gl.getRenderTarget(), gl.shadowMap.autoUpdate, gl.xr.enabled, gl.toneMapping];
    gl.shadowMap.autoUpdate = false;
    gl.xr.enabled = false;
    gl.toneMapping = THREE.NoToneMapping;
    gl.setRenderTarget(this.target);
    gl.state.buffers.depth.setMask(true);
    gl.clear();
    gl.render(scene, eye);
    gl.setRenderTarget(was);
    gl.shadowMap.autoUpdate = shadows;
    gl.xr.enabled = xr;
    gl.toneMapping = tone;
    this.away.forEach((o, i) => (o.visible = shown[i]));
    this.busy = false;
  }
}

/** What shiny things in here have in them: a dark room, and the lamps over it */
function roomLight(gl: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const room = new THREE.Scene();
  room.background = new THREE.Color('#0d0e13');
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 13.4, 12.4) });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.18, 0.3), side: THREE.DoubleSide });
  const box = new THREE.BoxGeometry(3.4, 0.1, 1);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const m = new THREE.Mesh(box, lamp);
    m.position.set(Math.cos(a) * 9, 11, Math.sin(a) * 9);
    m.lookAt(0, 0, 0);
    room.add(m);
  }
  const ring = new THREE.CylinderGeometry(16, 16, 1.4, 32, 1, true);
  const band = new THREE.Mesh(ring, glow);
  band.position.y = 0.6;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#7a5a34' }));
  floor.position.y = -1.6;
  room.add(band, floor);
  const pm = new THREE.PMREMGenerator(gl);
  const out = pm.fromScene(room, 0.03, 0.1, 100);
  pm.dispose();
  for (const g of [box, ring, floor.geometry]) g.dispose();
  for (const m of [lamp, glow, floor.material]) m.dispose();
  return out;
}

/* --- The scoreboard ----------------------------------------------------------------------------------------------- */

const HEAVY = 'Impact, "Arial Black", "Arial Narrow", sans-serif';
const FONT = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';
function paintBoard(g: CanvasRenderingContext2D, w: number, h: number) {
  const { phase, round, practice, field, dunkers, score, plan, go, clock } = contest;
  const back = g.createLinearGradient(0, 0, 0, h);
  back.addColorStop(0, '#1a0a10');
  back.addColorStop(1, '#07070b');
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#c41230';
  g.fillRect(0, 0, w, 74);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 46px ${HEAVY}`;
  g.fillText(practice ? 'DUNK PRACTICE' : round === 1 ? 'SLAM DUNK CONTEST · ROUND ONE' : round === 2 ? 'SLAM DUNK CONTEST · FINAL' : 'DUNK-OFF', w / 2, 40, w - 40);
  if (phase === 'intro' || phase === 'over') {
    g.font = `900 150px ${HEAVY}`;
    const won = contest.winner !== null && phase === 'over' ? dunkers[contest.winner].name : null;
    g.fillText(won ?? 'SLAM DUNK', w / 2, won ? 330 : 250, w - 80);
    g.fillStyle = '#f2c14a';
    g.font = `900 ${won ? 76 : 120}px ${HEAVY}`;
    g.fillText(won ? 'CHAMPION' : 'CONTEST', w / 2, won ? 180 : 400, w - 80);
    return;
  }
  const d = phase === 'faces' ? faceNow() : dunkerNow();
  g.textAlign = 'left';
  g.font = `900 92px ${HEAVY}`;
  g.fillText(d.name, 46, 152, 640);
  g.font = `600 38px ${FONT}`;
  g.fillStyle = '#c9ccd4';
  g.fillText(phase === 'faces' ? d.about : `${DUNKS[plan.dunk].name}${plan.prop === 'none' ? '' : ` · ${propOf(plan.prop).name}`}`, 48, 226, 660);
  g.textAlign = 'right';
  if (score !== null) {
    g.fillStyle = score >= 50 ? '#f2c14a' : '#ffffff';
    g.font = `900 170px ${HEAVY}`;
    g.fillText(score.toFixed(1), w - 40, 176, 300);
  } else if (!practice && d.you) {
    g.fillStyle = clock < 15 ? '#ff4a3a' : '#ffffff';
    g.font = `900 120px ${HEAVY}`;
    g.fillText(`${Math.floor(Math.ceil(clock) / 60)}:${String(Math.ceil(clock) % 60).padStart(2, '0')}`, w - 40, 150, 300);
    g.font = `600 36px ${FONT}`;
    g.fillStyle = '#c9ccd4';
    g.fillText(`Go ${go} of 3`, w - 44, 226);
  }
  if (practice) return;
  // how they all stand
  const ranked = field.map((i) => dunkers[i]).sort((a, b) => totalNow(b) - totalNow(a));
  ranked.forEach((r, i) => {
    const y = 292 + i * 68;
    g.fillStyle = r === d ? 'rgba(196,18,48,0.55)' : 'rgba(255,255,255,0.07)';
    g.fillRect(36, y - 30, w - 72, 60);
    g.fillStyle = r.you ? '#ffd9a0' : '#ffffff';
    g.textAlign = 'left';
    g.font = `800 42px ${FONT}`;
    g.fillText(r.name, 58, y + 2, 460);
    g.textAlign = 'right';
    g.fillStyle = '#c9ccd4';
    g.font = `600 36px ${FONT}`;
    g.fillText(r.scores[round - 1].map((s) => s.toFixed(1)).join('   ') || '–', w - 260, y + 2, 300);
    g.fillStyle = '#ffffff';
    g.font = `900 46px ${HEAVY}`;
    g.fillText(r.scores[round - 1].length ? totalNow(r).toFixed(1) : '', w - 58, y + 2);
  });
}

/* --- Putting it there ------------------------------------------------------------------------------------------------ */

type Props = { /** black and white (the classic look): the crowd's kept well down, or there's no telling who's in front of it */ modern: boolean; /** 0 … 1: how much of a crowd there's room for */ full: number; /** how fine the floor's mirror is (px across; 0: none) */ gloss: number; /** reduced motion: no cameras going off, nothing flickering */ still: boolean };

export function DunkHall(props: Props) {
  const hall = useSyncExternalStore(subscribeContest, () => (contest.on ? stage.hall : null));
  return hall ? <Inside key={`${hall.x} ${hall.z}`} hall={hall} {...props} /> : null;
}

/** the views that are of somebody, near to */
const NEAR = new Set<View>(['face', 'after', 'judges', 'cup']);

const aim = new THREE.Vector3();
const from = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

function Inside({ hall, modern, full, gloss, still }: Props & { hall: Hall }) {
  const { gl, scene } = useThree();
  const kit = useMemo(() => {
    const rand = rng(23);
    const root = new THREE.Group();
    root.position.set(hall.x, hall.y, hall.z);
    root.rotation.y = Math.atan2(hall.nx, hall.nz);
    const own = crowdUniforms();
    const bits: { dispose: () => void }[] = [];
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const o = new THREE.Mesh(g, m);
      o.frustumCulled = false;
      bits.push(g, m);
      return o;
    };

    const steps = mesh(terraces(), stepsMaterial(own));
    const people = seats(0.56 / Math.max(0.4, full), rand);
    const crowd = fans(people, SHIRTS, SHIRTS, rand, fansMaterial(own));
    bits.push(crowd.geometry, crowd.material as THREE.Material);
    root.add(steps, crowd);
    const roof = mesh(new THREE.PlaneGeometry(90, 90).rotateX(Math.PI / 2).translate(0, CEILING, 10), new THREE.MeshBasicMaterial({ color: '#050609' }));
    root.add(roof);

    // the boxes, lit; and the boards: along the front, and round the top
    const windows = boxesTexture();
    bits.push(windows);
    root.add(mesh(boards(ROUND, BACK + 1.55, TOP + 0.85, TOP + 3.05, 11, undefined, true), new THREE.MeshBasicMaterial({ map: windows })));
    const says = boardTexture(['SLAM DUNK CONTEST', 'CARNEGIE MELLON', 'andyxu.dev', 'MY HEART IS IN THE WORK', 'TARTANS'], ['#c41230', '#17181d', '#7a0b1e', '#17181d', '#1b3a78']);
    const loud = boardTexture(Array.from({ length: 10 }, (_, i) => (i % 2 ? 'SLAM!' : 'DUNK!')), ['#c41230', '#f8f8f6']);
    const gold = boardTexture(Array.from({ length: 10 }, (_, i) => (i % 2 ? 'PERFECT' : '50')), ['#f2c14a', '#17181d']);
    bits.push(says, loud, gold);
    const lit = new THREE.MeshBasicMaterial({ map: says, side: THREE.DoubleSide, toneMapped: false });
    const ribbon = mesh(boards(ROUND, -0.34, 0.12, 0.98, 30, undefined, true), lit);
    const upper = mesh(boards(ROUND, BACK - 0.65, TOP + 3.12, TOP + 3.86, 27, undefined, true), lit);
    root.add(ribbon, upper);

    // the floor, the basket, the table
    const beams = new THREE.Group();
    /** what's not in the floor's shine: the floor, and what's too far off, or only light */
    const away: THREE.Object3D[] = [];
    const shine = new Shine(hall.y, Math.max(16, gloss), away);
    shine.uniforms.uGloss.value = gloss ? 1 : 0;
    const floor = buildFloor(AROUND.half, AROUND.behind, AROUND.far, shine.on);
    const basket = buildBasket();
    const table = buildTable();
    const props = buildProps();
    const drone = buildDrone();
    const over = buildBoard();
    over.root.position.set(0, 12.2, 13.5);
    root.add(floor.root, basket.root, table.root, over.root);
    const world = new THREE.Group();
    world.add(props.root, drone.root);

    // the lamps up in the roof, and the light coming down from them
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.8, 4.4), toneMapped: false });
    const truss = new THREE.MeshStandardMaterial({ color: '#1c1e25', roughness: 0.5, metalness: 0.6 });
    bits.push(lamp, truss);
    const cone = new THREE.CylinderGeometry(0.14, 1.5, 1, 28, 1, true).translate(0, -0.5, 0);
    const disc = new THREE.CircleGeometry(0.165, 20).rotateX(Math.PI / 2).translate(0, -0.045, 0);
    const can = new THREE.CylinderGeometry(0.2, 0.17, 0.42, 14).translate(0, 0.18, 0);
    bits.push(cone, disc, can);
    // …and the two that really light whoever's up: one from the camera's side, so there's a face to see, and one from
    // behind, to stand them out against the dark
    const [front, behind] = ['#fff4e2', '#cfe0ff'].map((colour) => {
      const l = new THREE.SpotLight(colour, 0, 0, 0.3, 0.9, 0);
      world.add(l, l.target);
      return l;
    });

    const spots = Array.from({ length: BEAMS }, (_, i) => {
      const a = ((i + 0.5) / BEAMS) * Math.PI * 2;
      const g = new THREE.Group();
      g.position.set(Math.cos(a) * 11.5, 14.6, 6 + Math.sin(a) * 13);
      const uniforms = { uColour: { value: new THREE.Color('#fff1da') }, uHow: { value: 0.42 } };
      const light = new THREE.ShaderMaterial({ vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      bits.push(light);
      const beam = new THREE.Mesh(cone, light);
      beam.renderOrder = 4;
      beam.frustumCulled = false;
      g.add(beam, new THREE.Mesh(disc, lamp), new THREE.Mesh(can, truss));
      beams.add(g);
      return { g, beam, uniforms, a };
    });
    root.add(beams);
    for (const [x, z, w, l] of [[-11.5, 6, 0.3, 27], [11.5, 6, 0.3, 27], [0, -7.4, 23, 0.3], [0, 19.4, 23, 0.3]]) {
      const g = new THREE.BoxGeometry(w, 0.3, l).translate(x, 15.1, z);
      bits.push(g);
      root.add(new THREE.Mesh(g, truss));
    }

    // cameras going off, and the paper
    const flash = new THREE.Points(flashes(people, 260, rand), new THREE.ShaderMaterial({ vertexShader: FLASH_VERT, fragmentShader: FLASH_FRAG, uniforms: own, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    bits.push(flash.geometry, flash.material as THREE.Material);
    flash.frustumCulled = false;
    const tape = mesh(paper(Math.round(2200 * Math.max(0.5, full)), rand), new THREE.ShaderMaterial({ vertexShader: PAPER_VERT, fragmentShader: PAPER_FRAG, uniforms: own, side: THREE.DoubleSide }));
    root.add(flash, tape);

    // where to go up from: a strip across the run, brightest in the middle of it
    const mark = new THREE.Group();
    const strip = (deep: number, colour: string, opacity: number, y: number) => {
      const g = new THREE.PlaneGeometry(1.9, deep).rotateX(-Math.PI / 2);
      const m = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false, toneMapped: false });
      bits.push(g, m);
      const o = new THREE.Mesh(g, m);
      o.position.y = y;
      o.renderOrder = 3;
      mark.add(o);
      return m;
    };
    strip(GOOD * 2, '#1fd07a', 0.36, 0.02);
    const sweet = strip(0.42, '#5dffb0', 0.9, 0.024);
    world.add(mark);

    away.push(floor.root, crowd, flash, tape, mark);
    return { root, world, own, says, loud, gold, lit, shine, floor, basket, table, props, drone, over, front, behind, spots, flash, tape, mark, sweet, crowd, steps, bits };
  }, [hall, full, gloss]);
  useEffect(
    () => () => {
      for (const b of kit.bits) b.dispose();
      for (const b of [kit.floor, kit.basket, kit.table, kit.props, kit.drone, kit.over]) b.dispose();
      kit.shine.target.dispose();
    },
    [kit],
  );
  // (what's shiny has this room in it, not the sky outside)
  useEffect(() => {
    const was = scene.environment;
    const rt = roomLight(gl);
    scene.environment = rt.texture;
    return () => {
      scene.environment = was;
      rt.dispose();
    };
  }, [gl, scene]);

  const clock = useRef(0);
  const dim = useRef(1);
  const wasNear = useRef(false);
  const painted = useRef('');
  const prop = useRef({ id: '', t: 0 });
  const bar = useRef<THREE.Vector3 | null>(null);
  useFrame(({ camera, size, viewport }, delta) => {
    const dt = Math.min(delta, 0.05);
    clock.current += dt;
    const t = clock.current;
    const { own, basket, table, lit, over, drone, props, mark, sweet, spots, tape, flash } = kit;

    /* the crowd */
    const { joy, woe } = stands;
    own.uT.value = t;
    own.uFeel.value.set(joy.us, joy.them, woe.us, woe.them);
    own.uAll.value.set(stands.tense, stands.chant, stands.jeer);
    own.uFlash.value = Math.min(1, stands.flash + (contest.phase === 'run' ? 0.25 : 0));
    own.uGo.value = joy.us;
    own.uTape.value = stage.tape;
    own.uHigh.value = size.height * viewport.dpr;
    own.uDay.value = 0.95;
    // (the lights are down on them, and come up a little as it goes off)
    const up = contest.phase === 'over' ? 0.6 : joy.us * 0.5;
    // (and lower still behind somebody's face, so it's them you see)
    const near = NEAR.has(contest.view);
    dim.current += ((near ? 0.4 : 1) - dim.current) * (near === wasNear.current ? Math.min(1, dt * 6) : 1);
    wasNear.current = near;
    const down = modern ? dim.current : dim.current * 0.22;
    own.uDim.value = (0.5 + 0.3 * up) * down;
    own.uLit.value = (0.06 + 0.06 * up) * down;
    flash.visible = !still;
    tape.visible = stage.tape >= 0;

    /* the boards */
    const perfect = contest.score === 50;
    const slam = joy.us > 0.45 && contest.made && (contest.phase === 'run' || contest.phase === 'after');
    const map = perfect ? kit.gold : slam ? kit.loud : kit.says;
    if (lit.map !== map) lit.map = map;
    map.offset.x = still ? 0 : perfect || slam ? Math.floor(t * 3) * 0.1 : t * 0.018;

    /* the basket: the rim gives and springs, the board shakes, the net goes with the ball */
    const { rattle, hang } = stage;
    const shiver = rattle * Math.sin(t * 46);
    basket.hinge.rotation.x = 0.13 * hang + 0.16 * rattle * Math.max(0, Math.cos(t * 31)) + 0.02 * shiver;
    basket.board.position.x = 0.012 * shiver;
    basket.board.rotation.x = 0.012 * shiver;
    basket.net.uThrough.value = stage.through;
    basket.net.uThrough2.value = stage.through2;
    basket.net.uSwing.value = rattle * Math.sin(t * 9) + hang * Math.sin(t * 5);
    const since = stage.through;
    basket.edge.color.setRGB(...((since >= 0 && since < 1.1 ? [3.2, 0.25, 0.35] : [0.24, 0.04, 0.06]) as [number, number, number]));

    /* the cards */
    for (let i = 0; i < 5; i++) table.card(i, cardUp(i), contest.cards[i] ?? 40);

    /* what's in the lane: up out of the floor as it's chosen */
    if (prop.current.id !== stage.prop) prop.current = { id: stage.prop, t: 0 };
    prop.current.t += dt;
    props.show(stage.prop);
    props.root.position.set(stage.propX, hall.y, stage.propZ);
    props.root.rotation.y = stage.propYaw;
    const grown = still ? 1 : 1 - Math.pow(1 - Math.min(1, prop.current.t / 0.32), 3);
    props.root.scale.setScalar(0.7 + 0.3 * grown);
    // (caught by a foot on the way over: the bar's down, the motorcycle's over, and anything heavier shudders)
    const hit = stage.propHit;
    const home = (bar.current ??= props.bar.position.clone());
    const drop = hit > 0 ? 4.9 * hit * hit : 0;
    props.bar.position.set(home.x, Math.max(0.06, home.y - drop), home.z - (hit > 0 ? Math.min(0.5, hit * 0.9) : 0));
    props.bar.rotation.x = hit > 0 ? -Math.min(1, hit * 2) * 0.5 : 0;
    const over_ = hit > 0 && stage.prop === 'bike' ? 1.32 * Math.min(1, (hit / 0.55) ** 2) - 0.12 * Math.max(0, Math.sin((hit - 0.55) * 14)) * Math.exp(-(hit - 0.55) * 6) * (hit > 0.55 ? 1 : 0) : 0;
    props.root.rotation.x = over_ - (hit > 0 && stage.prop !== 'bike' && stage.prop !== 'bar' ? 0.025 * Math.sin(hit * 38) * Math.exp(-hit * 5) : 0);

    drone.root.visible = stage.drone.on;
    if (stage.drone.on) {
      const { x, y, z, has } = stage.drone;
      drone.root.position.set(x, y - 0.2 + 0.02 * Math.sin(t * 5), z);
      drone.root.rotation.set(0.03 * Math.sin(t * 3.1), stage.propYaw, 0.03 * Math.sin(t * 2.3));
      drone.blades.forEach((b, i) => (b.rotation.y = t * (i % 2 ? 40 : -40)));
      for (const c of drone.claw) c.rotation.x = has ? 0 : -0.5;
    }

    mark.visible = stage.mark.on;
    if (stage.mark.on) {
      mark.position.set(stage.mark.x, hall.y, stage.mark.z);
      mark.rotation.y = stage.mark.yaw;
      sweet.opacity = 0.65 + (still ? 0.2 : 0.3 * Math.sin(t * 6));
    }

    /* the lights: round the hall to begin with, and at the end; on the dunker in between */
    const show = contest.phase === 'intro' || contest.phase === 'over' || contest.phase === 'final';
    const who = contest.phase === 'judges' ? null : scoutOf();
    spots.forEach((s, i) => {
      from.copy(s.g.position);
      if (show && !still) aim.set(Math.sin(t * 0.9 + s.a * 2) * 7, 0, 7 + Math.cos(t * 0.7 + s.a * 3) * 8);
      else if (who && i % 3 === 0) kit.root.worldToLocal(aim.set(who[0], who[1], who[2]));
      else aim.set(from.x * 0.34, 0, 3 + (from.z - 6) * 0.42);
      aim.sub(from);
      const long = aim.length();
      s.g.quaternion.slerp(quat.setFromUnitVectors(DOWN, aim.normalize()), show ? 1 : Math.min(1, dt * 6));
      s.beam.scale.set(1, long, 1);
      const colour = show ? (i % 2 ? '#ff2a4a' : '#fff1da') : perfect ? '#ffcf5a' : '#fff1da';
      s.uniforms.uColour.value.lerp(tint.set(colour), Math.min(1, dt * 5));
      const how = show ? 0.95 : who && i % 3 === 0 ? 0.8 : 0.42;
      s.uniforms.uHow.value += (how - s.uniforms.uHow.value) * Math.min(1, dt * 4);
    });

    /* and the pair that are lights */
    const face = lookedAt();
    const on = !!face && modern;
    for (const [l, side, high, how] of [[kit.front, 1, 3.4, 1.9], [kit.behind, -1, 4.6, 2.2]] as const) {
      l.intensity += ((on ? how : 0) - l.intensity) * Math.min(1, dt * 7);
      if (!face) continue;
      aim.set(...face);
      from.copy(camera.position).sub(aim).setY(0).normalize().multiplyScalar(side * 5.5);
      l.position.set(aim.x + from.x, hall.y + high, aim.z + from.z);
      l.target.position.copy(aim);
      l.target.updateMatrixWorld();
    }

    /* the scoreboard: again whenever it'd say something else */
    const now = `${contest.version} ${contest.practice ? '' : Math.ceil(contest.clock)} ${contest.phase === 'faces' ? faceNow().id : ''} ${needed()}`;
    if (now !== painted.current) {
      painted.current = now;
      over.paint(paintBoard);
    }
    if (gloss) kit.shine.draw(gl, scene, camera as THREE.PerspectiveCamera);
    // (once everyone's where they are)
  }, 0.5);

  return (
    <>
      <primitive object={kit.root} />
      <primitive object={kit.world} />
    </>
  );
}

/** …and whoever it is the camera's on, about the chest (the world's; null: nobody) */
function lookedAt(): [number, number, number] | null {
  const { phase } = contest;
  if (!contest.on || phase === 'intro' || phase === 'judges' || phase === 'table' || phase === 'final') return null;
  const id = phase === 'faces' ? faceNow().id : phase === 'over' ? contest.winner : dunkerNow().id;
  const who = contest.dunkers[id ?? 0]?.you ? arena.puppet : stage.cast.find((w) => w.kind === 'dunker' && w.n === id);
  return who ? [who.x, who.y + 1.2, who.z] : null;
}
const quat = new THREE.Quaternion();
const tint = new THREE.Color();
/** Where whoever's up is, to be lit (the world's; null: nobody is) */
function scoutOf(): [number, number, number] | null {
  const b = stage.balls[0];
  return b.on ? [b.x, b.y - 0.8, b.z] : null;
}
