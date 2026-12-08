import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { CameraPreset } from '../../types/ventilator';
import { CameraRig } from './CameraRig';
import { NeonateModel } from './NeonateModel';

interface IncubatorSceneProps {
  preset: CameraPreset;
}

/**
 * Lightweight NICU incubator, ventilator breathing circuit, ETT visual indicators
 * (inspiratory condensation, mucus/kink obstruction, dislodgement/leak),
 * and HR-synchronized SpO2 foot sensor. Total scene geometry stays < 1,500 tris.
 */
export function IncubatorScene({ preset }: IncubatorSceneProps) {
  const isObstructed = useVentilatorStore((s) => s.pathology.ettObstruction > 0.5);
  const isDislodged = useVentilatorStore((s) => s.pathology.leakRatio > 0.4);

  const ettAssemblyRef = useRef<THREE.Group>(null);
  const breathPhaseRef = useRef(0);
  const hrPhaseRef = useRef(0);
  const dislodgementOffsetRef = useRef(0);

  // Prebuild all lightweight BufferGeometries once and dispose on unmount
  const geometries = useMemo(() => {
    const inspCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.45, 0.32, 0.065),
      new THREE.Vector3(-0.37, 0.305, 0.055),
      new THREE.Vector3(-0.30, 0.31, 0.048),
      new THREE.Vector3(-0.225, 0.318, 0.042),
    ]);
    const expCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.45, 0.305, 0.01),
      new THREE.Vector3(-0.37, 0.295, 0.015),
      new THREE.Vector3(-0.30, 0.31, 0.022),
      new THREE.Vector3(-0.225, 0.318, 0.028),
    ]);
    const normalEttCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.14, 0.288, 0.012),
      new THREE.Vector3(-0.165, 0.30, 0.02),
      new THREE.Vector3(-0.192, 0.312, 0.028),
    ]);
    const kinkedEttCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.14, 0.288, 0.012),
      new THREE.Vector3(-0.158, 0.296, 0.016),
      new THREE.Vector3(-0.166, 0.324, 0.032),
      new THREE.Vector3(-0.178, 0.304, 0.022),
      new THREE.Vector3(-0.192, 0.312, 0.028),
    ]);

    return {
      inspTube: new THREE.TubeGeometry(inspCurve, 10, 0.0085, 4, false),
      expTube: new THREE.TubeGeometry(expCurve, 10, 0.0085, 4, false),
      normalEtt: new THREE.TubeGeometry(normalEttCurve, 6, 0.005, 4, false),
      kinkedEtt: new THREE.TubeGeometry(kinkedEttCurve, 8, 0.005, 4, false),
      floor: new THREE.PlaneGeometry(8, 8),
      pedestal: new THREE.BoxGeometry(0.64, 0.16, 0.36),
      deck: new THREE.BoxGeometry(0.74, 0.03, 0.44),
      mattress: new THREE.BoxGeometry(0.68, 0.015, 0.38),
      grommet: new THREE.CylinderGeometry(0.018, 0.018, 0.02, 6, 1),
      porthole: new THREE.TorusGeometry(0.048, 0.006, 3, 8),
      hood: new THREE.BoxGeometry(0.72, 0.27, 0.42),
      spo2Band: new THREE.CylinderGeometry(0.017, 0.017, 0.018, 6, 1),
      spo2Led: new THREE.SphereGeometry(0.004, 5, 3),
      ventStand: new THREE.CylinderGeometry(0.018, 0.024, 0.44, 6, 1),
      ventBody: new THREE.BoxGeometry(0.14, 0.11, 0.14),
      ventMonitor: new THREE.BoxGeometry(0.18, 0.12, 0.025),
      ventScreen: new THREE.PlaneGeometry(0.155, 0.095),
      tapeUpper: new THREE.BoxGeometry(0.012, 0.003, 0.022),
      tapeLower: new THREE.BoxGeometry(0.012, 0.003, 0.02),
      yPiece: new THREE.CylinderGeometry(0.01, 0.0085, 0.026, 6, 1),
      ettConnector: new THREE.CylinderGeometry(0.0075, 0.0075, 0.024, 6, 1),
      condensation: new THREE.CylinderGeometry(0.006, 0.006, 0.019, 6, 1),
      mucusPlug: new THREE.SphereGeometry(0.0072, 5, 3),
    };
  }, []);

  // Prebuild all scene Materials once and dispose on unmount
  const materials = useMemo(
    () => ({
      floor: new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.92 }),
      pedestal: new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.6 }),
      deck: new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.45 }),
      mattress: new THREE.MeshStandardMaterial({ color: '#e0f2fe', roughness: 0.85 }),
      grommet: new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.5 }),
      porthole: new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.4, metalness: 0.2 }),
      hood: new THREE.MeshStandardMaterial({
        color: '#bae6fd',
        transparent: true,
        opacity: 0.18,
        roughness: 0.2,
        depthWrite: false,
      }),
      spo2Band: new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.65 }),
      spo2Led: new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 1.2,
        roughness: 0.3,
      }),
      ventStand: new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.5 }),
      ventBody: new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 }),
      ventMonitor: new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45 }),
      ventScreen: new THREE.MeshBasicMaterial({ color: '#0c4a6e' }),
      inspTube: new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.45 }),
      expTube: new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.45 }),
      tapeNormal: new THREE.MeshStandardMaterial({ color: '#f5e6d3', roughness: 0.8 }),
      tapeDislodged: new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.8 }),
      yPiece: new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.35 }),
      ettConnector: new THREE.MeshStandardMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0.48,
        roughness: 0.2,
        depthWrite: false,
      }),
      condensation: new THREE.MeshStandardMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.3,
        roughness: 0.9,
        depthWrite: false,
      }),
      ettNormal: new THREE.MeshStandardMaterial({
        color: '#bae6fd',
        transparent: true,
        opacity: 0.82,
        roughness: 0.3,
      }),
      ettDislodged: new THREE.MeshStandardMaterial({
        color: '#fb923c',
        transparent: true,
        opacity: 0.82,
        roughness: 0.3,
      }),
      mucusPlug: new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.55 }),
    }),
    []
  );

  useEffect(() => {
    return () => {
      Object.values(geometries).forEach((g) => g.dispose());
      Object.values(materials).forEach((m) => m.dispose());
    };
  }, [geometries, materials]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    const storeState = useVentilatorStore.getState();
    const settings = storeState.settings;
    const vitals = storeState.vitals;
    const pathology = storeState.pathology;
    const isRunning = storeState.isRunning;

    if (isRunning) {
      breathPhaseRef.current = (breathPhaseRef.current + dt * (settings.rr / 60)) % 1;
      hrPhaseRef.current = (hrPhaseRef.current + dt * (vitals.hr / 60)) % 1;
    }

    // 1. Inspiratory condensation inside transparent ETT connector
    const cycle = breathPhaseRef.current;
    const cycleTime = 60 / Math.max(15, settings.rr);
    const tiRatio = Math.min(0.65, Math.max(0.12, settings.ti / cycleTime));

    let inspMist = 0;
    if (cycle < tiRatio) {
      inspMist = Math.sin((cycle / Math.max(0.05, tiRatio)) * (Math.PI / 2));
    } else {
      const expProgress = (cycle - tiRatio) / Math.max(0.05, 1 - tiRatio);
      inspMist = Math.exp(-expProgress * 3.2);
    }

    materials.condensation.opacity = 0.06 + inspMist * 0.62;

    // 2. Smooth ETT dislodgement / malposition shift when leakRatio > 0.4
    const targetDislodge = pathology.leakRatio > 0.4 ? 1 : 0;
    dislodgementOffsetRef.current +=
      (targetDislodge - dislodgementOffsetRef.current) * Math.min(1, dt * 7);

    if (ettAssemblyRef.current) {
      const d = dislodgementOffsetRef.current;
      ettAssemblyRef.current.position.set(-0.026 * d, 0.011 * d, 0.012 * d);
    }

    // 3. HR-synchronized SpO2 red LED flash on right foot sensor
    const beatPulse = Math.exp(-hrPhaseRef.current * 6.5);
    materials.spo2Led.emissiveIntensity = 0.25 + beatPulse * 2.4;
  });

  const portholePositions: [number, number, number][] = [
    [-0.1, 0.3, 0.212],
    [0.18, 0.3, 0.212],
    [-0.1, 0.3, -0.212],
    [0.18, 0.3, -0.212],
  ];

  return (
    <>
      <color attach="background" args={['#09111f']} />
      <ambientLight intensity={0.85} />
      <directionalLight position={[2.2, 4.0, 2.5]} intensity={1.0} />
      <pointLight position={[0.05, 0.9, 0.15]} intensity={0.45} color="#bae6fd" />

      <CameraRig preset={preset} />

      {/* Floor */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        geometry={geometries.floor}
        material={materials.floor}
      />

      {/* Incubator Pedestal, Mattress Base, Transparent Hood & 4 Portholes */}
      <group>
        {/* Lower pedestal */}
        <mesh position={[0.06, 0.08, 0]} geometry={geometries.pedestal} material={materials.pedestal} />

        {/* Mattress deck tray */}
        <mesh position={[0.06, 0.17, 0]} geometry={geometries.deck} material={materials.deck} />

        {/* Mattress pad (top surface at y = 0.20) */}
        <mesh
          position={[0.06, 0.1925, 0]}
          geometry={geometries.mattress}
          material={materials.mattress}
        />

        {/* Side Entry Port Grommet for Breathing Circuit */}
        <mesh
          position={[-0.3, 0.31, 0.035]}
          rotation={[0, 0, Math.PI / 2]}
          geometry={geometries.grommet}
          material={materials.grommet}
        />

        {/* 4 Circular Porthole Rings (front & back walls) */}
        {portholePositions.map((pos, idx) => (
          <mesh
            key={idx}
            position={pos}
            geometry={geometries.porthole}
            material={materials.porthole}
          />
        ))}

        {/* Lightweight Transparent Hood (MeshStandardMaterial only — no MeshPhysicalMaterial) */}
        <mesh position={[0.06, 0.32, 0]} geometry={geometries.hood} material={materials.hood} />
      </group>

      {/* Supine Neonate Patient */}
      <NeonateModel />

      {/* Right Foot SpO2 Sensor Band & HR-Synchronized Blinking Red LED */}
      <group position={[0.256, 0.22, -0.036]}>
        <mesh
          rotation={[0, 0, Math.PI / 2]}
          geometry={geometries.spo2Band}
          material={materials.spo2Band}
        />
        <mesh
          position={[0, 0.017, 0]}
          geometry={geometries.spo2Led}
          material={materials.spo2Led}
        />
      </group>

      {/* Lightweight Bedside Servo-N Ventilator Column */}
      <group position={[-0.48, 0, 0.035]}>
        <mesh
          position={[0, 0.22, 0]}
          geometry={geometries.ventStand}
          material={materials.ventStand}
        />
        <mesh
          position={[0, 0.32, 0]}
          geometry={geometries.ventBody}
          material={materials.ventBody}
        />
        <mesh
          position={[0, 0.48, 0.015]}
          rotation={[-0.18, 0, 0]}
          geometry={geometries.ventMonitor}
          material={materials.ventMonitor}
        />
        <mesh
          position={[0, 0.48, 0.029]}
          rotation={[-0.18, 0, 0]}
          geometry={geometries.ventScreen}
          material={materials.ventScreen}
        />
      </group>

      {/* Inspiratory & Expiratory Circuit Hoses (TubeGeometry) */}
      <mesh geometry={geometries.inspTube} material={materials.inspTube} />
      <mesh geometry={geometries.expTube} material={materials.expTube} />

      {/* Lip Fixation Tape (loosens visibly when ETT dislodged / leakRatio > 0.4) */}
      <mesh
        position={isDislodged ? [-0.146, 0.292, 0.005] : [-0.141, 0.286, 0.002]}
        rotation={isDislodged ? [0.42, 0.25, -0.55] : [0.15, 0, -0.3]}
        geometry={geometries.tapeUpper}
        material={isDislodged ? materials.tapeDislodged : materials.tapeNormal}
      />
      <mesh
        position={isDislodged ? [-0.145, 0.298, 0.026] : [-0.141, 0.292, 0.022]}
        rotation={isDislodged ? [-0.38, -0.2, -0.5] : [-0.15, 0, -0.3]}
        geometry={geometries.tapeLower}
        material={isDislodged ? materials.tapeDislodged : materials.tapeNormal}
      />

      {/* ETT Assembly (shifts outward when leakRatio > 0.4 to show dislodgement) */}
      <group ref={ettAssemblyRef}>
        {/* Y-piece */}
        <mesh
          position={[-0.222, 0.318, 0.035]}
          rotation={[0, 0, Math.PI / 2]}
          geometry={geometries.yPiece}
          material={materials.yPiece}
        />

        {/* Transparent ETT Connector */}
        <mesh
          position={[-0.194, 0.312, 0.029]}
          rotation={[0.18, 0.25, Math.PI / 2 - 0.36]}
          geometry={geometries.ettConnector}
          material={materials.ettConnector}
        />

        {/* Inspiratory Condensation (mist) inside ETT Connector */}
        <mesh
          position={[-0.194, 0.312, 0.029]}
          rotation={[0.18, 0.25, Math.PI / 2 - 0.36]}
          geometry={geometries.condensation}
          material={materials.condensation}
        />

        {/* ETT Shaft (normal vs kinked when ettObstruction > 0.5) */}
        <mesh
          geometry={isObstructed ? geometries.kinkedEtt : geometries.normalEtt}
          material={isDislodged ? materials.ettDislodged : materials.ettNormal}
        />

        {/* Yellow Mucus Secretion Plug (visible when ettObstruction > 0.5) */}
        <mesh
          visible={isObstructed}
          position={[-0.166, 0.318, 0.028]}
          scale={[1.4, 0.9, 0.9]}
          geometry={geometries.mucusPlug}
          material={materials.mucusPlug}
        />
      </group>
    </>
  );
}
