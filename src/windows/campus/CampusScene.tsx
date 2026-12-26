/* CampusScene — everything inside the campus canvas: the sky and the light
   for the time of day, the ground and its paths and bridges, the buildings,
   trees, lamps and grass, the landmarks, the runner (on foot, on the
   jetpack, or riding), the ride, snowballs, the people and the traffic,
   the shards of whatever you've knocked down, and the camera that follows
   (or the flyover). Modern finishes it in full colour, Classic in one bit
   (Effects.tsx). */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Theme } from '../../lib/settings';
import {
  BUILDINGS,
  CROWN_Y,
  FENCE,
  FENCE_CENTRE,
  CHESS_TABLE,
  FENCE_PIECES,
  LAMPS,
  LANDMARKS,
  SMASH_SPEED,
  STUMP,
  TREES,
  bridgeGeometry,
  buildingGeometry,
  clearOfBuildings,
  damage,
  floorAt,
  groundAt,
  isFree,
  lotGeometry,
  outOfPosts,
  pathGeometry,
  placeNear,
  postAt,
  smash,
  regionAt,
  solidAt,
  standAt,
  terrainGeometry,
  STYLES,
  type Fall,
  lipStops,
  CORE,
} from './world';
import { carAt, outOfCars } from './trafficSim';
import { bumpPeople, outOfPeople, stopBy } from './crowdSim';
import { comingToYou, match, replayHas, standsFirm, yourBall } from './hoopsGame';
import { lookAround, mount } from './falls';
import { footing, stepBody, stepFeet } from './onFoot';
import { cadenceAt } from './gait';
import { Traffic } from './Traffic';
import { Waters } from './Waters';
import { outOfDepth, poseSwim, startSwim, stepSwim, swimEyes, wade } from './swim';
import { surfaceAt } from './water';
import { launchAt, soak } from './afloat';
import { IDLE, isCraft, stepCraft, type CraftInput } from './craft';
import { craftEyes, poseOnCraft } from './craftRig';
import { Crowd } from './Crowd';
import { Shatter } from './Shatter';
import { Blood } from './Blood';
import { bleed, struck } from './blood';
import { Buskers } from './Buskers';
import { Sound } from './Sound';
import { sfx } from './sfx';
import { boardPush } from './venues';
import { sim } from './sim';
import { PHOTO_FOV, photo } from './photo';
import { flowPose, flowRoot, gaitSpeed, makeFlow, resetFlow, type FlowIn } from './poseFlow';
import { makeYourBody, offSteps, yourLegsTo } from './lawnBody';
import { comeOff, headOf, heap, stepThrown, stood, throwOff, thrownBody, type Thrown } from './thrown';
import { buildOfRig, keepOut, lieRig, stanceOfRig } from './fallRig';
import { flowBody, freshBody, makeBodyFlow, noteBody } from './bodyFlow';
import { flowCamera, makeCameraFlow } from './cameraFlow';
import { freshPose, animateRunner, buildRunner, fitRig, keepOffFloor, kickBody, poseFigure, poseBoarding, poseRider, poseAloft, poseArena, poseGlider, poseJet, jetSwing, stepJetSwing, JET_TIP, poseThrow, poseThrown, SEAT_HIPS, sizeOf, wear, type FigureRest, type PlayerState, type RunnerAnim, type Rig } from './runner';
import { playChessSound, type ChessSound } from '../../lib/sounds';
import { SEAT_FOV, TOP as CHESS_TOP_Y, seatView, stepTable, tablePlay } from './chessPlay';
import { poseAtTable, seated } from './chessSeat';
import { pondering } from './chessNet';
import { HumanCrowd, limbsOf, loadHumans, withHair, type HumanSet } from './humans';
import { FITS, HAIRS, type Baked, type Closet } from './closet';
import { airSteer, HOP_WINDOW, strafeGain } from './hop';
import { ballClear, cameraFits, cameraRoom, CAM_CLEAR, nearFor, shoulder, viewSides } from './camera';
import { feetOn } from './terrain';
import { flightPitch, foldWings, GLIDE_MIN_HEIGHT, openWings, stepGlide } from './glide';
import { WingTrail } from './wingTrail';
import { Visitors } from './Visitors';
import { yourself } from './yourself';
import { ChatPlaces } from './ChatPlaces';
import { mapBlips } from './campusMap';
import { nearArm, noteHead, skateEyes, throughEyes } from './skateEyes';
import { Guide } from './GuideScene';
import { arena, flightAt, flightDown, flightOut } from './arena';
import { graspFlight, plantFoot, seatFlight, steadyHands } from './dunkRig';
import { footRig, propHands, reachRig, strikeWeight, yourHand } from './contact';
import { ballInYourHands, handsOut } from './yourBall';
import { makeGrip, putHands, sayHands } from './yourHands';
import { follow, makeFollow } from './courtCam';
import { SkidMarks } from './skids';
import { paintCanvas, type FencePaint } from './fencePaint';
import { ChessTable } from './ChessTable';
import { Carnival } from './CarnivalScene';
import { aboard, CAR_FLOOR, CAR_HIPS, endFerris, facingFor, nearWheel, riderPose, standSpot, stepWheel, wheel, wheelSolid } from './ferris';
import { WHEEL } from './carnival';
import { onSnow, SNOW_MARK } from './snowy';
import { along, boardingAt, dismount, stepRide, syncRider, type RideInput } from './drive';
import { splash } from './splash';
import { replays } from './replay';
import { feelOf, handOn, headOver, offBoard, poseSkater } from './skatePose';
import { Skatepark } from './SkateparkScene';
import { inPark } from './skatepark';
import { PARK_BACK, PARK_DOWN, followBoard, makeSkateLook } from './skateLook';
import { skateRun, stepRun } from './skateRun';
import { specFor, type Garage, type Spec } from './vehicle';
import { Ride } from './Ride';
import { TakenCar } from './TakenCar';
import { CarFx } from './CarFx';
import { DashFeed } from './CarHud';
import { driverEye, eyePitch, fallBack, openUp, tremble } from './carCamera';
import { enterCar } from './carPark';
import { CAR_SIZE, isCarBody } from './sportsCars';
import { Snowballs } from './Snowballs';
import { Trial } from './Trial';
import { Pushers } from './PusherCrew';
import { pushView } from './pushers';
import { FieldGoal } from './FieldGoal';
import { GoalNets } from './GoalNets';
import { PenaltyFx, PenaltyStep } from './PenaltyFx';
import { NextSigns } from './NextSigns';
import { PenaltyStadium } from './PenaltyStadium';
import { DunkHall } from './DunkHall';
import { ContestStep, DunkCast } from './DunkCast';
import { contest, subscribeContest } from './contest';
import { stands } from './stands';
import { SPOT, kickWay, penalty, subscribePenalty, yourKickT } from './penalty';
import { YOU_HOOPS, YOU_KEEPING, YOU_KIT } from './kits';
import { goalWorld } from './goal';
import { Topple } from './ToppleScene';
import { LANE_PATH, laneAt, leaveTopple, onTrack, stepTopple, topple } from './toppleGame';
import { P as PIECE } from './topple';
import { RUNUP, aimBy, aimHeading, fieldAt, kick as fieldGoal, kickAside, kickerAt, leaveKick, stepKick } from './kicking';
import { Sports } from './Sports';
import { Outskirts } from './OutskirtsScene';
import { palettes } from './palettes';
import { disposeBuildingMaterials, makeBuildingMaterials } from './buildingMaterials';
import { Stadium } from './Stadium';
import { Ballgames, type NearCourt } from './Ballgames';
import { CourtFx } from './CourtFx';
import { stepTrial, trial, trialInput } from './trialState';
import { leaveCar, carToTake, carView, jack, stepLeft } from './carjack';
import { CarDamage } from './CarDamage';
import { shake, stepBlasts } from './blasts';
import { brawl, brawlPush, dazed, pull, squaredUp, stepBrawl } from './brawl';
import { BrawlFx } from './BrawlFx';
import { GUARD, PITCHED, REELS, RigFight, SETTLED, during } from './brawlPose';
import type { Drawing } from './fightBody';
import { bothered } from './scrap';
import { Fists } from './fists';
import {
  barkColour,
  isConifer,
  leafColour,
  createGrass,
  patchGroundMaterial,
  patchLotMaterial,
  patchPathMaterial,
  SEASON,
  SNOW,
  snowPatch,
  windPatch,
} from './materials';
import { CONIFER, CROWN_KINDS, CROWN_SHAPES, TREE_DETAIL, bareCrown, barkPatch, coniferCrown, foliagePatch, leafyCrown, trunkGeometry } from './trees';
import { CulledInstances, SHADOW_ONLY_LAYER, shadowFrustum, shadowLight, viewFrustum } from './instanceCull';
import {
  QUALITY,
  bounce,
  brightnessScale,
  easeLighting,
  lightingFor,
  seasonFor,
  seasonIn,
  type Climate,
  type CampusGraphics,
  type Lighting,
  type QualitySpec,
  type Season,
} from './graphics';
import { airReach, bayLight, farPlane, fogAt, hazeToward, hazeTurned } from './bayAir';
import { worldAt } from './outskirts';
import { ModernEffects, OneBitEffects } from './Effects';
import { NightSky } from './NightSkyScene';
import { softSky } from './softSky';
import { FrameCap } from './FrameCap';
import { useHdrCan } from './hdr';
import { CampusLife } from './CampusLifeScene';
import { grassHeldDown } from './campusLife';
import { LawnProps } from './LawnProps';
import { SKY_NOW } from './skyNow';
import { WalkingToTheSky } from './WalkingToTheSky';
import { CampusSigns } from './CampusSigns';
import { aerialFarPatch } from './aerialFar';

const FLY_CENTRE = { x: -150, z: 40 };
/** What the flyover circles: the campus, or, from one of the worlds set down
    away from it (outskirts.ts), the middle of that world */
function flyCentre(s: { x: number; z: number }): { x: number; z: number } {
  const r = regionAt(s.x, s.z);
  if (!r || (r.minX <= FLY_CENTRE.x && r.maxX >= FLY_CENTRE.x && r.minZ <= FLY_CENTRE.z && r.maxZ >= FLY_CENTRE.z)) return FLY_CENTRE;
  return { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
}

/* Running: a jog by default, a sprint with Shift; the world is big */
const RUN = 6.4;
const SPRINT = 12.5;
const JUMP = 6.3;
const GRAVITY = 20;
/* The jetpack: upward push (against GRAVITY), the fastest climb, seconds of
   fuel, and how high above the ground it will take you */
const JET_THRUST = 31;
const JET_CLIMB = 16;
/** how much faster than on foot you steer it */
const JET_FASTER = 2.2;
const JET_FUEL = 16;
const JET_CEILING = 180;
/* The runner's body, for bumping into trunks, lamp posts, people and cars */
const BODY = 0.25;
/* Radians of turn per pixel of mouse (the window scales it by sensitivity) */
const LOOK = 0.0042;

/* --- The scene ------------------------------------------------------------------ */

/** Parts of the HUD the scene writes to directly, every frame, rather than
    through React: the speedometer, the drift charge, the fuel gauge, FPS */
export type HudEls = {
  speed: HTMLElement | null;
  drift: HTMLElement | null;
  fuel: HTMLElement | null;
  fps: HTMLElement | null;
  /** on foot: the bunny-hop meter, its speed and its chain */
  hop: HTMLElement | null;
  hopSpeed: HTMLElement | null;
  hopChain: HTMLElement | null;
  /** how many others are on the campus with you, when online */
  online: HTMLElement | null;
  /** the song a busker near you is playing */
  music: HTMLElement | null;
};

type SceneProps = {
  theme: Theme;
  graphics: CampusGraphics;
  reducedMotion: boolean;
  player: React.RefObject<PlayerState>;
  garage: Garage;
  closet: Closet;
  hud: React.RefObject<HudEls>;
  fencePaint: FencePaint;
  /** 0…1, 0 when muted */
  volume: number;
  onPlace: (name: string | null) => void;
  onNearFence: (near: boolean) => void;
  onNearField: (near: boolean) => void;
  onNearTrack: (near: boolean) => void;
  onNearChess: (near: boolean) => void;
  /** by a car you could take */
  onNearCar?: (near: boolean) => void;
  /** by the Ferris wheel, free to ride it */
  onNearWheel?: (near: boolean) => void;
  onNearPark?: (near: boolean) => void;
  /** by the water (near enough to launch something), in it, or neither */
  onWater?: (where: Wetness) => void;
  /** thrown off the ride in a crash: you're on foot now */
  onThrown?: () => void;
  /** by a court free for a game: a basketball court or a tennis court */
  onNearCourt?: (near: NearCourt) => void;
  /** a phone or tablet: the guide's ghost floats no keys */
  touch?: boolean;
};

/** Further off the campus than this (m), past where the haze ends, its ground, trees, lamps and grass aren't drawn */
const SCENERY_REACH = 3600;

export default function CampusScene({
  theme,
  graphics,
  reducedMotion,
  player,
  garage,
  closet,
  hud,
  fencePaint,
  volume,
  onPlace,
  onNearFence,
  onNearField,
  onNearTrack,
  onNearChess,
  onNearCar,
  onNearWheel,
  onNearPark,
  onWater,
  onThrown,
  onNearCourt,
  touch = false,
}: SceneProps) {
  const modern = theme === 'modern';
  const quality = QUALITY[graphics.quality];
  // the season where you are: the worlds set down away from the campus can
  // have a climate of their own (no snow in San Jose). Looked up a couple of
  // times a second; it only changes when you travel.
  const [climate, setClimate] = useState<Climate | undefined>(undefined);
  const climateClock = useRef(0);
  const scenery = useRef<THREE.Group>(null);
  useFrame(({ camera }, delta) => {
    climateClock.current -= delta;
    if (climateClock.current > 0) return;
    climateClock.current = 0.5;
    // (where the eye is: in photo mode and from a shared view that's not where you stand)
    const here = regionAt(camera.position.x, camera.position.z)?.climate;
    if (here !== climate) setClimate(here);
    // (in another city the camera can see for tens of kilometres, the campus's trees and grass with it)
    const off = Math.hypot(Math.max(0, CORE.minX - camera.position.x, camera.position.x - CORE.maxX), Math.max(0, CORE.minZ - camera.position.z, camera.position.z - CORE.maxZ));
    if (scenery.current) scenery.current.visible = off < SCENERY_REACH;
  });
  const season = seasonIn(seasonFor(graphics.season), climate);
  const [initial] = useState(() => lightingFor(modern ? graphics.time : 'afternoon', season));
  const light = useRef<Lighting>(initial);
  const spec = useMemo(() => specFor(garage), [garage]);
  const seat = useRef<THREE.Object3D | null>(null);
  const hdr = useHdrCan();
  const finish = { vignette: graphics.vignette, sharpness: graphics.sharpness };
  useLayoutEffect(() => {
    SEASON.now = season;
  }, [season]);

  return (
    <>
      <Walker
        player={player}
        graphics={graphics}
        spec={spec}
        reducedMotion={reducedMotion}
        onPlace={onPlace}
        onNearFence={onNearFence}
        onNearField={onNearField}
        onNearTrack={onNearTrack}
        onNearChess={onNearChess}
        onNearCar={onNearCar}
        onNearWheel={onNearWheel}
        onNearPark={onNearPark}
        onWater={onWater}
        onThrown={onThrown}
      />
      <Atmosphere modern={modern} still={reducedMotion} graphics={graphics} season={season} climate={climate} quality={quality} player={player} light={light} />
      <Outdoors>
        <group ref={scenery}>
          <Ground modern={modern} fine={quality.ao > 0} />
          <Trees modern={modern} still={reducedMotion} season={season} quality={graphics.quality} />
          <Lamps modern={modern} light={light} player={player} />
          {modern && quality.grass > 0 && season !== 'winter' && <Grass count={quality.grass} still={reducedMotion} season={season} />}
        </group>
        <Sports />
        <Stadium modern={modern} light={light} />
        <Skatepark modern={modern} light={light} />
        <Buildings modern={modern} light={light} detail={graphics.quality !== 'balanced'} />
        <Outskirts modern={modern} light={light} reach={graphics.distance} season={season} detail={graphics.quality !== 'balanced'} grass={quality.grass} still={reducedMotion} water={graphics.water} people={graphics.quality === 'balanced' ? 14 : graphics.quality === 'high' ? 30 : 48} fog={graphics.seaFog && modern} />
        {season === 'winter' && graphics.clouds && <Snowfall still={reducedMotion} light={light} />}
        <Landmarks fencePaint={fencePaint} />
        <ChessTable still={reducedMotion} />
        <Carnival light={light} />
      </Outdoors>
      <Ride player={player} garage={garage} seat={seat} modern={modern} light={light} />
      <TakenCar player={player} seat={seat} light={light} modern={modern} />
      <CarFx player={player} light={light} modern={modern} effects={reducedMotion ? 0 : graphics.fovEffects} inside={graphics.view === 'eyes'} />
      <Runner player={player} view={graphics.view} seat={seat} body={garage.body} closet={closet} still={reducedMotion} />
      <Outdoors>
        <Visitors player={player} hud={hud} closet={closet} garage={garage} modern={modern} />
        <NextSigns />
        <Guide player={player} garage={garage} touch={touch} modern={modern} />
        <Ballgames player={player} onNearCourt={onNearCourt} />
        <CourtFx player={player} />
        <LawnProps />
        <CampusLife player={player} />
        <Snowballs player={player} />
        <BrawlFx player={player} />
        <Trial />
        <Pushers player={player} />
        <FieldGoal />
        <GoalNets />
        <PenaltyStep player={player} />
        <PenaltyFx />
        <PenaltyStadium light={light} full={Math.min(1, quality.crowd / 200)} still={reducedMotion} />
        <Topple />
        <Crowd player={player} walkers={quality.crowd} near={quality.figures} still={reducedMotion} />
        <Traffic player={player} light={light} count={quality.traffic} modern={modern} />
        <Shatter player={player} modern={modern} fenceColour={fencePaint.base} />
      </Outdoors>
      <ContestStep player={player} />
      <DunkCast />
      <DunkHall modern={modern} full={Math.min(1, quality.crowd / 200)} gloss={!modern || quality.ao <= 0 ? 0 : quality.ao >= 1 ? 1024 : 640} still={reducedMotion} />
      <Blood on={graphics.blood} />
      <Replays on={graphics.replays} />
      <CarDamage player={player} light={light} spec={spec} modern={modern} />
      <Waters player={player} setting={graphics.water} modern={modern} still={reducedMotion} light={light} />
      <HudFeed player={player} hud={hud} />
      <ChatPlaces player={player} touch={!!touch} />
      <DashFeed player={player} />
      <Sound player={player} garage={garage} light={light} volume={volume} />
      <Buskers hud={hud} volume={volume * graphics.music} />
      <Anisotropy level={graphics.aniso} modern={modern} garage={garage} />
      <FrameCap cap={graphics.fpsCap} />
      {modern ? (
        <ModernEffects quality={quality} light={light} finish={finish} hdr={graphics.hdr && hdr === 'yes'} fog={climate === 'bay' && graphics.seaFog ? graphics.time : null} still={reducedMotion} />
      ) : (
        <OneBitEffects finish={finish} />
      )}
    </>
  );
}

/** The campus, and whatever's going on in it: not drawn while you're indoors (the dunk contest's hall), though it carries on */
function Outdoors({ children }: { children: React.ReactNode }) {
  const away = useSyncExternalStore(subscribeContest, () => contest.on);
  return <group visible={!away}>{children}</group>;
}

/* --- The HUD's live numbers ------------------------------------------------------- */

/** a touch screen: the HUD names its buttons rather than keys */
const COARSE = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const DRIFT_LABEL = ['Drift', 'Mini-turbo', 'Super mini-turbo', 'Ultra mini-turbo'];

function HudFeed({ player, hud }: { player: React.RefObject<PlayerState>; hud: React.RefObject<HudEls> }) {
  const last = useRef({ speed: '', drift: '', fuel: '', hop: '', hopSpeed: '', hopShown: null as boolean | null, frames: 0, time: 0 });
  /** the elements those were written to: put away and brought back (a panel, a photo), they start blank */
  const wrote = useRef<Partial<HudEls>>({});
  useFrame((_, delta) => {
    const s = player.current;
    const h = hud.current;
    if (!s || !h) return;
    const l = last.current;
    const w = wrote.current;
    if (h.speed !== w.speed) l.speed = '';
    if (h.drift !== w.drift) l.drift = '';
    if (h.fuel !== w.fuel) l.fuel = '';
    if (h.hop !== w.hop) l.hopShown = null;
    if (h.hopSpeed !== w.hopSpeed) l.hopSpeed = '';
    if (h.hopChain !== w.hopChain) l.hop = '\0';
    Object.assign(w, h);
    if (h.speed) {
      const text = String(Math.round(Math.abs(s.ride.speed) * 3.6));
      if (text !== l.speed) h.speed.textContent = l.speed = text;
    }
    if (h.drift) {
      const r = s.ride;
      // (a skateboard's tricks have a line of their own: SkateHud.tsx)
      // (on fire, there's only one thing worth saying)
      const fire = !!r.harm && r.harm.fuse >= 0 && s.mode === 'ride';
      const state = fire ? 'fire' : r.boost > 0 ? 'boost' : r.drift ? `tier${r.tier}` : '';
      const text = fire ? (COARSE ? 'On fire: get out!' : 'On fire: E to get out!') : r.boost > 0 ? 'Boost!' : r.drift ? DRIFT_LABEL[r.tier] : '';
      if (state + text !== l.drift) {
        l.drift = state + text;
        h.drift.dataset.state = state;
        h.drift.textContent = text;
      }
    }
    if (h.hop) {
      // shown while a chain's going, or while it's still carrying you
      // or gliding (its air speed and height), or up on the jetpack with room
      // to open the wings
      const g = s.glide;
      const up = s.y - groundAt(s.x, s.z);
      const wings = s.mode === 'walk' && s.jet.equipped && (g.on || (s.airborne && up > GLIDE_MIN_HEIGHT + 1));
      const shown = wings || (s.mode === 'walk' && !s.jet.equipped && (s.hop.chain > 0 || s.speed > 13.5));
      if (shown !== l.hopShown) h.hop.hidden = !(l.hopShown = shown);
      if (wings) {
        const speed = String(Math.round((g.on ? g.speed : Math.hypot(s.vx, s.vy, s.vz)) * 3.6));
        if (h.hopSpeed && speed !== l.hopSpeed) h.hopSpeed.textContent = l.hopSpeed = speed;
        const chain = g.on ? `Gliding · ${Math.max(0, Math.round(up))} m` : COARSE ? 'Tap Glide: open wings' : 'Shift: open wings';
        const state = g.on ? (g.boost > 0.3 ? 'boost' : g.climb < -0.5 ? 'tier2' : 'tier1') : '';
        if (h.hopChain && chain + state !== l.hop) {
          l.hop = chain + state;
          h.hopChain.textContent = chain;
          h.hopChain.dataset.state = state;
        }
      } else if (shown) {
        const speed = String(Math.round(s.speed * 3.6));
        if (h.hopSpeed && speed !== l.hopSpeed) h.hopSpeed.textContent = l.hopSpeed = speed;
        // lit up while strafing is speeding you up
        const chain = s.hop.chain > 0 ? `Bhop ×${s.hop.chain}` : '';
        const state = s.hop.chain > 0 ? (s.hop.gaining ? 'boost' : 'tier1') : '';
        if (h.hopChain && chain + state !== l.hop) {
          l.hop = chain + state;
          h.hopChain.textContent = chain;
          h.hopChain.dataset.state = state;
        }
      }
    }
    if (h.fuel) {
      const f = s.jet.fuel.toFixed(3);
      if (f !== l.fuel) h.fuel.style.setProperty('--fuel', (l.fuel = f));
    }
    if (h.fps) {
      l.frames++;
      l.time += delta;
      if (l.time >= 0.5) {
        h.fps.textContent = `${Math.round(l.frames / l.time)} fps`;
        l.frames = 0;
        l.time = 0;
      }
    }
  });
  return null;
}

/* --- Anisotropic filtering, on every texture in the scene ----------------------------- */

const TEXTURE_SLOTS = ['map', 'roughnessMap', 'metalnessMap', 'normalMap', 'emissiveMap', 'aoMap', 'bumpMap', 'alphaMap'];

/* (run again whenever materials are made anew: a change of look, or of ride) */
function Anisotropy({ level, modern, garage }: { level: number; modern: boolean; garage: Garage }) {
  const { scene, gl } = useThree();
  useEffect(() => {
    const a = Math.max(1, Math.min(level, gl.capabilities.getMaxAnisotropy()));
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        for (const slot of TEXTURE_SLOTS) {
          const t = (mat as unknown as Record<string, unknown>)[slot];
          if (t instanceof THREE.Texture && t.anisotropy !== a) {
            t.anisotropy = a;
            t.needsUpdate = true;
          }
        }
      }
    });
  }, [level, modern, garage, scene, gl]);
  return null;
}

/** Whether the games show their best plays again (a setting) */
function Replays({ on }: { on: boolean }) {
  useEffect(() => {
    replays.on = on;
  }, [on]);
  return null;
}

/* --- Sky, sun and haze, eased between times of day ---------------------------------- */

type AtmosphereProps = {
  modern: boolean;
  /** reduced motion: the clouds hold still */
  still: boolean;
  graphics: CampusGraphics;
  season: Season;
  /** the climate where you are, if it isn't the campus's */
  climate?: Climate;
  quality: QualitySpec;
  player: React.RefObject<PlayerState>;
  light: React.RefObject<Lighting>;
};

/** A stadium's floodlights: from up behind the taker, so it's their back
    and the front of the goal that are lit, white, and how bright (its
    lamps, and all that comes back off the stands) */
const FLOOD_WHITE = new THREE.Color('#fff6e6');
/** in the dunk contest's hall: where its light comes from, over whoever's in it (m) */
const HALL_SUN = new THREE.Vector3(90, 640, 150);
const FLOOD_SUN = 1.25;
const FLOOD_SKY = 0.6;
const floodFrom = new THREE.Vector3();

export function Atmosphere({ modern, still, graphics, season, climate, quality, player, light }: AtmosphereProps) {
  const { scene, gl } = useThree();
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const target = useMemo(() => {
    const l = lightingFor(modern ? graphics.time : 'afternoon', season);
    return climate === 'bay' && modern ? bayLight(l, graphics.time) : l;
  }, [modern, graphics.time, season, climate]);
  const sky = useMemo(() => softSky(20000), []);
  // the night's moonlight comes from wherever the Moon really is, when it's up
  const presetLight = useMemo(() => target.light.clone(), [target]);
  useEffect(
    () => () => {
      sky.material.dispose();
    },
    [sky],
  );

  // a fresh haze for this scene; coloured every frame below
  useEffect(() => {
    scene.fog = new THREE.Fog('#ffffff', 300, 2000);
    return () => {
      scene.fog = null;
    };
  }, [scene]);

  // reflections: the sky (and a ground below it) baked into an environment map
  useEffect(() => {
    if (!modern) {
      scene.environment = null;
      scene.background = new THREE.Color('#ffffff');
      return;
    }
    scene.background = null;
    const pmrem = new THREE.PMREMGenerator(gl);
    const envScene = new THREE.Scene();
    const envSky = softSky(900, false);
    const u = envSky.material.uniforms;
    u.sunPosition.value.copy(target.skySun).multiplyScalar(400);
    u.turbidity.value = target.turbidity;
    u.rayleigh.value = target.rayleigh;
    u.mieCoefficient.value = target.mie;
    u.mieDirectionalG.value = target.mieG;
    envScene.add(envSky);
    const groundDisc = new THREE.Mesh(
      new THREE.CircleGeometry(800, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: target.hemiGround.clone().multiplyScalar(0.6 + 0.4 * (1 - target.night)) }),
    );
    groundDisc.position.y = -20;
    envScene.add(groundDisc);
    const rt = pmrem.fromScene(envScene, 0.02, 0.1, 1000);
    scene.environment = rt.texture;
    return () => {
      scene.environment = null;
      rt.dispose();
      pmrem.dispose();
      envSky.material.dispose();
      groundDisc.geometry.dispose();
      groundDisc.material.dispose();
    };
  }, [modern, target, scene, gl]);

  // shadow quality
  useEffect(() => {
    const l = sun.current;
    if (!l) return;
    const span = quality.shadowSpan;
    l.shadow.mapSize.set(quality.shadow, quality.shadow);
    l.shadow.map?.dispose();
    l.shadow.map = null;
    const cam = l.shadow.camera;
    cam.left = cam.bottom = -span;
    cam.right = cam.top = span;
    cam.near = 1;
    cam.far = 1600;
    cam.updateProjectionMatrix();
    l.shadow.bias = -0.0003;
    l.shadow.normalBias = 0.04 + (span / quality.shadow) * 6;
    l.shadow.radius = 2.5; // softened edges (filtered PCF)
  }, [quality]);

  const focus = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Color(), []);

  useFrame(({ camera }, delta) => {
    const l = light.current;
    if (!l) return;
    target.light.copy(modern && graphics.time === 'night' && SKY_NOW.moonUp ? SKY_NOW.moonlight : presetLight);
    easeLighting(l, target, 1 - Math.exp(-Math.min(delta, 0.1) * 2.4));
    SNOW.amount.value = l.snow;
    SNOW.colour.value.set(modern ? '#f2f5f9' : '#f4f4f4');

    // the sky is a dome round whoever is looking, wherever in the world that is
    sky.position.set(camera.position.x, 0, camera.position.z);
    const u = sky.material.uniforms;
    u.cloudCoverage.value = graphics.clouds ? l.clouds : 0;
    if (!still) u.time.value = sim.time;
    u.sunPosition.value.copy(l.skySun).multiplyScalar(1000);
    u.turbidity.value = l.turbidity;
    u.rayleigh.value = l.rayleigh;
    u.mieCoefficient.value = l.mie;
    u.mieDirectionalG.value = l.mieG;

    // the shadows follow whoever is looking, snapped to the shadow map's texels
    const s = player.current;
    const walking = !!s && s.mode !== 'fly';
    const texel = (2 * quality.shadowSpan) / quality.shadow;
    const over = walking || !s ? FLY_CENTRE : flyCentre(s);
    focus.set(Math.round((walking ? s.x : over.x) / texel) * texel, 0, Math.round((walking ? s.z : over.z) / texel) * texel);
    focus.y = groundAt(focus.x, focus.z);
    // (at night, in the stadium a shootout's played in: under its lights, not the moon's)
    const lit = stands.on && modern ? l.night : 0;
    const d = sun.current;
    if (d) {
      d.position.copy(focus).addScaledVector(lit && penalty.goal ? floodFrom.set(penalty.goal.ox * 0.8, 0.62, penalty.goal.oz * 0.8).lerp(l.light, 1 - lit).normalize() : l.light, 700);
      d.target.position.copy(focus);
      d.target.updateMatrixWorld();
      d.color.copy(modern ? l.lightColor : new THREE.Color('#ffffff'));
      d.intensity = modern ? l.lightIntensity * (climate === 'bay' && graphics.seaFog ? 1 - 0.85 * fogAt(focus.x, focus.y, focus.z, sim.time, graphics.time, worldAt(focus.x, focus.z)?.def.dx ?? 0) : 1) : 2.4;
      if (lit) {
        d.color.lerp(FLOOD_WHITE, lit);
        d.intensity += (FLOOD_SUN - d.intensity) * lit;
      }
    }
    const inside = arena.indoors;
    if (d && inside) {
      // (in the hall: straight down out of the roof, whatever it's doing outside)
      focus.y = s?.y ?? focus.y;
      d.target.position.copy(focus);
      d.target.updateMatrixWorld();
      d.position.copy(focus).add(HALL_SUN);
      d.color.copy(FLOOD_WHITE);
      // (black and white wants more of it: it's all there is to tell them from the crowd)
      d.intensity = modern ? 2.5 : 4.2;
    }
    const h = hemi.current;
    if (h) {
      h.color.copy(modern ? l.hemiSky : new THREE.Color('#ffffff'));
      if (modern) h.groundColor.copy(l.hemiGround).add(bounce(l, up));
      else h.groundColor.set('#888888');
      h.intensity = modern ? l.hemiIntensity : 1.1;
      if (lit) {
        h.color.lerp(FLOOD_WHITE, lit);
        h.intensity += (FLOOD_SKY - h.intensity) * lit;
      }
    }
    if (h && inside) {
      h.color.set('#dfe6ff');
      h.groundColor.set('#7a5a38');
      h.intensity = modern ? 0.8 : 1.5;
    }
    const fog = scene.fog as THREE.Fog | null;
    // the render distance draws the haze in, so the world ends in it
    const reach = s?.mode === 'fly' ? Math.max(graphics.distance, 2200) : graphics.distance;
    if (fog) {
      // Classic: paper white, so the far campus fades to sparse dots
      fog.color.copy(modern ? l.fog : new THREE.Color('#ffffff'));
      hazeTurned.on = climate === 'bay' && modern && graphics.time === 'golden';
      if (hazeTurned.on) hazeToward(fog.color, camera, l.skySun);
      const air = modern ? airReach(reach, climate) : reach;
      fog.near = Math.min(modern ? l.fogNear : 260, air * 0.3);
      fog.far = Math.min(modern ? l.fogFar : 1700, air);
    }
    gl.toneMappingExposure = (modern ? l.exposure : 0.9) * brightnessScale(graphics.brightness);
    scene.environmentIntensity = l.envIntensity;
    if (inside) {
      gl.toneMappingExposure = 1.04 * brightnessScale(graphics.brightness);
      scene.environmentIntensity = 0.75;
      if (fog) [fog.near, fog.far] = [400, 900];
    }

  }, -1);

  return (
    <>
      <hemisphereLight ref={hemi} />
      <directionalLight ref={sun} castShadow />
      {modern && <primitive object={sky} />}
      {modern && <NightSky still={still} light={light} detail={quality.ao >= 1 ? 5 : quality.ao > 0 ? 4 : 3} />}
    </>
  );
}

/* --- The ground: terrain, car parks and plazas, roads, paths and bridges ------------- */

/** `fine`: the ground's smallest detail, off on phones */
export function Ground({ modern, fine = true }: { modern: boolean; fine?: boolean }) {
  const pal = useMemo(() => palettes(modern), [modern]);
  const terrain = useMemo(() => terrainGeometry(), []);
  const bridges = useMemo(() => bridgeGeometry(), []);
  const paths = useMemo(() => pathGeometry(pal.paths), [pal]);
  const lots = useMemo(() => lotGeometry(pal.lots), [pal]);
  const groundMat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ roughness: 1 });
    patchGroundMaterial(m, pal.ground, modern, fine);
    // (from a distance, the campus as it is from the air: aerialFar.ts)
    if (modern) aerialFarPatch(m, 'aerial-far', 'diffuseColor.rgb = ground;');
    return m;
  }, [pal, modern, fine]);
  // the paths and lots score, wear and (in winter) clear themselves in the
  // modern look; flat colours suit the 1-bit one
  const [pathMat, lotMat] = useMemo(() => {
    const p = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const l = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    if (modern) {
      patchPathMaterial(p);
      patchLotMaterial(l);
    }
    return [p, l];
  }, [modern]);
  useEffect(
    () => () => {
      pathMat.dispose();
      lotMat.dispose();
    },
    [pathMat, lotMat],
  );
  useEffect(
    () => () => {
      terrain.dispose();
      bridges.dispose();
    },
    [terrain, bridges],
  );
  useEffect(
    () => () => {
      paths.dispose();
      lots.dispose();
      groundMat.dispose();
    },
    [paths, lots, groundMat],
  );

  return (
    <>
      <mesh geometry={terrain} material={groundMat} receiveShadow />
      <mesh geometry={lots} material={lotMat} receiveShadow />
      <mesh geometry={paths} material={pathMat} receiveShadow />
      <mesh geometry={bridges} castShadow receiveShadow>
        <meshStandardMaterial color={pal.concrete} roughness={0.85} />
      </mesh>
    </>
  );
}

/* --- Buildings: brick and stone by day, glass that reflects, windows lit at night ---- */

export function Buildings({ modern, light, detail = false }: { modern: boolean; light: React.RefObject<Lighting>; detail?: boolean }) {
  const { gl } = useThree();
  const geometry = useMemo(() => buildingGeometry(), []);
  useEffect(
    () => () => {
      for (const s of Object.values(geometry)) {
        s.walls.dispose();
        s.roofs.dispose();
        s.tiles.dispose();
      }
    },
    [geometry],
  );
  const materials = useMemo(() => {
    const made = makeBuildingMaterials(Math.min(8, gl.capabilities.getMaxAnisotropy()), modern, detail);
    // (the roofs too, from a distance, are their own photographs: aerialFar.ts)
    if (modern)
      for (const m of Object.values(made)) {
        aerialFarPatch(m.roofs, 'aerial-far');
        aerialFarPatch(m.tiles, 'aerial-far');
      }
    return made;
  }, [modern, gl, detail]);
  useEffect(() => () => disposeBuildingMaterials(materials), [materials]);

  useFrame(() => {
    if (!modern) return;
    const night = light.current?.night ?? 0;
    for (const m of Object.values(materials)) m.walls.emissiveIntensity = night * 2.2;
  });

  return (
    <>
      {STYLES.map((s) => (
        <group key={s}>
          <mesh geometry={geometry[s].walls} material={materials[s].walls} castShadow receiveShadow />
          <mesh geometry={geometry[s].roofs} material={materials[s].roofs} castShadow receiveShadow />
          <mesh geometry={geometry[s].tiles} material={materials[s].tiles} castShadow receiveShadow />
        </group>
      ))}
    </>
  );
}

/* --- Trees ------------------------------------------------------------------------- */

/** Seconds a tree takes to grow back (or a lamp or the Fence to go back up) */
const GROW = 1.6;
/** Trees that can be seen toppling at once */
const FALLING = 24;

/** The turn that tips something upright over by `angle`, toward (ux, uz) */
function tipOver(q: THREE.Quaternion, axis: THREE.Vector3, f: Fall) {
  return q.setFromAxisAngle(axis.set(f.uz, 0, -f.ux), f.angle);
}

/** Seen only by the sun's shadow camera */
const SHADOW_LAYERS = (() => {
  const l = new THREE.Layers();
  l.set(SHADOW_ONLY_LAYER);
  return l;
})();

/** A geometry's bounding sphere placed by `m` */
function sphereOf(geometry: THREE.BufferGeometry, m: THREE.Matrix4) {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  return { sphere: geometry.boundingSphere!, matrix: m };
}

export function Trees({
  modern,
  still,
  season,
  quality = 'balanced',
}: {
  modern: boolean;
  still: boolean;
  season: Season;
  quality?: CampusGraphics['quality'];
}) {
  // each kind of crown, and the trunks, is drawn by two meshes: one holding
  // just the trees in view, one (seen only by the sun) just those in the
  // shadow box; all the trees are kept in `sets` (see instanceCull.ts)
  const crownRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const crownShadowRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const trunks = useRef<THREE.InstancedMesh>(null);
  const trunkShadows = useRef<THREE.InstancedMesh>(null);
  const scene = useThree((s) => s.scene);
  // the ones toppling: the trunk above the stump, and the crown
  const fallTrunks = useRef<THREE.InstancedMesh>(null);
  const fallCrowns = useRef<(THREE.InstancedMesh | null)[]>([]);
  const detail = TREE_DETAIL[quality];
  const winter = season === 'winter';
  // a crown of each kind in leaf, and bare for winter (the conifers keep theirs)
  const shapes = useMemo(() => {
    const conifer = coniferCrown();
    return {
      leafy: [...CROWN_SHAPES.map((sh) => leafyCrown(sh, detail.lobes)), conifer],
      bare: [...CROWN_SHAPES.map((sh) => bareCrown(sh, detail.forks)), conifer],
    };
  }, [detail]);
  const crowns = winter ? shapes.bare : shapes.leafy;
  const trunkGeo = useMemo(() => trunkGeometry(), []);
  const wind = useMemo(() => ({ value: 0 }), []);
  const crownMat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.45 });
    windPatch(m, wind, 0.03, 'campus-crown');
    foliagePatch(m, detail);
    snowPatch(m, `campus-crown-${quality}`);
    return m;
  }, [wind, detail, quality]);
  const trunkMat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ roughness: 1 });
    barkPatch(m);
    return m;
  }, []);
  useEffect(
    () => () => {
      new Set([...shapes.leafy, ...shapes.bare]).forEach((g) => g.dispose());
      crownMat.dispose();
    },
    [shapes, crownMat],
  );
  useEffect(
    () => () => {
      trunkGeo.dispose();
      trunkMat.dispose();
    },
    [trunkGeo, trunkMat],
  );

  // which kind of crown each tree gets, and its place in that kind's mesh
  const byShape = useMemo(() => {
    const out: number[][] = Array.from({ length: CROWN_KINDS }, () => []);
    const slot: [number, number][] = [];
    TREES.forEach(([x, z], i) => {
      const k = isConifer(i) ? CONIFER : (Math.abs(Math.floor(x * 7 + z * 3)) + i) % CROWN_SHAPES.length;
      slot[i] = [k, out[k].length];
      out[k].push(i);
    });
    return { out, slot };
  }, []);
  const sets = useMemo(
    () => ({ crowns: byShape.out.map((list) => new CulledInstances(list.length)), trunks: new CulledInstances(TREES.length) }),
    [byShape],
  );

  const tmp = useMemo(
    () => ({
      m: new THREE.Matrix4(),
      part: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      tip: new THREE.Quaternion(),
      axis: new THREE.Vector3(),
      p: new THREE.Vector3(),
      sc: new THREE.Vector3(),
      up: new THREE.Vector3(0, 1, 0),
      colour: new THREE.Color(),
      fallN: Array.from({ length: CROWN_KINDS }, () => 0),
    }),
    [],
  );
  /** Place tree i, grown `k` of the way (0 a stump, 1 whole); `bounds`
      takes its bounding spheres from this placing (do so whole-grown) */
  const place = (i: number, k: number, bounds = false) => {
    const { m, q, p, sc, up } = tmp;
    const [x, z, s] = TREES[i];
    const g = groundAt(x, z);
    q.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2));
    const tall = 0.09 + 0.91 * k;
    m.compose(p.set(x, g, z), q, sc.set(s * (0.6 + 0.4 * k), s * tall, s * (0.6 + 0.4 * k)));
    sets.trunks.setMatrix(i, m, bounds ? sphereOf(trunkGeo, m) : undefined);
    const [shape, j] = byShape.slot[i];
    q.setFromAxisAngle(up, (i * 1.7) % (Math.PI * 2));
    const c = 3.1 * s * k;
    m.compose(p.set(x, g + 5.4 * s * tall, z), q, sc.set(c, c, c));
    sets.crowns[shape].setMatrix(j, m, bounds ? sphereOf(crowns[shape], m) : undefined);
  };

  useLayoutEffect(() => {
    const colour = new THREE.Color();
    TREES.forEach((_, i) => {
      place(i, 1, true);
      if (damage.down.tree.has(i)) place(i, 0);
      sets.trunks.setColour(i, colour.set(barkColour(i, modern)));
    });
    byShape.out.forEach((list, k) => {
      list.forEach((i, j) => sets.crowns[k].setColour(j, colour.set(leafColour(i, modern, season))));
      // (each mesh gets its colours, so the same shader, from the start)
      for (const mesh of [crownRefs.current[k], crownShadowRefs.current[k], fallCrowns.current[k]]) mesh?.setColorAt(0, colour);
    });
    trunks.current!.setColorAt(0, colour);
    trunkShadows.current!.setColorAt(0, colour);
    fallTrunks.current!.setColorAt(0, colour);
    // place reads only refs and stable memos
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modern, byShape, season, crowns]);

  // knocked down: a stump; grown back: up from the stump
  const seen = useRef(damage.version);
  const growing = useRef(new Set<number>());
  useFrame(() => {
    if (!still) wind.value = sim.time;
    if (seen.current !== damage.version) {
      seen.current = damage.version;
      for (const i of damage.down.tree.keys()) place(i, 0);
      for (const i of damage.back.tree.keys()) growing.current.add(i);
    }
    for (const i of growing.current) {
      const since = damage.back.tree.get(i);
      const k = since === undefined ? 1 : Math.min(1, (damage.now - since) / GROW);
      place(i, damage.down.tree.has(i) ? 0 : 1 - (1 - k) ** 3);
      if (k >= 1) {
        growing.current.delete(i);
        damage.back.tree.delete(i);
      }
    }
    // (placing marks the sets changed: their meshes are written at the next render)

    // toppling: turned about the top of the stump, the way it was hit
    const { m, part, q, tip, axis, p, sc, up, colour, fallN } = tmp;
    let n = 0;
    fallN.fill(0);
    for (const [i, f] of damage.falling.tree) {
      if (n >= FALLING) break;
      const [x, z, s] = TREES[i];
      tipOver(tip, axis, f);
      p.set(x, groundAt(x, z) + STUMP * s, z);
      q.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2)).premultiply(tip);
      fallTrunks.current!.setColorAt(n, colour.set(barkColour(i, modern)));
      fallTrunks.current!.setMatrixAt(n++, m.compose(p, q, sc.set(s, s * (1 - STUMP / 3.6), s)));
      const [shape] = byShape.slot[i];
      const mesh = fallCrowns.current[shape]!;
      q.setFromAxisAngle(up, (i * 1.7) % (Math.PI * 2)).premultiply(tip);
      part.compose(p.set(0, (CROWN_Y - STUMP) * s, 0).applyQuaternion(tip), q, sc.setScalar(3.1 * s));
      part.elements[12] += x;
      part.elements[13] += groundAt(x, z) + STUMP * s;
      part.elements[14] += z;
      mesh.setMatrixAt(fallN[shape], part);
      mesh.setColorAt(fallN[shape]++, colour.set(leafColour(i, modern, season)));
    }
    if (n || fallTrunks.current!.count) {
      fallTrunks.current!.count = n;
      fallTrunks.current!.instanceMatrix.needsUpdate = true;
      fallTrunks.current!.instanceColor!.needsUpdate = true;
      fallCrowns.current.forEach((mesh, k) => {
        if (!mesh) return;
        mesh.count = fallN[k];
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      });
    }
  });

  // before each render (the main one, the occlusion pass's, the shadow map's
  // comes inside the main one): the trees in this camera's view into the
  // meshes it sees, the trees in the shadow box into the sun's
  useEffect(() => {
    const prev = scene.onBeforeRender;
    const view = new THREE.Frustum();
    let sun: THREE.DirectionalLight | null = null;
    let lookFor = 0;
    scene.onBeforeRender = function (renderer, sc, camera, target, material, group) {
      prev.call(this, renderer, sc, camera, target, material, group);
      if (!sun && lookFor-- <= 0) {
        sun = shadowLight(scene, null);
        lookFor = 60;
      } else if (sun) sun = shadowLight(scene, sun);
      const inView = viewFrustum(camera, view);
      const inShadow = sun ? shadowFrustum(sun) : null;
      sets.crowns.forEach((set, k) => {
        const main = crownRefs.current[k];
        const shade = crownShadowRefs.current[k];
        if (main) set.fill(main, inView);
        if (shade && inShadow && shade.castShadow) set.fill(shade, inShadow);
      });
      if (trunks.current) sets.trunks.fill(trunks.current, inView);
      if (trunkShadows.current && inShadow) sets.trunks.fill(trunkShadows.current, inShadow);
    };
    return () => {
      scene.onBeforeRender = prev;
    };
  }, [scene, sets]);
  // a mesh made anew (a change of season) starts empty: fill it in full next time
  useLayoutEffect(() => {
    sets.crowns.forEach((set) => set.touch());
    sets.trunks.touch();
  }, [sets, crowns, crownMat]);

  return (
    <>
      <instancedMesh ref={trunks} args={[trunkGeo, trunkMat, TREES.length]} frustumCulled={false} receiveShadow />
      <instancedMesh
        ref={trunkShadows}
        args={[trunkGeo, trunkMat, TREES.length]}
        count={0}
        frustumCulled={false}
        castShadow
        layers={SHADOW_LAYERS}
      />
      {crowns.map((g, k) => (
        <instancedMesh
          key={k}
          ref={(el) => {
            crownRefs.current[k] = el;
          }}
          args={[undefined, undefined, byShape.out[k].length]}
          geometry={g}
          material={crownMat}
          frustumCulled={false}
          receiveShadow
          userData={{ noAO: winter && k !== CONIFER }}
        />
      ))}
      {crowns.map((g, k) => (
        <instancedMesh
          key={`shadow${k}`}
          ref={(el) => {
            crownShadowRefs.current[k] = el;
          }}
          args={[undefined, undefined, byShape.out[k].length]}
          geometry={g}
          material={crownMat}
          count={0}
          frustumCulled={false}
          castShadow={k === CONIFER || !winter || detail.branchShadows}
          visible={k === CONIFER || !winter || detail.branchShadows}
          layers={SHADOW_LAYERS}
          userData={{ noAO: true }}
        />
      ))}
      <instancedMesh ref={fallTrunks} args={[trunkGeo, trunkMat, FALLING]} count={0} frustumCulled={false} castShadow receiveShadow />
      {crowns.map((g, k) => (
        <instancedMesh
          key={`fall${k}`}
          ref={(el) => {
            fallCrowns.current[k] = el;
          }}
          args={[undefined, undefined, FALLING]}
          geometry={g}
          material={crownMat}
          count={0}
          frustumCulled={false}
          castShadow={k === CONIFER || !winter || detail.branchShadows}
          receiveShadow
          userData={{ noAO: winter && k !== CONIFER }}
        />
      ))}
    </>
  );
}

/* --- Grass: blades on the lawns, centred a little ahead of the camera ---------------------- */

const ahead = new THREE.Vector3();

/** Blade colours, base and tip, for each season that has grass showing */
const BLADES: Record<Season, [string, string]> = {
  spring: ['#4b8430', '#9cc45a'],
  summer: ['#4d7a30', '#8aab4f'],
  autumn: ['#5f7332', '#a8a457'],
  winter: ['#5f6b45', '#9a9c80'],
};

function Grass({ count, still, season }: { count: number; still: boolean; season: Season }) {
  const grass = useMemo(
    () => createGrass(count, { base: new THREE.Color(BLADES[season][0]), tip: new THREE.Color(BLADES[season][1]) }, undefined, grassHeldDown()),
    [count, season],
  );
  useEffect(() => () => grass.dispose(), [grass]);
  useFrame(({ camera }) => {
    camera.getWorldDirection(ahead);
    ahead.y = 0;
    ahead.normalize();
    grass.update(still ? 0 : sim.time, camera.position.x + ahead.x * 9, camera.position.z + ahead.z * 9);
  });
  return <primitive object={grass.mesh} />;
}

/* --- Snowfall: flakes drifting down in a box that follows the camera ------------- */

/** Flakes, and the side of the box they fall in, metres */
const FLAKES = 7000;
const FLAKE_BOX = 64;

function Snowfall({ still, light }: { still: boolean; light: React.RefObject<Lighting> }) {
  const { size, gl } = useThree();
  const flakes = useMemo(() => {
    const at = new Float32Array(FLAKES * 3);
    let seed = 987654321;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < at.length; i++) at[i] = rand() * FLAKE_BOX;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
    const uniforms = {
      uTime: { value: 0 },
      uCentre: { value: new THREE.Vector3() },
      uBox: { value: FLAKE_BOX },
      uPixels: { value: 800 },
      uBright: { value: 1 },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uCentre;
        uniform float uBox;
        uniform float uPixels;
        varying float vFade;
        void main() {
          vec3 p = position;
          float drift = fract(position.x * 13.17 + position.z * 7.31);
          p.y -= uTime * (0.8 + 0.7 * drift);
          p.x += sin(uTime * (0.5 + drift) + position.z) * 0.6 + uTime * 0.25;
          p.z += cos(uTime * 0.43 + position.x * 1.7) * 0.5;
          // wrapped into a box centred on the camera
          p = mod(p - uCentre + 0.5 * uBox, uBox) - 0.5 * uBox + uCentre;
          vec4 view = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * view;
          float d = max(0.3, -view.z);
          gl_PointSize = clamp(0.035 * uPixels / d, 1.0, 9.0);
          vFade = 1.0 - smoothstep(0.25 * uBox, 0.5 * uBox, length(p - uCentre));
        }`,
      fragmentShader: /* glsl */ `
        uniform float uBright;
        varying float vFade;
        void main() {
          float r = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.15, r) * vFade * 0.85;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(uBright), a);
        }`,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.userData.noAO = true;
    return { points, uniforms, geometry, material };
  }, []);
  useEffect(
    () => () => {
      flakes.geometry.dispose();
      flakes.material.dispose();
    },
    [flakes],
  );
  useFrame(({ camera }) => {
    const u = flakes.uniforms;
    if (!still) u.uTime.value = sim.time;
    u.uCentre.value.copy(camera.position);
    const fov = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov ?? 60);
    u.uPixels.value = (size.height * gl.getPixelRatio()) / (2 * Math.tan(fov / 2));
    // as bright as snow in this light: white by day, dim grey-blue at night
    u.uBright.value = THREE.MathUtils.lerp(1.25, 0.28, light.current?.night ?? 0);
  });
  return <primitive object={flakes.points} />;
}

/* --- Lamps along the footpaths ------------------------------------------------------- */

/** Real lights in the lamps nearest the runner, so after dark they light the
    runner and the path around them; the rest throw painted pools of light */
const LIT = 4;

function poolTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function Lamps({ modern, light, player }: { modern: boolean; light: React.RefObject<Lighting>; player: React.RefObject<PlayerState> }) {
  const posts = useRef<THREE.InstancedMesh>(null);
  const glass = useRef<THREE.InstancedMesh>(null);
  const pools = useRef<THREE.InstancedMesh>(null);
  const bulbs = useRef<(THREE.PointLight | null)[]>([]);
  const since = useRef(1);

  const parts = useMemo(() => {
    const pole = new THREE.CylinderGeometry(0.05, 0.075, 4, 8).translate(0, 2, 0);
    const base = new THREE.CylinderGeometry(0.12, 0.14, 0.5, 8).translate(0, 0.25, 0);
    const cap = new THREE.ConeGeometry(0.24, 0.2, 8).translate(0, 4.5, 0);
    const collar = new THREE.CylinderGeometry(0.07, 0.07, 0.12, 8).translate(0, 4.02, 0);
    const metal = mergeGeometries([pole, base, cap, collar].map((g) => g.toNonIndexed()));
    [pole, base, cap, collar].forEach((g) => g.dispose());
    const map = poolTexture();
    return {
      metal,
      lantern: new THREE.CylinderGeometry(0.17, 0.11, 0.38, 8).translate(0, 4.27, 0),
      pool: new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2),
      map,
      metalMat: new THREE.MeshStandardMaterial({ color: '#1d1f22', roughness: 0.45, metalness: 0.6 }),
      glassMat: new THREE.MeshStandardMaterial({ color: '#efe4cf', roughness: 0.2, emissive: '#ffc27a', emissiveIntensity: 0 }),
      poolMat: new THREE.MeshBasicMaterial({
        map,
        color: '#ffb766',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    };
  }, []);
  useEffect(
    () => () => {
      for (const v of Object.values(parts)) v.dispose();
    },
    [parts],
  );

  /** Stand lamp i up, `k` of the way (0 knocked down, 1 upright), or
      show it toppling over */
  const stand = useMemo(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    const p = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    return (i: number, k: number, fall?: Fall) => {
      const [x, z] = LAMPS[i];
      const g = groundAt(x, z);
      if (fall) m.compose(p.set(x, g, z), tipOver(q, axis, fall), one);
      else m.makeScale(k, k, k).setPosition(x, g, z);
      posts.current!.setMatrixAt(i, m);
      glass.current!.setMatrixAt(i, m);
      m.makeScale(fall ? 0 : k, fall ? 0 : k, fall ? 0 : k).setPosition(x, g + 0.32, z);
      pools.current!.setMatrixAt(i, m);
    };
  }, []);
  useLayoutEffect(() => {
    LAMPS.forEach((_, i) => stand(i, damage.down.lamp.has(i) ? 0 : 1));
    for (const r of [posts, glass, pools]) {
      r.current!.instanceMatrix.needsUpdate = true;
      r.current!.computeBoundingSphere();
    }
  }, [stand]);

  const seen = useRef(damage.version);
  const rising = useRef(new Set<number>());

  useFrame((_, delta) => {
    // knocked down, and put back up
    let dirty = false;
    if (seen.current !== damage.version) {
      seen.current = damage.version;
      for (const i of damage.down.lamp.keys()) stand(i, 0);
      for (const i of damage.back.lamp.keys()) rising.current.add(i);
      dirty = true;
      since.current = 1; // and re-pick the lit lamps
    }
    for (const i of rising.current) {
      const at = damage.back.lamp.get(i);
      const k = at === undefined ? 1 : Math.min(1, (damage.now - at) / GROW);
      stand(i, damage.down.lamp.has(i) ? 0 : 1 - (1 - k) ** 3);
      if (k >= 1) {
        rising.current.delete(i);
        damage.back.lamp.delete(i);
      }
      dirty = true;
    }
    for (const [i, f] of damage.falling.lamp) {
      stand(i, 1, f);
      dirty = true;
    }
    if (dirty) for (const r of [posts, glass, pools]) r.current!.instanceMatrix.needsUpdate = true;

    const night = modern ? (light.current?.night ?? 0) : 0;
    parts.glassMat.emissiveIntensity = night * 9;
    parts.poolMat.opacity = night * 0.6;
    pools.current!.visible = night > 0.03;

    // twice a second, move the real lights to the lamps nearest the runner
    since.current += delta;
    const s = player.current;
    if (since.current > 0.5 && s) {
      since.current = 0;
      const near = LAMPS.map(([x, z], i) => [(x - s.x) ** 2 + (z - s.z) ** 2 + (damage.down.lamp.has(i) ? 1e9 : 0), i]).sort((a, b) => a[0] - b[0]);
      bulbs.current.forEach((b, k) => {
        const lamp = LAMPS[near[k]?.[1] ?? -1];
        if (b && lamp) b.position.set(lamp[0], groundAt(lamp[0], lamp[1]) + 4.1, lamp[1]);
      });
    }
    // always there, dark by day: adding lights later would recompile every material
    for (const b of bulbs.current) if (b) b.intensity = night * 60;
  });

  return (
    <>
      {Array.from({ length: LIT }, (_, k) => (
        <pointLight
          key={k}
          ref={(el) => {
            bulbs.current[k] = el;
          }}
          color="#ffb873"
          distance={22}
          decay={2}
          intensity={0}
        />
      ))}
      <instancedMesh ref={posts} args={[parts.metal, parts.metalMat, LAMPS.length]} castShadow />
      <instancedMesh ref={glass} args={[parts.lantern, parts.glassMat, LAMPS.length]} />
      <instancedMesh ref={pools} args={[parts.pool, parts.poolMat, LAMPS.length]} renderOrder={2} userData={{ noAO: true }} />
    </>
  );
}

/* --- Landmarks --------------------------------------------------------------------- */

export function Landmarks({ fencePaint }: { fencePaint: FencePaint }) {
  const sky = LANDMARKS.find((l) => l.n === 'Walking to the Sky');
  const scotty = LANDMARKS.find((l) => l.n === 'Scotty');
  return (
    <>
      {FENCE && <Fence paint={fencePaint} />}
      {sky && <WalkingToTheSky x={sky.x} z={sky.z} />}
      {scotty && <Scotty x={scotty.x} z={scotty.z} />}
      <CampusSigns />
      {BUILDINGS.filter((b) => b.spire).map((b) => (
        <mesh key={b.name} position={[b.centre[0], b.top + (b.spire! - (b.top - b.base)) / 2, b.centre[1]]} castShadow>
          <coneGeometry args={[3.6, b.spire! - (b.top - b.base), 8]} />
          <meshStandardMaterial color="#8a8478" roughness={0.9} />
        </mesh>
      ))}
    </>
  );
}

/** The Fence on the Cut, under its many coats of paint, in sections that
    can each be knocked flat and put back. The paint (fencePaint.ts) is one
    canvas the length of the whole Fence: its sides take it continuously,
    each reading left to right from its own side. */
function Fence({ paint }: { paint: FencePaint }) {
  const { segs, total } = useMemo(() => {
    const lens = FENCE_PIECES.map(([ax, az, bx, bz]) => Math.hypot(bx - ax, bz - az));
    const total = lens.reduce((a, l) => a + l, 0) || 1;
    let s0 = 0;
    const segs = FENCE_PIECES.map(([ax, az, bx, bz], i) => {
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      const len = lens[i];
      const geo = new THREE.BoxGeometry(len + 0.02, 1.6, 0.5);
      // where each point of this section is along the whole Fence
      const pos = geo.attributes.position;
      const nrm = geo.attributes.normal;
      const uv = geo.attributes.uv;
      for (let k = 0; k < pos.count; k++) {
        const along = Math.min(total, Math.max(0, s0 + pos.getX(k) + len / 2));
        const v = (pos.getY(k) + 0.8) / 1.6;
        const nz = nrm.getZ(k);
        // the far side reads the other way; the top takes the paint's top edge
        uv.setXY(k, nz < -0.5 ? 1 - along / total : along / total, nrm.getY(k) > 0.5 ? 0.98 : v);
      }
      s0 += len;
      return { pos: [mx, groundAt(mx, mz) + 0.8, mz] as [number, number, number], rot: -Math.atan2(bz - az, bx - ax), geo };
    });
    return { segs, total };
  }, []);
  useEffect(() => () => segs.forEach((s) => s.geo.dispose()), [segs]);
  const canvas = useMemo(() => document.createElement('canvas'), []);
  const material = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    // glossy fresh paint, a little bright, as it always looks
    return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.3, roughness: 0.35 });
  }, [canvas]);
  useEffect(() => {
    paintCanvas(canvas, paint, total);
    if (material.map) material.map.needsUpdate = true;
  }, [paint, canvas, material, total]);
  useEffect(
    () => () => {
      material.map?.dispose();
      material.dispose();
    },
    [material],
  );
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const seen = useRef(-1);
  const rising = useRef(new Set<number>());
  useFrame(() => {
    if (seen.current !== damage.version) {
      seen.current = damage.version;
      refs.current.forEach((m, i) => {
        if (m) m.visible = !damage.down.fence.has(i);
      });
      for (const i of damage.back.fence.keys()) rising.current.add(i);
    }
    for (const i of rising.current) {
      const m = refs.current[i];
      const at = damage.back.fence.get(i);
      const k = at === undefined ? 1 : Math.min(1, (damage.now - at) / GROW);
      if (m) {
        m.scale.set(1, Math.max(0.001, 1 - (1 - k) ** 3), 1);
        m.position.y = segs[i].pos[1] - 0.8 * (1 - m.scale.y);
      }
      if (k >= 1) {
        rising.current.delete(i);
        damage.back.fence.delete(i);
      }
    }
  });
  return (
    <>
      {segs.map((s, i) => (
        <mesh
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          position={s.pos}
          rotation={[0, s.rot, 0]}
          geometry={s.geo}
          material={material}
          castShadow
          receiveShadow
        />
      ))}
    </>
  );
}

/** The Scottish terrier, in bronze on his plinth */
function Scotty({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, groundAt(x, z), z]}>
      <mesh position={[0, 0.55, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.6, 1.1, 1.0]} />
        <meshStandardMaterial color="#9d968a" roughness={0.9} />
      </mesh>
      <mesh position={[0, 1.42, 0]} castShadow>
        <boxGeometry args={[1.15, 0.55, 0.42]} />
        <meshStandardMaterial color="#3e352d" metalness={0.7} roughness={0.4} />
      </mesh>
      <mesh position={[0.62, 1.72, 0]} castShadow>
        <boxGeometry args={[0.42, 0.42, 0.36]} />
        <meshStandardMaterial color="#3e352d" metalness={0.7} roughness={0.4} />
      </mesh>
    </group>
  );
}

/* --- The runner: posed each frame where the player is; hidden in first person ------------- */

/** The closet's open and the camera can circle you: on foot, with nothing
    else (a game, a seat, the wheel, a photo) holding the view */
/** The clip for a move at the chess table, as the piece lands */
const landedSound = (name: string) => playChessSound(name as ChessSound);

const dressingNow = (s: PlayerState) => s.dressing && s.mode === 'walk' && !arena.on && !s.seat && !aboard() && fieldGoal.phase === 'off' && !topple.on && !photo.on;

/** Whether your legs are running, in a fight (and not only taking the step a punch does) */
const running = (s: PlayerState) => (brawl.on || brawl.hurt.t < 0.6 ? brawl.ran : s.speed) > 2.6;

/** What a fight has your body doing: a blow, one that's just hit you, or your hands up in case there's another. Null: nothing */
function yourMove(s: PlayerState): { as: Drawing; quick: number } | null {
  const h = brawl.hurt;
  if (h.t < 0.6) {
    const from = -Math.sin(s.facing) * h.vx - Math.cos(s.facing) * h.vz;
    if (h.t < 0.15) return { as: from > 0 ? PITCHED : REELS[h.blow][h.side > 0 ? 0 : 1], quick: 24 };
    return { as: GUARD, quick: SETTLED };
  }
  if (brawl.on) return during(brawl.blow, brawl.t);
  // (off somewhere, they come down)
  return !s.airborne && s.speed < 4 && brawl.n > 0 && squaredUp(bothered()) ? { as: GUARD, quick: SETTLED } : null;
}

function Runner({
  player,
  view,
  seat,
  body,
  closet: own,
  still,
}: {
  player: React.RefObject<PlayerState>;
  view: CampusGraphics['view'];
  seat: React.RefObject<THREE.Object3D | null>;
  body: Garage['body'];
  closet: Closet;
  still: boolean;
}) {
  const rig = useMemo(() => buildRunner(), []);
  useEffect(() => () => rig.dispose(), [rig]);
  // (this is you, for everyone else's page too: yourself.ts)
  useEffect(() => {
    yourself.rig = rig;
    return () => {
      yourself.rig = null;
    };
  }, [rig]);
  // (in a dunk contest you're in a vest; at a penalty shootout you're in a football kit: a T-shirt of your build
  // with it painted on, the backpack left behind; and a keeper's in goal)
  const football = useSyncExternalStore(subscribePenalty, () => (!penalty.on ? null : penalty.turn === 'them' && penalty.phase !== 'over' ? YOU_KEEPING : YOU_KIT));
  const dunking = useSyncExternalStore(subscribeContest, () => contest.on);
  const kitted = dunking ? YOU_HOOPS[FITS[own.fit].build] : football;
  const inKit = !!kitted;
  const closet = useMemo<Closet>(() => (inKit ? { ...own, fit: FITS[own.fit].build === 'f' ? 'jeans' : 'tee', pack: false } : own), [own, inKit]);
  /** how much of the jetpack's hang is in the body (eased) */
  const jetW = useRef(0);
  // how much of each there is on your back, as you put them on and off
  const onBack = useRef({ jet: 0, pack: closet.pack ? 1 : 0 });
  const swing = useRef(jetSwing());
  const jetWas = useRef({ on: false, along: 0, across: 0, vy: 0 });
  const leapt = useRef(0);
  const anim = useRef<RunnerAnim>({ phase: 0, time: 0, air: 0, bank: 0 });
  // in a game: easing from one pose into the next, landings in the knees
  const flow = useMemo(() => makeFlow(), []);
  // the volleyball's footwork, and how much of a run it is (0 … 1)
  const legsOn = useMemo(() => makeYourBody(), []);
  const stepped = useRef(0);
  // and from one thing you're doing into another
  const doing = useMemo(() => makeBodyFlow(rig), [rig]);
  const throws = useRef({ n: 0, t: 9 });
  // the hand a game has on something, how much, and where you were
  const grip = useRef(makeGrip());
  const drift = useRef(0);
  const flowIn = useMemo<FlowIn>(() => ({ pose: 'none', poseT: 0, hand: 1, cross: -1, bounce: 1, airborne: false, y: 0, dt: 0 }), []);
  // footprints in the snow, and the clock they fade by
  const prints = useMemo(() => new SkidMarks({ colour: SNOW_MARK, lit: true, count: 600 }), []);
  useEffect(() => () => prints.dispose(), [prints]);
  const printClock = useRef(0);
  // vapour off the wingtips, whenever the wings are out (brighter the faster you fly)
  const trails = useMemo(() => [new WingTrail(), new WingTrail()], []);
  useEffect(() => () => trails.forEach((t) => t.dispose()), [trails]);
  const { camera } = useThree();
  // your body, in a fight; and your hands closed, for when you're throwing them
  const fight = useMemo(() => new RigFight(), []);
  const fists = useMemo(() => new Fists(), []);
  useEffect(() => () => fists.dispose(), [fists]);
  useEffect(() => fists.colour(closet.skin), [fists, closet.skin]);
  // a move of yours at the chess table: the reach out to the board
  const seatMood = useRef(seated());
  const pondered = useRef(0);
  // the same MakeHuman bodies as the people, once they're here: yours is
  // the outfit the closet picked, under the hair it picked
  const [people, setPeople] = useState<HumanSet | null>(null);
  useEffect(() => {
    let live = true;
    let again = 0;
    // (not to be had: you're the stand-in for now, and it's asked for again every so often)
    const ask = () =>
      void loadHumans().then((set) => {
        if (!live) return;
        if (set) setPeople(set);
        else again = window.setTimeout(ask, 20000);
      });
    ask();
    return () => {
      live = false;
      window.clearTimeout(again);
    };
  }, []);
  const [figure, setFigure] = useState<{ human: HumanCrowd; rest: FigureRest } | null>(null);
  useEffect(() => {
    if (!people) return;
    const find = (b: Baked) => people.models.find((m) => m.name === b.model && (m.sex === 'male') === (b.build === 'm'));
    const worn = find(FITS[closet.fit]) ?? people.models[0];
    const donor = find(HAIRS[closet.hair]) ?? worn;
    const spliced = donor === worn ? null : withHair(worn, donor);
    const whole = spliced ?? worn.lods[0];
    // (and what they see of themselves on a skateboard)
    const limbs = limbsOf(whole);
    const human = new HumanCrowd({ models: [{ ...worn, lods: [whole, limbs] }], atlas: people.atlas }, 1);
    human.meshes[0][1].castShadow = false;
    // (in its colours before it's ever drawn)
    human.colours(0, new THREE.Color(closet.skin), new THREE.Color(closet.hairColour), new THREE.Color(closet.top), new THREE.Color(closet.bottom), 0.15, kitted);
    setFigure({ human, rest: fitRig(rig, worn.skeleton) });
    return () => {
      human.dispose();
      limbs.dispose();
      spliced?.dispose();
    };
    // (a change of colour alone is the next effect's)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rig, people, closet.fit, closet.hair]);
  useEffect(() => {
    figure?.human.colours(0, new THREE.Color(closet.skin), new THREE.Color(closet.hairColour), new THREE.Color(closet.top), new THREE.Color(closet.bottom), 0.15, kitted);
  }, [figure, closet.skin, closet.hairColour, closet.top, closet.bottom, kitted]);

  useFrame((state, delta) => {
    const s = player.current;
    if (!s) return;
    // (in a game's slow motion, your arms and legs slow with you)
    const dt = Math.min(delta, 0.05) * sim.rate;
    printClock.current += dt;
    prints.tick(printClock.current);
    // (lying inside a buggy, nobody sees them, nor in a car, once they're
    // in; lining up a kick, the camera's behind them)
    // (thrown this frame: let go of as you were last drawn, before anything
    // poses you again)
    if (s.thrown && !s.thrown.doll && s.mode === 'walk') {
      const near = Math.hypot(rig.root.position.x - s.x, rig.root.position.z - s.z) < 2.5 && Math.abs(rig.root.position.y - s.y) < 2.5;
      comeOff(s.thrown, buildOfRig(rig), near ? stanceOfRig(rig) : stood(s), s.y);
      // (into a wall hurts; off a board it's the ground that does)
      if (s.thrown.how === 'wall' && s.thrown.doll) struck(s.thrown.doll, s.thrown.dx * s.thrown.speed, s.thrown.dz * s.thrown.speed);
    }
    const boarding = s.mode === 'ride' && !!s.boarding;
    // (what you're on: your own ride, or a car you took, a sports car's
    // seat being one you're seen in)
    const on = jack.car ? jack.spec!.body : body;
    const inCar = on === 'car';
    rig.root.visible = ((view === 'behind' ? !s.camClose : s.camOut) || arena.on || s.mode === 'fly' || s.showroom || dressingNow(s) || photo.on || fieldGoal.phase !== 'off' || !!s.seat) && (boarding || (!(s.mode === 'ride' && on === 'buggy') && !inCar)) && !topple.on;
    // (posed for this: over from whatever you were doing the frame before,
    // if anyone could see it)
    const posed = (what: string, T?: number) => {
      if (!rig.root.visible) doing.key = '';
      else flowBody(rig, doing, what, dt, T);
    };
    // on the Ferris wheel: in your car as it goes round (even in a photo,
    // if the wheel's still turning), getting in and out
    const onWheel = wheel.ride && s.mode === 'walk' ? riderPose(wheel.ride) : null;
    // what's on your back: the backpack, or the jetpack in its place, or
    // nothing where there's a seat back it would go through; put on and
    // taken off, rather than there one frame and gone the next
    if (!photo.on) {
      // (nor in the water: that's left on the bank)
      const backed = !!onWheel?.sitting || (!!s.swim && !s.jet.equipped) || (s.mode === 'ride' && isCraft(body)) || (s.mode === 'ride' && (body === 'kart' || body === 'buggy' || !!jack.car || isCarBody(body)));
      const k = still ? 1 : Math.min(1, dt * 14);
      const w = onBack.current;
      w.jet += ((s.jet.equipped && !backed ? 1 : 0) - w.jet) * k;
      w.pack += ((closet.pack && !s.jet.equipped && !backed ? 1 : 0) - w.pack) * k;
      wear(rig.jet, w.jet);
      for (const p of rig.pack) wear(p, w.pack);
      for (const p of rig.straps) wear(p, Math.max(w.jet, w.pack));
    }
    if (onWheel && (onWheel.sitting || photo.on)) {
      rig.root.position.set(onWheel.x, onWheel.y, onWheel.z);
      wheelYaw.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, onWheel.facing + Math.PI);
      wheelAxle.set(Math.cos(WHEEL.yaw), 0, -Math.sin(WHEEL.yaw));
      rig.root.quaternion.setFromAxisAngle(wheelAxle, -onWheel.swing).multiply(wheelYaw);
      if (!photo.on && onWheel.sitting) {
        freshBody(doing);
        poseAloft(rig, anim.current, still ? 0 : dt, CAR_FLOOR - 0.02 - CAR_HIPS);
        posed('wheel', 0.35);
      }
      if (onWheel.sitting) return;
    }
    // in photo mode, the runner holds the pose they were caught in
    if (photo.on) return;
    freshBody(doing);
    if (s.mode !== 'ride' || body !== 'skate' || s.boarding) offBoard(rig);

    // the jetpack's flames, as hard as it fires
    const t = s.jet.thrust;
    for (let i = 0; i < rig.flames.length; i++) {
      const f = rig.flames[i];
      f.visible = t > 0.02;
      const flicker = 0.8 + 0.35 * Math.random();
      f.scale.set(0.75 + 0.35 * t, t * flicker * (i % 2 ? 1.1 : 1), 0.75 + 0.35 * t);
    }

    if (s.mode === 'walk' && s.seat) {
      // at the chess table: sat facing it, reaching out to move
      // (in over the board for a piece at the far side, your hand on it
      // from the square it leaves to the square it lands on: chessSeat.ts)
      stepTable(state.clock.elapsedTime, dt, still, landedSound);
      rig.root.position.set(s.seat.x, groundAt(s.seat.x, s.seat.z) + SEAT_HIPS, s.seat.z);
      rig.root.rotation.set(0, s.seat.facing + Math.PI, 0);
      // (your chin on your hand, while somebody waits for you to move)
      pondered.current += ((pondering() ? 1 : 0) - pondered.current) * Math.min(1, dt * 3);
      poseAtTable(rig, anim.current, dt, 'user', pondered.current, seatMood.current);
      posed('table', 0.5);
      return;
    }
    if (s.mode === 'ride' && s.boarding && (jack.car || seat.current)) {
      // getting on: up off the ground where you stood, round to face the
      // way the ride does, and down onto its seat (or in at a car's door)
      if (inCar) {
        // (the driver's seat: where their eyes are along it, a bus's right up front)
        const to = along(s.ride.heading);
        const d = jack.spec?.eye[1] ?? 0;
        hipsAt.set(s.ride.x + to.x * d, s.ride.y + (jack.spec?.seat[1] ?? 0.8), s.ride.z + to.z * d);
        seatTurn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.ride.heading + Math.PI);
      } else {
        seat.current!.getWorldPosition(hipsAt);
        seat.current!.getWorldQuaternion(seatTurn);
      }
      const [bx, by, bz, k] = boardingAt(s.boarding, hipsAt.x, hipsAt.y, hipsAt.z);
      // (through the door of a sports car, under its roof, rather than over the top)
      const [x, y, z] = isCarBody(on) ? enterCar(s.boarding.from, k, hipsAt.x, hipsAt.y, hipsAt.z, s.ride.heading, CAR_SIZE[on].wid / 2, CAR_SIZE[on].seat[0]) : [bx, by, bz];
      rig.root.position.set(x, y, z);
      wheelYaw.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.boarding.facing + Math.PI);
      rig.root.quaternion.slerpQuaternions(wheelYaw, seatTurn, THREE.MathUtils.smoothstep(k, 0.1, 0.9));
      poseBoarding(rig, anim.current, on, k, dt);
      posed('board', 0.16);
      return;
    }
    if (s.mode === 'ride' && seat.current) {
      // sat on the ride, turned and banked with it
      if (inCar) {
        // (an ordinary car's seat is only a place in it: nobody sees you there but the people you're a ghost to)
        const [sx, sy] = jack.spec!.seat;
        rig.root.quaternion.setFromEuler(carTurn.set(-s.ride.pitch, s.ride.heading + s.ride.slide + Math.PI, -s.ride.lean));
        rig.root.position.set(sx, sy, jack.spec!.eye[1] - 0.12).applyQuaternion(rig.root.quaternion);
        rig.root.position.x += s.ride.x;
        rig.root.position.y += s.ride.y;
        rig.root.position.z += s.ride.z;
      } else {
        seat.current.getWorldPosition(rig.root.position);
        seat.current.getWorldQuaternion(rig.root.quaternion);
      }
      // (into a drift and out of it, the body goes with it)
      drift.current += (s.ride.drift - drift.current) * Math.min(1, dt * 9);
      poseRider(rig, anim.current, on, s.ride.steer, s.ride.lean, Math.abs(s.ride.speed), dt, on === 'skate' || on === 'buggy' || (isCraft(on) && on !== 'jetski') ? undefined : { speed: s.ride.speed, bump: s.ride.bump, drift: drift.current, boost: s.ride.boost > 0, airborne: s.ride.airborne });
      if (on === 'skate') {
        poseSkater(rig, s.ride.skate, feelOf(s.ride), seat.current.position.y, dt);
        // (in the air, a hand to the board, or both)
        for (let i = 0; i < 2 && seat.current.parent; i++) {
          const w = handOn(s.ride.skate, seat.current.position.y, i, hipsAt);
          if (w < 0.01) continue;
          rig.root.updateMatrixWorld(true);
          reachRig(rig.shoulder[i], rig.elbow[i], i === 0 ? 1 : -1, -rig.hands[i].position.y, seat.current.parent.localToWorld(hipsAt), w);
        }
      }
      if (isCraft(on)) poseOnCraft(rig, on, s.ride, sim.time);
      if (on === 'skate') noteHead(skateEyes, rig, s.ride);
      // both hands on the grips, wherever your weight's thrown and the bars are turned
      const grips = inCar ? undefined : (seat.current.userData.grips as THREE.Object3D[] | undefined);
      posed('ride');
      if (grips && grips.length === 2) {
        // (getting on, they come to them)
        const w = doing.on ? doing.t / doing.T : 1;
        for (let i = 0; i < 2; i++) {
          rig.root.updateMatrixWorld(true);
          reachRig(rig.shoulder[i], rig.elbow[i], i === 0 ? 1 : -1, -rig.hands[i].position.y, grips[i].getWorldPosition(hipsAt), w);
        }
        noteBody(rig, doing);
      }
      return;
    }
    if (s.swim && s.mode === 'walk') {
      poseSwim(rig, s);
      posed('swim', 0.3);
      return;
    }
    rig.root.position.set(s.x, s.y, s.z);
    rig.root.rotation.set(0, s.facing + Math.PI, 0);
    rig.body.position.z = 0;
    const feet = s.y;
    const before = anim.current.phase;
    // (in a game, the stride eased between speeds: see poseFlow)
    // (turning round while they're still going the old way, the feet only go
    // as fast as they're going forward)
    const pup = arena.on && s.mode === 'walk' ? arena.puppet : null;
    const stayed = leapt.current === arena.leapt;
    if (!stayed) {
      // (put somewhere else altogether: nothing to ease from)
      leapt.current = arena.leapt;
      resetFlow(flow);
      freshPose(rig);
      freshBody(doing);
      Object.assign(anim.current, { pace: undefined, swing: undefined, limbs: undefined, feet: undefined, was: undefined, push: 0, air: s.airborne ? 1 : 0 });
    }
    const forward = view === 'eyes' ? 1 : Math.max(0.25, Math.cos(s.facing - Math.atan2(-s.vx, -s.vz)));
    const gait = s.mode !== 'walk' || (!arena.on && (brawl.on || brawl.hurt.t < 0.6) && !running(s)) ? 0 : arena.on ? gaitSpeed(flow, s.speed, dt) : s.speed < 0.05 ? s.speed : s.speed * forward;
    anim.current.loose = !arena.on;
    // (a game's landings are poseFlow's)
    anim.current.give = arena.on ? 0 : 1;
    // (stepping into the wheel's car, its floor's under you)
    anim.current.kept = pup?.stride ?? null;
    animateRunner(rig, anim.current, gait, s.airborne, s.turnRate, dt, onWheel ? () => feet : (x, z) => standAt(x, z, feet).y);
    poseThrow(rig, s.throwT);
    // a punch or a kick, or being hit: over the run, turned and tipped as it has you (fightBody.ts)
    rig.fist[0] = rig.fist[1] = 0;
    if (s.mode !== 'walk' || arena.on || s.thrown) fight.off();
    else {
      const at = fight.step(rig, yourMove(s), s.x, feet, s.z, s.facing + Math.PI, s.vx, s.vz, s.airborne || running(s), dt * brawl.rate, view === 'eyes' ? s.pitch : NaN);
      if (at) {
        rig.root.rotation.set(at.tip, s.facing + Math.PI + at.turn, at.roll, 'YXZ');
        if (at.tip && (s.airborne || Math.abs(at.tip) > 0.4)) {
          // (in the air, over about the hips)
          hipsAt.set(0, 0.95, 0).applyEuler(rig.root.rotation);
          rig.root.position.set(s.x - hipsAt.x, s.y + 0.95 - hipsAt.y, s.z - hipsAt.z);
        }
      }
    }
    // (another throw, before the arm's back from the last one or not: up from where it is)
    if (s.throwT < throws.current.t) throws.current.n++;
    throws.current.t = s.throwT;
    if (fieldGoal.phase === 'runup' || fieldGoal.phase === 'flight') {
      const { x, z } = fieldGoal.spot;
      const h = aimHeading();
      kickLeg(rig, fieldGoal.phase === 'runup' ? fieldGoal.t - RUNUP : fieldGoal.t, x, groundAt(x, z) + 0.18, z, -Math.sin(h), -Math.cos(h), 0.085);
    }
    // thrown off the ride: a ragdoll, from however you were on it, till
    // you're getting up; and out of the heap you lay in as you do
    if (s.thrown && s.mode === 'walk') {
      const th = s.thrown;
      if (th.phase === 'up') {
        poseThrown(rig, th);
        const b = thrownBody(th);
        // (poseThrown has the body hung on the root at the hips: the root is where they are)
        rig.root.rotation.set(b.tilt, th.facing + Math.PI, 0, 'YXZ');
        rig.root.position.set(s.x, s.y + b.hips, s.z);
        // (and the hands on the ground while they're pushing off it)
        propHands(rig, b.tilt, th.facing, b.up, s.x, s.y, s.z);
      }
      if (th.doll) lieRig(rig, th.now, heap(th));
      if (th.phase === 'up') keepOut(rig, (x, z) => floorAt(x, z, s.y).y);
      for (const w of rig.wings) w.visible = false;
      rig.racket.visible = false;
      // (nothing to hand over: it starts from how you were drawn)
      posed('thrown', 0);
      return;
    }
    const g = s.glide;
    // (how far the wings have you laid out: gathering, and settling)
    const laid = THREE.MathUtils.smoothstep(g.open, 0, 1);
    // up on the jetpack: hung from it, tipped the way you're going (about
    // the hips), the legs trailing
    let hung = 0;
    let swung = 0;
    {
      const up = s.mode === 'walk' && s.jet.equipped && s.airborne && !arena.on;
      jetW.current += ((up ? 1 : 0) - jetW.current) * Math.min(1, dt * (up ? 5 : 9));
      const w = jetW.current * (1 - laid);
      if (w > 0.001) {
        const fx = -Math.sin(s.facing);
        const fz = -Math.cos(s.facing);
        const fwd = THREE.MathUtils.clamp((s.vx * fx + s.vz * fz) / 9, -0.5, 1);
        const side = THREE.MathUtils.clamp((s.vx * -fz + s.vz * fx) / 9, -1, 1);
        // (and what hangs from it swings: behind a push, on past a stop)
        const along = s.vx * fx + s.vz * fz;
        const across = s.vx * -fz + s.vz * fx;
        const was = jetWas.current;
        if (was.on && dt > 0) stepJetSwing(swing.current, (along - was.along) / dt, (across - was.across) / dt, (s.vy - was.vy) / dt, dt);
        Object.assign(was, { on: true, along, across, vy: s.vy });
        poseJet(rig, w, fwd, side, s.vy, anim.current.time, swing.current);
        hung = w * JET_TIP * fwd;
        swung = -w * 0.28 * side;
        rig.root.rotation.set(hung, s.facing + Math.PI, swung, 'YZX');
        hipsAt.set(0, 0.95, 0).applyEuler(rig.root.rotation);
        rig.root.position.set(s.x - hipsAt.x, s.y + 0.95 - hipsAt.y, s.z - hipsAt.z);
      } else if (jetWas.current.on) {
        // (down, or the wings out: still again for the next flight)
        jetWas.current.on = false;
        Object.assign(swing.current, jetSwing());
      }
    }
    // gliding: laid out flat along the flight, banked into turns, turned
    // about the hips rather than the feet
    poseGlider(rig, laid, g.boost, anim.current.time);
    if (laid > 0.0001) {
      // (from however you hung from the jetpack as they opened: not upright again first)
      const tilt = hung + laid * (Math.PI / 2 - 0.1 - g.climb * 0.85);
      const roll = swung - laid * THREE.MathUtils.clamp(g.turn * 0.5, -0.95, 0.95);
      rig.root.rotation.set(tilt, s.facing + Math.PI, roll, 'YZX');
      hipsAt.set(0, 0.95, 0).applyEuler(rig.root.rotation);
      rig.root.position.set(s.x, s.y + 0.95 - hipsAt.y, s.z);
      rig.root.position.x -= hipsAt.x;
      rig.root.position.z -= hipsAt.z;
    }
    arena.size = sizeOf(rig);
    // a game on a court: the racket, the arms, and a dunk's spin and flip
    rig.racket.visible = arena.on && arena.racket;
    // (a reach's turn of the forearm, contact.ts, is only ever this frame's)
    rig.elbow[0].rotation.z = rig.elbow[1].rotation.z = 0;
    rig.elbow[0].rotation.y = rig.elbow[1].rotation.y = 0;
    rig.wrist[0] = rig.wrist[1] = 0;
    if (arena.on && s.mode === 'walk') {
      const f = arena.flight;
      poseArena(rig, arena.pose, arena.poseT, {
        dunk: arena.dunk,
        k: f && !f.hang ? f.t / f.T : 1,
        hand: arena.hand,
        bounce: arena.bounce,
        cross: arena.cross,
        speed: s.speed,
        air: anim.current.air,
        up: s.airborne && arena.pose === 'dunk' ? s.y - floorAt(s.x, s.z, s.y + 0.3).y : 0,
        save: arena.save,
        stance: arena.stance,
        run: arena.steps ? stepped.current : undefined,
      });
      // (eased in from the pose before, rather than snapped to)
      flowIn.pose = arena.pose;
      flowIn.poseT = arena.poseT;
      flowIn.hand = arena.hand;
      flowIn.cross = arena.cross;
      flowIn.bounce = arena.bounce;
      flowIn.airborne = s.airborne;
      flowIn.y = s.y;
      flowIn.dt = dt;
      flowIn.runsOn = arena.steps;
      flowPose(rig, flow, flowIn);
      if (f) {
        const k = Math.min(1, f.t / f.T);
        const turn = THREE.MathUtils.smootherstep(k, 0.05, 0.8);
        const yaw = s.facing + Math.PI + ((f.turned ?? 0) + f.spin * turn) * Math.PI * 2;
        if (f.dunk) seatFlight(rig, f, arena.dunk, s.x, s.y, s.z, s.facing, arena.size);
        else {
          rig.root.rotation.set(f.flip * Math.PI * 2 * turn, yaw, 0, 'YXZ');
          hipsAt.set(0, 0.95, 0).applyEuler(rig.root.rotation);
          rig.root.position.set(s.x - hipsAt.x, s.y + 0.95 - hipsAt.y, s.z - hipsAt.z);
        }
      }
      // in goal, thrown across it: tipped over about the feet (local x is your left)
      if (arena.roll) rig.root.rotation.set(0, s.facing + Math.PI, -arena.roll, 'YXZ');
      // your penalty: the leg through the ball, over whatever the run has it doing
      const struck = yourKickT();
      if (struck !== null) {
        const g = penalty.goal!;
        const [fs, fd] = kickWay();
        const [bx, bz] = goalWorld(g, 0, SPOT);
        kickLeg(rig, struck, bx, g.y + 0.11, bz, g.rx * fs + g.ox * fd, g.rz * fs + g.oz * fd, 0.11);
      }
      // (up off the floor, onto the rim, off it again: from where you were)
      flowRoot(rig, flow, f, dt);
      // (the foot you're going up off, where it came down)
      if (pup?.plant) plantFoot(rig, 0, pup.plant.at, s.y, pup.plant.w);
      // the volleyball: your feet where you put them, your weight into it, your eyes on the ball
      if (arena.steps) {
        // (in its own time, reduced motion or not: `still` is for the view and the scenery. With no time
        // going by a foot can't take a step, and both are left behind and brought up again together)
        rig.root.position.x += arena.nudge.x;
        rig.root.position.z += arena.nudge.z;
        yourLegsTo(rig, legsOn, rig.root.position.x, rig.root.position.z, s.facing, s.airborne, flow.crouch, arena.eyes, arena.pose === 'dive' || arena.pose === 'floored' ? arena.poseT : null, arena.pose === 'spike' ? arena.poseT : null, dt, (x, z) => standAt(x, z, feet).y, arena.stoop, arena.square, arena.pose === 'floored');
        const ft = legsOn.feet;
        // (the arms swing with these feet, not the run's)
        anim.current.phase = (Math.PI * 2 * (ft.phase + 0.25)) % (Math.PI * 2);
        stepped.current = ft.run;
      } else if (legsOn.on) offSteps(rig, legsOn);
      // a hand or the racket put on what the game says you're touching
      putHands(rig, grip.current, s, dt);
      // where your hands are now, and the ball you're holding in them, them on it
      const has = yourBall() ?? (replayHas() === -2 ? match.ball : null);
      if (has) ballInYourHands(rig, has, s, dt, match.replay);
      else handsOut(rig, comingToYou(s.x, s.y, s.z), s, dt);
      // (a dunk: on it all the way round, wherever it's drawn, over the rim
      // with it and down through, and on the rim after)
      if (f?.dunk && !arena.lost) {
        graspFlight(rig, f, arena.dunk, s.x, s.y, s.z, s.facing, arena.size, arena.reach, match.replay ? undefined : has?.shift);
        sayHands(rig);
      }
      if (pup) steadyHands(rig, stayed ? dt : 0);
    } else if (flow.live) {
      resetFlow(flow);
      if (legsOn.on) offSteps(rig, legsOn);
      grip.current.w = 0;
    }
    const what = arena.on ? 'court' : fieldGoal.phase !== 'off' ? (fieldGoal.phase === 'aim' || fieldGoal.phase === 'meter' ? 'line up' : 'kick') : `walk ${throws.current.n}`;
    posed(what, doing.key.startsWith('walk') && what.startsWith('walk') ? 0.075 : doing.key === 'table' || doing.key === 'wheel' ? 0.4 : 0.26);
    if (doing.on && !s.airborne) keepOffFloor(rig, (x, z) => standAt(x, z, feet).y);
    if (s.throwT < 0.3) {
      // (where your throwing hand is, for the snowball in it)
      rig.root.updateMatrixWorld(true);
      rig.hands[1].getWorldPosition(hipsAt);
      yourHand.x = hipsAt.x;
      yourHand.y = hipsAt.y;
      yourHand.z = hipsAt.z;
      yourHand.at = performance.now();
    }
    const fast = g.on ? THREE.MathUtils.smoothstep(g.speed, 8, 30) : 0;
    const vapour = g.on ? g.open * (0.4 + 0.6 * fast) : 0;
    if (vapour > 0 || trails[0].mesh.visible || trails[1].mesh.visible) rig.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      rig.tips[i].getWorldPosition(hipsAt);
      trails[i].push(hipsAt.x, hipsAt.y, hipsAt.z, vapour, printClock.current);
      trails[i].update(camera.position, 0.14 + 0.08 * fast, printClock.current);
    }
    // a footstep as each heel comes down (a quarter and three quarters round the stride)
    const after = anim.current.phase;
    if (s.mode === 'walk' && !s.airborne && s.speed > 0.3 && after !== before) {
      const crossed = (at: number) => (after > before ? before < at && after >= at : before < at || after >= at);
      const left = crossed(Math.PI / 2);
      if (left || crossed(Math.PI * 1.5)) {
        sfx('step', s.x, s.y, s.z, s.speed);
        // in snow, a footprint: each foot a hand's width off the line you run
        const side = left ? 0.1 : -0.1;
        const fx = -Math.sin(s.facing);
        const fz = -Math.cos(s.facing);
        const x = s.x - fz * side;
        const z = s.z + fx * side;
        if (onSnow(x, z, s.y)) prints.stamp(x, groundAt(x, z) + 0.01, z, fx, fz, 0.29, 0.11, 0.6);
      }
    }
  });

  // after the pose: the figure follows the rig's joints
  useFrame(() => {
    if (!figure) return;
    const { human, rest } = figure;
    human.begin();
    let seen = false;
    if (rig.root.visible) {
      rig.root.updateMatrixWorld(true);
      poseFigure(rig, rest, human, 0);
      human.draw(0, 0, 0);
      seen = true;
    } else if (view === 'eyes' && player.current?.mode === 'walk' && !arena.on && fight.showing) {
      // (your own fists, and your foot going out in front of you)
      rig.root.updateMatrixWorld(true);
      poseFigure(rig, rest, human, 0);
      human.draw(0, 1, 0);
      seen = true;
    } else if (skateEyes.on) {
      // (posed, though it's not there to be seen: noteHead's brought it up to date)
      poseFigure(rig, rest, human, 0);
      human.draw(0, 1, 0);
    }
    human.end();
    fists.draw(rig, rest.fore, seen);
  });

  return (
    <>
      <primitive object={rig.root} />
      <primitive object={fists.root} />
      <primitive object={prints.mesh} />
      <primitive object={trails[0].mesh} />
      <primitive object={trails[1].mesh} />
      {figure && <primitive object={figure.human.meshes[0][0]} />}
      {figure && <primitive object={figure.human.meshes[0][1]} />}
    </>
  );
}

/* --- Photo mode's free camera ----------------------------------------------------- */

const photoAim = new THREE.Euler(0, 0, 0, 'YXZ');
/** a camera's sides and the way it looks, for fitting its near plane */
const camSide = { right: new THREE.Vector3(), up: new THREE.Vector3(), forward: new THREE.Vector3() };

/** The near plane for a camera as it stands (camera.ts's nearFor) */
function fitNear(cam: THREE.PerspectiveCamera, fov: number): number {
  cam.updateMatrixWorld();
  cam.matrixWorld.extractBasis(camSide.right, camSide.up, camSide.forward);
  camSide.forward.negate();
  // (the water's surface is as good as a wall to it, from either side)
  const top = surfaceAt(cam.position.x, cam.position.z);
  const under = top !== null && cam.position.y < top;
  return nearFor(cam.position, camSide.forward, camSide.right, camSide.up, fov, cam.aspect, top === null ? solidAt : (x, y, z) => solidAt(x, y, z) || (y < (surfaceAt(x, z) ?? -1e6)) !== under);
}
const hipsAt = new THREE.Vector3();
const wheelYaw = new THREE.Quaternion();
const seatTurn = new THREE.Quaternion();
const wheelAxle = new THREE.Vector3();
const seatCam = new THREE.Vector3();
const camAt = { x: 0, y: 0, z: 0 };

/** Fly the loose camera: WASD along the view, Space or E up, Q or C down,
    Shift for faster; never into the ground */
function flyPhoto(s: PlayerState, cam: THREE.PerspectiveCamera, dt: number, distance: number) {
  const p = photo;
  if (p.fresh) {
    // from wherever the view was
    p.fresh = false;
    photoAim.setFromQuaternion(cam.quaternion, 'YXZ');
    p.x = cam.position.x;
    p.y = cam.position.y;
    p.z = cam.position.z;
    p.yaw = photoAim.y;
    p.pitch = photoAim.x;
  }
  // slower turning when zoomed in, as through a long lens
  const zoom = p.fov / 60;
  p.yaw -= s.lookDX * LOOK * zoom;
  p.pitch = THREE.MathUtils.clamp(p.pitch - s.lookDY * LOOK * zoom, -1.55, 1.55);
  s.lookDX = s.lookDY = 0;
  let fwd = (held(s, 'KeyW', 'ArrowUp') ? 1 : 0) - (held(s, 'KeyS', 'ArrowDown') ? 1 : 0) - s.joy.y;
  let side = (held(s, 'KeyD', 'ArrowRight') ? 1 : 0) - (held(s, 'KeyA', 'ArrowLeft') ? 1 : 0) + s.joy.x;
  const up = (held(s, 'Space', 'KeyE') ? 1 : 0) - (held(s, 'KeyQ', 'KeyC') ? 1 : 0);
  const mag = Math.hypot(fwd, side);
  if (mag > 1) {
    fwd /= mag;
    side /= mag;
  }
  const speed = (held(s, 'ShiftLeft', 'ShiftRight') ? 28 : 7) * dt;
  const cp = Math.cos(p.pitch);
  p.x += (-Math.sin(p.yaw) * cp * fwd + Math.cos(p.yaw) * side) * speed;
  p.z += (-Math.cos(p.yaw) * cp * fwd - Math.sin(p.yaw) * side) * speed;
  p.y += (Math.sin(p.pitch) * fwd + up) * speed;
  p.y = THREE.MathUtils.clamp(p.y, groundAt(p.x, p.z) + 0.25, 1500);
  cam.position.set(p.x, p.y, p.z);
  cam.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
  const fov = THREE.MathUtils.clamp(p.fov, PHOTO_FOV[0], PHOTO_FOV[1]);
  const nextFov = cam.fov + (fov - cam.fov) * Math.min(1, dt * 10);
  const far = farPlane(Math.max(distance, 1200), regionAt(cam.position.x, cam.position.z)?.climate);
  const near = fitNear(cam, nextFov);
  if (Math.abs(nextFov - cam.fov) > 0.01 || Math.abs(cam.far - far) > 0.5 || cam.near !== near) {
    cam.fov = nextFov;
    cam.far = far;
    cam.near = near;
    cam.updateProjectionMatrix();
  }
}

/* --- Movement on foot, on the jetpack and on the ride, and the camera ------------- */

type WalkerProps = {
  player: React.RefObject<PlayerState>;
  graphics: CampusGraphics;
  spec: Spec;
  reducedMotion: boolean;
  onPlace: (name: string | null) => void;
  onNearFence: (near: boolean) => void;
  onNearField: (near: boolean) => void;
  onNearTrack: (near: boolean) => void;
  onNearChess: (near: boolean) => void;
  onNearCar?: (near: boolean) => void;
  onNearWheel?: (near: boolean) => void;
  onNearPark?: (near: boolean) => void;
  /** by the water (near enough to launch something), in it, or neither */
  onWater?: (where: Wetness) => void;
  /** thrown off the ride in a crash: you're on foot now */
  onThrown?: () => void;
};

const eyeAt = new THREE.Vector3();
const eyeWay = new THREE.Quaternion();
const carTurn = new THREE.Euler(0, 0, 0, 'YXZ');
const ABOUT = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.PI);
/**
 * Thrown, in your own eyes: they go where your head goes, and look where it
 * looks, over and over if that's how you went; and back to you, stood, as
 * you get up. (With reduced motion, only down and up again with you.)
 */
function eyesThrown(camera: THREE.Camera, th: Thrown, level: boolean) {
  const head = headOf(th);
  if (!head) return;
  const k = heap(th);
  eyeAt.set(head.at[0], head.at[1] + 0.02, head.at[2]);
  camera.position.lerp(eyeAt, k);
  if (level) return;
  // (a head looks along its +z, a camera along its −z)
  eyeWay.set(head.q[0], head.q[1], head.q[2], head.q[3]).multiply(ABOUT);
  camera.quaternion.slerp(eyeWay, k);
}

/** The shortest way round to an angle */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const held = (s: PlayerState, ...codes: string[]) => codes.some((c) => s.keys.has(c));

export type Wetness = 'dry' | 'near' | 'in' | 'on';

/** The ride's controls, from the keys or the touch stick */
function rideInput(s: PlayerState): RideInput {
  let throttle = held(s, 'KeyW', 'ArrowUp') ? 1 : 0;
  let brake = held(s, 'KeyS', 'ArrowDown') ? 1 : 0;
  let steer = (held(s, 'KeyA', 'ArrowLeft') ? 1 : 0) - (held(s, 'KeyD', 'ArrowRight') ? 1 : 0);
  // the stick: up to go, down to brake, across to steer
  if (s.joy.y < -0.15) throttle = Math.max(throttle, Math.min(1, -s.joy.y * 1.3));
  if (s.joy.y > 0.35) brake = Math.max(brake, s.joy.y);
  steer = THREE.MathUtils.clamp(steer - s.joy.x * 1.25, -1, 1);
  // (a skateboard's tricks have keys of their own as well: skate.ts)
  const trick = held(s, 'KeyQ') ? 'kickflip' : held(s, 'KeyR') ? 'heelflip' : held(s, 'KeyC') ? 'shuvit' : null;
  return { throttle, brake, steer, drift: held(s, 'ShiftLeft', 'ShiftRight', 'Space', 'Drift'), trick, turbo: held(s, 'KeyN', 'Turbo'), grab: held(s, 'KeyF', 'Grab'), big: held(s, 'KeyT', 'Big'), flip: held(s, 'KeyZ', 'Over') ? 1 : held(s, 'KeyX') ? -1 : 0 };
}

/** A game's broadcast camera: on springs after where it asks (courtCam.ts),
    kept out of the floor and the walls, with any jolt on top */
const arenaLook = new THREE.Vector3();
const arenaFollow = makeFollow();
/** …and a craft's (craft.ts): Shift goes flat out, Space hops */
function craftInput(s: PlayerState): CraftInput {
  const { throttle, brake, steer } = rideInput(s);
  return { throttle, brake, steer, hard: held(s, 'ShiftLeft', 'ShiftRight', 'Turbo') || Math.hypot(s.joy.x, s.joy.y) > 0.94, hop: held(s, 'Space', 'Drift') };
}

/** Kept out of the water, or in it: the camera, whichever side of the surface you're on */
function keepDry(camera: THREE.Camera, under: boolean) {
  const top = surfaceAt(camera.position.x, camera.position.z);
  if (top === null) return;
  if (!under) camera.position.y = Math.max(camera.position.y, top + 0.32);
  else if (camera.position.y > top - 0.3 && camera.position.y < top + 0.6) camera.position.y = top - 0.3;
}

const arenaFloor = (x: number, z: number) => floorAt(x, z).y;
let arenaLast = -1;
/** cut to this frame: its angle of view with it, not eased to after */
let arenaCut = false;
const nothing = () => false;
function arenaCamera(camera: THREE.Camera, dt: number, still: boolean) {
  arena.aspect = (camera as THREE.PerspectiveCamera).aspect;
  // (the first frame of a game, or back after a while away: straight there)
  const now = performance.now();
  const fresh = arenaLast < 0 || now - arenaLast > 250;
  arenaLast = now;
  arenaCut = arena.cut || fresh || arena.tight;
  // (indoors, there's none of the campus to be in the way)
  follow(arenaFollow, arena.cam, dt, arenaCut, arena.indoors ? nothing : solidAt, arenaFloor);
  arena.cut = false;
  const [x, y, z] = arenaFollow.p;
  camera.position.set(x, y, z);
  arenaLook.set(...arenaFollow.l);
  camera.lookAt(arenaLook);
  if (arena.punch && !still) camera.translateZ(-arena.punch);
  if (arena.shake > 0.001) {
    // (a shiver, not a blur: a few quick swings, one running into the next)
    const j = still ? 0 : arena.shake;
    const t = now / 1000;
    camera.rotateZ((Math.sin(t * 71) + 0.6 * Math.sin(t * 113 + 1)) * 0.011 * j);
    camera.rotateX((Math.sin(t * 83 + 2) + 0.6 * Math.sin(t * 127)) * 0.009 * j);
    arena.shake *= Math.exp(-dt * 7);
  }
}

/** The most your legs speed you up or pull you up by, where your feet are planted (m/s²) */
const LEGS = 20;

/** How quickly a turn of the body gets going (rad/s²) */
const TURN_GATHER = 150;
/** and in a game, where there's a ball to get round to */
const TURN_GATHER_GAME = 260;
/** and the quickest you turn on the volleyball court, stepping round (rad/s) */
const TURN_STEPS = 10;

/** A sports car's camera shaking, just now */
const trembling = { x: 0, y: 0, roll: 0 };

/** As close as the camera comes behind you on a ride (any closer's a view of its back wheel) */
const RIDE_ZOOM = 2.2;

/** Which frame it is, and the last one the chase camera drew */
const chasing = { frame: 0, last: -9 };

/**
 * A camera behind and above a point, looking along the yaw and pitch, that
 * pulls in quickly when something is in the way and eases back out. It
 * keeps a ball of CAM_CLEAR clear round it (camera.ts), so neither it nor
 * its near plane ever ends up inside a wall, a roof or the hill; in a tight
 * spot it comes right in to the runner's head (and the runner hides).
 * `aside`: how far out to the runner's right it is (over their shoulder).
 */
function chase(camera: THREE.Camera, s: PlayerState, aimY: number, want: number, dt: number, settle: number, aside = 0) {
  // (back behind you after some other camera: from where it'd be, not from
  // wherever it was left)
  const fresh = chasing.last !== chasing.frame - 1;
  chasing.last = chasing.frame;
  if (fresh) {
    s.camY = aimY;
    s.camWant = want;
    s.camAside = aside;
  }
  // (the further it's fallen behind, the faster it follows, so a long drop
  // ends without a jolt)
  const behind = Math.abs(aimY - s.camY);
  s.camY += (aimY - s.camY) * Math.min(1, dt * (settle + Math.max(0, 10 - settle) * THREE.MathUtils.smoothstep(behind, 0.5, 2.2)));
  s.camWant += (want - s.camWant) * Math.min(1, dt * 6);
  const sides = viewSides(s.yaw, s.pitch);
  const { x: dx, y: dy, z: dz } = sides.forward;
  const cam = camera as THREE.PerspectiveCamera;
  const at = { x: 0, y: 0, z: 0 };
  const fits = (x: number, y: number, z: number) => {
    at.x = x;
    at.y = y;
    at.z = z;
    return cameraFits(at, sides, cam.fov, cam.aspect, solidAt);
  };
  // (out to the side first, as far as there's room there; then back from that)
  const { x: rx, z: rz } = sides.right;
  const beside = aside > 0.005 ? cameraRoom(s.x, s.camY, s.z, -rx, 0, -rz, aside, solidAt, CAM_CLEAR, fits) : 0;
  s.camAside += (beside - s.camAside) * Math.min(1, dt * (beside < s.camAside ? 14 : 5));
  while (s.camAside > 0 && !fits(s.x + rx * s.camAside, s.camY, s.z + rz * s.camAside)) s.camAside = Math.max(0, s.camAside - 0.05);
  const ax = s.x + rx * s.camAside;
  const az = s.z + rz * s.camAside;
  const room = cameraRoom(ax, s.camY, az, dx, dy, dz, s.camWant, solidAt, CAM_CLEAR, fits);
  // in quickly, out again gently
  s.camDist = fresh ? room : s.camDist + (room - s.camDist) * Math.min(1, dt * (room < s.camDist ? 16 : 2.5));
  // (and at once, if where it is is in something)
  while (s.camDist > 0 && !fits(ax - dx * s.camDist, s.camY - dy * s.camDist, az - dz * s.camDist)) s.camDist = Math.max(0, s.camDist - 0.1);
  s.camClose = Math.hypot(s.camDist, s.camAside) < 0.7;
  camera.position.set(ax - dx * s.camDist, s.camY - dy * s.camDist, az - dz * s.camDist);
  // looking at the aim (set straight, as lookAt can't from the aim itself)
  camera.rotation.set(s.pitch, s.yaw, 0, 'YXZ');
}

/** The camera and the wheel's own parts both kept out of, riding it */
const ferrisSolid = (mine: number) => (x: number, y: number, z: number) => solidAt(x, y, z) || wheelSolid(x, y, z, mine);
const ferrisTurn = new THREE.Quaternion();
const ferrisAxle = new THREE.Vector3();
/** How far round the camera settles behind you once you're sat in a car. */
const SIT_ASIDE = 0.45;
/** Stepping in and out of a car the camera comes in this close, over this long (m, s) */
const WHEEL_HEAD = 0.35;
const WHEEL_IN = 0.7;
/** how long it's been coming in, and from how far out */
const wheelIn = { t: 0, from: 0 };

/**
 * A frame of the Ferris wheel: walking onto its deck while your car comes
 * round, stepping in and sitting down, riding (looking about as you like,
 * from your eyes or from behind), and stepping back out. The wheel itself
 * is stepped (ferris.ts) before this; here you and the camera go with it.
 */
function rideWheel(s: PlayerState, camera: THREE.Camera, dt: number, eyes: boolean, still: boolean) {
  const r = wheel.ride!;
  s.yaw -= s.lookDX * LOOK;
  s.pitch = THREE.MathUtils.clamp(s.pitch - s.lookDY * LOOK, -1.2, eyes ? 1.2 : 0.5);
  s.lookDX = s.lookDY = 0;
  s.jump = false;
  s.throwAsk = s.throwAsk && r.phase !== 'board' && r.phase !== 'leave';
  Object.assign(s, { vx: 0, vz: 0, vy: 0, airborne: false, turnRate: 0 });
  const pose = riderPose(r);
  let eye: { x: number; y: number; z: number };
  /** on the deck where you step in */
  let there = false;
  if (!pose) {
    // your car's coming round: over to where you step in, and wait there
    // facing the car
    const spot = standSpot(r.side);
    const dx = spot.x - s.x;
    const dz = spot.z - s.z;
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, 2.2 * dt);
    const before = s.facing;
    if (d > 0.03) {
      s.x += (dx / d) * step;
      s.z += (dz / d) * step;
      s.speed = dt > 0 ? step / dt : 0;
      s.facing += wrap(Math.atan2(-dx, -dz) - s.facing) * Math.min(1, dt * 10);
    } else {
      s.speed = 0;
      s.facing += wrap(facingFor(r.side) + Math.PI - s.facing) * Math.min(1, dt * 8);
      // (in you get once the camera's come in: see below)
      r.ready = eyes || s.camDist < WHEEL_HEAD + 0.1;
      there = true;
    }
    s.turnRate = dt > 0 ? wrap(s.facing - before) / dt : 0;
    // (the deck's a tall step: up it as you come to it, not all at once)
    const ahead = d > 0.03 ? Math.min(d, 0.32) / d : 0;
    const floor = Math.max(standAt(s.x, s.z, s.y + 0.6).y, standAt(s.x + dx * ahead, s.z + dz * ahead, s.y + 0.6).y);
    s.y = floor > s.y + 0.05 ? Math.min(floor, s.y + 2.6 * dt) : feetOn(s.y, floor, dt);
    s.onDeck = false;
    eye = { x: s.x, y: s.y + 1.66, z: s.z };
  } else {
    // in the car: you're where the pose says (for snowballs and the
    // people watching, at your eyes' height less a standing body's)
    s.x = pose.x;
    s.z = pose.z;
    s.y = pose.eye.y - 1.66;
    s.facing = pose.facing;
    s.speed = pose.gait;
    s.onDeck = false;
    eye = pose.eye;
    // stepping in and out, the view turns with you, unless you're looking
    // about: from behind, sitting down, a little to one side, so the spoke
    // your car hangs from isn't between you and the camera
    const settling = r.phase === 'ride' && r.stage === 0 && r.t < 1;
    const aside = !eyes && (settling || (r.phase === 'board' && pose.sitting)) ? SIT_ASIDE : 0;
    if ((r.phase === 'board' || r.phase === 'leave' || settling) && s.lookIdle > 0.4) s.yaw += wrap(pose.facing + aside - s.yaw) * Math.min(1, dt * (r.phase === 'board' && pose.sitting ? 8 : 2.5));
  }
  if (eyes) {
    // at your eyes, rocking with the car (not under reduced motion)
    camera.position.set(eye.x, eye.y, eye.z);
    camera.rotation.set(s.pitch, s.yaw, 0, 'YXZ');
    if (pose && !still && pose.swing) {
      ferrisAxle.set(Math.cos(WHEEL.yaw), 0, -Math.sin(WHEEL.yaw));
      camera.quaternion.premultiply(ferrisTurn.setFromAxisAngle(ferrisAxle, -pose.swing));
    }
  } else {
    // from behind your head, as close as the wheel's cars and rims let it
    const solid = ferrisSolid(pose ? r.car : -1);
    const sides = viewSides(s.yaw, s.pitch);
    const { x: dx, y: dy, z: dz } = sides.forward;
    const cam = camera as THREE.PerspectiveCamera;
    const at = { x: 0, y: 0, z: 0 };
    // (up onto the deck, eased; in the car, with it)
    s.camY = pose ? eye.y + 0.12 : s.camY + (eye.y + 0.12 - s.camY) * Math.min(1, dt * 10);
    const ay = s.camY;
    const fits = (x: number, y: number, z: number) => {
      at.x = x;
      at.y = y;
      at.z = z;
      return cameraFits(at, sides, cam.fov, cam.aspect, solid);
    };
    const want = Math.max(2.4, s.zoom) * (pose ? 0.8 : 1);
    const room = cameraRoom(eye.x, ay, eye.z, dx, dy, dz, want, solid, CAM_CLEAR, fits);
    // (in ahead of what's swinging round into the way, quickly rather than
    // at once: only a building has it in there and then)
    s.camDist += (room - s.camDist) * Math.min(1, dt * (room < s.camDist ? 14 : 2.5));
    // stepping in or out there's a rim, a spoke or a car the way the camera
    // has to come round: it comes in to your eyes as the car draws up,
    // smoothly, and is there while you turn or walk through, rather than
    // being knocked in
    const drawingUp = r.target !== null && Math.abs(r.target - wheel.angle) < 0.02 && (r.phase === 'call' ? there : r.phase === 'down' || (r.phase === 'ride' && r.stage === 1));
    if (drawingUp || r.phase === 'board' || r.phase === 'leave') {
      if (wheelIn.t === 0) wheelIn.from = s.camDist;
      wheelIn.t += dt;
      s.camDist = Math.min(s.camDist, THREE.MathUtils.lerp(wheelIn.from, WHEEL_HEAD, still ? 1 : THREE.MathUtils.smootherstep(wheelIn.t, 0, WHEEL_IN)));
    } else wheelIn.t = 0;
    while (s.camDist > 0 && !ballClear(eye.x - dx * s.camDist, ay - dy * s.camDist, eye.z - dz * s.camDist, CAM_CLEAR, solidAt)) s.camDist = Math.max(0, s.camDist - 0.1);
    s.camClose = s.camDist < 0.7;
    camera.position.set(eye.x - dx * s.camDist, ay - dy * s.camDist, eye.z - dz * s.camDist);
    camera.rotation.set(s.pitch, s.yaw, 0, 'YXZ');
  }
}

/**
 * A frame of lining up and taking a field goal: the kicker held behind the
 * ball (and running up to it), aimed by the keys, the mouse or the stick,
 * and a camera behind them, on the posts until the kick, then on the ball.
 */
function lineUpKick(s: PlayerState, camera: THREE.Camera, look: THREE.Vector3, dt: number) {
  // aim: the mouse (as it would turn the view), A/D or the arrows, the stick
  const keys = (held(s, 'KeyA', 'ArrowLeft') ? 1 : 0) - (held(s, 'KeyD', 'ArrowRight') ? 1 : 0) - s.joy.x;
  aimBy(THREE.MathUtils.radToDeg(-s.lookDX * LOOK) * 0.6 + keys * 9 * dt);
  s.lookDX = s.lookDY = 0;
  s.jump = false;
  s.throwAsk = false;
  stepKick(dt);

  const h = aimHeading();
  const f = { x: -Math.sin(h), z: -Math.cos(h) };
  const ball = fieldGoal.spot;
  // soccer style: lined up a couple of steps back and off to the left, then
  // a diagonal run-up to plant beside the ball
  // (planted close enough for the kicking foot to reach it: contact.ts footRig;
  // carried on a skip past the plant by the kick, and walked back after)
  const { back, side } = kickerAt();
  const was = { x: s.x, z: s.z };
  s.x = ball.x - f.x * back + f.z * side;
  s.z = ball.z - f.z * back - f.x * side;
  const floor = standAt(s.x, s.z, s.y + 0.5);
  s.y = floor.y;
  s.onDeck = floor.deck;
  s.airborne = false;
  s.vx = s.vz = s.vy = 0;
  s.speed = dt > 0 ? Math.min(6, Math.hypot(s.x - was.x, s.z - was.z) / dt) : 0;
  if (fieldGoal.phase === 'runup') s.speed = Math.hypot(1.9, 1.1) / RUNUP;
  s.facing = h;
  s.turnRate = 0;
  s.yaw = h;
  s.pitch = 0.05;

  // the camera: behind the kicker, a little high
  const g = groundAt(ball.x, ball.z);
  // (far enough back that the kicker's feet are in it, over the panel)
  const off = 7;
  // (in a tall, narrow view, round to the kicker's side: they stand a stride
  // and a half left of the ball, which is off the edge of a phone held upright)
  const aside = kickAside((camera as THREE.PerspectiveCamera).aspect);
  const cx = ball.x - f.x * off + f.z * aside;
  const cz = ball.z - f.z * off - f.x * aside;
  camera.position.set(cx, Math.max(g + 1.95, groundAt(cx, cz) + 1.2), cz);
  const b = fieldGoal.ball;
  let tx: number;
  let ty: number;
  let tz: number;
  if (b && fieldGoal.phase !== 'aim') {
    tx = b.x;
    ty = b.y;
    tz = b.z;
  } else {
    // down the aim line, at the crossbar's height
    const p = fieldGoal.pitch;
    const reach = p ? fieldGoal.yards * (p.len / 120) : 30;
    tx = ball.x + f.x * reach;
    ty = g + 1.6;
    tz = ball.z + f.z * reach;
  }
  if (look.lengthSq() === 0 || fieldGoal.phase === 'aim' || fieldGoal.phase === 'meter') look.set(tx, ty, tz);
  else look.lerp(new THREE.Vector3(tx, ty, tz), Math.min(1, dt * 7));
  camera.lookAt(look);
}

const kickBall = new THREE.Vector3();

/**
 * Your kicking leg in a field goal or a penalty, `t` seconds from the
 * moment the ball's struck (negative on the run-up): drawn back over the
 * last strides, the knee folded; the instep through the ball at (bx, by,
 * bz), radius r, the way (fx, fz) as it goes; then swung on up after it,
 * the knee straight, and down again.
 */
function kickLeg(rig: Rig, t: number, bx: number, by: number, bz: number, fx: number, fz: number, r: number) {
  const R = 1;
  if (t < -0.22 || t > 0.6) return;
  const leg = (hip: number, knee: number, ankle: number, w: number) => {
    if (w <= 0) return;
    rig.hip[R].rotation.x += (hip - rig.hip[R].rotation.x) * w;
    rig.knee[R].rotation.x += (knee - rig.knee[R].rotation.x) * w;
    rig.ankle[R].rotation.x += (ankle - rig.ankle[R].rotation.x) * w;
  };
  // (on the way back, then up after it)
  const back = THREE.MathUtils.smoothstep(t, -0.22, -0.1) * (1 - THREE.MathUtils.smoothstep(t, -0.06, 0));
  leg(0.55, 1.6, 0.4, back);
  const up = THREE.MathUtils.smoothstep(t, 0, 0.12) * (1 - THREE.MathUtils.smoothstep(t, 0.3, 0.6));
  leg(-1.45, 0.15, 0.5, up);
  // the planted foot's knee giving a little under the weight
  const plant = THREE.MathUtils.smoothstep(t, -0.12, 0) * (1 - THREE.MathUtils.smoothstep(t, 0.15, 0.45));
  rig.knee[0].rotation.x += (0.35 - rig.knee[0].rotation.x) * plant;
  // and the rest of them in it
  kickBody(rig, t);
  // through the ball
  const w = strikeWeight(t, 0.08, 0.05);
  if (w > 0) {
    rig.root.updateMatrixWorld(true);
    footRig(rig.hip[R], rig.knee[R], rig.ankle[R], -1, kickBall.set(bx, by, bz), r, fx, fz, w);
  }
}

/**
 * A frame of Tartan Topple: the keys to the runner's legs, the physics, you
 * held where the runner is (hidden: the ragdoll is you), and a camera side
 * on, from the lane's side that has them running left to right, far enough
 * out to keep the whole body in a narrow (phone) view.
 */
function runTopple(s: PlayerState, camera: THREE.PerspectiveCamera, dt: number) {
  stepTopple({ a: held(s, 'KeyA'), s: held(s, 'KeyS'), k: held(s, 'KeyK'), l: held(s, 'KeyL') }, dt);
  s.lookDX = s.lookDY = 0;
  s.jump = false;
  s.throwAsk = false;
  s.glideAsk = false;
  if (!LANE_PATH) return;
  const r = topple.runner;
  const d = r.bodies[PIECE.Torso].x - r.x0;
  // the camera eases after the runner, a little ahead of them
  topple.camD += (d + 0.6 - topple.camD) * Math.min(1, dt * 3);
  const f = laneAt(LANE_PATH, d);
  const g = groundAt(f.x, f.z);
  Object.assign(s, { x: f.x, z: f.z, y: g, vx: 0, vz: 0, vy: 0, speed: 0, airborne: false, turnRate: 0 });
  s.facing = Math.atan2(-f.tx, -f.tz);
  const c = laneAt(LANE_PATH, topple.camD);
  // keep about 6 m of track across the view, whatever its shape
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
  const back = Math.max(4.4, 3 / Math.max(0.2, half));
  const side = topple.side;
  const cx = c.x + c.nx * side * back;
  const cz = c.z + c.nz * side * back;
  camera.position.set(cx, Math.max(g, groundAt(cx, cz)) + 1.35, cz);
  camera.lookAt(c.x, g + 0.85, c.z);
  s.yaw = Math.atan2(-(c.x - cx), -(c.z - cz));
  s.pitch = -0.08;
}

function Walker({ player, graphics, spec: garageSpec, reducedMotion, onPlace, onNearFence, onNearField, onNearTrack, onNearChess, onNearCar, onNearWheel, onNearPark, onWater, onThrown }: WalkerProps) {
  const { camera } = useThree();
  const lastPlace = useRef<string | null | undefined>(undefined);
  const lastNear = useRef(false);
  const lastField = useRef(false);
  const lastTrack = useRef(false);
  const lastChess = useRef(false);
  const lastCar = useRef(false);
  const lastWheel = useRef(false);
  const lastPark = useRef(false);
  const lastWater = useRef<Wetness>('dry');
  const skateLook = useRef(makeSkateLook());
  /** where the kick camera looks, eased */
  const kickLook = useRef(new THREE.Vector3());
  const since = useRef(1);
  /** view bobbing: the step's phase, and how much of it shows */
  const feetNow = useRef(footing());
  const bob = useRef({ phase: 0, amount: 0 });
  const show = useRef({ angle: 0.9, time: 0 });
  // and the closet's, round you
  const dress = useRef({ angle: 0, on: false });
  /** easing over from one camera to the next */
  const over = useRef(makeCameraFlow());

  useFrame(({ size }, delta) => {
    const s = player.current;
    if (!s) return;
    // in a car you took, it drives as that car does
    const spec = jack.spec ?? garageSpec;
    // the world's clock (this runs before everything else that moves); a
    // game's slow motion slows you with it, but not the camera
    const real = Math.min(delta, 0.05);
    if (!sim.paused) sim.time += real * sim.rate;
    const dt = real * sim.rate;
    const cam = camera as THREE.PerspectiveCamera;
    chasing.frame++;
    // (for the map in the corner: the way the last frame looked. Straight up or down, no way at all)
    const [lx, lz] = [cam.matrixWorld.elements[8], cam.matrixWorld.elements[10]];
    // (going over in a flip, the way they'd be looking if they weren't)
    if (skateEyes.on) mapBlips.look = s.yaw + skateEyes.spun + skateEyes.rest;
    else if (lx * lx + lz * lz > 1e-3) mapBlips.look = Math.atan2(lx, lz);
    const eyed = skateEyes.on;
    skateEyes.on = false;
    // (the chase camera says when it's come in to the head)
    s.camClose = s.camOut = false;
    // the Ferris wheel turns (and takes you round, if you're on it)
    stepWheel(sim.paused ? 0 : Math.min(delta, 0.05) * sim.rate);
    if (photo.on) {
      flyPhoto(s, cam, Math.min(delta, 0.1), graphics.distance);
      flowCamera(over.current, cam, 'photo', 0, { cut: true, fits: () => true });
      return;
    }
    const eyes = graphics.view === 'eyes';
    const effects = reducedMotion ? 0 : graphics.fovEffects;
    const bobbing = graphics.bobbing && !reducedMotion;
    s.lookIdle = s.lookDX || s.lookDY ? 0 : s.lookIdle + dt;
    s.throwT += dt;
    stepBrawl(s, dt, s.mode === 'walk' && !arena.on && !s.seat && !s.swim && !s.thrown && !s.glide.on && !topple.on && !aboard() && !photo.on && fieldGoal.phase === 'off');
    /** degrees to widen the view by, for speed */
    let kick = 0;
    // the wings fold away off your feet, or with the jetpack off
    const gl = s.glide;
    if (gl.on && (s.mode !== 'walk' || !s.jet.equipped || s.seat || fieldGoal.phase !== 'off')) foldWings(gl);
    gl.open += ((gl.on ? 1 : 0) - gl.open) * Math.min(1, dt * (gl.on ? 6 : 9));

    // the ride runs whether or not it's ridden: left at speed, it coasts to a stop
    const riding = s.mode === 'ride';
    // (getting on, the keys aren't the ride's yet: all but the drift
    // button, so one held through it isn't a fresh press after. Through
    // your own eyes there's no hop to wait for: they're the ride's at once)
    if (s.boarding && (!riding || (s.boarding.t += dt) >= s.boarding.T)) s.boarding = null;
    const input = !riding ? null : s.boarding && graphics.view !== 'eyes' ? { ...rideInput(s), throttle: 0, brake: 0, steer: 0 } : rideInput(s);
    // in a buggy, the race says when the pushers may push
    mount.spec = spec;
    if (spec.craft) stepCraft(s.ride, spec, !riding ? null : s.boarding ? IDLE : craftInput(s), dt);
    else {
      stepRide(s.ride, spec, input && spec.roll ? trialInput(input, s.ride) : input, dt, jack.car);
      // (into the water in it: it drowns, and out you get)
      if (soak(s.ride, spec, dt, riding) && trial.phase === 'off') {
        const r = s.ride;
        if (jack.car) leaveCar(s, false);
        else dismount(s, false, spec);
        s.y = (surfaceAt(s.x, s.z) ?? s.y + 1) - 1;
        s.vy = r.sunk && r.sunk > 2 ? 0 : -2;
        startSwim(s);
        onThrown?.();
      }
    }
    // and a car you got out of rolls to a stop
    // (a tumble's over if you're put somewhere else: onto a ride, into a game, a seat)
    if (s.thrown && (s.mode !== 'walk' || arena.on || s.seat || topple.on)) s.thrown = null;
    // a crash on two wheels (or a bail off the board at speed): off it, through the air
    if (s.ride.thrown !== 0) {
      const r = s.ride;
      if (riding && !jack.car && trial.phase === 'off') {
        throwOff(s, Math.abs(r.thrown), r.thrownX, r.thrownZ, r.thrown < 0 ? 'bail' : 'wall');
        onThrown?.();
      }
      r.thrown = 0;
    }
    stepLeft(dt);
    // what's on fire, and what goes up (you with it, if you're still in it)
    if (stepBlasts(s, garageSpec, dt)) onThrown?.();
    stepTrial(s, dt);
    stepRun(skateRun, s.ride.skate, !!spec.skate && inPark(s.x, s.z, 6), dt);

    // a field goal: only on foot (getting on the ride, or the flyover, ends it)
    if (fieldGoal.phase !== 'off' && s.mode !== 'walk') leaveKick();
    // the Ferris wheel: only on foot (the ride or the flyover ends it)
    if (aboard() && s.mode !== 'walk') endFerris();
    if (s.mode === 'walk' && aboard()) {
      rideWheel(s, camera, dt, eyes, reducedMotion);
      kick = 0;
    } else if (s.mode === 'walk' && fieldGoal.phase !== 'off') {
      lineUpKick(s, camera, kickLook.current, dt);
      kick = 0;
    } else if (s.mode === 'walk' && topple.on) {
      runTopple(s, cam, dt);
      kick = 0;
    } else if (s.mode === 'walk' && s.seat) {
      // sat at the chess table: still, the camera overhead, with the board in
      // the middle and the two of you either end of it
      const t = s.seat;
      Object.assign(s, { x: t.x, z: t.z, vx: 0, vz: 0, vy: 0, speed: 0, airborne: false, facing: t.facing, yaw: t.facing, turnRate: 0 });
      s.y = floorAt(t.x, t.z).y;
      s.lookDX = s.lookDY = 0;
      s.jump = false;
      if (CHESS_TABLE) {
        const { x: cx, z: cz } = CHESS_TABLE;
        const gy = groundAt(cx, cz);
        const ax = t.x - cx;
        const az = t.z - cz;
        const al = Math.hypot(ax, az) || 1;
        const [ux, uz] = [ax / al, az / al];
        // from overhead: straight down on the board through a long lens,
        // your side of it at the bottom of the view, tipped a little from
        // your side so the pieces stand up off it; high enough that a head
        // leant in over the board is small and behind the hand it's
        // following; and in a little when something's taken or it's over
        const cam = camera as THREE.PerspectiveCamera;
        const v = seatView(cam.aspect, tablePlay.punch, arena.covered, COARSE && size.height < 440);
        // (you sit at +u, your left is (−uz, ux))
        const lx = cx - uz * v.aside - ux * v.ahead;
        const lz = cz + ux * v.aside - uz * v.ahead;
        seatCam.set(lx + ux * v.back, gy + CHESS_TOP_Y + v.up, lz + uz * v.back);
        camera.position.copy(seatCam);
        // (and shaken, a moment, by a piece landing hard)
        const jolt = tablePlay.jolt * 0.012;
        camera.lookAt(lx + Math.sin(sim.time * 97) * jolt, gy + CHESS_TOP_Y, lz + Math.cos(sim.time * 83) * jolt);
      }
      kick = 0;
    } else if (s.mode === 'walk' && !arena.on && (s.swim || outOfDepth(s))) {
      // out of your depth: swimming (swim.ts), the camera over the water with you or under it
      if (!s.swim) {
        if (s.thrown) s.vy = Math.min(s.vy, -4);
        s.thrown = null;
        foldWings(gl);
        startSwim(s);
      }
      s.yaw -= s.lookDX * LOOK;
      s.pitch = THREE.MathUtils.clamp(s.pitch - s.lookDY * LOOK, eyes ? -1.3 : -1.1, eyes ? 1.3 : 1.05);
      s.lookDX = s.lookDY = 0;
      let fwd = (held(s, 'KeyW', 'ArrowUp') ? 1 : 0) - (held(s, 'KeyS', 'ArrowDown') ? 1 : 0) - s.joy.y;
      let side = (held(s, 'KeyD', 'ArrowRight') ? 1 : 0) - (held(s, 'KeyA', 'ArrowLeft') ? 1 : 0) + s.joy.x;
      const mag = Math.hypot(fwd, side);
      if (mag > 1) [fwd, side] = [fwd / mag, side / mag];
      const jet = s.jet;
      const up = held(s, 'Space');
      s.jump = s.glideAsk = s.throwAsk = false;
      if (jet.equipped && up && jet.fuel > 0.02 && !s.swim!.under && !s.swim!.climb) {
        // the jetpack lights, and lifts you out of it
        const top = surfaceAt(s.x, s.z) ?? s.y;
        splash(s.x, top, s.z, 5, 0.9);
        Object.assign(s, { swim: null, airborne: true, y: top - 0.6, vy: 5 });
      } else {
        const on = stepSwim(s, { x: -Math.sin(s.yaw) * fwd + Math.cos(s.yaw) * side, z: -Math.cos(s.yaw) * fwd - Math.sin(s.yaw) * side, along: fwd, pitch: s.pitch, hard: held(s, 'ShiftLeft', 'ShiftRight') || Math.hypot(s.joy.x, s.joy.y) > 0.94, up, down: held(s, 'KeyC', 'Dive') }, dt);
        if (!on) feetNow.current = footing();
      }
      jet.fuel = Math.min(1, jet.fuel + dt * 0.3);
      jet.thrust += (0 - jet.thrust) * Math.min(1, dt * 12);
      const w = s.swim;
      if (eyes && w) {
        camera.position.copy(swimEyes(s));
        camera.rotation.set(s.pitch, s.yaw, w.roll * 0.3, 'YXZ');
      } else chase(camera, s, s.y + (w ? 1.55 - 0.35 * w.below : 1.75), Math.max(3.6, s.zoom), dt, 6);
      keepDry(camera, !!w?.under && w.below > 0.5);
      kick = w ? 5 * w.crawl : 0;
    } else if (s.mode === 'walk' && arena.on && arena.puppet) {
      // a game's replay: put where it has you, whatever the keys and the ground say
      const p = arena.puppet;
      Object.assign(s, { x: p.x, y: p.y, z: p.z, vx: 0, vz: 0, vy: 0, speed: p.speed, airborne: p.airborne, turnRate: 0, facing: p.facing });
      s.jump = false;
      s.lookDX = s.lookDY = 0;
      if (p.done) arena.puppet = null;
      arenaCamera(camera, real, reducedMotion);
      kick = 0;
    } else if (s.mode === 'walk' && arena.on && arena.flight) {
      // carried through the air on a game's script (a dunk)
      const f = arena.flight;
      f.t += dt;
      arena.poseT += dt;
      const [x, y, z, k] = flightAt(f, f.t);
      Object.assign(s, { x, y, z, vx: 0, vz: 0, vy: 0, speed: 0, airborne: !flightDown(f), turnRate: 0 });
      s.facing += wrap(f.face - s.facing) * Math.min(1, dt * 12);
      s.jump = false;
      s.lookDX = s.lookDY = 0;
      if (k >= 1) {
        arena.flight = null;
        // (a reverse lands you facing the way it turned you)
        [s.vy, s.facing] = flightOut(f);
      }
      arenaCamera(camera, real, reducedMotion);
      kick = 0;
    } else if (s.mode === 'walk') {
      // in a game on a court, the view's the game's and the keys go by it
      const inArena = arena.on;
      if (inArena) {
        s.yaw = arena.yaw;
        s.pitch = -0.3;
        arena.poseT += dt;
      } else {
        s.yaw -= s.lookDX * LOOK;
        s.pitch = THREE.MathUtils.clamp(s.pitch - s.lookDY * LOOK, eyes ? -1.25 : -1.1, eyes ? 1.25 : 0.5);
      }
      s.lookDX = s.lookDY = 0;

      // which way, relative to the camera
      let fwd = 0;
      let side = 0;
      if (held(s, 'KeyW', 'ArrowUp')) fwd += 1;
      if (held(s, 'KeyS', 'ArrowDown')) fwd -= 1;
      if (held(s, 'KeyA', 'ArrowLeft')) side -= 1;
      if (held(s, 'KeyD', 'ArrowRight')) side += 1;
      fwd -= s.joy.y;
      side += s.joy.x;
      // thrown off the ride: nothing you press counts till you're up
      const thrown = s.thrown;
      const eager = !!thrown && (fwd !== 0 || side !== 0 || s.jump);
      if (thrown) {
        fwd = side = 0;
        s.jump = s.glideAsk = s.throwAsk = false;
      }
      const mag = Math.hypot(fwd, side);
      if (mag > 1) {
        fwd /= mag;
        side /= mag;
      }
      const jet = s.jet;
      const sprint = !thrown && (held(s, 'ShiftLeft', 'ShiftRight') || Math.hypot(s.joy.x, s.joy.y) > 0.94);
      // a tap of Shift in the air, the jetpack on and high enough: the wings
      // open (and another tap folds them)
      const tapped = s.glideAsk;
      s.glideAsk = false;
      if (tapped && gl.on) foldWings(gl);
      else if (tapped && jet.equipped && s.airborne && s.y - standAt(s.x, s.z, s.y).y > GLIDE_MIN_HEIGHT) {
        openWings(gl, s.vx, s.vy, s.vz, s.yaw);
        sfx('wings', s.x, s.y, s.z, 1);
      }
      const gliding = gl.on;
      if (gliding) {
        // the keys steer too: A/D turn, W/S dive and climb
        s.yaw -= side * 1.9 * dt;
        s.pitch = THREE.MathUtils.clamp(s.pitch - fwd * 1.1 * dt, eyes ? -1.25 : -1.1, eyes ? 1.25 : 0.5);
        const boosting = held(s, 'Space') && jet.fuel > 0;
        if (boosting) jet.fuel = Math.max(0, jet.fuel - (dt / JET_FUEL) * 1.3);
        const v = stepGlide(gl, s.yaw, flightPitch(s.pitch, eyes), boosting, dt);
        s.vx = v.vx;
        s.vy = v.vy;
        s.vz = v.vz;
        // no higher than the jetpack's ceiling, and a good bit over it
        if (s.y > groundAt(s.x, s.z) + JET_CEILING * 2 && s.vy > 0) s.vy = 0;
      }
      // on the jetpack you can steer in the air, and a good deal faster
      const flying = jet.equipped && s.airborne && !thrown;
      const top = inArena ? (sprint ? arena.sprint : arena.run) : (sprint ? SPRINT : RUN) * (flying ? JET_FASTER : wade(s, dt));
      let tx = (-Math.sin(s.yaw) * fwd + Math.cos(s.yaw) * side) * top;
      let tz = (-Math.cos(s.yaw) * fwd - Math.sin(s.yaw) * side) * top;
      const askX = tx;
      const askZ = tz;
      // (a game running you to its ball: the keys aim, your legs go where it says)
      const steered = inArena && arena.steer.on;
      if (steered) {
        tx = arena.steer.vx;
        tz = arena.steer.vz;
      }
      // bunny hopping (not with the jetpack on: Space fires it)
      const hop = s.hop;
      const hopping = !jet.equipped && !inArena;
      if (gliding) {
        // the wings have it
      } else if (s.airborne && !flying && hopping && Math.hypot(s.vx, s.vz) > top) {
        // faster than legs go: the keys and the mouse steer it, and keep it
        if (mag > 0) [s.vx, s.vz] = airSteer(s.vx, s.vz, tx / (top * mag), tz / (top * mag), Math.min(1, mag), dt);
      } else if (!s.airborne && hopping && hop.landed <= HOP_WINDOW) {
        // just landed: the ground hasn't got hold of you yet
      } else if (thrown) {
        // a ragdoll: it goes where it goes, and you with it (below)
      } else {
        const grip = s.airborne ? (flying ? 3.6 : 2.2) : steered ? 10 : mag > 0 ? 7 : 11;
        if (!s.airborne && !inArena) {
          // on your own two feet, with some weight (onFoot.ts)
          [s.vx, s.vz] = stepFeet(feetNow.current, s.vx, s.vz, tx, tz, eyes ? Math.atan2(-tx, -tz) : s.facing, dt);
          tx = s.vx;
          tz = s.vz;
        } else feetNow.current.push = feetNow.current.round = 0;
        let ax = (tx - s.vx) * Math.min(1, dt * grip);
        let az = (tz - s.vz) * Math.min(1, dt * grip);
        // (on the volleyball court your feet are really put down: no harder
        // off the mark, or to a stop, than they can get under you)
        // (a dive's not a step: thrown at it, and along the grass)
        const hard = inArena && arena.steps && !s.airborne && arena.pose !== 'dive' && arena.pose !== 'floored' ? LEGS * dt : Infinity;
        const a = Math.hypot(ax, az);
        if (a > hard) {
          ax *= hard / a;
          az *= hard / a;
        }
        s.vx += ax;
        s.vz += az;
        // (throwing a punch, or a kick: stepping into it, and not running at the same time)
        const into = s.airborne ? null : brawlPush();
        if (into) {
          const k = 1 - Math.exp(-dt * 24);
          brawl.ran = Math.hypot(askX, askZ) * into.keep;
          s.vx += (into.vx + askX * into.keep - s.vx) * k;
          s.vz += (into.vz + askZ * into.keep - s.vz) * k;
        }
      }
      // strafing in the air speeds you up: swapping sides each hop the most
      hop.gaining = false;
      if (s.airborne && !flying && hopping) {
        const v = Math.hypot(s.vx, s.vz);
        const gain = v > 2 ? strafeGain(v, side, hop.side, dt) : 0;
        if (gain > 0) {
          s.vx *= (v + gain) / v;
          s.vz *= (v + gain) / v;
          hop.airSide = Math.sign(side);
          hop.gaining = true;
        }
      }

      // slide along walls, one axis at a time; on a bridge, the parapets
      // keep you on the deck. Trunks and lamp posts stop you where they're
      // drawn (you're slimmer than the room you need from a wall), unless
      // you hit one flat out: then it goes down.
      const sprinting = Math.hypot(s.vx, s.vz) >= SMASH_SPEED;
      // a car that's driven (or been knocked) onto you doesn't trap you:
      // you can walk out of it, and are shoved clear below
      const inCar = !!carAt(s.x, s.z, BODY, s.y);
      const canStand = (x: number, z: number) => {
        if (!isFree(x, z, 0.38, s.y, -1) || (s.onDeck && lipStops(s.x, s.z, x, z, s.y, 0.2)) || (!inCar && carAt(x, z, BODY, s.y))) return false;
        const post = postAt(x, z, BODY, s.y);
        if (post && sprinting && smash(post, s.vx, s.vz)) {
          s.vx *= 0.55;
          s.vz *= 0.55;
          return !postAt(x, z, BODY, s.y);
        }
        if (post) return false;
        // a backboard (jumping into it; you can walk under it)
        return !boardPush(x, z, BODY, s.y) || !!boardPush(s.x, s.z, BODY, s.y);
      };
      // in steps of under half a metre, so nothing's passed through at speed
      // (thrown, your body finds its own way)
      const steps = thrown ? 0 : Math.max(1, Math.ceil((Math.hypot(s.vx, s.vz) * dt) / 0.4));
      const h = dt / Math.max(1, steps);
      const flew = Math.hypot(s.vx, s.vz);
      for (let i = 0; i < steps; i++) {
        if (canStand(s.x + s.vx * h, s.z)) s.x += s.vx * h;
        else s.vx = 0;
        if (canStand(s.x, s.z + s.vz * h)) s.z += s.vz * h;
        else s.vz = 0;
      }
      // gliding into a wall: what's left of the speed is what's left, and
      // flat out, it knocks the wings shut
      if (gliding && Math.hypot(s.vx, s.vz) < flew - 0.01) {
        const lost = flew - Math.hypot(s.vx, s.vz);
        gl.speed = Math.max(2, Math.hypot(s.vx, s.vy, s.vz));
        if (lost > 14) {
          foldWings(gl);
          sfx('land', s.x, s.y, s.z, Math.min(1.5, lost / 16));
        }
      }
      // barging into someone running knocks them aside (flat out, over),
      // and slows you
      const pace = Math.hypot(s.vx, s.vz);
      if (pace > 3.5 && !thrown && !brawl.on && bumpPeople(s.x, s.z, BODY + 0.04, s.y, s.vx, s.vz, pace > 9, 'you', inArena ? standsFirm : undefined)) {
        s.vx *= 0.7;
        s.vz *= 0.7;
      }
      // (in a game, whoever's in it with you stands their ground, and stops you)
      const stopped = inArena && pace > 1 ? stopBy(s.x, s.z, BODY + 0.04, s.y, s.vx, s.vz, standsFirm) : null;
      if (stopped) [s.vx, s.vz] = stopped;
      // and out of anyone (or any trunk or car you've landed against)
      const clear = (x: number, z: number) => clearOfBuildings(x, z, 0.38, s.y);
      if (!thrown) for (const out of [outOfPosts(s.x, s.z, BODY, s.y), outOfPeople(s.x, s.z, BODY, s.y), outOfCars(s.x, s.z, BODY, s.y, clear)]) {
        if (out && clearOfBuildings(s.x + out[0], s.z + out[1], 0.38, s.y)) {
          s.x += out[0];
          s.z += out[1];
        }
      }
      s.speed = Math.hypot(s.vx, s.vz);

      // turn the body toward where it's going (or where the eyes look, or
      // where a snowball's just gone)
      const before = s.facing;
      // (up to speed over a few frames, and slowing as it gets there)
      const turnTo = (to: number, rate: number, gather = TURN_GATHER, most = Infinity) => {
        const w = THREE.MathUtils.clamp(wrap(to - s.facing) * Math.min(rate, 1 / Math.max(dt, 1e-4)), -most, most);
        s.facing += (Math.abs(w) < Math.abs(s.turnRate) && w * s.turnRate > 0 ? w : s.turnRate + THREE.MathUtils.clamp(w - s.turnRate, -gather * dt, gather * dt)) * dt;
      };
      // (where your feet are really put down, no quicker than they can step round)
      const [turns, gathers, most] = arena.steps ? [12, TURN_GATHER, TURN_STEPS] : [14, TURN_GATHER_GAME, Infinity];
      if (inArena && arena.face !== null) turnTo(arena.face, turns, gathers, most);
      else if (inArena) {
        if (s.speed > 0.35) turnTo(Math.atan2(-s.vx, -s.vz), turns, gathers, most);
      } else if (eyes && over.current.key === 'walk eyes' && !over.current.on) s.facing = s.yaw;
      // (round to them as smoothly as anything else)
      else if ((brawl.on || dazed()) && !thrown) turnTo(brawl.face, 17, 260);
      else if (eyes || s.throwT < 0.3) turnTo(s.yaw, 18);
      else if (s.airborne) {
        if (s.speed > 0.35) turnTo(Math.atan2(-s.vx, -s.vz), 11);
      } else if (!thrown) s.facing += stepBody(s.facing, s.turnRate, s.vx, s.vz, askX, askZ, dt) * dt;
      if (thrown) {
        s.facing = thrown.facing;
        stepThrown(s, dt, (x, z, reach) => lookAround(x, z, reach, null), (x, z, y) => isFree(x, z, 0.38, y), eager);
        const thud = thrown.phase !== 'up' && thrown.doll ? thrown.doll.thud : 0;
        if (thrown.phase !== 'up' && thrown.doll) bleed(thrown.doll, dt);
        if (thud > 2) sfx('land', s.x, s.y, s.z, Math.min(1.5, thud / 6));
      }
      s.turnRate = dt > 0 ? wrap(s.facing - before) / dt : 0;

      // feet on the floor (or a roof); jumping, flying and falling
      const floor = standAt(s.x, s.z, s.y);
      // off again: straight after landing (or with Space held) it's a hop,
      // and the chain goes on
      const spaceHeld = held(s, 'Space');
      const takeOff = (chained: boolean) => {
        s.vy = inArena ? arena.jump : JUMP;
        s.airborne = true;
        if (hopping && chained && Math.hypot(s.vx, s.vz) > 2) hop.chain++;
        else hop.chain = 0;
        hop.landed = hop.pressed = Infinity;
        sfx('jump', s.x, s.y, s.z);
      };
      // (a game that's taken your jump away for now: down on the grass after a dive)
      if (inArena && arena.jump <= 0) s.jump = false;
      if (s.jump && !s.airborne) takeOff(hop.landed <= HOP_WINDOW);
      // pressed in the air: held for the landing, if it comes soon enough
      else if (s.jump) hop.pressed = 0;
      s.jump = false;
      const thrust = !thrown && !gliding && jet.equipped && held(s, 'Space') && jet.fuel > 0 && s.y < groundAt(s.x, s.z) + JET_CEILING;
      if (thrust) {
        if (!s.airborne) {
          s.airborne = true;
          s.vy = Math.max(s.vy, 2.5);
        }
        s.vy = Math.min(JET_CLIMB, s.vy + JET_THRUST * dt);
        jet.fuel = Math.max(0, jet.fuel - dt / JET_FUEL);
      } else {
        // a full tank in about 2½ s on the ground, and a trickle while coasting
        if (!gliding || !held(s, 'Space')) jet.fuel = Math.min(1, jet.fuel + dt * (s.airborne ? 0.04 : 0.4));
      }
      jet.thrust += ((thrust ? 1 : gliding ? gl.boost : 0) - jet.thrust) * Math.min(1, dt * 12);
      if (s.thrown && s.thrown.phase !== 'up') {
        // (a ragdoll: how high you are is its business)
        s.onDeck = floor.deck;
      } else if (s.airborne) {
        if (!gliding) {
          // (in the middle of a fight up there, you hang about a bit)
          s.vy -= GRAVITY * dt * (jet.equipped ? 1 : pull());
          if (jet.equipped) s.vy = Math.max(s.vy, -20);
        }
        const was = s.y;
        s.y += s.vy * dt * (brawl.on ? brawl.rate : 1);
        // head first into a backboard from under it: a bonk, and back down
        if (s.vy > 0 && boardPush(s.x, s.z, BODY, s.y) && !boardPush(s.x, s.z, BODY, was)) {
          s.y = was;
          s.vy = 0;
          sfx('board', s.x, s.y + 1.9, s.z, 0.5);
        }
        if (s.y <= floor.y) {
          // touching down on the wings: they fold, and you run out the speed
          if (gliding) {
            foldWings(gl);
            sfx('land', s.x, floor.y, s.z, Math.min(1.4, 0.4 + Math.hypot(s.vx, s.vz) / 40 - s.vy / 12));
          } else if (s.vy < -3) sfx('land', s.x, floor.y, s.z, -s.vy / 12);
          s.y = floor.y;
          s.vy = 0;
          s.airborne = false;
          s.onDeck = floor.deck;
          hop.landed = 0;
          hop.side = hop.airSide;
          hop.airSide = 0;
          if (hopping && (hop.pressed <= HOP_WINDOW || spaceHeld)) takeOff(true);
        }
      } else if (s.y - floor.y > 0.5) {
        s.airborne = true;
        s.vy = 0;
      } else {
        s.y = feetOn(s.y, floor.y, dt);
        s.onDeck = floor.deck;
      }
      // the window to hop again runs on the ground; the held press in the air
      if (s.airborne) hop.pressed += dt;
      else {
        hop.landed += dt;
        if (hop.landed > HOP_WINDOW) hop.chain = 0;
      }

      // view bobbing: the camera keeps the runner's step (two steps a stride)
      const cadence = s.airborne ? 0 : cadenceAt(s.speed);
      const b = bob.current;
      b.phase = (b.phase + Math.PI * 2 * cadence * dt) % (Math.PI * 2);
      const wantBob = bobbing && !s.airborne ? THREE.MathUtils.smoothstep(s.speed, 0.3, 5) : 0;
      b.amount += (wantBob - b.amount) * Math.min(1, dt * 6);
      const dip = Math.abs(Math.cos(b.phase)) * b.amount;
      const sway = Math.sin(b.phase) * b.amount;

      if (inArena) arenaCamera(camera, real, reducedMotion);
      else if (eyes) {
        const right = { x: Math.cos(s.yaw), z: -Math.sin(s.yaw) };
        camera.position.set(s.x + right.x * sway * 0.035, s.y + 1.66 - dip * 0.06, s.z + right.z * sway * 0.035);
        camera.rotation.set(s.pitch + dip * 0.012, s.yaw, sway * 0.012, 'YXZ');
        if (s.thrown) eyesThrown(camera, s.thrown, reducedMotion);
      } else {
        // aim over the runner's head and back off along the view
        if (gl.on) chase(camera, s, s.y + 1.2, s.zoom + 1.2 + Math.min(gl.speed, 60) * 0.075, dt, 9);
        else {
          const near = shoulder(s.zoom, graphics.fov, (camera as THREE.PerspectiveCamera).aspect);
          chase(camera, s, s.y + 1.75 - near.down - dip * 0.03, s.zoom + Math.min(s.speed, 24) * (0.1 - 0.05 * near.in), dt, s.airborne ? 4 : 10 + 4 * near.in, near.side);
        }
        if (b.amount > 0.001) camera.rotateZ(sway * 0.005);
      }
      // banking into a glide's turns
      if (gl.open > 0.01 && !reducedMotion) camera.rotateZ(THREE.MathUtils.clamp(-gl.turn * 0.14, -0.3, 0.3) * gl.open * (eyes ? 1 : 0.6));
      // and wider still the faster a bunny-hop chain goes, or a dive
      kick = inArena
        ? 0
        : gl.on
        ? THREE.MathUtils.clamp((gl.speed - 12) * 0.42, 0, 22) + gl.boost * 6
        : THREE.MathUtils.smoothstep(s.speed, RUN, SPRINT) * 9 - brawl.punch * 4 + jet.thrust * 4 + THREE.MathUtils.clamp((s.speed - SPRINT) * 0.45, 0, 20);
    } else if (riding) {
      syncRider(s);
      const r = s.ride;
      s.yaw -= s.lookDX * LOOK;
      s.pitch = THREE.MathUtils.clamp(s.pitch - s.lookDY * LOOK, eyes ? -1.1 : -1.1, eyes ? 0.9 : 0.45);
      s.lookDX = s.lookDY = 0;
      // (on a skateboard the view goes where the skater does: skateEyes.ts. Asked for less motion, it stays level)
      const boardEyes = eyes && !!spec.skate && !reducedMotion && skateEyes.known;
      // (up, back and looking further down in a buggy with someone on the bar, to see it over them)
      const over = spec.roll && trial.phase !== 'off' ? pushView() : 0;
      // left alone, the view swings round behind the ride, leading into turns
      // so a drift shows the ride's flank without losing the road ahead
      if (s.lookIdle > 0.7) {
        // (the faster you're going the sooner, and never off with a jerk)
        const k = Math.min(1, dt * (0.8 + 4.2 * THREE.MathUtils.smoothstep(Math.abs(r.speed), 0.5, 7)) * THREE.MathUtils.smoothstep(s.lookIdle, 0.6, 1.3));
        // (round to one side of whoever's pushing a buggy, to see it past them)
        if (!spec.skate || (eyes && !boardEyes)) s.yaw += wrap(r.heading + r.slide * 0.3 + r.yawRate * 0.13 + 0.24 * over - s.yaw) * k;
        s.pitch += ((eyes ? -0.06 : -0.2 - 0.14 * over - PARK_DOWN * skateLook.current.back) - s.pitch) * Math.min(1, dt * 1.6);
      }
      // (a skateboard's turns are too quick for that: skateLook.ts)
      if (spec.skate && !eyes) s.yaw = followBoard(skateLook.current, s.yaw, r, THREE.MathUtils.smoothstep(s.lookIdle, 0.6, 1.3), dt);
      else skateLook.current.back = 0;
      // (a sports car's camera is carCamera.ts's)
      const fast = spec.car ? (r.car ?? null) : null;
      const shake = reducedMotion || fast ? 0 : r.bump * 0.12 + (bobbing ? Math.min(1, Math.abs(r.speed) / 25) * 0.006 : 0);
      if (eyes && spec.car) {
        // in the driver's seat
        driverEye(r, spec, camera.position);
        camera.rotation.set(s.pitch + eyePitch(r), s.yaw, r.lean * 0.7 - (fast?.roll ?? 0), 'YXZ');
      } else if (boardEyes) {
        skateEyes.on = eyed;
        const home = Math.min(1, dt * (0.8 + 4.2 * THREE.MathUtils.smoothstep(Math.abs(r.speed), 0.5, 7)) * THREE.MathUtils.smoothstep(s.lookIdle, 0.6, 1.3));
        throughEyes(skateEyes, camera, s, s.pitch, r, home, dt);
        camera.position.y += Math.sin(r.rolled * 2.3) * shake;
      } else if (eyes) {
        // at the rider's eyes, leaning with the ride
        const h = r.heading + r.slide;
        const f = along(h);
        const left = { x: -Math.cos(h), z: Math.sin(h) };
        const [up, ahead] = spec.craft && isCraft(spec.body) ? craftEyes(spec.body, r) : spec.eye;
        camera.position.set(
          r.x + f.x * ahead + left.x * Math.sin(r.lean) * up,
          r.y + Math.cos(r.lean) * up + Math.sin(r.rolled * 2.3) * shake,
          r.z + f.z * ahead + left.z * Math.sin(r.lean) * up,
        );
        // (up a ramp, out from the wall as the rider is)
        if (r.skate.board) camera.position.set(r.x, r.y, r.z).add(headOver(r, up));
        camera.rotation.set(s.pitch - r.pitch * 0.8, s.yaw, r.lean * 0.7, 'YXZ');
      } else {
        // (further back and higher for a car, the more so the bigger it is)
        const view = jack.car ? carView(jack.car.type) : (spec.view ?? null);
        chase(camera, s, r.y + (view ? view.aim : 1.3) + 1.05 * over, Math.max(RIDE_ZOOM, s.zoom) * 0.88 + (view ? view.back : 0) + (fast ? fallBack(r, fast, reducedMotion) : Math.abs(r.speed) * 0.045) + 1.7 * over + PARK_BACK * skateLook.current.back, dt, r.airborne ? 5 : 12);
        camera.position.y += Math.sin(r.rolled * 2.3) * shake;
      }
      if (spec.craft) keepDry(camera, false);
      if (fast && !reducedMotion) {
        tremble(r, fast, sim.time, !bobbing, trembling);
        camera.translateX(trembling.x);
        camera.translateY(trembling.y);
        camera.rotateZ(trembling.roll);
      }
      kick = fast ? openUp(r, fast) : THREE.MathUtils.smoothstep(Math.abs(r.speed), 8, spec.maxSpeed + 3) * 8 + (r.boost > 0 ? 6 : 0);
    } else {
      s.speed = 0;
      s.fly.angle -= s.lookDX * 0.004;
      s.fly.height = Math.max(60, Math.min(600, s.fly.height + s.lookDY * 0.8));
      s.lookDX = s.lookDY = 0;
      // the flyover drifts on its own unless reduced motion is asked for
      if (!reducedMotion && !s.fly.dragging && s.lookIdle > 1.5) s.fly.angle += dt * 0.045;
      const over = flyCentre(s);
      const gy = groundAt(over.x, over.z);
      camera.position.set(over.x + Math.sin(s.fly.angle) * s.fly.radius, gy + s.fly.height, over.z + Math.cos(s.fly.angle) * s.fly.radius);
      camera.lookAt(over.x, gy + 25, over.z);
    }

    // the garage open: circle the ride, showroom style
    if (s.showroom && s.mode !== 'fly') {
      const r = s.ride;
      const sh = show.current;
      if (!reducedMotion) sh.angle += dt * 0.32;
      const d = spec.car ? 5.9 : spec.body === 'kart' ? 3.3 : spec.body === 'skate' ? 3.1 : 3.6;
      const a = r.heading + Math.PI + sh.angle;
      const cx = r.x - Math.sin(a) * d;
      const cz = r.z - Math.cos(a) * d;
      camera.position.set(cx, Math.max(r.y + 1.25, groundAt(cx, cz) + 0.5), cz);
      // keep the ride clear of the garage panel: it's on the right of a wide
      // window, along the bottom of a narrow one
      const wide = cam.aspect > 1.2;
      const fx = r.x - cx;
      const fz = r.z - cz;
      const len = Math.hypot(fx, fz) || 1;
      const shift = wide ? 1.15 : 0;
      camera.lookAt(r.x - (fz / len) * shift, r.y + (wide ? 0.55 : 0.05), r.z + (fx / len) * shift);
      kick = 0;
    }
    // the closet open: circle you instead, starting from the front
    const dressing = dressingNow(s);
    if (dressing) {
      const dr = dress.current;
      if (!dr.on) dr.angle = 0.35;
      else if (!reducedMotion) dr.angle += dt * 0.3;
      const d = 3.3;
      const a = s.facing + dr.angle;
      const cx = s.x - Math.sin(a) * d;
      const cz = s.z - Math.cos(a) * d;
      camera.position.set(cx, Math.max(s.y + 1.3, groundAt(cx, cz) + 0.4), cz);
      // keep clear of the panel: down the right of the view (so you stand
      // in the middle of what's left of it), or all across a narrow one
      const beside = size.width > 520;
      const aside = beside ? Math.min(0.55, 320 / size.width) : 0;
      const shift = aside * Math.tan((cam.fov * Math.PI) / 360) * cam.aspect * d;
      const fx = s.x - cx;
      const fz = s.z - cz;
      const len = Math.hypot(fx, fz) || 1;
      camera.lookAt(s.x - (fz / len) * shift, s.y + (beside ? 0.9 : 0.5), s.z + (fx / len) * shift);
      kick = 0;
    }
    dress.current.on = dressing;

    // which camera that was, and over from the last one's place to its (a
    // game's own cuts, and its cranes, are its own business)
    const from = eyes ? 'eyes' : 'behind';
    const showing = s.showroom && s.mode !== 'fly';
    const which = dressing
      ? 'closet'
      : showing
      ? 'garage'
      : s.mode === 'fly'
      ? 'fly'
      : s.mode === 'ride'
      ? `ride ${from}`
      : aboard()
      ? `wheel ${from}`
      : fieldGoal.phase !== 'off'
      ? fieldGoal.phase === 'aim' || fieldGoal.phase === 'meter'
        ? 'line up'
        : 'kick'
      : topple.on
      ? 'track'
      : s.seat
      ? 'table'
      : arena.on
      ? 'court'
      : `walk ${from}`;
    const swoop = (which === 'fly') !== (over.current.key === 'fly') || (over.current.on && over.current.how === 'swoop');
    const easing = flowCamera(over.current, cam, which, real, {
      cut: reducedMotion,
      swoop,
      pivot: showing && !dressing ? s.ride : s,
      fits: (x, y, z, yaw, pitch) => {
        camAt.x = x;
        camAt.y = y;
        camAt.z = z;
        return cameraFits(camAt, viewSides(yaw, pitch), cam.fov, cam.aspect, solidAt);
      },
    });
    if (easing) {
      // (you're there to be seen, unless it's in your head)
      const near = Math.hypot(cam.position.x - s.x, cam.position.y - (s.y + 1.6), cam.position.z - s.z) < 0.8;
      s.camClose = near;
      s.camOut = !near;
    }
    const swooping = easing && over.current.how === 'swoop';
    // (one landing, or landing on you: the view goes with it a little, and comes back)
    if (!reducedMotion && (brawl.nod || brawl.tilt)) {
      const k = eyes ? 1 : 0.45;
      cam.rotateX(brawl.nod * k);
      cam.rotateZ(brawl.tilt * k);
    }
    // a blast shakes the ground, wherever you're watching it from
    if (shake.k > 0 && !reducedMotion) {
      const k = shake.k * shake.k;
      const t = sim.time;
      cam.translateX((Math.sin(t * 61) + Math.sin(t * 37 + 1)) * 0.09 * k);
      cam.translateY((Math.sin(t * 53 + 2) + Math.sin(t * 43)) * 0.09 * k);
      cam.rotateZ((Math.sin(t * 47) + Math.sin(t * 29 + 3)) * 0.016 * k);
      cam.rotateX(Math.sin(t * 57 + 1) * 0.012 * k);
    }

    // (sat at the chess table: a long lens, from overhead)
    const fov = arena.on && arena.cam.fov ? arena.cam.fov : s.mode === 'walk' && s.seat ? SEAT_FOV : graphics.fov + kick * effects;
    // (a game's camera opening up to keep you in: quickly, or you're out of it)
    const nextFov = arena.on && arena.cam.fov && arenaCut ? fov : cam.fov + (fov - cam.fov) * Math.min(1, real * (arena.on && arena.cam.fov && fov > cam.fov ? 12 : 4));
    // render distance: the far plane (the flyover always sees the whole campus)
    const far = farPlane(s.mode === 'fly' || swooping ? Math.max(graphics.distance, 2200) : graphics.distance, regionAt(cam.position.x, cam.position.z)?.climate);
    // and the near plane in close to a wall, so it never cuts into it
    // (nor into your own sleeve, in your own eyes with a hand to a skateboard)
    const near = Math.min(fitNear(cam, nextFov), skateEyes.on ? nearArm(s.ride) : Infinity);
    if (Math.abs(nextFov - cam.fov) > 0.01 || Math.abs(cam.far - far) > 0.5 || cam.near !== near) {
      cam.fov = nextFov;
      cam.far = far;
      cam.near = near;
      cam.updateProjectionMatrix();
    }

    // where you are, a few times a second
    since.current += delta;
    if (since.current > 0.3) {
      since.current = 0;
      const grounded = s.mode !== 'fly';
      let place = grounded ? placeNear(s.x, s.z) : null;
      if (s.goal) {
        if (grounded && Math.hypot(s.x - s.goal.x, s.z - s.goal.z) < 8) place = s.goal.n;
        else s.goal = null;
      }
      if (place !== lastPlace.current) {
        lastPlace.current = place;
        onPlace(place);
      }
      const near = grounded && !!FENCE_CENTRE && Math.hypot(s.x - FENCE_CENTRE[0], s.z - FENCE_CENTRE[1]) < 16;
      if (near !== lastNear.current) {
        lastNear.current = near;
        onNearFence(near);
      }
      const field = s.mode === 'walk' && !!fieldAt(s.x, s.z);
      if (field !== lastField.current) {
        lastField.current = field;
        onNearField(field);
      }
      // on the stadium's track, on foot (Tartan Topple); off foot, the run ends
      if (topple.on && s.mode !== 'walk') leaveTopple();
      const track = s.mode === 'walk' && !s.seat && !aboard() && onTrack(s.x, s.z);
      if (track !== lastTrack.current) {
        lastTrack.current = track;
        onNearTrack(track);
      }
      // at the chess table, on foot
      const chess = s.mode === 'walk' && !aboard() && !!CHESS_TABLE && Math.hypot(s.x - CHESS_TABLE.x, s.z - CHESS_TABLE.z) < 2.8;
      if (chess !== lastChess.current) {
        lastChess.current = chess;
        onNearChess(chess);
      }
      // by a car you could take, on foot (not in a game, a kick or a race)
      const free = s.mode === 'walk' && !s.seat && !arena.on && fieldGoal.phase === 'off' && trial.phase === 'off' && !topple.on && !aboard();
      const car = free && !!carToTake(s);
      if (car !== lastCar.current) {
        lastCar.current = car;
        onNearCar?.(car);
      }
      // in the skate park, on foot or on wheels
      const skating = grounded && !s.seat && inPark(s.x, s.z, 1.5);
      if (skating !== lastPark.current) {
        lastPark.current = skating;
        onNearPark?.(skating);
      }
      // by the water, or in it
      const wet: Wetness = s.mode === 'walk' && s.swim ? 'in' : s.mode === 'ride' && spec.craft ? 'on' : s.mode === 'walk' && launchAt(s.x, s.z) ? 'near' : 'dry';
      if (wet !== lastWater.current) {
        lastWater.current = wet;
        onWater?.(wet);
      }
      // by the Ferris wheel, on foot and free to ride it
      const ferris = free && !s.airborne && nearWheel(s.x, s.z);
      if (ferris !== lastWheel.current) {
        lastWheel.current = ferris;
        onNearWheel?.(ferris);
      }
    }
  }, -2);

  return null;
}
