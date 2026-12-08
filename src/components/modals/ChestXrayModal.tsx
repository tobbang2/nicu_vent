import { useState } from 'react';
import { Contrast, Eye, EyeOff, FileScan, X } from 'lucide-react';
import { SCENARIOS } from '../../data/scenarios';
import { useVentilatorStore } from '../../store/useVentilatorStore';

const PX_PER_CM = 38;
const RULER_TOP_Y = 65;

const VERTEBRAE = [
  { label: 'C6', y: 74, h: 19, w: 28 },
  { label: 'C7', y: 98, h: 20, w: 30 },
  { label: 'T1', y: 124, h: 22, w: 33 },
  { label: 'T2', y: 152, h: 23, w: 35 },
  { label: 'T3', y: 181, h: 24, w: 36 },
  { label: 'T4', y: 211, h: 25, w: 38 },
  { label: 'T5', y: 242, h: 26, w: 40 },
  { label: 'T6', y: 274, h: 27, w: 42 },
  { label: 'T7', y: 307, h: 28, w: 44 },
  { label: 'T8', y: 341, h: 29, w: 46 },
];

export function ChestXrayModal() {
  const showXrayModal = useVentilatorStore((s) => s.showXrayModal);
  const closeXrayModal = useVentilatorStore((s) => s.closeXrayModal);
  const pathology = useVentilatorStore((s) => s.pathology);
  const learningMode = useVentilatorStore((s) => s.learningMode);
  const scenarioId = useVentilatorStore((s) => s.scenarioId);
  const elapsedSec = useVentilatorStore((s) => s.elapsedSec);

  const [inverted, setInverted] = useState(false);

  if (!showXrayModal) return null;

  const scenario = SCENARIOS[scenarioId];
  const isSeeMode = learningMode === 'SEE';

  const { compliance, pneumothoraxSide, ettPosition, ettObstruction } = pathology;
  const isRdsPattern = compliance < 0.75;
  const isRightPtx = pneumothoraxSide === 'right'; // Patient's right = viewer's LEFT
  const isLeftPtx = pneumothoraxSide === 'left'; // Patient's left = viewer's RIGHT
  const hasPtx = isRightPtx || isLeftPtx;
  const isRightMainstem = ettPosition === 'right_mainstem';
  const isShallowEtt = ettPosition === 'shallow';

  // Mediastinal / tracheal shift in viewer X coordinates (positive = toward viewer's right / patient's left)
  const shiftX = isRightPtx ? 26 : isLeftPtx ? -24 : isRightMainstem ? 10 : 0;

  // Diaphragm dome vertical position (higher Y = lower / more expanded lung)
  const rightDiaphY = isRightPtx ? 378 : isRdsPattern ? 294 : 338;
  const leftDiaphY = isLeftPtx ? 382 : isRdsPattern ? 302 : isRightMainstem ? 306 : 348;

  // ETT tip coordinates
  const carinaX = 250 + shiftX * 0.78;
  const carinaY = 198;

  const ettTipX = isRightMainstem ? carinaX - 24 : 250 + shiftX * 0.52;
  const ettTipY = isShallowEtt ? 94 : isRightMainstem ? 225 : 148;
  const tipToCarinaCm = Math.abs(carinaY - ettTipY) / PX_PER_CM;

  // Build clinical radiology summary for SEE mode
  const findings: string[] = [];
  if (isShallowEtt) {
    findings.push(
      'ETT 위치 이상(Shallow): 튜브 끝단이 쇄골 상방(C6~C7 경추 높이)까지 빠져 나와 있어 발관 및 심한 공기 누출 위험이 있습니다.'
    );
  } else if (isRightMainstem) {
    findings.push(
      'ETT 심부 삽입(Right Mainstem): 튜브 끝단이 T4 기관분기부(Carina)를 넘어 우측 주기관지로 진입하여 좌측 폐 전체에 무기폐(백색 음영)가 관찰됩니다.'
    );
  } else {
    findings.push(
      `ETT 위치 적정(Optimal): 튜브 끝단이 T1~T2 척추 높이(기관분기부 ${tipToCarinaCm.toFixed(1)} cm 상방)에 정확히 위치합니다.`
    );
  }

  if (hasPtx) {
    const sideKor = isRightPtx ? '우측' : '좌측';
    const oppKor = isRightPtx ? '좌측' : '우측';
    findings.push(
      `${sideKor} 긴장성 기흉(Tension Pneumothorax): ${sideKor} 흉강이 폐혈관 음영 없이 검게 과투과성(Hyperlucent)으로 보이며, 폐문부로 허탈된 장측흉막선(Visceral pleural line), Deep sulcus sign 및 심장·종격동의 ${oppKor} 편위(Mediastinal shift)가 뚜렷합니다.`
    );
  } else if (isRdsPattern) {
    findings.push(
      '신생아 호흡곤란증후군(RDS) 소견: 양측 폐 용적 감소(횡격막 6번 늑골 상승)와 미만성 망상과립상 간유리음영(Ground-glass opacity) 및 기관지 공기음영(Air bronchogram)이 관찰됩니다.'
    );
  } else if (!isRightMainstem) {
    findings.push('폐 실질: 양측 폐야가 충분히 팽창(7~8번 늑골 수준)되어 있으며 기흉·심한 무기폐 없이 투명합니다.');
  }

  if (ettObstruction > 0.5) {
    findings.push(
      '참고: X-ray 상 ETT 위치는 확인되나, 내강 점액 폐쇄 여부는 벤틸레이터 압력·유량 파형 및 흡인으로 감별해야 합니다.'
    );
  }

  const rulerTicks = Array.from({ length: 21 }, (_, idx) => idx * 0.5); // 0.0 to 10.0 cm

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-xs sm:p-5">
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#070b12] shadow-2xl">
        {/* PACS Top Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#0b111c] px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <FileScan className="h-4 w-4 text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-slate-100">
                PACS Viewer · Neonatal Chest AP (Supine)
              </h2>
              <p className="font-mono text-[11px] text-slate-400">
                {scenario.gestationalAge} · T+{elapsedSec.toFixed(1)}s · kVp 52 / mAs 1.6
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-bold ${
                isSeeMode
                  ? 'border-cyan-500/40 bg-cyan-950/60 text-cyan-300'
                  : 'border-indigo-500/40 bg-indigo-950/60 text-indigo-300'
              }`}
            >
              {isSeeMode ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              {learningMode} MODE
            </span>

            <button
              type="button"
              onClick={() => setInverted((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                inverted
                  ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <Contrast className="h-3.5 w-3.5" />
              반전(Invert)
            </button>

            <button
              type="button"
              onClick={closeXrayModal}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              aria-label="X-ray 모달 닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* DICOM Radiograph Body */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="relative mx-auto flex max-w-[540px] flex-col items-center rounded-xl border border-slate-800 bg-black p-2 shadow-inner">
            {/* DICOM Corner Metadata */}
            <div className="pointer-events-none flex w-full justify-between px-2 pt-1 font-mono text-[10px] text-slate-400">
              <span>NICU PORTABLE AP · SUPINE</span>
              <span>{inverted ? 'LUT: INVERTED' : 'LUT: STANDARD'} · SCALE 1cm</span>
            </div>

            <svg
              viewBox="0 0 520 490"
              className="w-full max-w-[510px] select-none"
              role="img"
              aria-label="신생아 흉부 AP X-ray 영상"
            >
              <defs>
                {/* PACS Inversion Filter */}
                <filter id="pacs-invert">
                  <feColorMatrix
                    type="matrix"
                    values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 1 0"
                  />
                </filter>

                {/* Soft Tissue Body Vignette */}
                <radialGradient id="thorax-soft-tissue" cx="50%" cy="46%" r="55%">
                  <stop offset="0%" stopColor="#2c3542" />
                  <stop offset="72%" stopColor="#1c232d" />
                  <stop offset="100%" stopColor="#080b10" />
                </radialGradient>

                {/* Vertebral Bone Gradient */}
                <linearGradient id="bone-grad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#9aa7b8" />
                  <stop offset="50%" stopColor="#dbe3ee" />
                  <stop offset="100%" stopColor="#9aa7b8" />
                </linearGradient>

                {/* RDS Reticulogranular Ground-Glass Pattern */}
                <pattern id="rds-stipple" width="12" height="12" patternUnits="userSpaceOnUse">
                  <circle cx="2" cy="3" r="1.4" fill="rgba(226,232,240,0.42)" />
                  <circle cx="8" cy="2" r="1.1" fill="rgba(241,245,249,0.34)" />
                  <circle cx="5" cy="8" r="1.6" fill="rgba(203,213,225,0.42)" />
                  <circle cx="10" cy="9" r="1.2" fill="rgba(226,232,240,0.38)" />
                  <path
                    d="M0 6 Q4 4 8 7 T12 5"
                    fill="none"
                    stroke="rgba(226,232,240,0.22)"
                    strokeWidth="0.9"
                  />
                </pattern>

                {/* Right Lung Clip Path (Viewer's Left) */}
                <clipPath id="clip-right-lung">
                  <path
                    d={`M 236 130 C 175 128 118 165 104 245 C 94 302 98 ${rightDiaphY + 12} 112 ${
                      isRightPtx ? 398 : rightDiaphY + 14
                    } Q 175 ${rightDiaphY - 26} 238 ${rightDiaphY + 6} Z`}
                  />
                </clipPath>

                {/* Left Lung Clip Path (Viewer's Right) */}
                <clipPath id="clip-left-lung">
                  <path
                    d={`M 264 130 C 325 128 382 165 396 245 C 406 302 402 ${leftDiaphY + 12} 388 ${
                      isLeftPtx ? 398 : leftDiaphY + 14
                    } Q 325 ${leftDiaphY - 26} 262 ${leftDiaphY + 6} Z`}
                  />
                </clipPath>
              </defs>

              {/* ================== INVERTIBLE RADIOGRAPH GROUP ================== */}
              <g filter={inverted ? 'url(#pacs-invert)' : undefined}>
                {/* Film Background */}
                <rect x="0" y="0" width="465" height="490" fill="#05070a" rx="6" />

                {/* Neonatal Neck, Shoulders & Torso Soft Tissue Silhouette */}
                <path
                  d="M 206 34 C 206 62 194 84 152 104 C 95 130 68 178 72 262 C 76 345 86 415 92 465 L 408 465 C 414 415 424 345 428 262 C 432 178 405 130 348 104 C 306 84 294 62 294 34 Z"
                  fill="url(#thorax-soft-tissue)"
                />

                {/* Subdiaphragmatic Liver & Abdomen Density */}
                <path
                  d={`M 92 ${rightDiaphY + 8} Q 172 ${rightDiaphY - 24} 250 ${
                    (rightDiaphY + leftDiaphY) / 2 + 4
                  } Q 328 ${leftDiaphY - 20} 408 ${leftDiaphY + 8} L 408 465 L 92 465 Z`}
                  fill="#6e7c8f"
                  opacity="0.58"
                />
                {/* Stomach Gas Bubble (Patient's Left / Viewer's Right under diaphragm) */}
                <ellipse
                  cx="326"
                  cy={leftDiaphY + 34}
                  rx="24"
                  ry="14"
                  fill="#0b0f16"
                  opacity="0.72"
                />

                {/* ---------- RIGHT LUNG FIELD (Viewer's Left) ---------- */}
                <g clipPath="url(#clip-right-lung)">
                  {/* Base aerated lung */}
                  <rect
                    x="90"
                    y="120"
                    width="160"
                    height="300"
                    fill={isRightPtx ? '#020305' : isRdsPattern ? '#596678' : '#101620'}
                  />

                  {/* Normal or RDS vascular markings (absent in PTX!) */}
                  {!isRightPtx && (
                    <g stroke="rgba(185, 198, 214, 0.25)" strokeWidth="1.4" fill="none">
                      <path d="M 232 215 Q 190 200 148 182" />
                      <path d="M 232 222 Q 182 226 132 238" />
                      <path d="M 230 232 Q 186 258 145 292" />
                      <path d="M 228 205 Q 196 175 170 152" />
                    </g>
                  )}

                  {/* RDS Ground-Glass Opacity & Air Bronchograms */}
                  {isRdsPattern && !isRightPtx && (
                    <g>
                      <rect x="90" y="120" width="160" height="300" fill="url(#rds-stipple)" />
                      <rect
                        x="90"
                        y="120"
                        width="160"
                        height="300"
                        fill="rgba(203, 213, 225, 0.22)"
                      />
                      {/* Air bronchograms (dark branching lines) */}
                      <g stroke="#0d131c" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity="0.8">
                        <path d="M 230 215 L 185 204 L 154 192" />
                        <path d="M 185 204 L 165 220" />
                        <path d="M 230 228 L 182 246 L 146 270" />
                        <path d="M 182 246 L 166 268" />
                      </g>
                    </g>
                  )}

                  {/* Right Pneumothorax: Collapsed Lung + Visceral Pleural Line */}
                  {isRightPtx && (
                    <g>
                      {/* Collapsed lung medially near hilum */}
                      <path
                        d="M 244 180 C 212 184 198 208 202 244 C 206 278 220 296 244 294 Z"
                        fill="#5d6b7d"
                        opacity="0.82"
                      />
                      {/* Distinct white Visceral Pleural Line */}
                      <path
                        d="M 242 178 C 210 184 196 208 200 245 C 204 278 218 296 242 294"
                        fill="none"
                        stroke="#f1f5f9"
                        strokeWidth="2.4"
                      />
                    </g>
                  )}
                </g>

                {/* ---------- LEFT LUNG FIELD (Viewer's Right) ---------- */}
                <g clipPath="url(#clip-left-lung)">
                  <rect
                    x="255"
                    y="120"
                    width="160"
                    height="300"
                    fill={
                      isLeftPtx
                        ? '#020305'
                        : isRightMainstem
                          ? '#8e9bae'
                          : isRdsPattern
                            ? '#596678'
                            : '#101620'
                    }
                  />

                  {!isLeftPtx && !isRightMainstem && (
                    <g stroke="rgba(185, 198, 214, 0.25)" strokeWidth="1.4" fill="none">
                      <path d="M 268 215 Q 310 200 352 182" />
                      <path d="M 268 222 Q 318 226 368 238" />
                      <path d="M 270 232 Q 314 258 355 292" />
                      <path d="M 272 205 Q 304 175 330 152" />
                    </g>
                  )}

                  {isRdsPattern && !isLeftPtx && !isRightMainstem && (
                    <g>
                      <rect x="255" y="120" width="160" height="300" fill="url(#rds-stipple)" />
                      <rect
                        x="255"
                        y="120"
                        width="160"
                        height="300"
                        fill="rgba(203, 213, 225, 0.22)"
                      />
                      <g stroke="#0d131c" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity="0.8">
                        <path d="M 270 215 L 315 204 L 346 192" />
                        <path d="M 315 204 L 335 220" />
                        <path d="M 270 228 L 318 246 L 354 270" />
                        <path d="M 318 246 L 334 268" />
                      </g>
                    </g>
                  )}

                  {/* Left Lung Atelectasis (Right Mainstem Intubation) */}
                  {isRightMainstem && !isLeftPtx && (
                    <g opacity="0.85">
                      <rect x="255" y="120" width="160" height="300" fill="#9ba7b8" opacity="0.45" />
                      <path
                        d="M 272 215 L 325 205 M 272 232 L 332 252"
                        stroke="#64748b"
                        strokeWidth="1.5"
                      />
                    </g>
                  )}

                  {/* Left Pneumothorax: Collapsed Lung + Visceral Pleural Line */}
                  {isLeftPtx && (
                    <g>
                      <path
                        d="M 256 180 C 288 184 302 208 298 244 C 294 278 280 296 256 294 Z"
                        fill="#5d6b7d"
                        opacity="0.82"
                      />
                      <path
                        d="M 258 178 C 290 184 304 208 300 245 C 296 278 282 296 258 294"
                        fill="none"
                        stroke="#f1f5f9"
                        strokeWidth="2.4"
                      />
                    </g>
                  )}
                </g>

                {/* ---------- RIBS 1~8 (Bilateral Posterior & Anterior Arches) ---------- */}
                <g fill="none" stroke="rgba(226, 232, 240, 0.34)" strokeLinecap="round">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
                    const rootY = 128 + i * 28;
                    const latXLeft = 148 - Math.min(i * 7.5, 42);
                    const latXRight = 352 + Math.min(i * 7.5, 42);
                    const antDrop = 24 + i * 3;
                    return (
                      <g key={i} strokeWidth={5.2 - i * 0.15}>
                        {/* Right Ribs (Viewer's Left) */}
                        <path
                          d={`M 232 ${rootY} Q ${latXLeft + 26} ${rootY - 6} ${latXLeft} ${
                            rootY + 12
                          } Q ${latXLeft + 14} ${rootY + antDrop} 214 ${rootY + antDrop + 8}`}
                        />
                        {/* Left Ribs (Viewer's Right) */}
                        <path
                          d={`M 268 ${rootY} Q ${latXRight - 26} ${rootY - 6} ${latXRight} ${
                            rootY + 12
                          } Q ${latXRight - 14} ${rootY + antDrop} 286 ${rootY + antDrop + 8}`}
                        />
                      </g>
                    );
                  })}
                </g>

                {/* ---------- DIAPHRAGM CONTOURS ---------- */}
                <path
                  d={`M 102 ${isRightPtx ? 398 : rightDiaphY + 14} Q 175 ${
                    isRightPtx ? 372 : rightDiaphY - 26
                  } 245 ${rightDiaphY + 6}`}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth="2.4"
                  opacity="0.72"
                />
                <path
                  d={`M 255 ${leftDiaphY + 6} Q 325 ${
                    isLeftPtx ? 374 : leftDiaphY - 26
                  } 398 ${isLeftPtx ? 398 : leftDiaphY + 14}`}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth="2.4"
                  opacity="0.72"
                />

                {/* ---------- SPINE (C6 ~ T8 VERTEBRAL BODIES) ---------- */}
                <g opacity="0.68">
                  {VERTEBRAE.map((v) => (
                    <g key={v.label}>
                      <rect
                        x={250 - v.w / 2}
                        y={v.y}
                        width={v.w}
                        height={v.h}
                        rx="4"
                        fill="url(#bone-grad)"
                        stroke="rgba(15, 23, 42, 0.55)"
                        strokeWidth="1"
                      />
                      {/* Spinous Process Teardrop */}
                      <ellipse
                        cx={250}
                        cy={v.y + v.h * 0.52}
                        rx="2.6"
                        ry="4.5"
                        fill="#e2e8f0"
                        opacity="0.75"
                      />
                    </g>
                  ))}
                </g>

                {/* ---------- CLAVICLES (S-shaped at ~T1 level) ---------- */}
                <g fill="none" stroke="#e2e8f0" strokeWidth="5.5" strokeLinecap="round" opacity="0.82">
                  {/* Right Clavicle (Viewer's Left) */}
                  <path
                    d={`M ${238 + shiftX * 0.3} 135 Q 192 118 164 128 T 118 117`}
                  />
                  {/* Left Clavicle (Viewer's Right) */}
                  <path
                    d={`M ${262 + shiftX * 0.3} 135 Q 308 118 336 128 T 382 117`}
                  />
                </g>

                {/* ---------- HEART & MEDIASTINAL SILHOUETTE ---------- */}
                <path
                  d={`M ${235 + shiftX} 165 C ${212 + shiftX} 195 ${206 + shiftX} 248 ${
                    220 + shiftX
                  } 288 C ${242 + shiftX} 302 ${295 + shiftX} 306 ${316 + shiftX} 288 C ${
                    328 + shiftX
                  } 262 ${310 + shiftX} 214 ${274 + shiftX} 168 Z`}
                  fill="#9aa7b8"
                  opacity="0.62"
                />

                {/* ---------- TRACHEA & CARINA (Airway Radiolucent Column) ---------- */}
                <g>
                  {/* Trachea Air Column */}
                  <path
                    d={`M ${250 + shiftX * 0.35} 34 L ${carinaX} ${carinaY}`}
                    fill="none"
                    stroke="#06090d"
                    strokeWidth="11"
                    strokeLinecap="round"
                    opacity="0.88"
                  />
                  {/* Right Mainstem Bronchus (Steeper, Viewer's Left) */}
                  <path
                    d={`M ${carinaX} ${carinaY} L ${carinaX - 34} ${carinaY + 42}`}
                    fill="none"
                    stroke="#06090d"
                    strokeWidth="8.5"
                    strokeLinecap="round"
                    opacity="0.82"
                  />
                  {/* Left Mainstem Bronchus (More horizontal, Viewer's Right) */}
                  <path
                    d={`M ${carinaX} ${carinaY} L ${carinaX + 42} ${carinaY + 30}`}
                    fill="none"
                    stroke="#06090d"
                    strokeWidth="8"
                    strokeLinecap="round"
                    opacity="0.82"
                  />
                </g>

                {/* ---------- ENDOTRACHEAL TUBE (Radiopaque Line) ---------- */}
                <g>
                  {isRightMainstem ? (
                    <>
                      {/* Outer tube shadow */}
                      <path
                        d={`M ${250 + shiftX * 0.35} 24 L ${carinaX - 2} 192 Q ${carinaX - 5} 205 ${ettTipX} ${ettTipY}`}
                        fill="none"
                        stroke="rgba(226, 232, 240, 0.38)"
                        strokeWidth="6.5"
                        strokeLinecap="round"
                      />
                      {/* Bright radiopaque stripe */}
                      <path
                        d={`M ${250 + shiftX * 0.35} 24 L ${carinaX - 2} 192 Q ${carinaX - 5} 205 ${ettTipX} ${ettTipY}`}
                        fill="none"
                        stroke="#f8fafc"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                    </>
                  ) : (
                    <>
                      <line
                        x1={250 + shiftX * 0.35}
                        y1={24}
                        x2={ettTipX}
                        y2={ettTipY}
                        stroke="rgba(226, 232, 240, 0.38)"
                        strokeWidth="6.5"
                        strokeLinecap="round"
                      />
                      <line
                        x1={250 + shiftX * 0.35}
                        y1={24}
                        x2={ettTipX}
                        y2={ettTipY}
                        stroke="#f8fafc"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                    </>
                  )}
                  {/* Radiopaque ETT Tip Marker */}
                  <circle cx={ettTipX} cy={ettTipY} r="3.2" fill="#ffffff" />
                </g>
              </g>

              {/* ================== NON-INVERTED PACS OVERLAYS ================== */}
              {/* Physical Film Lead Markers [R] / [L] */}
              <g fontFamily="ui-monospace, monospace" fontSize="14" fontWeight="bold">
                <rect
                  x="16"
                  y="24"
                  width="22"
                  height="22"
                  rx="3"
                  fill="rgba(15, 23, 42, 0.78)"
                  stroke="rgba(148, 163, 184, 0.5)"
                />
                <text x="27" y="40" textAnchor="middle" fill="#e2e8f0">
                  R
                </text>

                <rect
                  x="426"
                  y="24"
                  width="22"
                  height="22"
                  rx="3"
                  fill="rgba(15, 23, 42, 0.78)"
                  stroke="rgba(148, 163, 184, 0.5)"
                />
                <text x="437" y="40" textAnchor="middle" fill="#e2e8f0">
                  L
                </text>
              </g>

              {/* Right-side 1 cm Scale Ruler Overlay (Always visible in both SEE & HIDE) */}
              <g fontFamily="ui-monospace, monospace" fontSize="9" fill="#38bdf8">
                <line
                  x1="476"
                  y1={RULER_TOP_Y}
                  x2="476"
                  y2={RULER_TOP_Y + 10 * PX_PER_CM}
                  stroke="#38bdf8"
                  strokeWidth="1.5"
                />
                {rulerTicks.map((cm) => {
                  const y = RULER_TOP_Y + cm * PX_PER_CM;
                  const isMajor = Number.isInteger(cm);
                  return (
                    <g key={cm}>
                      <line
                        x1={476}
                        y1={y}
                        x2={isMajor ? 490 : 483}
                        y2={y}
                        stroke="#38bdf8"
                        strokeWidth={isMajor ? 1.5 : 1}
                      />
                      {isMajor && (
                        <text x="494" y={y + 3} fill="#7dd3fc">
                          {cm}cm
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>

              {/* ================== SEE MODE ANNOTATIONS ONLY ================== */}
              {isSeeMode && (
                <g fontFamily="ui-sans-serif, system-ui, sans-serif">
                  {/* Spine Vertebral Numbers (T1~T4 + C6~C7) */}
                  {VERTEBRAE.slice(0, 6).map((v) => (
                    <g key={`lbl-${v.label}`}>
                      <text
                        x="250"
                        y={v.y + v.h * 0.62}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="bold"
                        fill="#fbbf24"
                        stroke="#020617"
                        strokeWidth="2.5"
                        paintOrder="stroke"
                      >
                        {v.label}
                      </text>
                    </g>
                  ))}

                  {/* Carina Marker */}
                  <line
                    x1={carinaX - 24}
                    y1={carinaY}
                    x2={carinaX + 24}
                    y2={carinaY}
                    stroke="#22d3ee"
                    strokeWidth="1.4"
                    strokeDasharray="3 2"
                  />
                  <text
                    x={carinaX + 28}
                    y={carinaY + 3}
                    fontSize="10"
                    fontWeight="bold"
                    fill="#22d3ee"
                    stroke="#020617"
                    strokeWidth="2.5"
                    paintOrder="stroke"
                  >
                    Carina (T3-T4)
                  </text>

                  {/* ETT Tip Distance Arrow & Callout */}
                  <g>
                    <circle
                      cx={ettTipX}
                      cy={ettTipY}
                      r="7"
                      fill="none"
                      stroke={isShallowEtt || isRightMainstem ? '#f43f5e' : '#34d399'}
                      strokeWidth="2"
                    />
                    {/* Distance vertical bracket between ETT tip and Carina */}
                    {!isRightMainstem && (
                      <line
                        x1={ettTipX - 24}
                        y1={ettTipY}
                        x2={ettTipX - 24}
                        y2={carinaY}
                        stroke={isShallowEtt ? '#f43f5e' : '#34d399'}
                        strokeWidth="1.6"
                        strokeDasharray="2 2"
                      />
                    )}
                    <text
                      x={ettTipX - 30}
                      y={ettTipY - 4}
                      textAnchor="end"
                      fontSize="10.5"
                      fontWeight="bold"
                      fill={isShallowEtt || isRightMainstem ? '#fda4af' : '#6ee7b7'}
                      stroke="#020617"
                      strokeWidth="3"
                      paintOrder="stroke"
                    >
                      {isShallowEtt
                        ? 'ETT Tip (C6-C7 이탈!)'
                        : isRightMainstem
                          ? 'ETT Tip (우측 주기관지!)'
                          : `ETT Tip (${tipToCarinaCm.toFixed(1)}cm 상방)`}
                    </text>
                  </g>

                  {/* Abnormal Finding Dashed Highlights */}
                  {isRightPtx && (
                    <g>
                      <ellipse
                        cx="155"
                        cy="255"
                        rx="48"
                        ry="88"
                        fill="none"
                        stroke="#f43f5e"
                        strokeWidth="1.8"
                        strokeDasharray="5 4"
                      />
                      <text
                        x="148"
                        y="195"
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="bold"
                        fill="#fda4af"
                        stroke="#020617"
                        strokeWidth="2.5"
                        paintOrder="stroke"
                      >
                        기흉 과투과성
                      </text>
                      <text
                        x="148"
                        y="392"
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight="bold"
                        fill="#fda4af"
                        stroke="#020617"
                        strokeWidth="2.5"
                        paintOrder="stroke"
                      >
                        Deep sulcus sign
                      </text>
                    </g>
                  )}

                  {isLeftPtx && (
                    <g>
                      <ellipse
                        cx="345"
                        cy="255"
                        rx="48"
                        ry="88"
                        fill="none"
                        stroke="#f43f5e"
                        strokeWidth="1.8"
                        strokeDasharray="5 4"
                      />
                      <text
                        x="348"
                        y="195"
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="bold"
                        fill="#fda4af"
                        stroke="#020617"
                        strokeWidth="2.5"
                        paintOrder="stroke"
                      >
                        기흉 과투과성
                      </text>
                    </g>
                  )}

                  {isRdsPattern && !hasPtx && (
                    <g>
                      <rect
                        x="118"
                        y="185"
                        width="86"
                        height="86"
                        rx="12"
                        fill="none"
                        stroke="#fbbf24"
                        strokeWidth="1.6"
                        strokeDasharray="4 4"
                      />
                      <text
                        x="161"
                        y="286"
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight="bold"
                        fill="#fde68a"
                        stroke="#020617"
                        strokeWidth="2.5"
                        paintOrder="stroke"
                      >
                        RDS 간유리음영
                      </text>
                    </g>
                  )}

                  {isRightMainstem && !isLeftPtx && (
                    <g>
                      <ellipse
                        cx="332"
                        cy="235"
                        rx="52"
                        ry="68"
                        fill="none"
                        stroke="#f43f5e"
                        strokeWidth="1.8"
                        strokeDasharray="5 4"
                      />
                      <text
                        x="332"
                        y="240"
                        textAnchor="middle"
                        fontSize="10.5"
                        fontWeight="bold"
                        fill="#fda4af"
                        stroke="#020617"
                        strokeWidth="2.5"
                        paintOrder="stroke"
                      >
                        좌측 폐 무기폐
                      </text>
                    </g>
                  )}
                </g>
              )}
            </svg>
          </div>

          {/* Bottom Panel: SEE Mode Radiology Hint only */}
          {isSeeMode && (
            <div className="mx-auto mt-3 max-w-[540px] rounded-xl border border-cyan-800/50 bg-cyan-950/30 p-3 text-xs">
              <div className="mb-1.5 font-bold text-cyan-300">영상의학 판독 힌트 (SEE 모드)</div>
              <ul className="space-y-1 leading-relaxed text-slate-200">
                {findings.map((line, i) => (
                  <li key={i}>• {line}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-slate-800 bg-[#0b111c] px-4 py-2.5">
          <button
            type="button"
            onClick={closeXrayModal}
            className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-sky-500"
          >
            판독 완료 (닫기)
          </button>
        </div>
      </div>
    </div>
  );
}
