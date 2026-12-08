import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Cpu, Eye, RefreshCw, ShieldAlert } from 'lucide-react';
import * as THREE from 'three';
import { useVentilatorStore } from '../store/useVentilatorStore';
import { CameraPreset } from '../types/ventilator';
import { CAMERA_PRESETS } from './three/CameraRig';
import { IncubatorScene } from './three/IncubatorScene';

function getSkinSvgColor(spo2: number): string {
  if (spo2 >= 92) return '#f6c1b2';
  if (spo2 >= 85) return '#dfb5b2';
  return '#9aa5be';
}

function getLipsSvgColor(spo2: number): string {
  if (spo2 >= 88) return '#d96b70';
  return '#5b5c8a';
}

function getExtremitySvgColor(spo2: number): string {
  if (spo2 >= 92) return '#f2b3a4';
  return '#7d8cb3';
}

/**
 * Ultra-lightweight 2D SVG neonate physical inspection view rendered when
 * Low-Power 2D mode is active (WebGL Canvas completely unmounted).
 */
function LowPower2DInspector({ onSwitchTo3D }: { onSwitchTo3D: () => void }) {
  const pathology = useVentilatorStore((s) => s.pathology);
  const vitals = useVentilatorStore((s) => s.vitals);

  const skinColor = getSkinSvgColor(vitals.spo2);
  const lipsColor = getLipsSvgColor(vitals.spo2);
  const extColor = getExtremitySvgColor(vitals.spo2);
  const retraction = pathology.retractionSeverity;
  const ptxSide = pathology.pneumothoraxSide;
  const isObstructed = pathology.ettObstruction > 0.5;
  const isDislodged = pathology.leakRatio > 0.4;

  const rightChestColor = ptxSide === 'right' ? 'rgba(244,63,94,0.35)' : 'rgba(56,189,248,0.18)';
  const leftChestColor = ptxSide === 'left' ? 'rgba(244,63,94,0.35)' : 'rgba(56,189,248,0.18)';
  const retractionStroke = retraction > 0.55 ? '#f59e0b' : retraction > 0.25 ? '#fbbf24' : 'transparent';

  return (
    <div className="flex h-full flex-col items-center justify-center bg-[#070f1d] p-4 pb-20">
      <div className="mb-2 flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-950/60 px-2.5 py-0.5 text-[10px] font-semibold text-sky-300">
        <Cpu className="h-3 w-3" />
        <span>2D 절전 시진 모드 (GPU 0% 사용)</span>
      </div>

      <svg
        viewBox="0 0 260 155"
        className="h-44 w-full max-w-[260px]"
        role="img"
        aria-label="신생아 2D 시진 인디케이터"
      >
        {/* Incubator mattress outline */}
        <rect
          x="10"
          y="12"
          width="240"
          height="130"
          rx="14"
          fill="#0c1a2e"
          stroke="#1e3a5f"
          strokeWidth="1.5"
        />

        {/* ETT Tube */}
        <path
          d={isDislodged ? 'M 14 48 Q 34 40 50 56' : 'M 16 52 Q 36 52 55 62'}
          fill="none"
          stroke={isDislodged ? '#fb923c' : '#7dd3fc'}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={isObstructed ? '4 3' : undefined}
        />
        {isObstructed && <circle cx="38" cy="54" r="4" fill="#eab308" />}

        {/* Arms (peripheral cyanosis) */}
        <rect x="86" y="28" width="42" height="10" rx="5" fill={skinColor} />
        <circle cx="131" cy="33" r="6" fill={extColor} />
        <rect x="86" y="114" width="42" height="10" rx="5" fill={skinColor} />
        <circle cx="131" cy="119" r="6" fill={extColor} />

        {/* Legs & Feet (peripheral cyanosis) */}
        <rect x="178" y="48" width="46" height="11" rx="5" fill={skinColor} />
        <circle cx="227" cy="53" r="6.5" fill={extColor} />
        <rect x="178" y="92" width="46" height="11" rx="5" fill={skinColor} />
        <circle cx="227" cy="97" r="6.5" fill={extColor} />

        {/* Head & Lips (central cyanosis) */}
        <circle cx="66" cy="76" r="24" fill={skinColor} />
        <ellipse cx="52" cy="76" rx="4.5" ry="6" fill={lipsColor} />

        {/* Torso / Diaper */}
        <rect x="90" y="42" width="76" height="68" rx="18" fill={skinColor} />
        <rect x="152" y="43" width="32" height="66" rx="10" fill="#e2e8f0" />

        {/* Right Hemithorax (top in supine view) */}
        <rect
          x="95"
          y="46"
          width="36"
          height="26"
          rx="8"
          fill={rightChestColor}
          stroke={ptxSide === 'right' ? '#fb7185' : retractionStroke}
          strokeWidth={ptxSide === 'right' || retraction > 0.25 ? 1.8 : 0.8}
        />
        {/* Left Hemithorax (bottom in supine view) */}
        <rect
          x="95"
          y="80"
          width="36"
          height="26"
          rx="8"
          fill={leftChestColor}
          stroke={ptxSide === 'left' ? '#fb7185' : retractionStroke}
          strokeWidth={ptxSide === 'left' || retraction > 0.25 ? 1.8 : 0.8}
        />

        {/* Intercostal retraction visual lines */}
        {retraction > 0.25 && (
          <g stroke={retractionStroke} strokeWidth="1.6" strokeLinecap="round">
            <line x1="103" y1="53" x2="103" y2="65" />
            <line x1="113" y1="53" x2="113" y2="65" />
            <line x1="123" y1="53" x2="123" y2="65" />
            <line x1="103" y1="87" x2="103" y2="99" />
            <line x1="113" y1="87" x2="113" y2="99" />
            <line x1="123" y1="87" x2="123" y2="99" />
          </g>
        )}

        {/* Pneumothorax side tag inside SVG */}
        {ptxSide !== 'none' && (
          <text
            x="113"
            y={ptxSide === 'right' ? 62 : 96}
            textAnchor="middle"
            fill="#fda4af"
            fontSize="9"
            fontWeight="700"
          >
            PTX ({ptxSide === 'right' ? 'R' : 'L'})
          </text>
        )}
      </svg>

      <button
        type="button"
        onClick={onSwitchTo3D}
        className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-cyan-500/50 bg-cyan-950/70 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-900/70"
      >
        <RefreshCw className="h-3 w-3" />
        3D 시진 모드로 복귀
      </button>
    </div>
  );
}

/**
 * Isolated summary bar so 60Hz vitals/pathology updates do not re-render the parent Canvas wrapper.
 */
function PhysicalInspectionSummary() {
  const pathology = useVentilatorStore((s) => s.pathology);
  const vitals = useVentilatorStore((s) => s.vitals);

  return (
    <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 rounded-lg border border-slate-800/90 bg-slate-950/85 px-3 py-2 text-[11px] backdrop-blur-xs">
      <div className="flex items-center justify-between text-slate-300">
        <span>체중: {pathology.weightKg.toFixed(2)} kg</span>
        <span>순응도: {pathology.compliance.toFixed(2)}</span>
        <span>저항: {Math.round(pathology.resistance)}</span>
      </div>
      <div className="mt-1 flex items-center justify-between text-slate-400">
        <span>
          흉곽 함몰:{' '}
          <strong className={pathology.retractionSeverity > 0.5 ? 'text-amber-300' : 'text-emerald-300'}>
            {pathology.retractionSeverity > 0.6
              ? '중등도 이상'
              : pathology.retractionSeverity > 0.3
                ? '경도'
                : '안정'}
          </strong>
        </span>
        <span>
          청색증:{' '}
          <strong className={vitals.spo2 < 88 ? 'text-sky-300' : 'text-emerald-300'}>
            {vitals.spo2 < 85 ? '뚜렷함' : vitals.spo2 < 90 ? '경미' : '없음'}
          </strong>
        </span>
        <span>
          기흉:{' '}
          <strong className={pathology.pneumothoraxSide !== 'none' ? 'text-rose-400' : 'text-slate-300'}>
            {pathology.pneumothoraxSide === 'none'
              ? '없음'
              : pathology.pneumothoraxSide === 'right'
                ? '우측 의심'
                : '좌측 의심'}
          </strong>
        </span>
      </div>
    </div>
  );
}

export function IncubatorViewport() {
  const cameraPreset = useVentilatorStore((s) => s.cameraPreset);
  const setCameraPreset = useVentilatorStore((s) => s.setCameraPreset);
  const isLowPower2DMode = useVentilatorStore((s) => s.isLowPower2DMode);
  const setLowPower2DMode = useVentilatorStore((s) => s.setLowPower2DMode);
  const contextLost = useVentilatorStore((s) => s.webglContextLost);
  const setContextLost = useVentilatorStore((s) => s.setWebglContextLost);
  const showAbgaModal = useVentilatorStore((s) => s.showAbgaModal);
  const showXrayModal = useVentilatorStore((s) => s.showXrayModal);
  const hasAarModal = useVentilatorStore((s) => s.aarEvaluation !== null);

  const [canvasResetKey, setCanvasResetKey] = useState(0);
  const [isTabHidden, setIsTabHidden] = useState(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );

  const cleanupListenersRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsTabHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Ensure WebGL context listeners are always removed on unmount or canvas teardown
  useEffect(() => {
    return () => {
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
    };
  }, [canvasResetKey, isLowPower2DMode]);

  const handleCanvasCreated = useCallback(
    ({ gl, scene }: { gl: THREE.WebGLRenderer; scene: THREE.Scene }) => {
      cleanupListenersRef.current?.();
      const canvasEl = gl.domElement;

      const onContextLost = (event: Event) => {
        event.preventDefault();
        setContextLost(true);
      };

      const onContextRestored = () => {
        scene.traverse((obj) => {
          const mat = (obj as THREE.Mesh).material;
          if (!mat) return;
          if (Array.isArray(mat)) {
            for (let i = 0; i < mat.length; i++) {
              mat[i].needsUpdate = true;
            }
          } else {
            mat.needsUpdate = true;
          }
        });
        setContextLost(false);
      };

      canvasEl.addEventListener('webglcontextlost', onContextLost, false);
      canvasEl.addEventListener('webglcontextrestored', onContextRestored, false);

      cleanupListenersRef.current = () => {
        canvasEl.removeEventListener('webglcontextlost', onContextLost, false);
        canvasEl.removeEventListener('webglcontextrestored', onContextRestored, false);
      };
    },
    [setContextLost]
  );

  const handleRestart3D = () => {
    setContextLost(false);
    setCanvasResetKey((prev) => prev + 1);
  };

  const handleSwitchTo2D = () => {
    setLowPower2DMode(true);
  };

  const handleSwitchTo3D = () => {
    setContextLost(false);
    setLowPower2DMode(false);
    setCanvasResetKey((prev) => prev + 1);
  };

  const isModalOpen = showAbgaModal || showXrayModal || hasAarModal;
  const shouldRender3D = !isLowPower2DMode && !contextLost && !isTabHidden && !isModalOpen;

  return (
    <div className="relative flex h-full flex-col border-l border-slate-800 bg-[#09111f]">
      {/* Camera Preset Buttons Bar */}
      <div className="z-10 flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 bg-slate-950/90 px-2.5 py-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
          <Eye className="h-3.5 w-3.5 text-cyan-400" />
          <span>{isLowPower2DMode ? '2D 절전 시진' : '3D 인큐베이터 시진'}</span>
        </div>

        <div className="flex items-center gap-1">
          {!isLowPower2DMode &&
            (Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setCameraPreset(key)}
                className={`rounded px-2 py-1 text-[11px] font-semibold transition ${
                  cameraPreset === key
                    ? 'bg-cyan-600 text-white'
                    : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {CAMERA_PRESETS[key].label}
              </button>
            ))}
        </div>
      </div>

      {/* Viewport Body: 2D Low-Power SVG Fallback OR Low-Power WebGL R3F Canvas */}
      <div className="relative flex-1">
        {isLowPower2DMode ? (
          <LowPower2DInspector onSwitchTo3D={handleSwitchTo3D} />
        ) : (
          <>
            <Canvas
              key={canvasResetKey}
              shadows={false}
              dpr={[1, 1.25]}
              frameloop={shouldRender3D ? 'always' : 'never'}
              gl={{
                powerPreference: 'low-power',
                antialias: true,
                stencil: false,
                preserveDrawingBuffer: false,
              }}
              camera={{ position: CAMERA_PRESETS.overview.position, fov: 46, near: 0.05, far: 25 }}
              onCreated={handleCanvasCreated}
            >
              <IncubatorScene preset={cameraPreset} />
            </Canvas>

            {/* WebGL Context Lost Recovery Overlay */}
            {contextLost && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/92 p-5 text-center backdrop-blur-xs">
                <ShieldAlert className="mb-2.5 h-8 w-8 text-amber-400" />
                <p className="max-w-xs text-xs font-semibold leading-relaxed text-amber-200">
                  그래픽 드라이버 응답 지연으로 3D 시진 뷰를 일시 정지했습니다. (벤틸레이터 정상 작동 중)
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleRestart3D}
                    className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/60 bg-cyan-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-cyan-500"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    3D 뷰어 즉시 재시작
                  </button>
                  <button
                    type="button"
                    onClick={handleSwitchTo2D}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-600 bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-slate-700"
                  >
                    <Cpu className="h-3.5 w-3.5 text-sky-400" />
                    2D 절전 모드로 전환
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* Physical Inspection Overlay Summary */}
        <PhysicalInspectionSummary />
      </div>
    </div>
  );
}
