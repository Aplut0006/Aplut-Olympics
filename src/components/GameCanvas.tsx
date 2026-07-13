import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Runner, Country, COUNTRIES, WORLD_RECORD, GAME_MIN_TIME, GameMode, LONG_JUMP_WORLD_RECORD } from '../types';
import sound from '../utils/sound';

interface GameCanvasProps {
  gameState: string;
  userCountry: Country | null;
  opponents: Country[];
  cameraMode: 'CHASE' | 'BROADCAST' | 'FINISH' | 'BIRDSEYE';
  setCameraMode: (mode: 'CHASE' | 'BROADCAST' | 'FINISH' | 'BIRDSEYE') => void;
  tapStrength: number; // Current accumulated speed boost from taps
  raceTime: number;
  setRaceTime: (time: number) => void;
  runnersState: Runner[];
  setRunnersState: React.Dispatch<React.SetStateAction<Runner[]>>;
  onRaceFinished: (results: Runner[]) => void;
  countdownValue: string | number;
  gameMode: GameMode;
  isUserTakeoff: boolean;
  lockedAngle: number | null;
}

export default function GameCanvas({
  gameState,
  userCountry,
  opponents,
  cameraMode,
  setCameraMode,
  tapStrength,
  raceTime,
  setRaceTime,
  runnersState,
  setRunnersState,
  onRaceFinished,
  countdownValue,
  gameMode,
  isUserTakeoff,
  lockedAngle,
}: GameCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Refs for Three.js objects
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const runnersGroupRef = useRef<THREE.Group[]>([]);
  const spectatorsRef = useRef<THREE.Group[]>([]);
  const cameramenRef = useRef<THREE.Group[]>([]);
  const ribbonRef = useRef<THREE.Mesh | null>(null);
  const ribbonLeftRef = useRef<THREE.Mesh | null>(null);
  const ribbonRightRef = useRef<THREE.Mesh | null>(null);
  const boardTextTextureRef = useRef<THREE.CanvasTexture | null>(null);
  const boardContextRef = useRef<CanvasRenderingContext2D | null>(null);
  const lightsRef = useRef<THREE.DirectionalLight[]>([]);
  const ljGroupRef = useRef<THREE.Group | null>(null);
  const spawnSandParticlesRef = useRef<((x: number, z: number) => void) | null>(null);

  // Track state for the animation loop
  const stateRef = useRef({
    gameState,
    runners: [] as Runner[],
    raceTime: 0,
    startTime: 0,
    tapStrength: 0,
    cameraMode,
    userCountry,
    gameMode,
  });

  // Keep stateRef in sync with React props
  useEffect(() => {
    stateRef.current.gameState = gameState;
    stateRef.current.cameraMode = cameraMode;
    stateRef.current.userCountry = userCountry;
    stateRef.current.gameMode = gameMode;

    if (ljGroupRef.current) {
      ljGroupRef.current.visible = gameMode === 'LONG_JUMP';
    }
  }, [gameState, cameraMode, userCountry, gameMode]);

  // Handle tapStrength updates
  useEffect(() => {
    stateRef.current.tapStrength = tapStrength;
  }, [tapStrength]);

  const userTakeoffStateRef = useRef({
    isUserTakeoff: false,
    lockedAngle: null as number | null,
    hasFlightStarted: false,
  });

  useEffect(() => {
    userTakeoffStateRef.current.isUserTakeoff = isUserTakeoff;
    userTakeoffStateRef.current.lockedAngle = lockedAngle;
    
    if (!isUserTakeoff) {
      userTakeoffStateRef.current.hasFlightStarted = false;
    }
  }, [isUserTakeoff, lockedAngle]);

  // Sync runners from React to loop
  useEffect(() => {
    if (gameState === 'SELECT_COUNTRY' || gameState === 'START_MENU') {
      stateRef.current.runners = [];
      stateRef.current.raceTime = 0;
    } else if (gameState === 'WARM_UP') {
      stateRef.current.runners = JSON.parse(JSON.stringify(runnersState));
      stateRef.current.raceTime = 0;
    } else if (runnersState.length > 0 && stateRef.current.runners.length === 0) {
      stateRef.current.runners = JSON.parse(JSON.stringify(runnersState));
    }
  }, [runnersState, gameState]);

  // Sound triggers on countdownValue change
  const lastCountdownVal = useRef<string | number>('');
  useEffect(() => {
    if (countdownValue !== lastCountdownVal.current) {
      lastCountdownVal.current = countdownValue;
      if (countdownValue === '3' || countdownValue === '2' || countdownValue === '1') {
        sound.playCountdownBeep(false);
      } else if (countdownValue === 'GO!') {
        sound.playGunshot();
        sound.setCrowdIntensity(0.4);
      }
    }
  }, [countdownValue]);

  // Helper: Create textured track markings
  const createTrackMarkingsTexture = () => {
    const isLJMode = stateRef.current?.gameMode === 'LONG_JUMP' || gameMode === 'LONG_JUMP';
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 4096; // Long texture along Z axis
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fill green background for infield
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (isLJMode) {
      // Just 1 lane centered
      const trackWidthVal = 256;
      const trackStartX = (512 - trackWidthVal) / 2; // centered

      // Draw track base (red clay)
      ctx.fillStyle = '#b54429';
      ctx.fillRect(trackStartX, 0, trackWidthVal, canvas.height);

      // Draw lane lines (left and right border)
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 12; // slightly thicker for single lane

      ctx.beginPath();
      ctx.moveTo(trackStartX, 0);
      ctx.lineTo(trackStartX, canvas.height);
      ctx.moveTo(trackStartX + trackWidthVal, 0);
      ctx.lineTo(trackStartX + trackWidthVal, canvas.height);
      ctx.stroke();

      // Start line (Z = 0)
      const startY = 3200;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(trackStartX, startY - 8, trackWidthVal, 16);

      // Render lane number 1 at start
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 36px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('1', 256, startY + 50);

      // Interval markers (10m to 90m)
      const finishY = 640;
      const totalDistPx = startY - finishY;
      for (let m = 10; m <= 90; m += 10) {
        const y = startY - (m / 100) * totalDistPx;
        // Thin line across track
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(trackStartX, y);
        ctx.lineTo(trackStartX + trackWidthVal, y);
        ctx.stroke();

        // Number markers on the sides
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.font = '24px sans-serif';
        ctx.fillText(`${m}m`, trackStartX - 25, y);
        ctx.fillText(`${m}m`, trackStartX + trackWidthVal + 25, y);
      }
    } else {
      // Track lanes width (let's map center section to red track)
      const trackStartX = 64;
      const trackWidth = 384;
      const laneWidth = trackWidth / 8;

      // Draw track base
      ctx.fillStyle = '#b54429';
      ctx.fillRect(trackStartX, 0, trackWidth, canvas.height);

      // Draw lane lines
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      for (let i = 0; i <= 8; i++) {
        const x = trackStartX + i * laneWidth;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
      }

      // Distance markings along the track
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 36px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Start line (near bottom, Z = 0)
      const startY = 3200;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(trackStartX, startY - 4, trackWidth, 8); // White thick line
      
      // Finish line (near top, Z = -100)
      const finishY = 640;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(trackStartX, finishY - 6, trackWidth, 12); // Extra thick white line
      
      // Render lane numbers at start
      for (let lane = 0; lane < 8; lane++) {
        const x = trackStartX + (lane + 0.5) * laneWidth;
        ctx.fillStyle = '#ffffff';
        ctx.fillText((lane + 1).toString(), x, startY + 50);
        ctx.fillText((lane + 1).toString(), x, finishY - 50);
      }

      // Interval markers (10m to 90m)
      const totalDistPx = startY - finishY;
      for (let m = 10; m <= 90; m += 10) {
        const y = startY - (m / 100) * totalDistPx;
        // Thin line across track
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(trackStartX, y);
        ctx.lineTo(trackStartX + trackWidth, y);
        ctx.stroke();

        // Number markers on the sides
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.font = '24px sans-serif';
        ctx.fillText(`${m}m`, trackStartX - 25, y);
        ctx.fillText(`${m}m`, trackStartX + trackWidth + 25, y);
      }
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    return texture;
  };

  // Helper: Create dynamic screen board texture
  const createBoardTexture = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { texture: null, context: null };

    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const texture = new THREE.CanvasTexture(canvas);
    return { texture, context: ctx };
  };

  // Update visual leaderboard on stadium screen
  const updateLeaderboardBoard = (ctx: CanvasRenderingContext2D, texture: THREE.CanvasTexture, runners: Runner[], elapsed: number) => {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 256);

    const isLJ = stateRef.current.gameMode === 'LONG_JUMP';

    // Header
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 24px monospace';
    ctx.fillText(isLJ ? 'LONG JUMP OLYMPIC FINAL' : '100m OLYMPIC FINAL', 20, 35);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(isLJ ? 'PIT: 9.50m' : `TIME: ${elapsed.toFixed(2)}s`, 360, 35);

    // Line separator
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(10, 50);
    ctx.lineTo(502, 50);
    ctx.stroke();

    // Sort active positions or finish results
    const sorted = [...runners].sort((a, b) => {
      if (isLJ) {
        if (a.isFoul && b.isFoul) return 0;
        if (a.isFoul) return 1;
        if (b.isFoul) return -1;
        if (a.jumpDistance !== undefined && b.jumpDistance !== undefined) return b.jumpDistance - a.jumpDistance;
        if (a.jumpDistance !== undefined) return -1;
        if (b.jumpDistance !== undefined) return 1;
        return b.position - a.position;
      } else {
        if (a.finishTime && b.finishTime) return a.finishTime - b.finishTime;
        if (a.finishTime) return -1;
        if (b.finishTime) return 1;
        return b.position - a.position; // Leading position
      }
    });

    // Draw top 5
    ctx.font = '16px monospace';
    for (let i = 0; i < 5; i++) {
      const r = sorted[i];
      const y = 85 + i * 32;
      if (!r) break;

      // Medal / Rank
      ctx.fillStyle = i === 0 ? '#fbbf24' : i === 1 ? '#cbd5e1' : i === 2 ? '#b45309' : '#94a3b8';
      ctx.fillText(`${i + 1}.`, 20, y);

      // Flag Emoji & Name
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${r.country.emoji} ${r.name.substring(0, 15)}`, 50, y);

      // Lane
      ctx.fillStyle = '#64748b';
      ctx.fillText(`L${r.lane}`, 260, y);

      // Progress bar
      const barWidth = 100;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(300, y - 12, barWidth, 14);
      
      ctx.fillStyle = r.country.primaryColor;
      const progressPercent = Math.min(1, r.position / (isLJ ? 45 : 100));
      ctx.fillRect(300, y - 12, progressPercent * barWidth, 14);

      // Finish Time or Live Dist
      ctx.fillStyle = r.isFoul ? '#ef4444' : r.finishTime ? '#34d399' : '#e2e8f0';
      let rightText = '';
      if (isLJ) {
        if (r.isFoul) {
          rightText = 'FOUL';
        } else if (r.jumpDistance !== undefined) {
          rightText = `${r.jumpDistance.toFixed(2)}m`;
        } else {
          rightText = `${Math.floor(r.position)}m`;
        }
      } else {
        rightText = r.finishTime ? `${r.finishTime.toFixed(2)}s` : `${Math.floor(r.position)}m`;
      }
      ctx.fillText(rightText, 415, y);
    }

    texture.needsUpdate = true;
  };

  // Helper: Create a stylized articulated runner group
  const createRunnerMesh = (runner: Runner) => {
    const group = new THREE.Group();
    group.name = `runner-${runner.id}`;

    // Common materials with distinct colors determined deterministically by lane
    const skinColors = ['#ffdbac', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffd1a9', '#f3d6b6', '#dfb186'];
    const skinColor = skinColors[(runner.lane - 1) % skinColors.length];
    const skinMat = new THREE.MeshLambertMaterial({ color: skinColor });

    const shirtMat = new THREE.MeshLambertMaterial({ color: runner.country.primaryColor }); // Custom country t-shirt
    const shortsMat = new THREE.MeshLambertMaterial({ color: runner.country.secondaryColor }); // Custom shorts

    const hairColors = ['#0f172a', '#451a03', '#78350f', '#ca8a04', '#78716c', '#1e293b', '#2e1065', '#450a0a'];
    const hairColor = hairColors[(runner.lane - 1) % hairColors.length];
    const hairMat = new THREE.MeshLambertMaterial({ color: hairColor });

    // Hips / Pelvis (Main Root)
    const pelvisGeo = new THREE.BoxGeometry(0.35, 0.15, 0.22);
    const pelvis = new THREE.Mesh(pelvisGeo, shortsMat);
    pelvis.position.y = 0.85; // About 0.85m off ground
    pelvis.castShadow = true;
    group.add(pelvis);

    // Torso (T-Shirt)
    const torsoGeo = new THREE.BoxGeometry(0.38, 0.45, 0.25);
    const torso = new THREE.Mesh(torsoGeo, shirtMat);
    torso.position.y = 0.3; // Relative to pelvis
    torso.castShadow = true;
    pelvis.add(torso);

    // Create a dynamic Canvas Texture for the back bib plate showing player name and country flag
    const bibCanvas = document.createElement('canvas');
    bibCanvas.width = 128;
    bibCanvas.height = 128;
    const bibCtx = bibCanvas.getContext('2d');
    if (bibCtx) {
      // White paper background
      bibCtx.fillStyle = '#ffffff';
      bibCtx.fillRect(0, 0, 128, 128);

      // Dark athletic frame
      bibCtx.strokeStyle = '#000000';
      bibCtx.lineWidth = 4;
      bibCtx.strokeRect(2, 2, 124, 124);

      // Draw Country flag in top-left
      bibCtx.fillStyle = runner.country.primaryColor;
      bibCtx.fillRect(10, 12, 45, 20);
      bibCtx.fillStyle = runner.country.secondaryColor;
      bibCtx.fillRect(10, 22, 45, 10);
      
      bibCtx.strokeStyle = '#334155';
      bibCtx.lineWidth = 2;
      bibCtx.strokeRect(10, 12, 45, 20);

      // Draw Country Code in top-right
      bibCtx.fillStyle = '#0f172a';
      bibCtx.font = 'bold 18px monospace';
      bibCtx.textAlign = 'right';
      bibCtx.fillText(runner.country.code, 118, 28);

      // Draw Athlete's Name in the middle
      bibCtx.fillStyle = '#1e293b';
      const displayName = runner.name.split(' ').pop() || runner.name;
      bibCtx.font = 'bold 20px sans-serif';
      bibCtx.textAlign = 'center';
      bibCtx.fillText(displayName.substring(0, 9).toUpperCase(), 64, 65);

      // Draw Lane Number in the bottom-middle
      bibCtx.fillStyle = '#dc2626'; // Red lane digit
      bibCtx.font = '900 36px monospace';
      bibCtx.textAlign = 'center';
      bibCtx.fillText(String(runner.lane), 64, 112);
    }
    const bibTexture = new THREE.CanvasTexture(bibCanvas);
    const bibMat = new THREE.MeshBasicMaterial({ map: bibTexture });
    
    const bibGeo = new THREE.BoxGeometry(0.28, 0.25, 0.01);
    const bibMesh = new THREE.Mesh(bibGeo, bibMat);
    bibMesh.position.set(0, 0.02, -0.13); // Placed flush on the back of the torso
    torso.add(bibMesh);

    // Head
    const headGeo = new THREE.SphereGeometry(0.13, 12, 12);
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 0.32; // Relative to torso
    head.castShadow = true;
    torso.add(head);

    // Hair style based on lane (0 to 3)
    const hairStyleIdx = (runner.lane - 1) % 4;
    const hairGroup = new THREE.Group();
    head.add(hairGroup);

    if (hairStyleIdx === 0) {
      // Style 0: Classic short crop with front fringe
      const capGeo = new THREE.SphereGeometry(0.14, 8, 8, 0, Math.PI * 2, 0, Math.PI * 0.6);
      const hairCap = new THREE.Mesh(capGeo, hairMat);
      hairCap.position.y = 0.02;
      hairGroup.add(hairCap);

      const fringeGeo = new THREE.BoxGeometry(0.12, 0.05, 0.05);
      const fringe = new THREE.Mesh(fringeGeo, hairMat);
      fringe.position.set(0, 0.05, 0.1);
      hairGroup.add(fringe);

    } else if (hairStyleIdx === 1) {
      // Style 1: Voxel afro / curly hair
      const sphereGeo = new THREE.SphereGeometry(0.08, 6, 6);
      const curlPositions = [
        [0, 0.08, 0],
        [0.06, 0.06, 0.04],
        [-0.06, 0.06, 0.04],
        [0, 0.06, -0.06],
        [0.06, 0.04, -0.04],
        [-0.06, 0.04, -0.04],
        [0, 0.08, 0.06]
      ];
      curlPositions.forEach(([x, y, z]) => {
        const curl = new THREE.Mesh(sphereGeo, hairMat);
        curl.position.set(x, y, z);
        hairGroup.add(curl);
      });

    } else if (hairStyleIdx === 2) {
      // Style 2: Cool mohawk / spiky hair
      const capGeo = new THREE.SphereGeometry(0.135, 8, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
      const hairCap = new THREE.Mesh(capGeo, hairMat);
      hairCap.position.y = 0.01;
      hairGroup.add(hairCap);

      for (let sz = -0.1; sz <= 0.1; sz += 0.05) {
        const spikeGeo = new THREE.BoxGeometry(0.04, 0.08, 0.04);
        const spike = new THREE.Mesh(spikeGeo, hairMat);
        spike.position.set(0, 0.11 - Math.abs(sz) * 0.1, sz);
        spike.rotation.x = -sz * 1.5;
        hairGroup.add(spike);
      }

    } else {
      // Style 3: Clean ponytail
      const capGeo = new THREE.SphereGeometry(0.14, 8, 8, 0, Math.PI * 2, 0, Math.PI * 0.65);
      const hairCap = new THREE.Mesh(capGeo, hairMat);
      hairCap.position.y = 0.02;
      hairGroup.add(hairCap);

      const ponyGeo = new THREE.CylinderGeometry(0.03, 0.02, 0.15, 6);
      ponyGeo.translate(0, -0.075, 0); // pivot at top
      const ponytail = new THREE.Mesh(ponyGeo, hairMat);
      ponytail.position.set(0, 0.02, -0.12);
      ponytail.rotation.x = -0.3;
      hairGroup.add(ponytail);

      const bandGeo = new THREE.BoxGeometry(0.07, 0.03, 0.07);
      const bandMat = new THREE.MeshLambertMaterial({ color: '#f43f5e' }); // hot pink hairband
      const band = new THREE.Mesh(bandGeo, bandMat);
      band.position.set(0, 0.02, -0.12);
      hairGroup.add(band);
    }

    // Arms (Pivot points at shoulders)
    // Left shoulder pivot
    const leftShoulder = new THREE.Group();
    leftShoulder.position.set(-0.24, 0.18, 0);
    torso.add(leftShoulder);

    const armGeo = new THREE.CylinderGeometry(0.06, 0.05, 0.22, 6);
    armGeo.translate(0, -0.11, 0); // shift origin to top pivot
    const leftUpperArm = new THREE.Mesh(armGeo, shirtMat);
    leftShoulder.add(leftUpperArm);

    const leftElbow = new THREE.Group();
    leftElbow.position.set(0, -0.22, 0);
    leftUpperArm.add(leftElbow);

    const forearmGeo = new THREE.CylinderGeometry(0.05, 0.045, 0.2, 6);
    forearmGeo.translate(0, -0.1, 0);
    const leftForearm = new THREE.Mesh(forearmGeo, skinMat);
    leftElbow.add(leftForearm);

    // Helper to create a hand with 5 realistic fingers
    const createHandGroup = (isLeft: boolean) => {
      const handGroup = new THREE.Group();
      
      // Palm (Flesh-colored block)
      const palmGeo = new THREE.BoxGeometry(0.08, 0.08, 0.05);
      const palm = new THREE.Mesh(palmGeo, skinMat);
      palm.position.set(0, -0.04, 0);
      palm.castShadow = true;
      handGroup.add(palm);

      // We add 5 individual fingers (index, middle, ring, pinky, thumb)
      const lengths = [0.05, 0.06, 0.055, 0.045, 0.035];
      const zPositions = [-0.03, -0.01, 0.01, 0.03, 0.04];

      lengths.forEach((len, idx) => {
        const fGeo = new THREE.BoxGeometry(0.014, len, 0.014);
        fGeo.translate(0, -len / 2, 0);
        const finger = new THREE.Mesh(fGeo, skinMat);
        finger.castShadow = true;

        if (idx === 4) {
          // Thumb - angled slightly outward and forward
          finger.position.set(isLeft ? -0.04 : 0.04, -0.02, 0.015);
          finger.rotation.z = isLeft ? 0.5 : -0.5;
          finger.rotation.x = 0.2;
        } else {
          // Four fingers along the hand edge
          finger.position.set(0, -0.08, zPositions[idx]);
          // Slightly natural curling
          finger.rotation.x = 0.1;
        }
        handGroup.add(finger);
      });

      return handGroup;
    };

    // Add Left Hand
    const leftHand = createHandGroup(true);
    leftHand.position.set(0, -0.2, 0);
    leftForearm.add(leftHand);

    // Right shoulder pivot
    const rightShoulder = new THREE.Group();
    rightShoulder.position.set(0.24, 0.18, 0);
    torso.add(rightShoulder);

    const rightUpperArm = new THREE.Mesh(armGeo, shirtMat);
    rightShoulder.add(rightUpperArm);

    const rightElbow = new THREE.Group();
    rightElbow.position.set(0, -0.22, 0);
    rightUpperArm.add(rightElbow);

    const rightForearm = new THREE.Mesh(forearmGeo, skinMat);
    rightElbow.add(rightForearm);

    // Add Right Hand
    const rightHand = createHandGroup(false);
    rightHand.position.set(0, -0.2, 0);
    rightForearm.add(rightHand);

    // Helper: Create a stylized custom running shoe (sole, upper, tongue, laces)
    const createAthleticShoe = (countryColor: string) => {
      const shoeGroup = new THREE.Group();

      // Sole of the running shoe (bright neon color for performance look)
      const soleGeo = new THREE.BoxGeometry(0.12, 0.024, 0.2);
      const soleMat = new THREE.MeshLambertMaterial({ color: '#bef264' }); // Neon green sole!
      const sole = new THREE.Mesh(soleGeo, soleMat);
      sole.position.set(0, -0.05, 0.03);
      sole.castShadow = true;
      shoeGroup.add(sole);

      // Upper of the shoe (matches runner's country colors)
      const upperGeo = new THREE.BoxGeometry(0.11, 0.065, 0.18);
      const upperMat = new THREE.MeshLambertMaterial({ color: countryColor });
      const upper = new THREE.Mesh(upperGeo, upperMat);
      upper.position.set(0, -0.01, 0.03);
      upper.castShadow = true;
      shoeGroup.add(upper);

      // Shoe tongue / sock liner (white)
      const tongueGeo = new THREE.BoxGeometry(0.08, 0.04, 0.08);
      const tongueMat = new THREE.MeshLambertMaterial({ color: '#f8fafc' });
      const tongue = new THREE.Mesh(tongueGeo, tongueMat);
      tongue.position.set(0, 0.03, 0.015);
      tongue.castShadow = true;
      shoeGroup.add(tongue);

      // Shoelaces
      const lacesGeo = new THREE.BoxGeometry(0.07, 0.01, 0.06);
      const lacesMat = new THREE.MeshLambertMaterial({ color: '#ffffff' }); // white laces
      const laces = new THREE.Mesh(lacesGeo, lacesMat);
      laces.position.set(0, 0.031, 0.05);
      shoeGroup.add(laces);

      return shoeGroup;
    };

    // Legs (Pivot points at hips)
    // Left hip pivot
    const leftHip = new THREE.Group();
    leftHip.position.set(-0.12, -0.08, 0);
    pelvis.add(leftHip);

    const thighGeo = new THREE.CylinderGeometry(0.08, 0.07, 0.35, 8);
    thighGeo.translate(0, -0.175, 0);
    const leftThigh = new THREE.Mesh(thighGeo, shortsMat);
    leftHip.add(leftThigh);

    const leftKnee = new THREE.Group();
    leftKnee.position.set(0, -0.35, 0);
    leftThigh.add(leftKnee);

    const calfGeo = new THREE.CylinderGeometry(0.06, 0.045, 0.35, 6);
    calfGeo.translate(0, -0.175, 0);
    const leftCalf = new THREE.Mesh(calfGeo, skinMat);
    leftKnee.add(leftCalf);

    // Create Left High-Tech Shoe
    const leftFoot = createAthleticShoe(runner.country.secondaryColor);
    leftFoot.position.set(0, -0.35, 0);
    leftCalf.add(leftFoot);

    // Right hip pivot
    const rightHip = new THREE.Group();
    rightHip.position.set(0.12, -0.08, 0);
    pelvis.add(rightHip);

    const rightThigh = new THREE.Mesh(thighGeo, shortsMat);
    rightHip.add(rightThigh);

    const rightKnee = new THREE.Group();
    rightKnee.position.set(0, -0.35, 0);
    rightThigh.add(rightKnee);

    const rightCalf = new THREE.Mesh(calfGeo, skinMat);
    rightKnee.add(rightCalf);

    // Create Right High-Tech Shoe
    const rightFoot = createAthleticShoe(runner.country.secondaryColor);
    rightFoot.position.set(0, -0.35, 0);
    rightCalf.add(rightFoot);

    // Position athlete in their specific lane
    const laneWidth = 2.2;
    const isLJModeVal = stateRef.current?.gameMode === 'LONG_JUMP' || gameMode === 'LONG_JUMP';
    const laneX = isLJModeVal ? 0 : (runner.lane - 4.5) * laneWidth;
    group.position.set(laneX, 0, 0);

    return group;
  };

  // Build the entire 3D environment once on mount
  useEffect(() => {
    if (!canvasRef.current || !containerRef.current) return;

    // SCENE
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#bae6fd'); // Vibrant summer daylight blue sky
    scene.fog = new THREE.FogExp2('#bae6fd', 0.003); // Lightweight daytime horizon fog
    sceneRef.current = scene;

    const spawnSandParticles = (x: number, z: number) => {
      // 1. Spawn a high number of particles with high-speed forward spray
      const particleCount = 45;
      const particles: THREE.Mesh[] = [];
      const particleGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
      const particleMat = new THREE.MeshBasicMaterial({ color: '#dfcca9' }); // Sandy color
      for (let i = 0; i < particleCount; i++) {
        const p = new THREE.Mesh(particleGeo, particleMat);
        p.position.set(
          x + (Math.random() - 0.5) * 0.8,
          0.04,
          z + (Math.random() - 0.5) * 0.8
        );
        scene.add(p);
        particles.push(p);
        
        p.userData = {
          vx: (Math.random() - 0.5) * 4.5, // side-to-side splash
          vy: 1.5 + Math.random() * 5.5,   // vertical burst
          vz: -4.0 - Math.random() * 7.0,  // strong forward spray in jump direction (negative Z)
        };
      }

      // 2. Spawn sand displacement craters/heaps at the heels' contact points
      // These represent the sand shifting and piling up upon impact!
      const moundGeo = new THREE.SphereGeometry(0.4, 8, 8);
      moundGeo.scale(1, 0.12, 1.4); // squashed, elongated ellipsoid
      const moundMat = new THREE.MeshStandardMaterial({
        color: '#c2ab87', // darker/disturbed sand
        roughness: 0.95,
      });

      // Left heel mound
      const leftMound = new THREE.Mesh(moundGeo, moundMat);
      leftMound.position.set(x - 0.28, 0.01, z - 0.2); // slightly ahead/behind contact
      leftMound.scale.set(0.1, 0.1, 0.1); // start small for growth effect
      scene.add(leftMound);

      // Right heel mound
      const rightMound = new THREE.Mesh(moundGeo, moundMat);
      rightMound.position.set(x + 0.28, 0.01, z - 0.2);
      rightMound.scale.set(0.1, 0.1, 0.1);
      scene.add(rightMound);

      // Main central impact dip/crater
      const craterGeo = new THREE.SphereGeometry(0.6, 8, 8);
      craterGeo.scale(1, 0.04, 1.1);
      const craterMat = new THREE.MeshStandardMaterial({
        color: '#bda37a', // deeper crater shadow color
        roughness: 0.98,
      });
      const crater = new THREE.Mesh(craterGeo, craterMat);
      crater.position.set(x, 0.012, z + 0.1);
      crater.scale.set(0.1, 0.1, 0.1);
      scene.add(crater);

      let ticks = 0;
      const interval = setInterval(() => {
        ticks++;
        
        // Animate particles flying and falling with gravity
        particles.forEach((p) => {
          p.position.x += p.userData.vx * 0.035;
          p.position.y += p.userData.vy * 0.035;
          p.position.z += p.userData.vz * 0.035;
          p.userData.vy -= 14.0 * 0.035; // gravity matching physics
          p.rotation.x += 0.18;
          p.rotation.y += 0.18;
        });

        // Expand/grow the physical sand mounds to simulate the sand shifting dynamically
        if (ticks <= 12) {
          const scale = 0.1 + 0.9 * (ticks / 12);
          leftMound.scale.set(scale, scale, scale);
          rightMound.scale.set(scale, scale, scale);
          crater.scale.set(scale, scale, scale);
          
          // Elevate mounds slightly to sit on top of the sand surface
          leftMound.position.y = 0.02 + 0.04 * (ticks / 12);
          rightMound.position.y = 0.02 + 0.04 * (ticks / 12);
        }

        if (ticks > 35) {
          clearInterval(interval);
          particles.forEach((p) => scene.remove(p));
        }
      }, 30);
    };
    spawnSandParticlesRef.current = spawnSandParticles;

    // RENDERER
    const renderer = new THREE.WebGLRenderer({
      canvas: canvasRef.current,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    // CAMERA
    const camera = new THREE.PerspectiveCamera(
      45,
      containerRef.current.clientWidth / containerRef.current.clientHeight,
      0.1,
      1000
    );
    cameraRef.current = camera;

    // LIGHTS
    // Bright sunlit ambient light
    const ambientLight = new THREE.AmbientLight('#ffffff', 1.6);
    scene.add(ambientLight);

    // Directional light representing the blazing sun (caster of shadows)
    const dirLight1 = new THREE.DirectionalLight('#fffbeb', 2.4); // Golden midday sun
    dirLight1.position.set(30, 70, -20); // High solar angle
    dirLight1.castShadow = true;
    dirLight1.shadow.mapSize.width = 1024;
    dirLight1.shadow.mapSize.height = 1024;
    dirLight1.shadow.camera.near = 0.5;
    dirLight1.shadow.camera.far = 150;
    const d = 25;
    dirLight1.shadow.camera.left = -d;
    dirLight1.shadow.camera.right = d;
    dirLight1.shadow.camera.top = d;
    dirLight1.shadow.camera.bottom = -d;
    scene.add(dirLight1);
    lightsRef.current.push(dirLight1);

    const dirLight2 = new THREE.DirectionalLight('#bae6fd', 0.8); // Blue sky reflection filler light
    dirLight2.position.set(-20, 30, -10);
    scene.add(dirLight2);

    // 1. RUNNING TRACK (Z-axis is negative along the run direction)
    // Z = 0 is start, Z = -100 is finish
    const isLJMode = stateRef.current?.gameMode === 'LONG_JUMP' || gameMode === 'LONG_JUMP';
    const trackWidth = isLJMode ? 2.2 : 17.6; // 8 lanes * 2.2m or 1 lane for LJ
    const trackLength = 160; // Slightly longer than 100m for run-in and run-out space
    const trackGeo = new THREE.PlaneGeometry(trackWidth + (isLJMode ? 1.0 : 10), trackLength);
    
    // Create textured canvas material for crisp lane numbers, markings, and lines
    const markingsTexture = createTrackMarkingsTexture();
    let trackMaterial: THREE.Material;
    if (markingsTexture) {
      trackMaterial = new THREE.MeshStandardMaterial({
        map: markingsTexture,
        roughness: 0.6,
        metalness: 0.1,
      });
    } else {
      trackMaterial = new THREE.MeshStandardMaterial({ color: '#b54429', roughness: 0.8 });
    }

    const trackMesh = new THREE.Mesh(trackGeo, trackMaterial);
    // Center it so Z is [10, -150] -> start line at Z = 0, finish at Z = -100
    trackMesh.rotation.x = -Math.PI / 2;
    trackMesh.position.set(0, 0, -45); // Centered Z at -45
    trackMesh.receiveShadow = true;
    scene.add(trackMesh);

    // Grass Infields on the sides
    const fieldGeo = new THREE.PlaneGeometry(300, 300);
    const fieldMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.85 });
    const leftField = new THREE.Mesh(fieldGeo, fieldMat);
    leftField.rotation.x = -Math.PI / 2;
    leftField.position.set(-160, -0.02, -50);
    leftField.receiveShadow = true;
    scene.add(leftField);

    const rightField = new THREE.Mesh(fieldGeo, fieldMat);
    rightField.rotation.x = -Math.PI / 2;
    rightField.position.set(160, -0.02, -50);
    rightField.receiveShadow = true;
    scene.add(rightField);

    // Starting Blocks (Stylized trapezoids at Z = 0 for 8 lanes or 1 lane)
    if (isLJMode) {
      const blockGeo = new THREE.BoxGeometry(0.4, 0.1, 0.5);
      const blockMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.5 });
      const block = new THREE.Mesh(blockGeo, blockMat);
      block.position.set(0, 0.05, 0.5);
      block.rotation.x = -0.2; // Angled foot pedal
      scene.add(block);
    } else {
      for (let lane = 1; lane <= 8; lane++) {
        const laneX = (lane - 4.5) * 2.2;
        const blockGeo = new THREE.BoxGeometry(0.4, 0.1, 0.5);
        const blockMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.5 });
        const block = new THREE.Mesh(blockGeo, blockMat);
        block.position.set(laneX, 0.05, 0.5);
        block.rotation.x = -0.2; // Angled foot pedal
        scene.add(block);
      }
    }

    // 2. STADIUM GRANDSTANDS & AUDIENCE
    // Curved/Round stadium grandstands forming a complete elliptical bowl around the track
    const buildRoundStadium = () => {
      const radiusX = 42;
      const radiusZ = 95;
      const N = 28; // Number of sections
      const standLength = 15;
      const standWidth = 6.5;
      const standHeight = 4.5;
      const stepsCount = 5;

      for (let i = 0; i < N; i++) {
        const theta = (i / N) * Math.PI * 2;
        const x = Math.sin(theta) * radiusX;
        const z = -50 + Math.cos(theta) * radiusZ;

        const sectionGroup = new THREE.Group();
        sectionGroup.position.set(x, 0, z);
        sectionGroup.rotation.y = Math.atan2(x, z + 50);

        // Build 5 stepped levels
        for (let s = 0; s < stepsCount; s++) {
          const stepH = (standHeight / stepsCount) * (s + 1);
          const stepW = standWidth / stepsCount;
          const geo = new THREE.BoxGeometry(standLength, stepH, stepW);
          const mat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.7 });
          const step = new THREE.Mesh(geo, mat);

          // In local coordinates: lowest step at front (negative Z), highest step at back (positive Z)
          step.position.set(0, stepH / 2, (s - (stepsCount - 1) / 2) * stepW);
          step.receiveShadow = true;
          step.castShadow = true;
          sectionGroup.add(step);

          // Add spectators on each step
          const spectatorsPerStep = 3;
          for (let spect = 0; spect < spectatorsPerStep; spect++) {
            const spectator = new THREE.Group();
            spectator.name = 'spectator';

            // Body/Torso (Colorful clothes)
            const torsoGeo = new THREE.BoxGeometry(0.32, 0.38, 0.25);
            const clothesColors = ['#38bdf8', '#ef4444', '#10b981', '#f59e0b', '#ec4899', '#f8fafc', '#a855f7', '#fb7185', '#22c55e', '#3b82f6'];
            const clothesColor = clothesColors[Math.floor(Math.random() * clothesColors.length)];
            const torsoMat = new THREE.MeshLambertMaterial({ color: clothesColor });
            const torso = new THREE.Mesh(torsoGeo, torsoMat);
            torso.position.y = 0.19;
            torso.castShadow = true;
            spectator.add(torso);

            // Head (skin tone)
            const headGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
            const skinColors = ['#ffd1a9', '#f1c27d', '#e0ac69', '#c68642', '#8d5524'];
            const skinColor = skinColors[Math.floor(Math.random() * skinColors.length)];
            const headMat = new THREE.MeshLambertMaterial({ color: skinColor });
            const head = new THREE.Mesh(headGeo, headMat);
            head.position.y = 0.45;
            head.castShadow = true;
            spectator.add(head);

            // Hair / Cap
            const hairGeo = new THREE.BoxGeometry(0.19, 0.06, 0.19);
            const hairColors = ['#1a1a1a', '#4a3728', '#9a6738', '#f59e0b', '#e2e8f0'];
            const hairColor = hairColors[Math.floor(Math.random() * hairColors.length)];
            const hairMat = new THREE.MeshLambertMaterial({ color: hairColor });
            const hair = new THREE.Mesh(hairGeo, hairMat);
            hair.position.y = 0.55;
            spectator.add(hair);

            // Left Arm
            const armGeo = new THREE.BoxGeometry(0.08, 0.22, 0.08);
            armGeo.translate(0, 0.11, 0); // pivot at shoulder top
            const leftArm = new THREE.Mesh(armGeo, torsoMat);
            leftArm.position.set(-0.2, 0.25, 0);
            leftArm.castShadow = true;
            spectator.add(leftArm);

            // Left Hand
            const handGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
            const handMat = new THREE.MeshLambertMaterial({ color: skinColor });
            const leftHand = new THREE.Mesh(handGeo, handMat);
            leftHand.position.set(0, 0.22, 0);
            leftHand.castShadow = true;
            leftArm.add(leftHand);

            // Right Arm
            const rightArm = new THREE.Mesh(armGeo, torsoMat);
            rightArm.position.set(0.2, 0.25, 0);
            rightArm.castShadow = true;
            spectator.add(rightArm);

            // Right Hand
            const rightHand = new THREE.Mesh(handGeo, handMat);
            rightHand.position.set(0, 0.22, 0);
            rightHand.castShadow = true;
            rightArm.add(rightHand);

            // 80% chance for spectator to hold flag
            const activeCountries = [userCountry, ...opponents].filter(Boolean) as Country[];
            if (activeCountries.length > 0 && Math.random() < 0.8) {
              const supportedCountry = activeCountries[Math.floor(Math.random() * activeCountries.length)];
              const flagGroup = new THREE.Group();

              const poleGeo = new THREE.BoxGeometry(0.016, 0.8, 0.016);
              const poleMat = new THREE.MeshLambertMaterial({ color: '#94a3b8' });
              const pole = new THREE.Mesh(poleGeo, poleMat);
              pole.position.set(0, 0.35, 0);
              pole.castShadow = true;
              flagGroup.add(pole);

              const bannerGeo = new THREE.BoxGeometry(0.35, 0.22, 0.012);
              const bannerMat = new THREE.MeshLambertMaterial({ color: supportedCountry.primaryColor });
              const banner = new THREE.Mesh(bannerGeo, bannerMat);
              banner.position.set(0.175, 0.62, 0);
              banner.castShadow = true;
              flagGroup.add(banner);

              const stripeGeo = new THREE.BoxGeometry(0.35, 0.07, 0.014);
              const stripeMat = new THREE.MeshLambertMaterial({ color: supportedCountry.secondaryColor });
              const stripe = new THREE.Mesh(stripeGeo, stripeMat);
              stripe.position.set(0.175, 0.62, 0);
              stripe.castShadow = true;
              flagGroup.add(stripe);

              flagGroup.position.set(0, 0.07, 0);
              rightHand.add(flagGroup);
            }

            const specX = (spect - (spectatorsPerStep - 1) / 2) * (standLength / spectatorsPerStep) + (Math.random() - 0.5) * 0.4;
            const specZ = (s - (stepsCount - 1) / 2) * stepW + (Math.random() - 0.5) * 0.1;
            const specY = stepH + 0.3;

            spectator.position.set(specX, specY, specZ);
            spectator.userData = { baseY: specY };

            sectionGroup.add(spectator);
            spectatorsRef.current.push(spectator);
          }
        }
        scene.add(sectionGroup);
      }
    };

    // Build the round elliptical stadium bowl
    buildRoundStadium();

    // 2.5. ADD CAMERAMEN OUTSIDE THE TRACK RECORDING THE RACE
    cameramenRef.current = [];
    const createCameraman = (id: number) => {
      const group = new THREE.Group();
      group.name = `cameraman-${id}`;

      // Lower body / pants (dark voxel blocks)
      const legsGeo = new THREE.BoxGeometry(0.32, 0.5, 0.22);
      const legsMat = new THREE.MeshLambertMaterial({ color: '#1e293b' }); // Dark pants
      const legs = new THREE.Mesh(legsGeo, legsMat);
      legs.position.y = 0.25;
      legs.castShadow = true;
      group.add(legs);

      // Torso / Shirt (with bright yellow PRESS official bib!)
      const torsoGeo = new THREE.BoxGeometry(0.38, 0.5, 0.25);
      const torsoMat = new THREE.MeshLambertMaterial({ color: '#eab308' }); // PRESS yellow vest
      const torso = new THREE.Mesh(torsoGeo, torsoMat);
      torso.position.y = 0.75;
      torso.castShadow = true;
      group.add(torso);

      // Lanyard or PRESS badge on chest
      const badgeGeo = new THREE.BoxGeometry(0.12, 0.08, 0.27);
      const badgeMat = new THREE.MeshLambertMaterial({ color: '#1d4ed8' }); // Blue badge plate
      const badge = new THREE.Mesh(badgeGeo, badgeMat);
      badge.position.set(0, 0.08, 0);
      torso.add(badge);

      // Head
      const headGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
      const skinColors = ['#ffdbac', '#f1c27d', '#e0ac69', '#c68642'];
      const skinColor = skinColors[id % skinColors.length];
      const headMat = new THREE.MeshLambertMaterial({ color: skinColor });
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.y = 1.1;
      head.castShadow = true;
      group.add(head);

      // Cap worn backward
      const capGeo = new THREE.BoxGeometry(0.19, 0.07, 0.19);
      const capMat = new THREE.MeshLambertMaterial({ color: '#334155' });
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set(0, 1.2, 0);
      group.add(cap);

      const brimGeo = new THREE.BoxGeometry(0.13, 0.015, 0.13);
      const brim = new THREE.Mesh(brimGeo, capMat);
      brim.position.set(0, 1.18, -0.13); // Backwards brim!
      group.add(brim);

      // Shoulder-mounted TV Video Camera Group
      const cameraGroup = new THREE.Group();
      cameraGroup.position.set(0.14, 0.9, 0.12); // Held up near shoulder/head

      // Main camera box body
      const camBodyGeo = new THREE.BoxGeometry(0.16, 0.16, 0.32);
      const camMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4 });
      const camBody = new THREE.Mesh(camBodyGeo, camMat);
      camBody.castShadow = true;
      cameraGroup.add(camBody);

      // Lens (front grey cylinder)
      const lensGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.12, 8);
      lensGeo.rotateX(Math.PI / 2);
      const lensMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.9, roughness: 0.1 });
      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.set(0, 0, -0.18); // Pointing forward
      lens.castShadow = true;
      cameraGroup.add(lens);

      // Side view screen (glowing blue screen foldout)
      const screenGeo = new THREE.BoxGeometry(0.07, 0.07, 0.015);
      const screenMat = new THREE.MeshBasicMaterial({ color: '#0ea5e9' }); // Glowing cyan-blue screen
      const screen = new THREE.Mesh(screenGeo, screenMat);
      screen.position.set(-0.09, 0.04, 0.04);
      screen.rotation.y = -0.3;
      cameraGroup.add(screen);

      group.add(cameraGroup);
      group.userData = { cameraGroup };

      return group;
    };

    // Position 4 Cameramen at key points along the race sideline grass area (X = -11.5 or 11.5)
    // Sideline tracks run from Z = 0 to Z = -100.
    const camPositions = [
      { x: -11.5, y: 0, z: -5 },    // Start line area
      { x: 11.5, y: 0, z: -35 },    // First quarter-way
      { x: -11.5, y: 0, z: -65 },   // Mid-way
      { x: 11.5, y: 0, z: -95 },    // Near finish line area
    ];

    camPositions.forEach((pos, idx) => {
      const cameraman = createCameraman(idx);
      cameraman.position.set(pos.x, pos.y, pos.z);
      scene.add(cameraman);
      cameramenRef.current.push(cameraman);
    });

    // 2.7. ADD OFFICIAL UMPIRES NEAR THE FINISH LINE
    const createUmpire = (id: number) => {
      const group = new THREE.Group();
      group.name = `umpire-${id}`;

      // Pants (white trousers)
      const legsGeo = new THREE.BoxGeometry(0.3, 0.6, 0.2);
      const legsMat = new THREE.MeshLambertMaterial({ color: '#f8fafc' }); // Clean white pants
      const legs = new THREE.Mesh(legsGeo, legsMat);
      legs.position.y = 0.3;
      legs.castShadow = true;
      group.add(legs);

      // Torso / official blazer (White with red tie/badge trim)
      const torsoGeo = new THREE.BoxGeometry(0.36, 0.5, 0.24);
      const torsoMat = new THREE.MeshLambertMaterial({ color: '#f8fafc' }); // Official white jacket
      const torso = new THREE.Mesh(torsoGeo, torsoMat);
      torso.position.y = 0.85;
      torso.castShadow = true;
      group.add(torso);

      // Red official tie / lanyard on chest
      const tieGeo = new THREE.BoxGeometry(0.04, 0.25, 0.015);
      const tieMat = new THREE.MeshLambertMaterial({ color: '#ef4444' }); // Red tie
      const tie = new THREE.Mesh(tieGeo, tieMat);
      tie.position.set(0, 0.05, 0.125);
      torso.add(tie);

      // Head
      const headGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
      const headMat = new THREE.MeshLambertMaterial({ color: '#f1c27d' }); // skin tone
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.y = 1.2;
      head.castShadow = true;
      group.add(head);

      // Umpire Cap / sun brim hat
      const capGeo = new THREE.BoxGeometry(0.2, 0.05, 0.2);
      const capMat = new THREE.MeshLambertMaterial({ color: '#f8fafc' });
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set(0, 1.3, 0);
      group.add(cap);

      const brimGeo = new THREE.BoxGeometry(0.28, 0.012, 0.28);
      const brim = new THREE.Mesh(brimGeo, capMat);
      brim.position.set(0, 1.28, 0);
      group.add(brim);

      // Brown clipboard in left hand
      const clipboardGroup = new THREE.Group();
      clipboardGroup.position.set(-0.25, 0.8, 0.1);
      
      const boardGeo = new THREE.BoxGeometry(0.18, 0.24, 0.015);
      const boardMat = new THREE.MeshLambertMaterial({ color: '#b45309' }); // Wood brown
      const board = new THREE.Mesh(boardGeo, boardMat);
      board.rotation.set(0.4, 0.2, -0.2);
      board.castShadow = true;
      clipboardGroup.add(board);

      const paperGeo = new THREE.BoxGeometry(0.14, 0.2, 0.005);
      const paperMat = new THREE.MeshLambertMaterial({ color: '#ffffff' }); // White sheet of records
      const paper = new THREE.Mesh(paperGeo, paperMat);
      paper.position.set(0, 0, 0.01);
      board.add(paper);

      group.add(clipboardGroup);

      // stopwatch / timer in right hand
      const stopwatchGroup = new THREE.Group();
      stopwatchGroup.position.set(0.25, 0.8, 0.1);
      
      const watchGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.04, 8);
      watchGeo.rotateX(Math.PI / 2);
      const watchMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.9, roughness: 0.15 });
      const stopwatch = new THREE.Mesh(watchGeo, watchMat);
      stopwatch.castShadow = true;
      stopwatchGroup.add(stopwatch);

      group.add(stopwatchGroup);

      return group;
    };

    // Place 2 Umpires right next to the finish line posts (Z = -100) looking closely across the track
    const umpireLeft = createUmpire(0);
    umpireLeft.position.set(-10.2, 0, -100);
    umpireLeft.rotation.y = Math.PI / 2.2; // Angle slightly towards center ribbon
    scene.add(umpireLeft);

    const umpireRight = createUmpire(1);
    umpireRight.position.set(10.2, 0, -100);
    umpireRight.rotation.y = -Math.PI / 2.2; // Angle slightly towards center ribbon
    scene.add(umpireRight);

    // 3. FLOODLIGHT TOWERS (Tall structural poles with glowing bulbs)
    const towerPositions = [
      { x: -28, z: 10 },
      { x: 28, z: 10 },
      { x: -28, z: -50 },
      { x: 28, z: -50 },
      { x: -28, z: -110 },
      { x: 28, z: -110 },
    ];

    towerPositions.forEach((pos, idx) => {
      const tower = new THREE.Group();
      tower.position.set(pos.x, 0, pos.z);

      // Main steel truss pole
      const poleGeo = new THREE.CylinderGeometry(0.2, 0.4, 25, 6);
      const poleMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.8, roughness: 0.2 });
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 12.5;
      pole.castShadow = true;
      tower.add(pole);

      // Spotlight panel at the top
      const panelGeo = new THREE.BoxGeometry(3, 1.8, 0.4);
      const panelMat = new THREE.MeshStandardMaterial({ color: '#1e293b' });
      const panel = new THREE.Mesh(panelGeo, panelMat);
      panel.position.set(0, 25, 0);
      panel.rotation.y = pos.x < 0 ? Math.PI / 6 : -Math.PI / 6; // Angle towards track
      panel.rotation.x = 0.3; // Tilt slightly downwards
      tower.add(panel);

      // 6 Glowing bulb boxes on the panel
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          const bulbGeo = new THREE.BoxGeometry(0.6, 0.6, 0.2);
          const bulbMat = new THREE.MeshBasicMaterial({ color: '#fef08a' }); // Emissive yellow glow
          const bulb = new THREE.Mesh(bulbGeo, bulbMat);
          bulb.position.set(
            (c - 1) * 0.9,
            (r - 0.5) * 0.8,
            0.21
          );
          panel.add(bulb);
        }
      }

      // Add a cool dramatic cone light beam representing glowing mist
      const beamGeo = new THREE.ConeGeometry(5, 30, 16, 1, true);
      beamGeo.translate(0, -15, 0); // Origin at top tip of cone
      const beamMat = new THREE.MeshBasicMaterial({
        color: '#fef08a',
        transparent: true,
        opacity: 0.06,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(0, 25, 0);
      // Point light beam towards track
      beam.lookAt(new THREE.Vector3(0, 0, pos.z - 10));
      tower.add(beam);

      scene.add(tower);
    });

    // 4. LARGE STADIUM LEADERBOARD BOARD (at Z = -130, behind finish line)
    const boardGroup = new THREE.Group();
    boardGroup.position.set(0, 0, -135);

    // Support pillars
    const pilL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 30, 0.5), new THREE.MeshStandardMaterial({ color: '#1e293b' }));
    pilL.position.set(-10, 15, 0);
    pilL.castShadow = true;
    boardGroup.add(pilL);

    const pilR = pilL.clone();
    pilR.position.set(10, 15, 0);
    boardGroup.add(pilR);

    // Board housing
    const houseGeo = new THREE.BoxGeometry(22, 11, 1);
    const houseMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.5 });
    const housing = new THREE.Mesh(houseGeo, houseMat);
    housing.position.set(0, 20, 0);
    housing.castShadow = true;
    boardGroup.add(housing);

    // Screen display (Mesh with dynamic canvas texture)
    const { texture: screenTex, context: screenCtx } = createBoardTexture();
    if (screenTex && screenCtx) {
      boardTextTextureRef.current = screenTex;
      boardContextRef.current = screenCtx;

      const screenGeo = new THREE.PlaneGeometry(21.2, 10.2);
      const screenMat = new THREE.MeshBasicMaterial({ map: screenTex });
      const screenMesh = new THREE.Mesh(screenGeo, screenMat);
      screenMesh.position.set(0, 20, 0.51); // Slightly forward of housing
      boardGroup.add(screenMesh);
    }
    scene.add(boardGroup);

    // 5. FINISH LINE RIBBON (Tape stretched across lanes at Z = -100)
    // Left & Right posts
    const postGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.5);
    const postMat = new THREE.MeshStandardMaterial({ color: '#64748b' });
    const postLeft = new THREE.Mesh(postGeo, postMat);
    postLeft.position.set(-9.2, 1.25, -100);
    postLeft.visible = !isLJMode;
    scene.add(postLeft);

    const postRight = postLeft.clone();
    postRight.position.set(9.2, 1.25, -100);
    postRight.visible = !isLJMode;
    scene.add(postRight);

    // Red ribbon split into two meshes (Left half & Right half) meeting in the middle (X = 0)
    const ribbonHalfGeo = new THREE.BoxGeometry(9.2, 0.12, 0.01);
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: '#ef4444', // Brilliant Olympic red
      roughness: 0.3,
      side: THREE.DoubleSide,
    });
    
    // Left half ribbon mesh (pivot at left pole)
    const ribLeft = new THREE.Group();
    ribLeft.position.set(-9.2, 1.1, -100); // at left post
    const ribLeftMesh = new THREE.Mesh(ribbonHalfGeo, ribbonMat);
    ribLeftMesh.position.set(4.6, 0, 0); // shift geometry center
    ribLeftMesh.castShadow = true;
    ribLeft.add(ribLeftMesh);
    scene.add(ribLeft);
    ribbonLeftRef.current = ribLeft;

    // Right half ribbon mesh (pivot at right pole)
    const ribRight = new THREE.Group();
    ribRight.position.set(9.2, 1.1, -100); // at right post
    const ribRightMesh = new THREE.Mesh(ribbonHalfGeo, ribbonMat);
    ribRightMesh.position.set(-4.6, 0, 0); // shift geometry center
    ribRightMesh.castShadow = true;
    ribRight.add(ribRightMesh);
    scene.add(ribRight);
    ribbonRightRef.current = ribRight;

    // Create a thin placeholder ribbon that looks continuous before breaking
    const ribbonFullGeo = new THREE.BoxGeometry(18.4, 0.12, 0.01);
    const ribFull = new THREE.Mesh(ribbonFullGeo, ribbonMat);
    ribFull.position.set(0, 1.1, -100);
    ribFull.castShadow = true;
    ribFull.visible = !isLJMode;
    scene.add(ribFull);
    ribbonRef.current = ribFull;

    // Hide the broken halves initially
    ribLeft.visible = false;
    ribRight.visible = false;

    // 5.5. LONG JUMP SPECIFIC 3D OBJECTS (takeoff board, sandpit, world record line)
    const ljGroup = new THREE.Group();
    ljGroup.name = 'long-jump-elements';
    scene.add(ljGroup);

    // Takeoff Board (White board with orange plasticine indicator at front edge)
    const boardWidth = isLJMode ? 2.2 : 17.6;
    const boardLength = 0.3; // 30cm
    const boardThickness = 0.04;
    const boardMeshGeo = new THREE.BoxGeometry(boardWidth, boardThickness, boardLength);
    const boardMeshMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 });
    const boardMesh = new THREE.Mesh(boardMeshGeo, boardMeshMat);
    // Takeoff edge is Z = -35. Centered at Z = -34.85
    boardMesh.position.set(0, boardThickness / 2, -34.85);
    boardMesh.receiveShadow = true;
    ljGroup.add(boardMesh);

    // Foul strip (Clay orange indicators at Z = -35)
    const foulStripGeo = new THREE.BoxGeometry(boardWidth, boardThickness, 0.06);
    const foulStripMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.7 }); // Orange clay
    const foulStrip = new THREE.Mesh(foulStripGeo, foulStripMat);
    foulStrip.position.set(0, boardThickness / 2 + 0.001, -35.03); // placed right at the foul edge
    ljGroup.add(foulStrip);

    // Sandpit (Light yellow/beige box)
    // Sandpit starts 1m after the takeoff board, so at Z = -36.
    // It is 9.5m long, so it extends to Z = -45.5.
    const pitLength = 9.5;
    const pitWidth = isLJMode ? 3.0 : 17.6;
    const pitThickness = 0.04;
    const pitGeo = new THREE.BoxGeometry(pitWidth, pitThickness, pitLength);
    const pitMat = new THREE.MeshStandardMaterial({
      color: '#e2cfb4', // Sandy beige
      roughness: 0.9,
    });
    const pitMesh = new THREE.Mesh(pitGeo, pitMat);
    // Sandpit centered between Z = -36 and Z = -45.5, which is Z = -40.75
    pitMesh.position.set(0, 0.01, -40.75);
    pitMesh.receiveShadow = true;
    ljGroup.add(pitMesh);

    // Wood borders around the sandpit
    const borderMat = new THREE.MeshStandardMaterial({ color: '#7c2d12', roughness: 0.7 }); // Mahogany wood border
    
    // Left border
    const borderL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, pitLength), borderMat);
    borderL.position.set(-pitWidth / 2 - 0.075, 0.04, -40.75);
    ljGroup.add(borderL);

    // Right border
    const borderR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, pitLength), borderMat);
    borderR.position.set(pitWidth / 2 + 0.075, 0.04, -40.75);
    ljGroup.add(borderR);

    // End border
    const borderEnd = new THREE.Mesh(new THREE.BoxGeometry(pitWidth + 0.3, 0.08, 0.15), borderMat);
    borderEnd.position.set(0, 0.04, -45.575);
    ljGroup.add(borderEnd);

    // World Record Line: bright yellow line across the sandpit at 8.95m jump.
    // Landing at 8.95m jump from Z = -35 is Z = -43.95.
    const wrLineGeo = new THREE.BoxGeometry(pitWidth, 0.012, 0.08);
    const wrLineMat = new THREE.MeshBasicMaterial({ color: '#facc15' }); // Bright yellow line
    const wrLineMesh = new THREE.Mesh(wrLineGeo, wrLineMat);
    wrLineMesh.position.set(0, 0.031, -43.95);
    ljGroup.add(wrLineMesh);

    // Small WR signboard/marker next to the pit
    const signGroup = new THREE.Group();
    signGroup.position.set(pitWidth / 2 + 0.6, 0.4, -43.95);
    
    const signPoleGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.8);
    const signPoleMat = new THREE.MeshStandardMaterial({ color: '#475569' });
    const signPole = new THREE.Mesh(signPoleGeo, signPoleMat);
    signGroup.add(signPole);

    const signBoardGeo = new THREE.BoxGeometry(0.8, 0.4, 0.05);
    const signBoardMat = new THREE.MeshStandardMaterial({ color: '#1e293b' });
    const signBoard = new THREE.Mesh(signBoardGeo, signBoardMat);
    signBoard.position.y = 0.4;
    signGroup.add(signBoard);

    // Create Canvas Texture for Signboard Text
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 128;
    signCanvas.height = 64;
    const signCtx = signCanvas.getContext('2d');
    if (signCtx) {
      signCtx.fillStyle = '#1e293b';
      signCtx.fillRect(0, 0, 128, 64);
      signCtx.fillStyle = '#facc15';
      signCtx.font = 'bold 22px sans-serif';
      signCtx.textAlign = 'center';
      signCtx.fillText('WR', 64, 25);
      signCtx.fillStyle = '#ffffff';
      signCtx.font = 'bold 18px sans-serif';
      signCtx.fillText('8.95m', 64, 50);
    }
    const signTex = new THREE.CanvasTexture(signCanvas);
    const signTextMat = new THREE.MeshBasicMaterial({ map: signTex });
    const signTextPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.35), signTextMat);
    signTextPlane.position.set(0, 0.4, 0.026);
    signGroup.add(signTextPlane);
    
    ljGroup.add(signGroup);

    // Store reference to hide/show and set initial visibility
    ljGroupRef.current = ljGroup;
    ljGroup.visible = stateRef.current.gameMode === 'LONG_JUMP';

    // 6. BUILD RUNNERS (Add 8 3D runner groups to scene)
    // Clear old runners from group ref
    runnersGroupRef.current = [];

    // Temporary mock data for runner setup on startup
    const activeRunners = stateRef.current.runners.length > 0
      ? stateRef.current.runners
      : createStartupMockRunners();

    activeRunners.forEach((runner) => {
      const runnerGroup = createRunnerMesh(runner);
      if (stateRef.current.gameMode === 'LONG_JUMP') {
        runnerGroup.visible = runner.isUser;
      }
      scene.add(runnerGroup);
      runnersGroupRef.current.push(runnerGroup);
    });

    // RESIZE LISTENER
    const handleResize = () => {
      if (!canvasRef.current || !containerRef.current || !cameraRef.current || !rendererRef.current) return;
      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    };

    const resizeObserver = new ResizeObserver(() => handleResize());
    resizeObserver.observe(containerRef.current);

    // Initial positioning of camera
    camera.position.set(0, 8, 15);
    camera.lookAt(0, 1, -15);

    // CLEANUP ON UNMOUNT
    return () => {
      resizeObserver.disconnect();
      if (rendererRef.current) {
        rendererRef.current.dispose();
      }
      // Remove all elements
      runnersGroupRef.current.forEach((g) => scene.remove(g));
      spectatorsRef.current = [];
      sceneRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
    };
  }, []);

  // Sync state runners whenever state changes (e.g. changing countries, starting new game)
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    // Remove old runner meshes
    runnersGroupRef.current.forEach((g) => {
      scene.remove(g);
    });
    runnersGroupRef.current = [];

    // Rebuild meshes for current list of runners
    stateRef.current.runners.forEach((runner) => {
      const runnerGroup = createRunnerMesh(runner);
      if (stateRef.current.gameMode === 'LONG_JUMP') {
        runnerGroup.visible = runner.isUser;
      }
      scene.add(runnerGroup);
      runnersGroupRef.current.push(runnerGroup);
    });

    // Reset ribbon tape breaking visual state
    if (ribbonRef.current && ribbonLeftRef.current && ribbonRightRef.current) {
      ribbonRef.current.visible = true;
      ribbonLeftRef.current.visible = false;
      ribbonLeftRef.current.rotation.y = 0;
      ribbonRightRef.current.visible = false;
      ribbonRightRef.current.rotation.y = 0;
    }
  }, [opponents, userCountry, runnersState.length]);

  // Helper to create initial placeholders when runnersState is not loaded
  const createStartupMockRunners = (): Runner[] => {
    return Array.from({ length: 8 }, (_, i) => ({
      id: `m-${i}`,
      name: `Athlete ${i + 1}`,
      country: COUNTRIES[i % COUNTRIES.length],
      isUser: i === 3, // Lane 4 is typical user lane
      lane: i + 1,
      position: 0,
      speed: 0,
      acceleration: 0,
      runCycle: 0,
      animationSpeed: 0,
      state: 'idle',
      reactionTime: 0.15,
    }));
  };

  // ANIMATION & PHYSICS GAME LOOP
  useEffect(() => {
    let animationFrameId: number;
    let lastTime = performance.now();

    const animateLoop = (timeMs: number) => {
      animationFrameId = requestAnimationFrame(animateLoop);

      let dt = Math.min((timeMs - lastTime) / 1000, 0.1); // Clamp dt to prevent massive jumps on frame drops
      lastTime = timeMs;

      // Bullet Time slow-motion during user angle selection in Long Jump
      const isLJ = stateRef.current.gameMode === 'LONG_JUMP';
      const isUserSelectingAngle = isLJ && 
                                   userTakeoffStateRef.current.isUserTakeoff && 
                                   userTakeoffStateRef.current.lockedAngle === null;
      
      if (isUserSelectingAngle) {
        dt *= 0.12; // Slow time down to 12% speed for cinematic precision!
      }

      const { gameState: currState, runners, startTime, tapStrength: activeTap, cameraMode: activeCam, userCountry: activeCountry } = stateRef.current;

      const updatedRunners = [...runners];

      const generateCpuLongJumpResults = (runnersList: Runner[]) => {
        runnersList.forEach((r) => {
          if (!r.isUser) {
            const isFoul = Math.random() < 0.12; // 12% foul rate
            if (isFoul) {
              r.isFoul = true;
              r.jumpDistance = 0;
              r.state = 'foul';
              r.finishTime = 12.0;
            } else {
              r.isFoul = false;
              // Random distance between 6.90m and 8.85m
              const dist = 6.90 + Math.random() * 1.95;
              r.jumpDistance = parseFloat(dist.toFixed(2));
              r.state = 'finished';
              r.finishTime = 10.0;
            }
          }
        });
      };

      // 1. UPDATE SPECS JUMPING AND CHEERING ANIMATION (Bouncing and waving arms)
      const spectatorJitterAmp = currState === 'RACING' ? 0.35 : currState === 'FINISHED' ? 0.5 : 0.05;
      const spectatorSpeed = currState === 'RACING' ? 0.012 : currState === 'FINISHED' ? 0.016 : 0.003;
      
      spectatorsRef.current.forEach((spec, idx) => {
        const baseY = spec.userData.baseY || 0.3;
        
        // Bounce up and down
        spec.position.y = baseY + Math.max(0, Math.sin(timeMs * spectatorSpeed + idx * 0.4)) * spectatorJitterAmp;

        // Wave arms
        const leftArm = spec.children[3];
        const rightArm = spec.children[4];

        if (leftArm && rightArm) {
          if (currState === 'RACING' || currState === 'FINISHED') {
            // Cheering/Waving mode: raised arms swaying side-to-side
            const waveAngleL = Math.PI * 0.75 + Math.sin(timeMs * 0.015 + idx) * 0.4;
            const waveAngleR = Math.PI * 0.75 + Math.cos(timeMs * 0.015 + idx) * 0.4;
            leftArm.rotation.z = waveAngleL;
            rightArm.rotation.z = -waveAngleR;
          } else {
            // Calm mode: arms hanging down at sides
            leftArm.rotation.z += (0 - leftArm.rotation.z) * dt * 4.0;
            rightArm.rotation.z += (0 - rightArm.rotation.z) * dt * 4.0;
          }
        }
      });

      // 2. STADIUM SCREEN RENDER
      if (boardContextRef.current && boardTextTextureRef.current && runners.length > 0) {
        let elapsed = 0;
        if (currState === 'RACING') {
          elapsed = (performance.now() - startTime) / 1000;
          stateRef.current.raceTime = elapsed;
        } else if (currState === 'FINISHED') {
          // Keep showing final race completion clock
          elapsed = stateRef.current.raceTime;
        }
        updateLeaderboardBoard(boardContextRef.current, boardTextTextureRef.current, runners, elapsed);
      }

      // Sync raceTime back to React periodically to prevent heavy updates but show clock
      if (currState === 'RACING') {
        const elapsed = (performance.now() - startTime) / 1000;
        setRaceTime(elapsed);
        setRunnersState(JSON.parse(JSON.stringify(updatedRunners)));
      }

      // 3. PHYSICAL AND KINETIC ANIMATIONS FOR ATMOSPHERE
      // Light brightness fluctuates slightly representing stadium flashes
      lightsRef.current.forEach((light) => {
        light.intensity = 1.8 + Math.sin(timeMs * 0.01) * 0.15;
      });

      // 4. RUNNERS PHYSICS & KINEMATICS UPDATE
      let ribbonHasBroken = false;
      let firstFinishingPosition = 999;

      if (runners.length > 0) {
        runners.forEach((runner, idx) => {
          const runnerMesh = runnersGroupRef.current[idx];
          if (!runnerMesh) return;

          // Hips (pelvis) mesh root
          const pelvis = runnerMesh.children[0];
          if (!pelvis) return;

          const torso = pelvis.children[0];
          const head = torso.children[0];
          const leftShoulder = torso.children[1];
          const rightShoulder = torso.children[2];
          const leftHip = pelvis.children[1];
          const rightHip = pelvis.children[2];

          // Set rotation groups
          const leftUpperArm = leftShoulder.children[0];
          const leftElbow = leftUpperArm.children[0];
          const rightUpperArm = rightShoulder.children[0];
          const rightElbow = rightUpperArm.children[0];

          const leftThigh = leftHip.children[0];
          const leftKnee = leftThigh.children[0];
          const rightThigh = rightHip.children[0];
          const rightKnee = rightThigh.children[0];

          // 4A. RUNNER STATE MANAGEMENT
          if (currState === 'START_MENU' || currState === 'SELECT_COUNTRY') {
            runner.state = 'idle';
            runner.position = 0;
            runner.speed = 0;
            runner.acceleration = 0;
            runner.finishTime = undefined;
            runner.rank = undefined;
          } else if (currState === 'WARM_UP' || currState === 'COUNTDOWN') {
            runner.state = 'set'; // Squatting start block pose
            runner.position = 0;
            runner.speed = 0;
            runner.acceleration = 0;
            runner.finishTime = undefined;
            runner.rank = undefined;
          } else if (currState === 'RACING') {
            const elapsed = (performance.now() - startTime) / 1000;
            const isLJ = stateRef.current.gameMode === 'LONG_JUMP';

            if (isLJ) {
              // --- LONG JUMP PHYSICS & KINEMATICS ---
              if (runner.isUser) {
                // USER ATHLETE IN LONG JUMP
                if (runner.state === 'set' || runner.state === 'idle') {
                  runner.state = 'running';
                }
                if (runner.state === 'running') {
                  const lockedAngleVal = userTakeoffStateRef.current.lockedAngle;

                  // If they run past takeoff board (Z = -35) without jumping -> FOUL!
                  if (runner.position >= 35.0) {
                    runner.state = 'foul';
                    runner.isFoul = true;
                    runner.speed = 0;
                    runner.jumpDistance = 0;
                    runner.finishTime = elapsed; // to satisfy standard "finished" checks
                    sound.playFoulWarning();
                    generateCpuLongJumpResults(updatedRunners);
                  } else if (elapsed > runner.reactionTime) {
                    // Tap-based running down runway (0 to 35m)
                    if (runner.position >= 34.0 || userTakeoffStateRef.current.isUserTakeoff) {
                      // Lock the runway speed to whatever speed the player was at 34.0m or takeoff
                      if (!runner.userData) runner.userData = {};
                      if (runner.userData.lockedRunwaySpeed === undefined) {
                        runner.userData.lockedRunwaySpeed = runner.speed;
                      }
                      runner.speed = runner.userData.lockedRunwaySpeed;
                      runner.position += runner.speed * dt;
                    } else {
                      const maxUserSpeed = 12.0;
                      const targetSpeed = Math.min(maxUserSpeed, activeTap * 1.55);
                      runner.speed += (targetSpeed - runner.speed) * dt * 4.5;
                      runner.position += runner.speed * dt;
                    }
                  } else {
                    runner.speed = 0;
                  }

                  // Handle Takeoff - only when angle is LOCKED!
                  if (userTakeoffStateRef.current.isUserTakeoff && 
                      lockedAngleVal !== null && 
                      !userTakeoffStateRef.current.hasFlightStarted) {
                    runner.state = 'jumping';
                    runner.takeoffPosition = runner.position;
                    const takeoffSpeed = (runner.userData && runner.userData.lockedRunwaySpeed !== undefined)
                      ? runner.userData.lockedRunwaySpeed
                      : runner.speed;
                    runner.speed = Math.max(4.5, takeoffSpeed); // Ensure some forward momentum
                    runner.runCycle = 0; // reset for flight elapsed time
                    userTakeoffStateRef.current.hasFlightStarted = true;
                  }
                } else if (runner.state === 'jumping') {
                  // Jumping Ballistic Flight Phase
                  const lockedAngleVal = userTakeoffStateRef.current.lockedAngle;
                  
                  if (lockedAngleVal !== null) {
                    // Flight active!
                    if (runner.jumpAngle === undefined) {
                      runner.jumpAngle = lockedAngleVal;
                      const V = runner.speed;
                      const thetaRad = (lockedAngleVal * Math.PI) / 180;
                      const g = 14.0; // custom gravity for beautiful arc duration
                      
                      // Calculate flight constants once
                      const tFlight = (2 * V * Math.sin(thetaRad)) / g;
                      const dFlight = (V * V * Math.sin(2 * thetaRad)) / g;
                      
                      runner.userData = {
                        takeoffPos: runner.takeoffPosition || runner.position,
                        speed: V,
                        angle: lockedAngleVal,
                        tFlight,
                        dFlight,
                        elapsed: 0,
                      };
                    }

                    // Progress flight
                    const uData = runner.userData;
                    if (uData) {
                      uData.elapsed += dt;
                      const t = uData.elapsed;

                      if (t >= uData.tFlight) {
                        // Land!
                        runner.position = uData.takeoffPos + uData.dFlight;
                        runner.state = 'finished';
                        runner.finishTime = elapsed;

                        // Officially measured jump distance from board Z = -35
                        const measured = runner.position - 35.0;
                        if (measured < 0) {
                          runner.jumpDistance = 0;
                        } else if (measured > 9.50) {
                          runner.jumpDistance = 9.50;
                        } else {
                          runner.jumpDistance = parseFloat(measured.toFixed(2));
                        }
                        runner.isFoul = false;

                        // Trigger sand visual splash at landing spot
                        const isLJModeVal = stateRef.current?.gameMode === 'LONG_JUMP' || gameMode === 'LONG_JUMP';
                        const laneX = isLJModeVal ? 0 : (runner.lane - 4.5) * 2.2;
                        if (spawnSandParticlesRef.current) {
                          spawnSandParticlesRef.current(laneX, -runner.position);
                        }
                        sound.playCelebration();
                        generateCpuLongJumpResults(updatedRunners);
                      } else {
                        // Projectile equations
                        const V = uData.speed;
                        const thetaRad = (uData.angle * Math.PI) / 180;
                        const g = 14.0;

                        const h = V * Math.sin(thetaRad) * t - 0.5 * g * t * t;
                        const d = V * Math.cos(thetaRad) * t;

                        runner.position = uData.takeoffPos + d;
                        uData.currentHeight = Math.max(0, h);
                      }
                    }
                  }
                } else if (runner.state === 'finished' || runner.state === 'celebrating') {
                  // Post-landing slide/celebration
                  runner.state = 'celebrating';
                  runner.speed = 0;
                }
              } else {
                // CPU ATHLETES IN LONG JUMP - Individual Event (stay idle)
                runner.state = 'idle';
                runner.speed = 0;
                runner.position = 0;
                runner.jumpDistance = undefined;
                runner.finishTime = undefined;
              }
            } else {
              // --- ORIGINAL SPRINT LOGIC ---
              if (runner.finishTime === undefined) {
                runner.state = 'running';

                // Ensure they respect reaction time before acceleration begins
                if (elapsed > runner.reactionTime) {
                  if (runner.isUser) {
                    // USER PHYSICS
                    const maxUserSpeed = 12.0; // Clamps fastest run above 9.40s
                    const targetSpeed = Math.min(maxUserSpeed, activeTap * 1.55);
                    runner.speed += (targetSpeed - runner.speed) * dt * 4.5;
                    
                    if (runner.position > 80) {
                      runner.speed -= dt * 0.45;
                    }
                  } else {
                    // CPU RUNNER INTELLIGENCE
                    const pbProfileFactor = 1.0 - (runner.lane * 0.005) + (Math.sin(runner.lane) * 0.015);
                    
                    let curveFactor = 1.0;
                    if (runner.country.code === 'JAM') {
                      curveFactor = elapsed < 4 ? 0.94 : 1.04;
                    } else if (runner.country.code === 'USA') {
                      curveFactor = elapsed < 4 ? 1.05 : 0.95;
                    } else if (runner.country.code === 'GBR' || runner.country.code === 'CAN') {
                      curveFactor = 1.0;
                    } else {
                      curveFactor = 0.98 + Math.sin(elapsed + runner.lane) * 0.02;
                    }

                    const cpuBaseTarget = 10.1 + (runner.lane % 3) * 0.4 + (runner.lane % 2) * 0.25;
                    const cpuTargetSpeed = cpuBaseTarget * pbProfileFactor * curveFactor;

                    const accelRate = elapsed < 2.5 ? 3.5 : elapsed < 6.0 ? 2.5 : 1.2;
                    runner.speed += (cpuTargetSpeed - runner.speed) * dt * accelRate;
                  }
                } else {
                  runner.speed = 0;
                }

                // Update distance
                runner.position += runner.speed * dt;

                // Check for Finish line cross!
                if (runner.position >= 100) {
                  if (elapsed < 9.40) {
                    runner.position = 99.9;
                  } else {
                    runner.position = 100;
                    runner.speed = 0;
                    runner.state = 'finished';
                    runner.finishTime = elapsed;
                    
                    sound.setCrowdIntensity(1.0);
                    sound.playCelebration();
                  }
                }
              } else {
                // Decelerate smoothly after finishing
                runner.state = 'celebrating';
                runner.speed = Math.max(0, runner.speed - dt * 4.0);
                runner.position += runner.speed * dt;
              }
            }
          }

          // 4B. RUNNER GAP & TAPE BREAK VISUAL TRIGGERS
          if (runner.position >= 100) {
            ribbonHasBroken = true;
            firstFinishingPosition = Math.min(firstFinishingPosition, idx);
          }

          // 4C. KINETIC POSE AND ARM/LEG RUNNING CYCLE MATRIX
          if (runner.state === 'idle') {
            // Standing Tall Pose
            pelvis.position.y = 0.85;
            pelvis.rotation.set(0, 0, 0);
            torso.rotation.set(0.05, 0, 0);
            head.rotation.set(-0.05, 0, 0);

            // Straight down arms/legs
            leftUpperArm.rotation.set(0.1, 0, 0);
            leftElbow.rotation.set(-0.15, 0, 0);
            rightUpperArm.rotation.set(0.1, 0, 0);
            rightElbow.rotation.set(-0.15, 0, 0);

            leftThigh.rotation.set(-0.05, 0, 0);
            leftKnee.rotation.set(0.1, 0, 0);
            rightThigh.rotation.set(0.05, 0, 0);
            rightKnee.rotation.set(0.1, 0, 0);

          } else if (runner.state === 'set') {
            // Olympic Starting Block "SET" pose (Squatted down, hands on track)
            pelvis.position.y = 0.42; // Low pelvis
            pelvis.rotation.set(0.2, 0, 0);
            torso.rotation.set(0.7, 0, 0); // Leaned far forward
            head.rotation.set(-0.4, 0, 0); // Looking at ground

            // Hands touching track (Y = 0)
            leftUpperArm.rotation.set(0.6, 0.1, -0.1);
            leftElbow.rotation.set(-0.4, 0, 0);
            rightUpperArm.rotation.set(0.6, -0.1, 0.1);
            rightElbow.rotation.set(-0.4, 0, 0);

            // Squatted legs
            leftThigh.rotation.set(-0.9, 0, 0);
            leftKnee.rotation.set(1.4, 0, 0);
            rightThigh.rotation.set(-1.1, 0, 0);
            rightKnee.rotation.set(1.5, 0, 0);

          } else if (runner.state === 'running') {
            // Run cycle accumulator
            // Running speed determines leg speed frequency
            const gaitFreq = 2.0 + runner.speed * 1.5;
            runner.runCycle = (runner.runCycle + dt * gaitFreq) % (Math.PI * 2);

            const c = runner.runCycle;
            const speedRatio = Math.min(1.0, runner.speed / 12.0);

            // Hips bobbing up & down and tilting
            const hipLean = 0.15 + speedRatio * 0.15; // Lean forward at speed
            pelvis.position.y = 0.82 + Math.abs(Math.sin(c * 2)) * 0.08 * speedRatio;
            pelvis.rotation.set(0, 0, Math.sin(c) * 0.05 * speedRatio);
            
            torso.rotation.set(hipLean, 0, -Math.sin(c) * 0.06 * speedRatio);
            head.rotation.set(-hipLean + 0.05, 0, 0);

            // Arm pumps: high-speed sprinters pump arms from hips to face!
            const armAmp = 0.6 + speedRatio * 0.9;
            leftUpperArm.rotation.set(Math.sin(c) * armAmp - 0.2, 0, -0.15);
            leftElbow.rotation.set(-0.5 - Math.cos(c) * 0.4, 0, 0); // forearm bends in rhythm

            rightUpperArm.rotation.set(-Math.sin(c) * armAmp - 0.2, 0, 0.15);
            rightElbow.rotation.set(-0.5 + Math.cos(c) * 0.4, 0, 0);

            // Leg gaits: deep thigh swings and calf extensions
            const legAmp = 0.6 + speedRatio * 0.7;
            const kneeAmp = 0.8 + speedRatio * 0.6;

            leftThigh.rotation.set(Math.sin(c) * legAmp, 0, 0);
            // Bend knee on the back swing (when thigh rotation is positive/backward)
            const leftSwingBack = Math.sin(c) < 0;
            leftKnee.rotation.set(leftSwingBack ? (1.0 + Math.sin(c + Math.PI/2)) * kneeAmp : 0.1, 0, 0);

            rightThigh.rotation.set(-Math.sin(c) * legAmp, 0, 0);
            const rightSwingBack = Math.sin(c) > 0;
            rightKnee.rotation.set(rightSwingBack ? (1.0 - Math.sin(c + Math.PI/2)) * kneeAmp : 0.1, 0, 0);

            // Step Audio Triggers
            // We want step sounds synchronized to leg cycles!
            // When Math.sin(c) crosses zero, feet hit the ground.
            const footHitThreshold = 0.12;
            const sineVal = Math.sin(c);
            const keyFrameA = Math.abs(sineVal) < footHitThreshold;
            if (keyFrameA && runner.isUser && runner.speed > 1.5) {
              // Trigger a slight step sound
              sound.playStep(Math.min(0.25, 0.05 + runner.speed * 0.018));
            }

          } else if (runner.state === 'jumping') {
            // Mid-air takeoff/flight pose
            // Arms raised up and forward, legs in a dynamic, unified forward jump pose!
            const t = runner.userData?.elapsed || 0;
            const tFlight = runner.userData?.tFlight || 1.2;
            const progress = Math.min(1.0, t / tFlight);

            pelvis.position.y = 0.85;
            pelvis.rotation.set(-0.08, 0, 0); // slight backward tilt in flight
            torso.rotation.set(-0.12, 0, 0);
            head.rotation.set(0.1, 0, 0);

            if (progress < 0.25) {
              // Phase 1: Take-off Ascent
              // One leg leading forward, other leg starting to drive forward
              leftThigh.rotation.set(-1.1, 0, 0.05);
              leftKnee.rotation.set(0.2, 0, 0);
              rightThigh.rotation.set(0.4, 0, -0.05);
              rightKnee.rotation.set(0.6, 0, 0);

              // Arms swinging high up & forward
              leftUpperArm.rotation.set(-1.8, 0, -0.15);
              leftElbow.rotation.set(-0.2, 0, 0);
              rightUpperArm.rotation.set(-1.4, 0, 0.15);
              rightElbow.rotation.set(-0.3, 0, 0);
            } else if (progress < 0.75) {
              // Phase 2: Sail flight (both legs and hands thrown strongly forward)
              const sailProgress = (progress - 0.25) / 0.50; // 0 to 1
              // Thighs reach high forward-up (e.g. -1.4rad)
              const thighRot = -0.9 - 0.6 * sailProgress; 
              const kneeRot = 0.4 - 0.3 * sailProgress; // extend legs forward

              leftThigh.rotation.set(thighRot, 0, 0.05);
              leftKnee.rotation.set(kneeRot, 0, 0);
              rightThigh.rotation.set(thighRot, 0, -0.05);
              rightKnee.rotation.set(kneeRot, 0, 0);

              // Both arms reach forward-up
              const armRot = -1.5 - 0.4 * sailProgress; // reaches -1.9
              leftUpperArm.rotation.set(armRot, 0, -0.05);
              leftElbow.rotation.set(-0.1, 0, 0);
              rightUpperArm.rotation.set(armRot, 0, 0.05);
              rightElbow.rotation.set(-0.1, 0, 0);
            } else {
              // Phase 3: Touchdown preparation
              // Both thighs pulled high to chest, knees bending slightly, arms throwing backward for leverage
              const landingProgress = (progress - 0.75) / 0.25; // 0 to 1
              const thighRot = -1.5 - 0.2 * landingProgress; // reaches -1.7
              const kneeRot = 0.1 + 0.55 * landingProgress; // bent knee prep

              leftThigh.rotation.set(thighRot, 0, 0.05);
              leftKnee.rotation.set(kneeRot, 0, 0);
              rightThigh.rotation.set(thighRot, 0, -0.05);
              rightKnee.rotation.set(kneeRot, 0, 0);

              // Arms swing down & backward for counterbalance on landing impact
              const armRot = -1.9 + 1.8 * landingProgress; // swings from forward-up to backward
              leftUpperArm.rotation.set(armRot, 0, -0.12);
              leftElbow.rotation.set(-0.25, 0, 0);
              rightUpperArm.rotation.set(armRot, 0, 0.12);
              rightElbow.rotation.set(-0.25, 0, 0);
            }

          } else if (runner.state === 'foul') {
            // Foul dejected stance
            pelvis.position.y = 0.82;
            pelvis.rotation.set(0, 0, 0);
            torso.rotation.set(0.22, 0, 0); // shoulders slumped
            head.rotation.set(0.45, 0, 0); // head down in disappointment
            
            // Arms slumped at sides
            leftUpperArm.rotation.set(0.15, 0, 0);
            leftElbow.rotation.set(-0.1, 0, 0);
            rightUpperArm.rotation.set(0.15, 0, 0);
            rightElbow.rotation.set(-0.1, 0, 0);
            
            leftThigh.rotation.set(-0.05, 0, 0);
            leftKnee.rotation.set(0.05, 0, 0);
            rightThigh.rotation.set(0.05, 0, 0);
            rightKnee.rotation.set(0.05, 0, 0);

          } else if (runner.state === 'finished' || runner.state === 'celebrating') {
            // Heroic finish stance: arms raised high in pure joy, chest out
            pelvis.position.y = 0.87;
            pelvis.rotation.set(0, 0, 0);
            torso.rotation.set(-0.1, 0, 0); // Chest up
            head.rotation.set(-0.15, 0, 0);

            // Arms raised high
            leftUpperArm.rotation.set(-2.5, 0, -0.4);
            leftElbow.rotation.set(-0.1, 0, 0);
            rightUpperArm.rotation.set(-2.5, 0, 0.4);
            rightElbow.rotation.set(-0.1, 0, 0);

            // Easy light jog to slow down
            const c = (timeMs * 0.008) % (Math.PI * 2);
            leftThigh.rotation.set(Math.sin(c) * 0.3, 0, 0);
            leftKnee.rotation.set(0.3 + Math.sin(c) * 0.2, 0, 0);
            rightThigh.rotation.set(-Math.sin(c) * 0.3, 0, 0);
            rightKnee.rotation.set(0.3 - Math.sin(c) * 0.2, 0, 0);
          }

          // 4D. TRANSLATE 3D POSITION IN THREE.JS
          // Z coordinate runs negative down the running tracks. Z = -position
          runnerMesh.position.z = -runner.position;
          
          if (isLJ && (runner.state === 'jumping' || runner.state === 'finished' || runner.state === 'celebrating')) {
            const h = runner.userData?.currentHeight || 0;
            runnerMesh.position.y = h;
          } else {
            runnerMesh.position.y = 0;
          }
        });

        // Update loop state runners
        stateRef.current.runners = updatedRunners;
      }

      // 5. BREAK THE FINISH TAPE RIBBON
      if (ribbonHasBroken && ribbonRef.current && ribbonLeftRef.current && ribbonRightRef.current) {
        // Hide solid tape, display breaking halves
        ribbonRef.current.visible = false;
        ribbonLeftRef.current.visible = true;
        ribbonRightRef.current.visible = true;

        // Swing both halves outward to break realistic ribbon!
        const swingSpeed = dt * 8.5;
        ribbonLeftRef.current.rotation.y = Math.min(Math.PI / 1.8, ribbonLeftRef.current.rotation.y + swingSpeed);
        ribbonRightRef.current.rotation.y = Math.max(-Math.PI / 1.8, ribbonRightRef.current.rotation.y - swingSpeed);
      }

      // 6. DYNAMIC CINEMATIC CAMERA SYSTEM
      if (cameraRef.current && runners.length > 0) {
        // Track the user or the leader
        const userRunner = runners.find((r) => r.isUser);
        const leader = [...runners].sort((a, b) => b.position - a.position)[0];
        
        const targetTrackObj = userRunner || leader;
        const trackIdx = runners.indexOf(targetTrackObj);
        const targetMesh = runnersGroupRef.current[trackIdx];

        if (targetMesh) {
          const userX = targetMesh.position.x;
          const userZ = targetMesh.position.z;

          if (activeCam === 'CHASE') {
            const isLJMode = stateRef.current.gameMode === 'LONG_JUMP';
            const heightOffset = (isLJMode && (targetTrackObj.state === 'jumping' || targetTrackObj.state === 'finished' || targetTrackObj.state === 'celebrating')) ? (targetTrackObj.userData?.currentHeight || 0) : 0;

            // Chase Cam: Right behind and above the user
            const targetCamX = userX;
            const targetCamY = 2.4 + (targetTrackObj.speed * 0.08) + heightOffset; // follow vertical height!
            const targetCamZ = userZ + 5.5; // distance behind player

            cameraRef.current.position.x += (targetCamX - cameraRef.current.position.x) * dt * 5.0;
            cameraRef.current.position.y += (targetCamY - cameraRef.current.position.y) * dt * 5.0;
            cameraRef.current.position.z += (targetCamZ - cameraRef.current.position.z) * dt * 5.0;

            // Look slightly ahead of player and at their vertical height
            cameraRef.current.lookAt(userX, 1.0 + heightOffset, userZ - 10);

          } else if (activeCam === 'BROADCAST') {
            // Broadcast Side Camera: Static side tower that pans to follow leader
            const towerX = -18.0;
            const towerY = 5.0;
            const towerZ = leader.position > 80 ? -110 : -leader.position - 15; // move down track as leader advances

            cameraRef.current.position.x += (towerX - cameraRef.current.position.x) * dt * 3.0;
            cameraRef.current.position.y += (towerY - cameraRef.current.position.y) * dt * 3.0;
            cameraRef.current.position.z += (towerZ - cameraRef.current.position.z) * dt * 3.0;

            // Track leading mesh
            const leaderIdx = runners.indexOf(leader);
            const leaderMesh = runnersGroupRef.current[leaderIdx];
            if (leaderMesh) {
              cameraRef.current.lookAt(leaderMesh.position.x, 1.0, leaderMesh.position.z);
            }

          } else if (activeCam === 'FINISH') {
            // Finish Camera: Ground level shot looking back from behind finish tape
            cameraRef.current.position.set(0, 0.8, -108);
            cameraRef.current.lookAt(userX, 0.9, -userRunner.position);

          } else if (activeCam === 'BIRDSEYE') {
            // High altitude overhead view
            cameraRef.current.position.set(0, 32, -50);
            cameraRef.current.lookAt(0, 0, -50);
          }
        }
      }

      // 6.5. ANIMATE CAMERAMEN TO TRACK THE LEADING RUNNER IN REAL-TIME
      if (cameramenRef.current && cameramenRef.current.length > 0 && runners.length > 0) {
        const leader = [...runners].sort((a, b) => b.position - a.position)[0];
        const leaderIdx = runners.indexOf(leader);
        const leaderMesh = runnersGroupRef.current[leaderIdx];
        if (leaderMesh) {
          cameramenRef.current.forEach((cameraman) => {
            const cameraGroup = cameraman.userData?.cameraGroup as THREE.Group;
            if (cameraGroup) {
              const camWorldPos = new THREE.Vector3();
              cameraGroup.getWorldPosition(camWorldPos);

              const targetPos = new THREE.Vector3(leaderMesh.position.x, 1.0, leaderMesh.position.z);
              
              // Rotate the whole cameraman body on Y to face the leader
              const dx = targetPos.x - cameraman.position.x;
              const dz = targetPos.z - cameraman.position.z;
              const targetAngleY = Math.atan2(dx, dz) + Math.PI;
              cameraman.rotation.y += (targetAngleY - cameraman.rotation.y) * dt * 4.0;
              
              // Tilt the camera lens up/down on X to focus on the leader's height
              const dy = targetPos.y - camWorldPos.y;
              const dist2D = Math.sqrt(dx * dx + dz * dz);
              const targetAngleX = Math.atan2(dy, dist2D);
              cameraGroup.rotation.x += (targetAngleX - cameraGroup.rotation.x) * dt * 4.0;
            }
          });
        }
      }

      // 7. HANDLE RACE COMPLETION STATE TRANSITION
      if (currState === 'RACING') {
        const isLJ = stateRef.current.gameMode === 'LONG_JUMP';
        const allFinished = runners.every((r) => {
          if (isLJ) {
            return r.state === 'finished' || r.state === 'celebrating' || r.state === 'foul' || r.finishTime !== undefined;
          } else {
            return r.position >= 100 || r.finishTime !== undefined;
          }
        });
        if (allFinished) {
          // Trigger the final results screen in React state!
          onRaceFinished(runners);
        }
      }

      if (rendererRef.current && sceneRef.current && cameraRef.current) {
        rendererRef.current.render(sceneRef.current, cameraRef.current);
      }
    };

    animationFrameId = requestAnimationFrame(animateLoop);

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [gameState, countdownValue, opponents, userCountry, gameMode]);

  // Sync state start time on GO
  useEffect(() => {
    if (gameState === 'RACING') {
      stateRef.current.startTime = performance.now();
      stateRef.current.tapStrength = 0;
    }
  }, [gameState]);

  return (
    <div id="game-canvas-container" ref={containerRef} className="relative w-full h-full bg-slate-950 overflow-hidden">
      {/* 3D WebGL Canvas */}
      <canvas id="sprint-webgl-canvas" ref={canvasRef} className="w-full h-full block touch-none" />

      {/* Speedometer and Stat HUD on Screen (during Race) */}
      {gameState === 'RACING' && runnersState.length > 0 && (
        <div id="race-hud-overlay" className="absolute bottom-4 left-4 right-4 z-20 pointer-events-none select-none">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end max-w-5xl mx-auto">
            
            {/* Column 1: Intensity / Tap Meter */}
            <div className="bg-black/75 backdrop-blur-md p-4 rounded-2xl border border-white/10 flex flex-col gap-2 shadow-2xl pointer-events-auto">
              <div className="flex justify-between items-end">
                <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">RHYTHM INTENSITY</span>
                <span className="text-lg font-black italic text-yellow-400">
                  {Math.min(100, Math.round((tapStrength / 8) * 100))}%
                </span>
              </div>
              <div className="h-4 bg-slate-900 rounded-full overflow-hidden border border-white/5">
                <div 
                  className="h-full bg-gradient-to-r from-yellow-600 via-yellow-400 to-white transition-all duration-75"
                  style={{ width: `${Math.min(100, (tapStrength / 8) * 100)}%` }}
                />
              </div>
              <div className="flex justify-between text-[9px] font-mono text-slate-500">
                <span>SPEED: {((runnersState.find((r) => r.isUser)?.speed || 0) * 3.6).toFixed(1)} km/h</span>
                <span className="text-yellow-400 font-bold uppercase animate-pulse">TAP FASTER!</span>
              </div>
            </div>

            {/* Column 2: Interactive Tap Area (Visual representation - click bubbles up) */}
            <div 
              className="bg-yellow-400 h-20 md:h-24 rounded-2xl flex flex-col items-center justify-center cursor-pointer active:scale-95 transition-transform pointer-events-auto shadow-[0_0_30px_rgba(250,204,21,0.25)] border border-white/20 group"
            >
              <span className="text-xl md:text-2xl font-display font-black italic text-black tracking-tight leading-none">TAP / CLICK</span>
              <span className="text-[9px] font-bold uppercase tracking-widest text-black/60 mt-1">To Run Faster</span>
            </div>

            {/* Column 3: Live Standings Preview */}
            <div className="bg-black/75 backdrop-blur-md rounded-2xl border border-white/10 overflow-hidden shadow-2xl pointer-events-auto">
              <div className="bg-white/5 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider border-b border-white/5 text-slate-400 flex justify-between">
                <span>LIVE STANDINGS</span>
                <span className="font-mono text-indigo-400">
                  DIST: {Math.min(100, Math.floor(runnersState.find((r) => r.isUser)?.position || 0))}m
                </span>
              </div>
              <div className="p-2 space-y-1">
                {(() => {
                  // Sort runners by position descending
                  const sorted = [...runnersState].sort((a, b) => b.position - a.position);
                  const leaderPos = sorted[0]?.position || 0;
                  
                  return sorted.slice(0, 3).map((runner, index) => {
                    const isUser = runner.isUser;
                    const diff = runner.position - leaderPos; // 0 for leader, negative for others
                    const diffText = diff === 0 ? "LEADER" : `${diff.toFixed(1)}m`;

                    return (
                      <div 
                        key={runner.id} 
                        className={`flex justify-between items-center text-xs px-2.5 py-1 rounded transition ${
                          isUser 
                            ? 'bg-yellow-400/20 text-yellow-300 font-bold border border-yellow-400/10' 
                            : 'text-slate-300 opacity-80'
                        }`}
                      >
                        <span className="italic truncate max-w-[120px]">
                          {index + 1}. {runner.country.emoji} {isUser ? "YOU" : runner.country.code}
                        </span>
                        <span className="font-mono text-[10px] opacity-90">{diffText}</span>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}
