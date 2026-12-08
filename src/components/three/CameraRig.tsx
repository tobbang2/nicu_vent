import { ComponentRef, useEffect, useRef } from 'react';
import { Html, OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { CameraPreset } from '../../types/ventilator';

export const CAMERA_PRESETS: Record<
  CameraPreset,
  { label: string; position: [number, number, number]; target: [number, number, number] }
> = {
  overview: {
    label: '전체 보기',
    position: [0, 1.35, 1.45],
    target: [0, 0.25, 0],
  },
  ventilator: {
    label: '벤틸레이터 확대',
    position: [-0.55, 0.65, 0.75],
    target: [-0.15, 0.32, 0.05],
  },
  incubator: {
    label: '인큐베이터 확대',
    position: [0.05, 0.85, 0.62],
    target: [0.05, 0.25, 0.02],
  },
};

interface CameraRigProps {
  preset: CameraPreset;
}

/**
 * Smoothly interpolates camera position and OrbitControls target within ~0.5s
 * when switching between clinical presets, while allowing free mouse drag/zoom.
 */
export function CameraRig({ preset }: CameraRigProps) {
  const { camera } = useThree();
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);

  const desiredPos = useRef(new THREE.Vector3(...CAMERA_PRESETS.overview.position));
  const desiredTarget = useRef(new THREE.Vector3(...CAMERA_PRESETS.overview.target));
  const isTransitioning = useRef(false);
  const transitionElapsed = useRef(0);

  useEffect(() => {
    const cfg = CAMERA_PRESETS[preset];
    desiredPos.current.set(...cfg.position);
    desiredTarget.current.set(...cfg.target);
    isTransitioning.current = true;
    transitionElapsed.current = 0;
  }, [preset]);

  useFrame((_, rawDelta) => {
    const controls = controlsRef.current;
    if (!controls || !isTransitioning.current) return;

    const dt = Math.min(rawDelta, 0.1);
    transitionElapsed.current += dt;

    // Converges >98% within 0.5s
    const alpha = 1 - Math.exp(-dt * 9.5);
    camera.position.lerp(desiredPos.current, alpha);
    controls.target.lerp(desiredTarget.current, alpha);
    controls.update();

    const posDone = camera.position.distanceTo(desiredPos.current) < 0.004;
    const targetDone = controls.target.distanceTo(desiredTarget.current) < 0.004;
    if ((posDone && targetDone) || transitionElapsed.current >= 0.65) {
      camera.position.copy(desiredPos.current);
      controls.target.copy(desiredTarget.current);
      controls.update();
      isTransitioning.current = false;
    }
  });

  const showRetractionBadge = useVentilatorStore(
    (s) => s.learningMode === 'SEE' && s.pathology.retractionSeverity > 0.45
  );
  const pneumoBadgeSide = useVentilatorStore((s) =>
    s.learningMode === 'SEE' ? s.pathology.pneumothoraxSide : 'none'
  );
  const showCyanosisBadge = useVentilatorStore(
    (s) => s.learningMode === 'SEE' && s.vitals.spo2 < 88
  );
  const showObstructionBadge = useVentilatorStore(
    (s) => s.learningMode === 'SEE' && s.pathology.ettObstruction > 0.5
  );
  const showLeakBadge = useVentilatorStore(
    (s) => s.learningMode === 'SEE' && s.pathology.leakRatio > 0.4
  );

  return (
    <>
      <OrbitControls
        ref={controlsRef}
        makeDefault
        target={CAMERA_PRESETS.overview.target}
        enableDamping
        dampingFactor={0.08}
        minDistance={0.32}
        maxDistance={2.8}
        maxPolarAngle={Math.PI * 0.48}
        onStart={() => {
          isTransitioning.current = false;
        }}
      />

      {/* SEE-mode 3D diagnostic badges (completely hidden in HIDE mode) */}
      {showRetractionBadge && (
        <Html position={[0.055, 0.295, 0.02]} center>
          <div className="pointer-events-none select-none whitespace-nowrap rounded border border-amber-400/70 bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 shadow">
            늑간·검상돌기 함몰
          </div>
        </Html>
      )}

      {pneumoBadgeSide !== 'none' && (
        <Html
          position={[0.0, 0.305, pneumoBadgeSide === 'right' ? -0.045 : 0.045]}
          center
        >
          <div className="pointer-events-none select-none whitespace-nowrap rounded border border-rose-400/70 bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 shadow">
            편측 흉곽 움직임 저하 ({pneumoBadgeSide === 'right' ? '우' : '좌'})
          </div>
        </Html>
      )}

      {showCyanosisBadge && (
        <Html position={[-0.14, 0.335, 0.035]} center>
          <div className="pointer-events-none select-none whitespace-nowrap rounded border border-sky-400/70 bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 shadow">
            중심성 청색증
          </div>
        </Html>
      )}

      {showObstructionBadge && (
        <Html position={[-0.18, 0.355, 0.035]} center>
          <div className="pointer-events-none select-none whitespace-nowrap rounded border border-yellow-400/70 bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-yellow-300 shadow">
            ETT 꺾임·분비물 폐쇄
          </div>
        </Html>
      )}

      {showLeakBadge && (
        <Html position={[-0.18, 0.28, 0.04]} center>
          <div className="pointer-events-none select-none whitespace-nowrap rounded border border-orange-400/70 bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-orange-300 shadow">
            ETT 위치 이탈 (누출)
          </div>
        </Html>
      )}
    </>
  );
}
