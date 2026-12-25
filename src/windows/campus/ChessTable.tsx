/* ChessTable — a stone chess table on the Cut, by the Fence, with a seat at
   either side and someone always sat at the far one, chin in hand. Sit down
   opposite and you play them on the table itself, seen from overhead:
   click a piece, then where it goes (TableChess.tsx holds the game). A
   piece lifts off its square, goes over the others and comes down on its
   new one; what's taken is knocked off the board to lie beside it; a king
   in check rocks, and a king that's lost goes over (chessPlay.ts says
   where everything is, chessSeat.ts poses the two of you). With somebody
   else on campus to play (chessNet.ts) it's them who's sat there, and
   whoever's at the table the rest of the time has got up to let them; and
   while others are playing, it's their game you see on it (chessWatch.ts). */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHESS_SEAT as SEAT, CHESS_TABLE, CHESS_TOP, groundAt } from './world';
import { chessLive, publishChess } from '../../lib/chessLive';
import { playChessSound, type ChessSound } from '../../lib/sounds';
import { buildRunner, fitRig, poseFigure, SEAT_HIPS, type FigureRest, type RunnerAnim } from './runner';
import { HumanCrowd, loadHumans } from './humans';
import { PIECE_SCALE, SQUARE, TOP, attackerAt, boardOf, hopAt, shardAt, shardCount, squareAt, squareIndex, squareName, squareUnder, stepTable, tablePlay, takenOf, tiltLift, tippedKing, trayAt, victimAt, xf, type Xf } from './chessPlay';
import { poseAtTable, seated } from './chessSeat';
import { chessDuel } from './chessNet';
import { theirGame } from './chessWatch';
import { sim } from './sim';

/** The clip for a move, as the piece lands */
const landed = (name: string) => playChessSound(name as ChessSound);

/** Turned profiles (radius, height) for each piece, a club set's sizes */
const PROFILES: Record<string, [number, number][]> = {
  p: [
    [0.016, 0],
    [0.016, 0.006],
    [0.011, 0.01],
    [0.006, 0.022],
    [0.01, 0.026],
    [0.011, 0.033],
    [0.008, 0.04],
    [0, 0.042],
  ],
  r: [
    [0.018, 0],
    [0.018, 0.007],
    [0.013, 0.011],
    [0.011, 0.036],
    [0.015, 0.038],
    [0.015, 0.048],
    [0.011, 0.048],
    [0.011, 0.045],
    [0, 0.045],
  ],
  n: [
    [0.018, 0],
    [0.018, 0.007],
    [0.012, 0.012],
    [0.009, 0.03],
    [0.013, 0.04],
    [0.008, 0.052],
    [0, 0.054],
  ],
  b: [
    [0.018, 0],
    [0.018, 0.007],
    [0.012, 0.012],
    [0.007, 0.036],
    [0.011, 0.04],
    [0.009, 0.052],
    [0.004, 0.058],
    [0.003, 0.062],
    [0, 0.063],
  ],
  q: [
    [0.019, 0],
    [0.019, 0.008],
    [0.013, 0.013],
    [0.008, 0.045],
    [0.013, 0.05],
    [0.011, 0.062],
    [0.006, 0.066],
    [0.004, 0.07],
    [0, 0.071],
  ],
  k: [
    [0.019, 0],
    [0.019, 0.008],
    [0.013, 0.013],
    [0.008, 0.05],
    [0.013, 0.055],
    [0.011, 0.066],
    [0.004, 0.07],
    [0.003, 0.078],
    [0, 0.079],
  ],
};
/** how many of each a side could have (promotions included) */
const MOST: Record<string, number> = { p: 16, r: 6, n: 6, b: 6, q: 6, k: 2 };
const WHITE = new THREE.Color('#efe6d2');
const BLACK = new THREE.Color('#2b2520');

function pieceGeometry(kind: string): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(
    PROFILES[kind].map(([r, y]) => new THREE.Vector2(Math.max(0.0004, r), y)),
    16,
  );
  if (kind === 'n') {
    // a knight's head, leaning forward
    const head = new THREE.BoxGeometry(0.012, 0.022, 0.026);
    head.rotateX(-0.5);
    head.translate(0, 0.046, 0.006);
    return mergeGeometries([g.toNonIndexed(), head.toNonIndexed()]) ?? g;
  }
  if (kind === 'k') {
    // and the king's cross
    const bar = new THREE.BoxGeometry(0.004, 0.016, 0.004);
    bar.translate(0, 0.086, 0);
    const arm = new THREE.BoxGeometry(0.012, 0.004, 0.004);
    arm.translate(0, 0.088, 0);
    return mergeGeometries([g.toNonIndexed(), bar.toNonIndexed(), arm.toNonIndexed()]) ?? g;
  }
  return g;
}

function boardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  // a granite border round eight by eight squares
  g.fillStyle = '#4a4744';
  g.fillRect(0, 0, 256, 256);
  const cell = 28;
  const o = (256 - cell * 8) / 2;
  for (let r = 0; r < 8; r++)
    for (let f = 0; f < 8; f++) {
      g.fillStyle = (r + f) % 2 ? '#5f7f4c' : '#e9e0c8';
      g.fillRect(o + f * cell, o + r * cell, cell, cell);
    }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function ChessTable({ still = false }: { still?: boolean }) {
  const table = CHESS_TABLE;
  const built = useMemo(() => {
    const stone = new THREE.MeshStandardMaterial({
      color: '#a19d95',
      roughness: 0.85,
    });
    const board = new THREE.MeshStandardMaterial({
      map: boardTexture(),
      roughness: 0.6,
    });
    const piece = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.45,
    });
    const parts: THREE.BufferGeometry[] = [];
    const add = (g: THREE.BufferGeometry, x: number, y: number, z: number) => {
      g.translate(x, y, z);
      parts.push(g.index ? g.toNonIndexed() : g);
    };
    add(new THREE.CylinderGeometry(CHESS_TOP, CHESS_TOP, 0.07, 40), 0, TOP - 0.035, 0);
    add(new THREE.CylinderGeometry(0.11, 0.16, TOP - 0.1, 20), 0, (TOP - 0.1) / 2 + 0.04, 0);
    add(new THREE.CylinderGeometry(0.32, 0.36, 0.06, 28), 0, 0.03, 0);
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.2, 0.17, 0.46, 24), 0, 0.23, SEAT * s);
    const body = mergeGeometries(parts) ?? parts[0];
    const top = new THREE.PlaneGeometry(SQUARE * 8 * (256 / 224), SQUARE * 8 * (256 / 224));
    top.rotateX(-Math.PI / 2);
    top.translate(0, TOP + 0.001, 0);
    const pieces = Object.keys(PROFILES).map((kind) => {
      const m = new THREE.InstancedMesh(pieceGeometry(kind), piece, MOST[kind] * 2);
      m.castShadow = true;
      m.receiveShadow = true;
      m.count = 0;
      m.frustumCulled = false;
      return { kind, mesh: m };
    });
    // what a piece breaks into: little blocks of the same stuff
    const shardGeo = new THREE.BoxGeometry(1, 1, 1);
    const shards = new THREE.InstancedMesh(shardGeo, piece, 16);
    shards.count = 0;
    shards.frustumCulled = false;
    shards.castShadow = true;
    return {
      body,
      top,
      stone,
      board,
      pieces,
      shards,
      dispose() {
        body.dispose();
        top.dispose();
        stone.dispose();
        board.map?.dispose();
        board.dispose();
        piece.dispose();
        shardGeo.dispose();
        shards.dispose();
        for (const p of pieces) {
          p.mesh.geometry.dispose();
          p.mesh.dispose();
        }
      },
    };
  }, []);
  useEffect(() => () => built.dispose(), [built]);

  // the marks on the board: the last move's squares, the piece you've
  // picked up and where it can go, a king in check, the square under the pointer
  const marks = useMemo(() => {
    const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2);
    const mat = (opacity: number) => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity, depthWrite: false, toneMapped: false });
    const squares = new THREE.InstancedMesh(flat(new THREE.PlaneGeometry(SQUARE, SQUARE)), mat(0.5), 8);
    const dots = new THREE.InstancedMesh(flat(new THREE.CircleGeometry(SQUARE * 0.17, 20)), mat(0.42), 32);
    const rings = new THREE.InstancedMesh(flat(new THREE.RingGeometry(SQUARE * 0.36, SQUARE * 0.47, 28)), mat(0.5), 16);
    for (const m of [squares, dots, rings]) {
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = 2;
    }
    return {
      squares,
      dots,
      rings,
      dispose() {
        for (const m of [squares, dots, rings]) {
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
          m.dispose();
        }
      },
    };
  }, []);
  useEffect(() => () => marks.dispose(), [marks]);

  const group = useRef<THREE.Group>(null);
  const hover = useRef(-1);
  const drawn = useRef({ dirty: -1, marked: -1, marks: null as unknown, hover: -1, check: false });
  const tmp = useMemo(
    () => ({
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      q2: new THREE.Quaternion(),
      v: new THREE.Vector3(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      s: new THREE.Vector3(PIECE_SCALE, PIECE_SCALE, PIECE_SCALE),
      one: new THREE.Vector3(1, 1, 1),
      up: new THREE.Vector3(0, 1, 0),
      x: new THREE.Vector3(1, 0, 0),
      z: new THREE.Vector3(0, 0, 1),
      spot: { x: 0, y: 0, z: 0 },
      X: xf(),
      c: new THREE.Color(),
    }),
    [],
  );

  /** the square of the board a pointer's ray crosses, at half a piece's height (so a tall piece is picked by its middle, not the square behind its head); −1 off it */
  const squareOf = (ray: THREE.Ray) => {
    const g = group.current;
    if (!g) return -1;
    g.worldToLocal(tmp.a.copy(ray.origin));
    g.worldToLocal(tmp.b.copy(ray.origin).add(ray.direction));
    const dy = tmp.b.y - tmp.a.y;
    if (Math.abs(dy) < 1e-6) return -1;
    const k = (TOP + 0.03 - tmp.a.y) / dy;
    if (k <= 0) return -1;
    return squareUnder(tmp.a.x + (tmp.b.x - tmp.a.x) * k, tmp.a.z + (tmp.b.z - tmp.a.z) * k, tablePlay.userWhite);
  };

  useFrame((state, delta) => {
    // stood by while others play: their game
    const theirs = chessLive.sat ? null : theirGame();
    if (theirs) {
      chessLive.side = 1;
      publishChess(theirs.fen, theirs.white ? 'white' : 'black');
    }
    // (set out from whichever seat's yours)
    if (group.current && table) group.current.rotation.y = table.yaw + (chessLive.side < 0 ? Math.PI : 0);
    stepTable(state.clock.elapsedTime, sim.paused ? 0 : Math.min(delta, 0.05) * sim.rate, still, landed);
    const T = tablePlay;
    const d = drawn.current;
    if (d.dirty !== T.dirty) {
      d.dirty = T.dirty;
      const counts: Record<string, number> = {};
      for (const p of built.pieces) counts[p.kind] = 0;
      /** a piece (its FEN letter) stood at a spot of the table, tipped over by `tilt` (toward +x) or turning over by `roll` */
      /** a piece (its FEN letter) put on the table as `X` has it */
      const place = (ch: string, X: Xf) => {
        if (!X.show) return;
        const kind = ch.toLowerCase();
        const entry = built.pieces.find((p) => p.kind === kind);
        if (!entry || counts[kind] >= entry.mesh.instanceMatrix.count) return;
        const white = ch !== kind;
        // knights look across the board, at the other side
        tmp.q.setFromAxisAngle(tmp.up, (white === T.userWhite ? Math.PI : 0) + X.yaw);
        // (tipped toward (dx, dz): about the line across that)
        if (X.tilt) tmp.q.premultiply(tmp.q2.setFromAxisAngle(tmp.a.set(X.dz, 0, -X.dx), X.tilt));
        tmp.v.set(X.x, X.y + 0.001 + tiltLift(X.tilt), X.z);
        tmp.m.compose(tmp.v, tmp.q, tmp.b.set(PIECE_SCALE * X.sx, PIECE_SCALE * X.sy, PIECE_SCALE * X.sz));
        const i = counts[kind]++;
        entry.mesh.setMatrixAt(i, tmp.m);
        entry.mesh.setColorAt(i, white ? WHITE : BLACK);
      };
      /** stood at a spot, tipped over by `tilt` (toward +x) */
      const put = (ch: string, at: { x: number; y: number; z: number }, tilt = 0) => {
        const X = tmp.X;
        Object.assign(X, { x: at.x, y: at.y, z: at.z, yaw: 0, tilt, dx: 1, dz: 0, sx: 1, sy: 1, sz: 1, show: true });
        place(ch, X);
      };
      const board = boardOf(T.base);
      const a = T.anim;
      const tip = tippedKing();
      if (board) {
        for (let i = 0; i < 64; i++) {
          let ch = board[i];
          if (!ch) continue;
          const k = a ? a.move.hops.findIndex((h) => h.from === i) : -1;
          if (a && k >= 0) {
            // in the air (and a pawn that's got there is what it becomes, as it comes down)
            if (k === 0 && a.move.promote && a.t >= a.grips[0].land) ch = a.move.promote;
            // (taking something, it goes at it this capture's way)
            if (k === 0 && a.move.captured) place(ch, attackerAt(a, a.t, tmp.X));
            else put(ch, hopAt(a, k, a.t, tmp.spot));
            continue;
          }
          // (being taken: off the board whichever way this one goes)
          if (a && a.move.captured?.at === i) continue;
          put(ch, squareAt(i, T.userWhite, tmp.spot), tip && tip.at === i ? tip.tilt : 0);
        }
        // what's been taken, beside the board; and what's being taken now, on its way there
        const taken = takenOf(board);
        for (const ch of Object.keys(taken)) for (let n = 0; n < taken[ch]; n++) put(ch, trayAt(ch, n, tmp.spot));
        if (a?.move.captured) place(a.move.captured.piece, victimAt(a, a.t, taken[a.move.captured.piece] ?? 0, tmp.X));
      }
      // and its fragments, if it's gone to pieces
      let shards = 0;
      if (a?.move.captured) {
        const n = shardCount(a.style);
        const white = a.move.captured.piece !== a.move.captured.piece.toLowerCase();
        for (let i = 0; i < n; i++) {
          const X = shardAt(a, a.t, i, tmp.X);
          if (!X.show || X.sy <= 1e-4) continue;
          tmp.q.setFromAxisAngle(tmp.up, X.yaw);
          if (X.tilt) tmp.q.premultiply(tmp.q2.setFromAxisAngle(tmp.a.set(X.dz, 0, -X.dx), X.tilt));
          tmp.m.compose(tmp.v.set(X.x, X.y + X.sy / 2 + 0.001, X.z), tmp.q, tmp.b.set(X.sx, X.sy, X.sz));
          built.shards.setMatrixAt(shards, tmp.m);
          built.shards.setColorAt(shards, white ? WHITE : BLACK);
          shards++;
        }
      }
      built.shards.count = shards;
      built.shards.instanceMatrix.needsUpdate = true;
      if (built.shards.instanceColor) built.shards.instanceColor.needsUpdate = true;
      for (const p of built.pieces) {
        p.mesh.count = counts[p.kind];
        p.mesh.instanceMatrix.needsUpdate = true;
        if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      }
    }
    // the marks, when anything about them has changed
    const check = chessLive.state.check && (!T.anim || T.anim.sounded);
    if (d.marks !== chessLive.marks || d.hover !== hover.current || d.check !== check || d.marked !== T.dirty) {
      d.marked = T.dirty;
      d.marks = chessLive.marks;
      d.hover = hover.current;
      d.check = check;
      const lay = (mesh: THREE.InstancedMesh, n: number, i: number, colour: string) => {
        squareAt(i, T.userWhite, tmp.spot);
        tmp.m.compose(tmp.v.set(tmp.spot.x, TOP + 0.0025 + n * 0.0002, tmp.spot.z), tmp.q.identity(), tmp.one);
        mesh.setMatrixAt(n, tmp.m);
        mesh.setColorAt(n, tmp.c.set(colour));
      };
      let n = 0;
      // (the last move's squares once it's down; not while it's in the air)
      if (!T.anim) for (const i of T.last) if (i >= 0) lay(marks.squares, n++, i, '#f2c230');
      const board = boardOf(T.base);
      if (check && board) lay(marks.squares, n++, board.indexOf(chessLive.fen.split(' ')[1] === 'w' ? 'K' : 'k'), '#e23b2e');
      const sel = chessLive.marks.selected;
      if (sel) lay(marks.squares, n++, squareIndex(sel), '#ffe27a');
      if (hover.current >= 0 && chessLive.pick) lay(marks.squares, n++, hover.current, '#ffffff');
      marks.squares.count = n;
      let dots = 0;
      let rings = 0;
      for (const t of chessLive.marks.targets) {
        if (t.capture) {
          if (rings < 16) lay(marks.rings, rings++, squareIndex(t.square), '#1c1c1c');
        } else if (dots < 32) lay(marks.dots, dots++, squareIndex(t.square), '#1c1c1c');
      }
      marks.dots.count = dots;
      marks.rings.count = rings;
      for (const m of [marks.squares, marks.dots, marks.rings]) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
  });

  if (!table) return null;
  return (
    <>
      <group ref={group} position={[table.x, groundAt(table.x, table.z), table.z]}>
        <mesh geometry={built.body} material={built.stone} castShadow receiveShadow />
        <mesh
          geometry={built.top}
          material={built.board}
          receiveShadow
          onClick={(e) => {
            // sat at it, the board's yours to play on
            if (!chessLive.pick) return;
            e.stopPropagation();
            const i = squareOf(e.ray);
            if (i >= 0) chessLive.pick(squareName(i));
          }}
          onPointerMove={(e) => {
            hover.current = chessLive.pick ? squareOf(e.ray) : -1;
          }}
          onPointerOut={() => {
            hover.current = -1;
          }}
        />
        <primitive object={marks.squares} />
        <primitive object={marks.dots} />
        <primitive object={marks.rings} />
        {built.pieces.map((p) => (
          <primitive key={p.kind} object={p.mesh} />
        ))}
        <primitive object={built.shards} />
      </group>
      <Opponent x={table.x - Math.sin(table.yaw) * SEAT} z={table.z - Math.cos(table.yaw) * SEAT} facing={table.yaw} still={still} />
    </>
  );
}

/** Whoever's always at the table: sat at the far seat, thinking, and
    reaching over to move whenever Andy does */
function Opponent({ x, z, facing, still }: { x: number; z: number; facing: number; still: boolean }) {
  const rig = useMemo(() => buildRunner(), []);
  useEffect(() => () => rig.dispose(), [rig]);
  const anim = useRef<RunnerAnim>({ phase: 0, time: 3, air: 0, bank: 0 });
  const [figure, setFigure] = useState<{
    human: HumanCrowd;
    model: number;
    rest: FigureRest;
  } | null>(null);
  useEffect(() => {
    let live = true;
    let made: HumanCrowd | null = null;
    loadHumans().then((set) => {
      if (!live || !set) return;
      made = new HumanCrowd(set, 1);
      const model = Math.max(
        0,
        set.models.findIndex((m) => m.name === 'sweater' && m.sex === 'female'),
      );
      const rest = fitRig(rig, set.models[model].skeleton);
      for (const o of rig.carried) o.visible = false;
      made.colours(0, new THREE.Color('#8a5a3c'), new THREE.Color('#1b1410'), new THREE.Color('#2f6d58'), new THREE.Color('#3a3d48'), 0.1);
      setFigure({ human: made, model, rest });
    });
    return () => {
      live = false;
      made?.dispose();
    };
  }, [rig]);
  // the figure is drawn in the world; it follows the rig's world matrices
  const mood = useRef(seated());
  const thinking = useRef(0);
  useFrame((state, delta) => {
    const dt = sim.paused ? 0 : Math.min(delta, 0.05) * sim.rate;
    stepTable(state.clock.elapsedTime, dt, still, landed);
    // chin in hand: while they're working out a move; now and then, with nobody to play
    const want = chessLive.pick ? (chessLive.state.mood === 'thinking' ? 1 : 0) : THREE.MathUtils.smoothstep((Math.sin(anim.current.time * 0.21) + 1) / 2, 0.35, 0.65);
    thinking.current += (want - thinking.current) * Math.min(1, dt * 3);
    poseAtTable(rig, anim.current, dt, 'andy', thinking.current, mood.current);
    if (!figure) return;
    const { human, model, rest } = figure;
    human.begin();
    // only when it could be seen, and not while there's somebody else to sit there
    const up = chessDuel.on || (!chessLive.sat && theirGame() !== null);
    rig.root.visible = !up;
    if (!up && state.camera.position.distanceToSquared(rig.root.getWorldPosition(tmpV)) < 160 * 160) {
      rig.root.updateMatrixWorld(true);
      poseFigure(rig, rest, human, 0);
      human.draw(model, 0, 0);
    }
    human.end();
  });
  return (
    <>
      <group position={[x, groundAt(x, z) + SEAT_HIPS, z]} rotation={[0, facing, 0]}>
        <primitive object={rig.root} visible={!!figure} />
      </group>
      {figure && <primitive object={figure.human.meshes[figure.model][0]} />}
    </>
  );
}

const tmpV = new THREE.Vector3();
