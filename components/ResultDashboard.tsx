"use client";

import React, { useState } from "react";
import { type DiffToken, type DualEvaluationResult } from "@/lib/diffEngine";
import { formatTime, type ExamPreset } from "@/lib/stenoConfig";

type ResultScopeTab = "attempted" | "full";

interface ResultDashboardProps {
  dualResult: DualEvaluationResult;
  selectedPreset: ExamPreset;
  targetWpm: number;
  timeTakenSeconds: number;
  wasAutoSubmitted: boolean;
  onBackToSetup: () => void;
  onPracticeAgain: () => void;
}

function renderDiffToken(token: DiffToken, idx: number) {
  switch (token.status) {
    case "exact":
      return (
        <span key={idx} className="text-slate-200">
          {token.typed}
        </span>
      );

    case "omitted":
      return (
        <span
          key={idx}
          title={`Omitted word (1.0 full mistake): "${token.expected}"`}
          className="inline-block rounded bg-amber-500/15 border border-amber-500/35 px-1.5 py-0.5 mx-0.5 text-amber-300 font-medium"
        >
          [{token.expected}]
        </span>
      );

    case "substituted":
      return (
        <span
          key={idx}
          title={`Substituted word (1.0 full mistake): typed "${token.typed}", expected "${token.expected}"`}
          className="inline-flex items-baseline gap-1 mx-0.5 rounded bg-rose-500/10 border border-rose-500/30 px-1.5 py-0.5"
        >
          <span className="line-through text-rose-400">{token.typed}</span>
          <span className="text-emerald-300 font-medium">{token.expected}</span>
        </span>
      );

    case "extra":
      return (
        <span
          key={idx}
          title={`Extra added word (1.0 full mistake): "${token.typed}"`}
          className="inline-block mx-0.5 rounded bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 line-through text-rose-400"
        >
          {token.typed}
        </span>
      );

    case "half_mistake": {
      if (token.halfMistakeKind === "spelling") {
        return (
          <span
            key={idx}
            title={`Spelling slip (0.5 half mistake): typed "${token.typed}", expected "${token.expected}"`}
            className="inline-flex items-baseline gap-1 mx-0.5 rounded bg-sky-500/10 border border-sky-500/30 px-1.5 py-0.5"
          >
            <span className="line-through text-rose-300">{token.typed}</span>
            <span className="text-sky-300 font-medium">{token.expected}</span>
          </span>
        );
      }

      const kindLabel =
        token.halfMistakeKind === "capitalization"
          ? "Capitalization mismatch"
          : token.halfMistakeKind === "case_and_punctuation"
          ? "Case & punctuation mismatch"
          : "Punctuation mismatch";

      return (
        <span
          key={idx}
          title={`${kindLabel} (0.5 half mistake): expected "${token.expected}"`}
          className="underline decoration-sky-400 decoration-2 underline-offset-4 text-sky-200 mx-0.5 cursor-help"
        >
          {token.typed}
        </span>
      );
    }
  }
}

export default function ResultDashboard({
  dualResult,
  selectedPreset,
  targetWpm,
  timeTakenSeconds,
  wasAutoSubmitted,
  onBackToSetup,
  onPracticeAgain,
}: ResultDashboardProps) {
  const [activeTab, setActiveTab] = useState<ResultScopeTab>(() =>
    dualResult.hasSignificantLeftover ? "attempted" : "full"
  );

  const result =
    activeTab === "attempted" ? dualResult.attemptedPortion : dualResult.fullPassage;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:py-10">
      <div className="mx-auto w-full max-w-5xl rounded-2xl border border-slate-800 bg-slate-900/90 shadow-2xl p-6 sm:p-8 space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full bg-slate-800 border border-slate-700 px-3 py-1 text-xs font-medium text-slate-300">
              {wasAutoSubmitted ? "Time Expired • Auto-Submitted" : "Transcription Submitted"}
              <span className="text-slate-500">•</span>
              <span>Time: {formatTime(timeTakenSeconds)}</span>
            </div>
            <h1 className="text-2xl font-semibold text-white">Diagnostic Result Dashboard</h1>
            <p className="text-sm text-slate-400">
              {selectedPreset.shortLabel} (Target {targetWpm} WPM) • {result.totalSourceWords} source words evaluated
            </p>
          </div>
        </header>

        {/* Dual Evaluation Toggle + Side-by-Side Comparison Strip */}
        <section className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl bg-slate-950 p-1.5 border border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab("attempted")}
              className={`rounded-lg py-2.5 px-4 text-xs sm:text-sm font-medium transition cursor-pointer flex items-center justify-between gap-2 ${
                activeTab === "attempted"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <span>Typed Portion Only (Recommended for Early Submit)</span>
              <span className="font-mono text-xs opacity-90">
                {dualResult.attemptedPortion.errorPercentage.toFixed(2)}%
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("full")}
              className={`rounded-lg py-2.5 px-4 text-xs sm:text-sm font-medium transition cursor-pointer flex items-center justify-between gap-2 ${
                activeTab === "full"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <span>Full Passage (Exam Rule)</span>
              <span className="font-mono text-xs opacity-90">
                {dualResult.fullPassage.errorPercentage.toFixed(2)}%
              </span>
            </button>
          </div>

          {/* Compact Side-by-Side Comparison Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-xs">
            <div className="flex items-center justify-between sm:block">
              <span className="text-slate-400">Typed Only Error %</span>
              <div className="font-mono font-semibold text-sm text-indigo-300 sm:mt-0.5">
                {dualResult.attemptedPortion.errorPercentage.toFixed(2)}%{" "}
                <span className="text-[11px] font-normal text-slate-500">
                  ({dualResult.attemptedPortion.totalSourceWords}w)
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between sm:block">
              <span className="text-slate-400">Full Passage Error %</span>
              <div className="font-mono font-semibold text-sm text-slate-200 sm:mt-0.5">
                {dualResult.fullPassage.errorPercentage.toFixed(2)}%{" "}
                <span className="text-[11px] font-normal text-slate-500">
                  ({dualResult.fullPassage.totalSourceWords}w)
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between sm:block">
              <span className="text-slate-400">Untyped Leftover Words</span>
              <div className="font-mono font-semibold text-sm text-amber-300 sm:mt-0.5">
                {dualResult.leftoverSourceWords}{" "}
                <span className="text-[11px] font-normal text-slate-500">
                  {dualResult.leftoverSourceWords === 0 ? "(completed)" : "(excluded in Typed Only)"}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Pass / Fail Banner */}
        <section
          className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${
            result.passed
              ? "border-emerald-500/40 bg-emerald-500/10"
              : "border-rose-500/40 bg-rose-500/10"
          }`}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <span
                className={`inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-bold uppercase tracking-wider ${
                  result.passed
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-rose-500 text-white"
                }`}
              >
                {result.passed ? "PASS" : "FAIL"}
              </span>
              <h2
                className={`text-lg font-semibold ${
                  result.passed ? "text-emerald-200" : "text-rose-200"
                }`}
              >
                {result.passed
                  ? "Qualified Under Exam Error Cutoff"
                  : "Exceeded Exam Error Cutoff"}
              </h2>
            </div>
            <p className="text-sm text-slate-300">
              Total weighted mistakes:{" "}
              <span className="font-mono font-semibold text-white">
                {result.totalWeightedMistakes}
              </span>{" "}
              out of{" "}
              <span className="font-mono font-semibold text-white">
                {result.totalSourceWords}
              </span>{" "}
              evaluated source words.
            </p>
          </div>

          <div className="text-left sm:text-right">
            <div className="text-xs uppercase tracking-wider text-slate-400">
              Error Percentage vs. Limit
            </div>
            <div className="mt-0.5 flex items-baseline sm:justify-end gap-2">
              <span
                className={`text-3xl font-mono font-bold ${
                  result.passed ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {result.errorPercentage.toFixed(2)}%
              </span>
              <span className="text-sm text-slate-400 font-mono">
                / {result.errorLimitPercent.toFixed(1)}% max
              </span>
            </div>
          </div>
        </section>

        {/* 4 Metric Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4">
            <div className="text-xs font-medium text-slate-400">Net WPM</div>
            <div className="mt-1.5 text-2xl font-mono font-bold text-indigo-400">
              {result.netWpm}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Penalty-adjusted speed
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4">
            <div className="text-xs font-medium text-slate-400">Gross WPM</div>
            <div className="mt-1.5 text-2xl font-mono font-bold text-white">
              {result.grossWpm}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {result.totalTypedWords} words typed
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4">
            <div className="text-xs font-medium text-slate-400">Full Mistakes (1.0)</div>
            <div className="mt-1.5 text-2xl font-mono font-bold text-rose-400">
              {result.fullMistakes}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {result.breakdown.omitted} omit • {result.breakdown.substituted} sub •{" "}
              {result.breakdown.extra} extra
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4">
            <div className="text-xs font-medium text-slate-400">Half Mistakes (0.5)</div>
            <div className="mt-1.5 text-2xl font-mono font-bold text-sky-400">
              {result.halfMistakes}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {result.breakdown.spelling} spell • {result.breakdown.capitalization} case •{" "}
              {result.breakdown.punctuation} punct
            </div>
          </div>
        </section>

        {/* Two-Column Diagnostic Insights */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <h2 className="text-sm font-semibold text-emerald-300">
                What Is Working Right Now
              </h2>
            </div>
            <ul className="space-y-2 text-sm text-slate-200">
              {result.whatsWorking.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1 text-emerald-400 text-xs">✓</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              <h2 className="text-sm font-semibold text-amber-300">
                Areas of Improvement
              </h2>
            </div>
            <ul className="space-y-2 text-sm text-slate-200">
              {result.areasToImprove.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1 text-rose-400 text-xs">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Color-Coded Word-by-Word Comparison Box */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-200">
              Word-by-Word Diagnostic Comparison ({activeTab === "attempted" ? "Typed Portion Only" : "Full Passage"})
            </h2>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-300" />
                Exact Match
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="rounded bg-amber-500/20 border border-amber-500/40 px-1 text-amber-300 font-mono">
                  [word]
                </span>
                Omitted (1.0)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="line-through text-rose-400">typed</span>
                <span className="text-emerald-300">expected</span>
                Substituted / Extra (1.0)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="underline decoration-sky-400 decoration-2 underline-offset-2 text-sky-200">
                  word
                </span>
                Punct / Case (0.5)
              </span>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-5 text-sm font-mono leading-loose">
            {result.tokens.length > 0 ? (
              <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
                {result.tokens.map((token, idx) => renderDiffToken(token, idx))}
              </div>
            ) : (
              <span className="text-slate-500">(No source passage available.)</span>
            )}
          </div>
        </section>

        {/* Footer Actions */}
        <footer className="pt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onBackToSetup}
            className="rounded-xl border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
          >
            Back to Setup
          </button>

          <button
            type="button"
            onClick={onPracticeAgain}
            className="rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 transition cursor-pointer"
          >
            Practice Again
          </button>
        </footer>
      </div>
    </main>
  );
}
