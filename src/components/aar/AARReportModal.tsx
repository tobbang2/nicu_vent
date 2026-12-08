import { useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  RotateCcw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { SCENARIOS, SCENARIO_LIST } from '../../data/scenarios';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { AarEvaluation, ScenarioDefinition } from '../../types/ventilator';

function formatMmSs(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function buildReportPlainText(evalData: AarEvaluation, scenario: ScenarioDefinition): string {
  const lines: string[] = [
    `[GETINGE SERVO-N NICU 시뮬레이터 AAR 리포트]`,
    `시나리오: ${scenario.name} (${scenario.gestationalAge})`,
    `총점: ${evalData.score} / 100점 (등급: ${evalData.grade}) | 소요 시간: ${formatMmSs(evalData.elapsedSec)}`,
    '',
    '1. 영역별 평가',
    ...evalData.domains.map(
      (d) => `- ${d.label}: ${d.score} / ${d.maxScore}점 (${d.summary})`
    ),
  ];

  if (evalData.penalties.length > 0) {
    lines.push('', '2. 개선이 필요한 임상 판단 (감점 항목)');
    for (const p of evalData.penalties) {
      lines.push(`- ${p.title} (${p.points}점): ${p.rationale}`);
    }
  }

  lines.push('', '3. 시계열 임상 대응 타임라인');
  for (const item of evalData.timeline) {
    const badgeText = item.badge ? ` (${item.badge})` : '';
    lines.push(`[${formatMmSs(item.timestampSec)}] ${item.title}${badgeText} — ${item.detail}`);
  }

  lines.push('', '4. 임상 근거 피드백');
  for (const fb of evalData.clinicalFeedback) {
    lines.push(`- ${fb}`);
  }

  return lines.join('\n');
}

export function AARReportModal() {
  const aarEvaluation = useVentilatorStore((s) => s.aarEvaluation);
  const scenarioId = useVentilatorStore((s) => s.scenarioId);
  const selectScenario = useVentilatorStore((s) => s.selectScenario);
  const resetScenario = useVentilatorStore((s) => s.resetScenario);
  const closeAarModal = useVentilatorStore((s) => s.closeAarModal);

  const [copied, setCopied] = useState(false);

  if (!aarEvaluation) return null;

  const scenario = SCENARIOS[scenarioId];
  const currentIdx = SCENARIO_LIST.findIndex((sc) => sc.id === scenarioId);
  const nextScenario = SCENARIO_LIST[(currentIdx + 1) % SCENARIO_LIST.length];

  const gradeBadgeStyle: Record<AarEvaluation['grade'], string> = {
    S: 'text-emerald-300 border-emerald-400/50 bg-emerald-950/60',
    A: 'text-cyan-300 border-cyan-400/50 bg-cyan-950/60',
    B: 'text-amber-300 border-amber-400/50 bg-amber-950/60',
    C: 'text-orange-300 border-orange-400/50 bg-orange-950/60',
    F: 'text-rose-300 border-rose-500/60 bg-rose-950/70',
  };

  const handleCopyReport = async () => {
    const text = buildReportPlainText(aarEvaluation, scenario);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback copy via temporary textarea
      const el = document.createElement('textarea');
      el.value = text;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-xs sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Award className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-bold text-white">
                정밀 사후강평 (AAR) 평가 및 타임라인 리포트
              </h2>
              <p className="text-[11px] text-slate-400">
                {scenario.name} · {scenario.gestationalAge}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAarModal}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            aria-label="리포트 닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="space-y-4 overflow-y-auto p-5 text-xs">
          {/* Score, Grade & Elapsed Time Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div
              className={`flex items-center justify-between rounded-xl border px-4 py-3 sm:col-span-2 ${
                gradeBadgeStyle[aarEvaluation.grade]
              }`}
            >
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider opacity-80">
                  종합 수행 점수
                </div>
                <div className="mt-0.5 font-mono text-3xl font-black">
                  {aarEvaluation.score}{' '}
                  <span className="text-base font-semibold opacity-75">/ 100</span>
                </div>
              </div>
              <div className="flex flex-col items-end">
                <span className="text-[11px] font-semibold opacity-80">평가 등급</span>
                <span className="mt-0.5 flex h-11 w-11 items-center justify-center rounded-xl border border-current/30 bg-slate-950/50 font-mono text-2xl font-black">
                  {aarEvaluation.grade}
                </span>
              </div>
            </div>

            <div className="flex flex-col justify-center rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Clock className="h-3.5 w-3.5 text-cyan-400" />
                <span>총 처치 소요 시간</span>
              </div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-100">
                {formatMmSs(aarEvaluation.elapsedSec)}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-400">
                폐보호 유지율 {aarEvaluation.lungProtectiveRatioPct}%
                {aarEvaluation.avgReactionTimeSec !== null
                  ? ` · 평균 반응 ${aarEvaluation.avgReactionTimeSec}s`
                  : ''}
              </div>
            </div>
          </div>

          {/* 4-Domain Score Bar Graph */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <h3 className="mb-3 font-bold text-slate-200">1. 영역별 정밀 채점 (총 100점)</h3>
            <div className="space-y-3">
              {aarEvaluation.domains.map((domain) => {
                const pct = Math.round((domain.score / domain.maxScore) * 100);
                const barColor =
                  pct >= 80
                    ? 'bg-emerald-500'
                    : pct >= 55
                      ? 'bg-cyan-500'
                      : pct >= 35
                        ? 'bg-amber-500'
                        : 'bg-rose-500';
                return (
                  <div key={domain.id}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">{domain.label}</span>
                      <span className="font-mono font-bold text-slate-100">
                        {domain.score} / {domain.maxScore}점
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{domain.summary}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Penalty Card: 개선이 필요한 임상 판단 */}
          {aarEvaluation.penalties.length > 0 && (
            <div className="rounded-xl border border-rose-500/50 bg-rose-950/40 p-4">
              <div className="mb-2.5 flex items-center gap-2 text-rose-300">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <h3 className="font-bold">개선이 필요한 임상 판단 (감점 항목)</h3>
              </div>
              <div className="space-y-2">
                {aarEvaluation.penalties.map((penalty) => (
                  <div
                    key={penalty.id}
                    className="rounded-lg border border-rose-500/30 bg-slate-950/70 px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-bold text-rose-300">
                        <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
                        {penalty.title}
                      </span>
                      <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-300">
                        {penalty.points}점
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-300">{penalty.rationale}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Chronological Clinical Response Timeline */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <h3 className="mb-3 font-bold text-slate-200">2. 시계열 임상 대응 타임라인</h3>
            <div className="relative space-y-2.5 pl-4 before:absolute before:bottom-1 before:left-1.5 before:top-1 before:w-px before:bg-slate-800">
              {aarEvaluation.timeline.map((item) => {
                const dotColor =
                  item.status === 'good'
                    ? 'bg-emerald-400'
                    : item.status === 'warn'
                      ? 'bg-amber-400'
                      : item.status === 'bad'
                        ? 'bg-rose-400'
                        : 'bg-cyan-400';
                const badgeStyle =
                  item.status === 'good'
                    ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                    : item.status === 'warn'
                      ? 'border-amber-500/40 bg-amber-950/60 text-amber-300'
                      : item.status === 'bad'
                        ? 'border-rose-500/40 bg-rose-950/60 text-rose-300'
                        : 'border-cyan-500/40 bg-cyan-950/60 text-cyan-300';

                return (
                  <div key={item.id} className="relative">
                    <span
                      className={`absolute -left-4 top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-slate-950 ${dotColor}`}
                    />
                    <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-slate-400">
                            [{formatMmSs(item.timestampSec)}]
                          </span>
                          <span className="font-semibold text-slate-100">{item.title}</span>
                        </div>
                        {item.badge && (
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${badgeStyle}`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Final Vitals & Action Checklist */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <h3 className="mb-2 font-bold text-slate-200">3. 종료 시점 활력징후 목표</h3>
              <div className="space-y-1.5">
                {aarEvaluation.vitalChecklist.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-1.5">
                      {item.passed ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                      )}
                      <span className="font-medium text-slate-200">{item.label}</span>
                    </div>
                    <div className="text-right font-mono">
                      <span
                        className={
                          item.passed ? 'font-bold text-emerald-400' : 'font-bold text-rose-400'
                        }
                      >
                        {item.actual}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="mb-2 font-bold text-slate-200">4. 시나리오 핵심 처치 달성</h3>
              <div className="space-y-1.5">
                {aarEvaluation.actionChecklist.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-1.5">
                      {item.passed ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                      )}
                      <span className="font-medium text-slate-200">{item.label}</span>
                    </div>
                    <div className="text-right font-mono text-[11px]">
                      <span
                        className={
                          item.passed ? 'font-bold text-emerald-400' : 'font-bold text-rose-400'
                        }
                      >
                        {item.actual}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Clinical Rationale & Feedback */}
          <div>
            <h3 className="mb-2 font-bold text-slate-200">5. 종합 임상 근거 피드백</h3>
            <div className="space-y-1.5 rounded-xl border border-cyan-900/50 bg-cyan-950/25 p-3.5 leading-relaxed text-slate-200">
              {aarEvaluation.clinicalFeedback.map((msg, i) => (
                <p key={i}>• {msg}</p>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/70 px-5 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyReport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-300">리포트 복사됨</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>결과 리포트 텍스트 복사</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={resetScenario}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>다시 도전</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeAarModal}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-slate-700"
            >
              시뮬레이션 계속
            </button>
            <button
              type="button"
              onClick={() => selectScenario(nextScenario.id)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-cyan-500"
              title={`다음 시나리오: ${nextScenario.name}`}
            >
              <span>다른 시나리오 도전하기</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
