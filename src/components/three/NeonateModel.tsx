import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useVentilatorStore } from '../../store/useVentilatorStore';

interface HemithoraxDeformData {
  geometry: THREE.BufferGeometry;
  basePositions: Float32Array;
  retractionWeight: Float32Array;
  expansionWeight: Float32Array;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Builds a low-poly deformable hemithorax mesh (~144 tris) along the local X axis
 * (cranial -X to caudal +X, posterior -Y to anterior +Y) and precomputes
 * vertex weights for the 3rd/4th/5th intercostal spaces and subxiphoid region.
 */
function createHemithoraxGeometry(side: 'left' | 'right'): HemithoraxDeformData {
  const length = 0.11;
  const geom = new THREE.CylinderGeometry(0.035, 0.037, length, 8, 8, false);
  geom.rotateZ(-Math.PI / 2);

  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;
  const basePositions = new Float32Array(count * 3);
  const retractionWeight = new Float32Array(count);
  const expansionWeight = new Float32Array(count);

  const halfLen = length / 2;

  for (let i = 0; i < count; i++) {
    let x = posAttr.getX(i);
    let y = posAttr.getY(i);
    let z = posAttr.getZ(i);

    // Normalized cranial-to-caudal coordinate u in [0, 1]
    const u = clamp((x + halfLen) / length, 0, 1);

    // Slightly flatten posterior surface so the neonate rests stably on the mattress
    if (y < -0.018) {
      y = -0.018 + (y + 0.018) * 0.35;
    }

    // Subtle anatomical taper toward upper shoulders/neck (u -> 0)
    const shoulderTaper = u < 0.2 ? 0.85 + 0.15 * (u / 0.2) : 1.0;
    y *= shoulderTaper;
    z *= shoulderTaper;

    posAttr.setXYZ(i, x, y, z);
    basePositions[i * 3] = x;
    basePositions[i * 3 + 1] = y;
    basePositions[i * 3 + 2] = z;

    // Only anterior/anterolateral chest wall expands and retracts; back stays on mattress
    const antFactor = clamp((y - 0.003) / 0.032, 0, 1);
    expansionWeight[i] = clamp((y + 0.016) / 0.05, 0, 1);

    // 3rd, 4th, 5th intercostal band regions along cranial-caudal axis
    const band3 = Math.exp(-Math.pow((u - 0.32) / 0.058, 2));
    const band4 = Math.exp(-Math.pow((u - 0.50) / 0.058, 2));
    const band5 = Math.exp(-Math.pow((u - 0.68) / 0.058, 2));
    const maxBand = Math.max(band3, band4, band5);
    const lateralFactor = 0.35 + 0.65 * clamp(Math.abs(z) / 0.034, 0, 1);
    const intercostalWeight = maxBand * antFactor * lateralFactor;

    // Lower-center subxiphoid region (caudal + medial side toward sternum)
    const medialOffset = side === 'left' ? z + 0.034 : 0.034 - z;
    const medialFactor = Math.exp(-Math.pow(Math.max(0, medialOffset) / 0.026, 2));
    const caudalFactor = Math.exp(-Math.pow((u - 0.86) / 0.11, 2));
    const subxiphoidWeight = caudalFactor * medialFactor * antFactor * 1.25;

    retractionWeight[i] = clamp(Math.max(intercostalWeight * 0.9, subxiphoidWeight), 0, 1);
  }

  geom.computeVertexNormals();

  return {
    geometry: geom,
    basePositions,
    retractionWeight,
    expansionWeight,
  };
}

// Color targets for multi-zone cyanosis interpolation
const SKIN_HEALTHY = new THREE.Color('#f6c1b2'); // SpO2 >= 92
const SKIN_PALE = new THREE.Color('#dfb5b2'); // SpO2 = 85
const SKIN_CYANOTIC = new THREE.Color('#9aa5be'); // SpO2 <= 75

const LIPS_HEALTHY = new THREE.Color('#d96b70'); // SpO2 >= 88
const LIPS_CYANOTIC = new THREE.Color('#5b5c8a'); // SpO2 <= 82

const EXTREMITY_HEALTHY = new THREE.Color('#f2b3a4'); // SpO2 >= 92
const EXTREMITY_CYANOTIC = new THREE.Color('#7d8cb3'); // SpO2 <= 86

// Module-scoped scratch colors to guarantee zero allocations inside useFrame
const _tempColor = new THREE.Color();
const _baseColor = new THREE.Color();
const _targetColor = new THREE.Color();

function deformHemithoraxVertices(
  data: HemithoraxDeformData,
  amp: number,
  baselineOffset: number,
  effectiveChestPhase: number,
  baseExcursion: number,
  chestRiseScale: number,
  retraction: number,
  maxRetractionDepth: number,
  recomputeNormals: boolean
): void {
  const posAttr = data.geometry.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;
  const { basePositions, retractionWeight, expansionWeight } = data;

  for (let i = 0; i < count; i++) {
    const baseY = basePositions[i * 3 + 1];
    const rise =
      expansionWeight[i] *
      (baselineOffset + effectiveChestPhase * baseExcursion * amp * chestRiseScale);
    const sink = retractionWeight[i] * effectiveChestPhase * retraction * maxRetractionDepth;
    posAttr.setY(i, baseY + rise - sink);
  }

  posAttr.needsUpdate = true;
  if (recomputeNormals) {
    data.geometry.computeVertexNormals();
  }
}

function resetHemithoraxVertices(data: HemithoraxDeformData): void {
  const posAttr = data.geometry.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;
  const { basePositions } = data;
  for (let i = 0; i < count; i++) {
    posAttr.setY(i, basePositions[i * 3 + 1]);
  }
  posAttr.needsUpdate = true;
  data.geometry.computeVertexNormals();
}

/**
 * Lightweight supine neonate model (< 800 tris) with:
 * - Independent left/right deformable hemithorax meshes
 * - Precomputed intercostal & subxiphoid vertex retractions
 * - Seesaw thoracoabdominal paradox when retractionSeverity > 0.55
 * - Unilateral pneumothorax expansion asymmetry
 * - SpO2-linked central (lips), skin, and peripheral (extremity) cyanosis
 */
export function NeonateModel() {
  const leftChestRef = useRef<THREE.Mesh>(null);
  const rightChestRef = useRef<THREE.Mesh>(null);
  const abdomenRef = useRef<THREE.Mesh>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);

  const phaseRef = useRef(0);
  const agitationTimeRef = useRef(0);
  const deformFrameCountRef = useRef(0);
  const wasRetractionActiveRef = useRef(false);

  const leftData = useMemo(() => createHemithoraxGeometry('left'), []);
  const rightData = useMemo(() => createHemithoraxGeometry('right'), []);

  const staticGeometries = useMemo(
    () => ({
      head: new THREE.SphereGeometry(0.056, 10, 6),
      lips: new THREE.SphereGeometry(0.011, 8, 4),
      neck: new THREE.CylinderGeometry(0.026, 0.032, 0.035, 6, 1),
      abdomen: new THREE.CylinderGeometry(0.04, 0.042, 0.08, 8, 3),
      pelvis: new THREE.CylinderGeometry(0.042, 0.037, 0.062, 8, 1),
      arm: new THREE.CylinderGeometry(0.013, 0.015, 0.082, 5, 1),
      hand: new THREE.SphereGeometry(0.014, 5, 3),
      leg: new THREE.CylinderGeometry(0.014, 0.018, 0.092, 5, 1),
      foot: new THREE.SphereGeometry(0.015, 5, 3),
    }),
    []
  );

  const materials = useMemo(() => {
    const skin = new THREE.MeshStandardMaterial({
      color: SKIN_HEALTHY.clone(),
      roughness: 0.72,
      metalness: 0.02,
    });
    const lips = new THREE.MeshStandardMaterial({
      color: LIPS_HEALTHY.clone(),
      roughness: 0.55,
      metalness: 0.02,
    });
    const extremity = new THREE.MeshStandardMaterial({
      color: EXTREMITY_HEALTHY.clone(),
      roughness: 0.7,
      metalness: 0.02,
    });
    const diaper = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.85,
    });
    return { skin, lips, extremity, diaper };
  }, []);

  useEffect(() => {
    return () => {
      leftData.geometry.dispose();
      rightData.geometry.dispose();
      staticGeometries.head.dispose();
      staticGeometries.lips.dispose();
      staticGeometries.neck.dispose();
      staticGeometries.abdomen.dispose();
      staticGeometries.pelvis.dispose();
      staticGeometries.arm.dispose();
      staticGeometries.hand.dispose();
      staticGeometries.leg.dispose();
      staticGeometries.foot.dispose();
      materials.skin.dispose();
      materials.lips.dispose();
      materials.extremity.dispose();
      materials.diaper.dispose();
    };
  }, [leftData, rightData, staticGeometries, materials]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    const storeState = useVentilatorStore.getState();
    const settings = storeState.settings;
    const vitals = storeState.vitals;
    const pathology = storeState.pathology;
    const isRunning = storeState.isRunning;

    if (isRunning) {
      const freqHz = settings.rr / 60;
      phaseRef.current = (phaseRef.current + dt * freqHz) % 1;
      agitationTimeRef.current += dt;
    }

    const cycle = phaseRef.current;
    const cycleTime = 60 / Math.max(15, settings.rr);
    const tiRatio = clamp(settings.ti / cycleTime, 0.12, 0.65);

    let breathPhase = 0;
    if (cycle < tiRatio) {
      breathPhase = Math.sin((cycle / Math.max(0.05, tiRatio)) * (Math.PI / 2));
    } else {
      const expProgress = (cycle - tiRatio) / Math.max(0.05, 1 - tiRatio);
      breathPhase = Math.exp(-expProgress * 3.8);
    }

    // Asynchrony / Fighting (> 0.55): irregular micro-tremor on chest/abdomen & limb agitation
    const asyncLevel = vitals.asynchronyIntensity;
    const isFighting = asyncLevel > 0.55;
    const fightFactor = isFighting ? clamp((asyncLevel - 0.55) / 0.45, 0, 1) : 0;
    const tAg = agitationTimeRef.current;
    const chestTremor = isFighting
      ? (Math.sin(tAg * 17.3) * 0.55 + Math.sin(tAg * 28.7) * 0.45) * 0.22 * fightFactor
      : 0;
    const abdTremor = isFighting
      ? (Math.sin(tAg * 14.1 + 1.2) * 0.6 + Math.sin(tAg * 23.4) * 0.4) * 0.26 * fightFactor
      : 0;
    const effectiveChestPhase = clamp(breathPhase + chestTremor, 0, 1.25);
    const effectiveAbdPhase = clamp(breathPhase + abdTremor, 0, 1.25);

    const baseExcursion = clamp(vitals.vtePerKg / 5.0, 0.25, 1.5) * 0.013;
    const retraction = clamp(pathology.retractionSeverity, 0, 1);
    const maxRetractionDepth = 0.015;

    // Unilateral pneumothorax asymmetry
    let leftAmp = 1.0;
    let rightAmp = 1.0;
    let leftBaseline = 0;
    let rightBaseline = 0;

    if (pathology.pneumothoraxSide === 'right') {
      rightAmp = 0.15;
      rightBaseline = 0.006;
      leftAmp = 1.15;
    } else if (pathology.pneumothoraxSide === 'left') {
      leftAmp = 0.15;
      leftBaseline = 0.006;
      rightAmp = 1.15;
    }

    // Skip expensive vertex deformation loop when retractionSeverity < 0.05
    if (retraction < 0.05) {
      if (wasRetractionActiveRef.current) {
        resetHemithoraxVertices(leftData);
        resetHemithoraxVertices(rightData);
        wasRetractionActiveRef.current = false;
      }

      const leftRise = leftBaseline + effectiveChestPhase * baseExcursion * leftAmp;
      const rightRise = rightBaseline + effectiveChestPhase * baseExcursion * rightAmp;
      if (leftChestRef.current) {
        leftChestRef.current.position.y = 0.032 + leftRise * 0.45;
        leftChestRef.current.scale.set(1, 1 + leftRise * 10, 1);
      }
      if (rightChestRef.current) {
        rightChestRef.current.position.y = 0.032 + rightRise * 0.45;
        rightChestRef.current.scale.set(1, 1 + rightRise * 10, 1);
      }
    } else {
      if (!wasRetractionActiveRef.current) {
        if (leftChestRef.current) {
          leftChestRef.current.position.y = 0.032;
          leftChestRef.current.scale.set(1, 1, 1);
        }
        if (rightChestRef.current) {
          rightChestRef.current.position.y = 0.032;
          rightChestRef.current.scale.set(1, 1, 1);
        }
        wasRetractionActiveRef.current = true;
        deformFrameCountRef.current = 0;
      }

      const recomputeNormals = deformFrameCountRef.current % 3 === 0;
      deformFrameCountRef.current = (deformFrameCountRef.current + 1) % 3;
      const chestRiseScale = 1 - retraction * 0.35;

      deformHemithoraxVertices(
        leftData,
        leftAmp,
        leftBaseline,
        effectiveChestPhase,
        baseExcursion,
        chestRiseScale,
        retraction,
        maxRetractionDepth,
        recomputeNormals
      );
      deformHemithoraxVertices(
        rightData,
        rightAmp,
        rightBaseline,
        effectiveChestPhase,
        baseExcursion,
        chestRiseScale,
        retraction,
        maxRetractionDepth,
        recomputeNormals
      );
    }

    // Abdomen: normal gentle synchronous rise, switching to neonatal seesaw motion when retraction > 0.55
    if (abdomenRef.current) {
      const isSeesaw = retraction > 0.55;
      const seesawIntensity = isSeesaw ? clamp((retraction - 0.55) / 0.45, 0, 1) : 0;
      const abdRise =
        effectiveAbdPhase * (baseExcursion * 0.75 + seesawIntensity * 0.014);

      abdomenRef.current.position.y = 0.031 + abdRise * 0.45;
      abdomenRef.current.scale.set(
        1,
        0.85 + abdRise * 16,
        1.22 + seesawIntensity * effectiveAbdPhase * 0.14
      );
    }

    // Limb Agitation (subtle kicking & fussing when asynchronyIntensity > 0.55)
    const dampAlpha = Math.min(1, dt * 6);
    if (leftArmRef.current) {
      const targetRotZ = isFighting ? Math.sin(tAg * 5.6) * 0.12 * fightFactor : 0;
      const targetRotY = isFighting ? Math.sin(tAg * 4.3 + 0.7) * 0.14 * fightFactor : 0;
      leftArmRef.current.rotation.z += (targetRotZ - leftArmRef.current.rotation.z) * dampAlpha;
      leftArmRef.current.rotation.y += (targetRotY - leftArmRef.current.rotation.y) * dampAlpha;
    }
    if (rightArmRef.current) {
      const targetRotZ = isFighting ? Math.sin(tAg * 6.3 + 2.1) * 0.12 * fightFactor : 0;
      const targetRotY = isFighting ? Math.sin(tAg * 4.8 + 1.5) * 0.14 * fightFactor : 0;
      rightArmRef.current.rotation.z += (targetRotZ - rightArmRef.current.rotation.z) * dampAlpha;
      rightArmRef.current.rotation.y += (targetRotY - rightArmRef.current.rotation.y) * dampAlpha;
    }
    if (leftLegRef.current) {
      const targetRotZ = isFighting ? Math.sin(tAg * 7.2 + 0.4) * 0.11 * fightFactor : 0;
      const targetRotY = isFighting ? Math.sin(tAg * 5.1 + 1.9) * 0.1 * fightFactor : 0;
      leftLegRef.current.rotation.z += (targetRotZ - leftLegRef.current.rotation.z) * dampAlpha;
      leftLegRef.current.rotation.y += (targetRotY - leftLegRef.current.rotation.y) * dampAlpha;
    }
    if (rightLegRef.current) {
      const targetRotZ = isFighting ? Math.sin(tAg * 6.8 + 2.8) * 0.11 * fightFactor : 0;
      const targetRotY = isFighting ? Math.sin(tAg * 5.4 + 0.2) * 0.1 * fightFactor : 0;
      rightLegRef.current.rotation.z += (targetRotZ - rightLegRef.current.rotation.z) * dampAlpha;
      rightLegRef.current.rotation.y += (targetRotY - rightLegRef.current.rotation.y) * dampAlpha;
    }

    // Multi-zone SpO2 cyanosis color interpolation (zero allocations)
    const spo2 = vitals.spo2;

    // 1. Skin (trunk & face): >= 92 rosy -> 85 pale -> <= 75 bluish gray
    if (spo2 >= 92) {
      materials.skin.color.copy(SKIN_HEALTHY);
    } else if (spo2 >= 85) {
      const t = (92 - spo2) / 7;
      _baseColor.copy(SKIN_HEALTHY);
      _targetColor.copy(SKIN_PALE);
      _tempColor.copy(_baseColor).lerp(_targetColor, t);
      materials.skin.color.copy(_tempColor);
    } else {
      const t = clamp((85 - spo2) / 10, 0, 1);
      _baseColor.copy(SKIN_PALE);
      _targetColor.copy(SKIN_CYANOTIC);
      _tempColor.copy(_baseColor).lerp(_targetColor, t);
      materials.skin.color.copy(_tempColor);
    }

    // 2. Lips (central cyanosis): >= 88 red -> <= 82 deep bluish-purple
    const lipT = clamp((88 - spo2) / 6, 0, 1);
    _baseColor.copy(LIPS_HEALTHY);
    _targetColor.copy(LIPS_CYANOTIC);
    _tempColor.copy(_baseColor).lerp(_targetColor, lipT);
    materials.lips.color.copy(_tempColor);

    // 3. Extremities (peripheral cyanosis): >= 92 rosy -> <= 86 bluish (changes earlier than central)
    const extT = clamp((92 - spo2) / 6, 0, 1);
    _baseColor.copy(EXTREMITY_HEALTHY);
    _targetColor.copy(EXTREMITY_CYANOTIC);
    _tempColor.copy(_baseColor).lerp(_targetColor, extT);
    materials.extremity.color.copy(_tempColor);
  });

  // Root at y = 0.20 (top surface of incubator mattress)
  return (
    <group position={[0, 0.2, 0]}>
      {/* Head */}
      <mesh
        position={[-0.105, 0.056, 0]}
        geometry={staticGeometries.head}
        material={materials.skin}
      />

      {/* Perioral Lips (central cyanosis zone) */}
      <mesh
        position={[-0.14, 0.088, 0.012]}
        rotation={[0.25, 0, -0.35]}
        scale={[1.15, 0.65, 1.35]}
        geometry={staticGeometries.lips}
        material={materials.lips}
      />

      {/* Neck / Upper Torso Bridge */}
      <mesh
        position={[-0.052, 0.032, 0]}
        rotation={[0, 0, Math.PI / 2]}
        geometry={staticGeometries.neck}
        material={materials.skin}
      />

      {/* Left Hemithorax (+Z anatomical left) */}
      <mesh
        ref={leftChestRef}
        position={[-0.002, 0.032, 0.025]}
        geometry={leftData.geometry}
        material={materials.skin}
      />

      {/* Right Hemithorax (-Z anatomical right) */}
      <mesh
        ref={rightChestRef}
        position={[-0.002, 0.032, -0.025]}
        geometry={rightData.geometry}
        material={materials.skin}
      />

      {/* Abdomen (seesaw motion target) */}
      <mesh
        ref={abdomenRef}
        position={[0.084, 0.031, 0]}
        rotation={[0, 0, Math.PI / 2]}
        scale={[1, 0.85, 1.22]}
        geometry={staticGeometries.abdomen}
        material={materials.skin}
      />

      {/* Pelvis / Diaper */}
      <mesh
        position={[0.145, 0.03, 0]}
        rotation={[0, 0, Math.PI / 2]}
        scale={[1, 0.82, 1.22]}
        geometry={staticGeometries.pelvis}
        material={materials.diaper}
      />

      {/* Upper Extremities: Left (+Z) & Right (-Z) Arms + Hands */}
      <group ref={leftArmRef} position={[-0.025, 0.026, 0.052]}>
        <mesh
          position={[0.023, -0.002, 0.018]}
          rotation={[0, -0.2, Math.PI / 2]}
          geometry={staticGeometries.arm}
          material={materials.skin}
        />
        <mesh
          position={[0.071, -0.008, 0.028]}
          geometry={staticGeometries.hand}
          material={materials.extremity}
        />
      </group>

      <group ref={rightArmRef} position={[-0.025, 0.026, -0.052]}>
        <mesh
          position={[0.023, -0.002, -0.018]}
          rotation={[0, 0.2, Math.PI / 2]}
          geometry={staticGeometries.arm}
          material={materials.skin}
        />
        <mesh
          position={[0.071, -0.008, -0.028]}
          geometry={staticGeometries.hand}
          material={materials.extremity}
        />
      </group>

      {/* Lower Extremities: Left (+Z) & Right (-Z) Legs + Feet */}
      <group ref={leftLegRef} position={[0.165, 0.024, 0.026]}>
        <mesh
          position={[0.043, -0.002, 0.006]}
          rotation={[0, -0.08, Math.PI / 2]}
          geometry={staticGeometries.leg}
          material={materials.skin}
        />
        <mesh
          position={[0.095, -0.004, 0.01]}
          scale={[1.2, 0.85, 0.9]}
          geometry={staticGeometries.foot}
          material={materials.extremity}
        />
      </group>

      <group ref={rightLegRef} position={[0.165, 0.024, -0.026]}>
        <mesh
          position={[0.043, -0.002, -0.006]}
          rotation={[0, 0.08, Math.PI / 2]}
          geometry={staticGeometries.leg}
          material={materials.skin}
        />
        <mesh
          position={[0.095, -0.004, -0.01]}
          scale={[1.2, 0.85, 0.9]}
          geometry={staticGeometries.foot}
          material={materials.extremity}
        />
      </group>
    </group>
  );
}
