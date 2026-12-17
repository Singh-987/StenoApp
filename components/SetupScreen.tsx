"use client";

import React, { useEffect, useRef, useState } from "react";
import { PASSAGES, type Passage } from "@/data/passages";
import { wpmToEdgeTtsRate } from "@/lib/dictationPacer";
import { speakPhrase, type SpeechEngine } from "@/lib/speakPhrase";
import {
  DURATION_QUICK_OPTIONS,
  EXAM_PRESETS,
  NEURAL_VOICES,
  SPEED_PRESET_OPTIONS,
  calculateTotalTestSeconds,
  countWords,
  formatTime,
  type AiExamStyle,
  type ExamMode,
  type ExamPreset,
  type NeuralVoiceId,
  type SessionHistoryItem,
  type SourceTab,
  type TrainingMode,
  type VoiceEngineMode,
} from "@/lib/stenoConfig";

interface SetupScreenProps {
  trainingMode: TrainingMode;
  onTrainingModeChange: (mode: TrainingMode) => void;
  sourceTab: SourceTab;
  onSourceTabChange: (tab: SourceTab) => void;
  selectedPassageId: string;
  onSelectedPassageIdChange: (id: string) => void;
  selectedSamplePassage: Passage;
  customText: string;
  onCustomTextChange: (text: string) => void;
  aiPassageText: string;
  onAiPassageTextChange: (text: string) => void;
  activePassageText: string;
  sourceWordCount: number;
  selectedPreset: ExamPreset;
  onSelectedPresetIdChange: (id: string) => void;
  targetWpm: number;
  onTargetWpmChange: (wpm: number) => void;
  durationMinutes: number;
  onDurationMinutesChange: (mins: number) => void;
  truncateDictationToTimer: boolean;
  onTruncateDictationToTimerChange: (truncate: boolean) => void;
  examMode: ExamMode;
  onExamModeChange: (mode: ExamMode) => void;
  voiceEngine: VoiceEngineMode;
  onVoiceEngineChange: (engine: VoiceEngineMode) => void;
  selectedVoice: NeuralVoiceId;
  onSelectedVoiceChange: (voice: NeuralVoiceId) => void;
  speakPunctuation: boolean;
  onSpeakPunctuationChange: (speak: boolean) => void;
  sessionHistory: SessionHistoryItem[];
  onClearHistory: () => void;
  onStartTest: () => void;
}

export default function SetupScreen({
  trainingMode,
  onTrainingModeChange,
  sourceTab,
  onSourceTabChange,
  selectedPassageId,
  onSelectedPassageIdChange,
  selectedSamplePassage,
  customText,
  onCustomTextChange,
  aiPassageText,
  onAiPassageTextChange,
  activePassageText,
  sourceWordCount,
  selectedPreset,
  onSelectedPresetIdChange,
  targetWpm,
  onTargetWpmChange,
  durationMinutes,
  onDurationMinutesChange,
  truncateDictationToTimer,
  onTruncateDictationToTimerChange,
  examMode,
  onExamModeChange,
  voiceEngine,
  onVoiceEngineChange,
  selectedVoice,
  onSelectedVoiceChange,
  speakPunctuation,
  onSpeakPunctuationChange,
  sessionHistory,
  onClearHistory,
  onStartTest,
}: SetupScreenProps) {
  const [isTestingVoice, setIsTestingVoice] = useState<boolean>(false);
  const [previewEngine, setPreviewEngine] = useState<SpeechEngine | null>(null);
  const [voiceTestError, setVoiceTestError] = useState<string | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);

  // AI Passage Generator local state
  const [aiExamStyle, setAiExamStyle] = useState<AiExamStyle>("ssc-parliamentary");
  const [aiDurationMins, setAiDurationMins] = useState<2 | 5 | 10>(5);
  const [aiTopic, setAiTopic] = useState<string>("");
  const [isGeneratingPassage, setIsGeneratingPassage] = useState<boolean>(false);
  const [aiSource, setAiSource] = useState<"gemini" | "fallback" | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      previewAbortRef.current?.abort();
    };
  }, []);

  const handleTestVoice = async () => {
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;

    setVoiceTestError(null);
    setPreviewEngine(null);
    setIsTestingVoice(true);

    try {
      const sampleText = speakPunctuation
        ? `Good morning comma this is a stenography dictation voice check at ${targetWpm} words per minute full stop`
        : `Good morning. This is a stenography dictation voice check at ${targetWpm} words per minute.`;

      await speakPhrase({
        text: sampleText,
        voice: selectedVoice,
        rate: wpmToEdgeTtsRate(targetWpm),
        wpm: targetWpm,
        signal: controller.signal,
        forceBrowserFallback: voiceEngine === "browser",
        onEngineSelected: (engine) => setPreviewEngine(engine),
      });
    } catch {
      if (!controller.signal.aborted) {
        setVoiceTestError("Could not play voice preview. Please check browser audio permissions.");
      }
    } finally {
      if (previewAbortRef.current === controller) {
        previewAbortRef.current = null;
      }
      setIsTestingVoice(false);
    }
  };

  const handleGeneratePassage = async () => {
    setAiError(null);
    setAiSource(null);
    setIsGeneratingPassage(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch("/api/generate-passage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examType: aiExamStyle,
          wpm: targetWpm,
          durationMinutes: aiDurationMins,
          topic: aiTopic,
        }),
        signal: controller.signal,
      });

      const data = (await response.json()) as {
        passage?: string;
        wordCount?: number;
        source?: "gemini" | "fallback";
        error?: string;
      };
      if (!response.ok || !data.passage) {
        throw new Error(data.error || "Failed to generate passage.");
      }

      setAiSource(data.source ?? "gemini");
      onAiPassageTextChange(data.passage);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setAiError("Passage generation timed out after 15 seconds. Please try again.");
      } else {
        setAiError(err instanceof Error ? err.message : "Failed to generate passage.");
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsGeneratingPassage(false);
    }
  };

  const aiWordCount = countWords(aiPassageText);
  const maxDictationWords = Math.max(10, Math.round(durationMinutes * targetWpm));
  const exceedsTimerWords = trainingMode === "dictation" && sourceWordCount > maxDictationWords;
  const effectiveDictationWords =
    exceedsTimerWords && truncateDictationToTimer ? maxDictationWords : sourceWordCount;

  const estimatedTimerSeconds =
    trainingMode === "typing"
      ? Math.max(30, Math.round(durationMinutes * 60))
      : calculateTotalTestSeconds(effectiveDictationWords, targetWpm);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-3xl rounded-2xl border border-slate-800 bg-slate-900/90 shadow-2xl p-6 sm:p-8 space-y-8">
        {/* Header */}
        <header className="space-y-2 border-b border-slate-800 pb-5">
          <div className="inline-flex items-center gap-2 rounded-full bg-indigo-500/10 border border-indigo-500/30 px-3 py-1 text-xs font-medium text-indigo-300">
            StenoApp • Skill Test Simulator
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Configure Dictation &amp; Transcription Test
          </h1>
          <p className="text-sm text-slate-400">
            Select a passage, customize speed &amp; duration, and track your diagnostic progress.
          </p>
        </header>

        {/* 1. Primary Mode Choice: Steno Dictation vs. Pure Typing Practice */}
        <section className="space-y-3">
          <label className="block text-sm font-medium text-slate-200">
            1. Training Mode
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onTrainingModeChange("dictation")}
              className={`rounded-xl border p-4 text-left transition cursor-pointer ${
                trainingMode === "dictation"
                  ? "border-indigo-500 bg-indigo-500/10 text-white"
                  : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">Steno Dictation Mode</span>
                <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-300">
                  Audio
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-400">
                Source text is hidden. Listen to audio dictation at your chosen WPM, take shorthand notes, and transcribe.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onTrainingModeChange("typing")}
              className={`rounded-xl border p-4 text-left transition cursor-pointer ${
                trainingMode === "typing"
                  ? "border-emerald-500 bg-emerald-500/10 text-white"
                  : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">Pure Typing Practice Mode</span>
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                  Sight
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-400">
                No audio dictation. Source passage stays visible above the editor with live word highlighting for keyboard speed &amp; accuracy.
              </p>
            </button>
          </div>
        </section>

        {/* 2. Source Passage Selector */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium text-slate-200">2. Passage Source</label>
            <span className="text-xs text-slate-400">
              {sourceWordCount} {sourceWordCount === 1 ? "word" : "words"}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-950 p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => onSourceTabChange("sample")}
              className={`rounded-lg py-2 px-3 text-xs sm:text-sm font-medium transition cursor-pointer ${
                sourceTab === "sample"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Sample Passage
            </button>
            <button
              type="button"
              onClick={() => onSourceTabChange("custom")}
              className={`rounded-lg py-2 px-3 text-xs sm:text-sm font-medium transition cursor-pointer ${
                sourceTab === "custom"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Custom Text
            </button>
            <button
              type="button"
              onClick={() => onSourceTabChange("ai")}
              className={`rounded-lg py-2 px-3 text-xs sm:text-sm font-medium transition cursor-pointer ${
                sourceTab === "ai"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Generate with AI
            </button>
          </div>

          {sourceTab === "sample" && (
            <div className="space-y-3">
              <select
                aria-label="Select Sample Passage"
                value={selectedPassageId}
                onChange={(e) => onSelectedPassageIdChange(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              >
                {PASSAGES.map((passage) => (
                  <option key={passage.id} value={passage.id}>
                    [{passage.category} • {passage.wpm} WPM] {passage.title}
                  </option>
                ))}
              </select>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-400 leading-relaxed">
                <div className="flex flex-wrap items-center gap-2 mb-2 text-slate-300 font-medium">
                  <span className="rounded bg-slate-800 px-2 py-0.5">{selectedSamplePassage.category}</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">
                    Recommended: {selectedSamplePassage.wpm} WPM
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">
                    {countWords(selectedSamplePassage.text)} words
                  </span>
                </div>
                <p className="line-clamp-3">{selectedSamplePassage.text}</p>
              </div>
            </div>
          )}

          {sourceTab === "custom" && (
            <textarea
              aria-label="Custom Dictation Passage"
              rows={5}
              value={customText}
              onChange={(e) => onCustomTextChange(e.target.value)}
              placeholder="Paste or type your own dictation passage here..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 resize-y"
            />
          )}

          {sourceTab === "ai" && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="ai-exam-style" className="block text-xs font-medium text-slate-300">
                    Exam Style
                  </label>
                  <select
                    id="ai-exam-style"
                    value={aiExamStyle}
                    onChange={(e) => setAiExamStyle(e.target.value as AiExamStyle)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="ssc-parliamentary">SSC Parliamentary / General</option>
                    <option value="court-legal">Court / DSSSB Legal</option>
                    <option value="departmental-editorial">HSSC Departmental / Editorial</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="ai-duration" className="block text-xs font-medium text-slate-300">
                    Generation Length ({targetWpm} WPM • ~{Math.min(1000, Math.max(150, targetWpm * aiDurationMins))} words)
                  </label>
                  <select
                    id="ai-duration"
                    value={aiDurationMins}
                    onChange={(e) => setAiDurationMins(Number(e.target.value) as 2 | 5 | 10)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value={2}>2 mins (Quick Drill)</option>
                    <option value={5}>5 mins (Standard)</option>
                    <option value={10}>10 mins (Full Exam)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ai-topic" className="block text-xs font-medium text-slate-300">
                  Optional Topic / Keywords
                </label>
                <div className="flex flex-wrap gap-2.5">
                  <input
                    id="ai-topic"
                    type="text"
                    value={aiTopic}
                    onChange={(e) => setAiTopic(e.target.value)}
                    placeholder="e.g., digital governance, consumer protection, civil litigation"
                    className="flex-1 min-w-[200px] rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleGeneratePassage}
                    disabled={isGeneratingPassage}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    {isGeneratingPassage && (
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    )}
                    {isGeneratingPassage ? "Generating..." : "Generate Passage"}
                  </button>
                </div>
              </div>

              {aiError && <p className="text-xs text-rose-400">{aiError}</p>}

              {aiPassageText.trim() && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-emerald-300">
                    <span>
                      {aiSource === "fallback"
                        ? "Offline Exam Passage Ready (Gemini busy)"
                        : "AI Passage Ready"}
                    </span>
                    <span className="font-mono">{aiWordCount} words</span>
                  </div>
                  <p className="text-xs text-slate-300 line-clamp-3 leading-relaxed">
                    {aiPassageText}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 3. Exam Preset & Custom Speed (WPM) */}
        <section className="space-y-4">
          <label className="block text-sm font-medium text-slate-200">
            3. Exam Preset &amp; Speed (WPM)
          </label>
          <div className="grid gap-2.5">
            {EXAM_PRESETS.map((preset) => {
              const isSelected = preset.id === selectedPreset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectedPresetIdChange(preset.id)}
                  className={`w-full text-left rounded-xl border px-4 py-3 transition cursor-pointer flex items-center justify-between ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-500/10 text-white"
                      : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <span className="text-sm font-medium">{preset.label}</span>
                  <span
                    className={`h-4 w-4 rounded-full border flex items-center justify-center ${
                      isSelected ? "border-indigo-400" : "border-slate-600"
                    }`}
                  >
                    {isSelected && <span className="h-2 w-2 rounded-full bg-indigo-400" />}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Custom Speed (WPM) */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-200">
                  Custom Speed (WPM)
                </div>
                <p className="text-[11px] text-slate-400">
                  Adjust dictation pace &amp; word budget in steps of 5 WPM.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  aria-label="Custom Speed WPM"
                  type="number"
                  min={30}
                  max={150}
                  step={5}
                  value={targetWpm}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (!Number.isNaN(val)) {
                      onTargetWpmChange(Math.min(150, Math.max(30, val)));
                    }
                  }}
                  className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-right text-sm font-mono font-semibold text-indigo-300 focus:border-indigo-500 focus:outline-none"
                />
                <span className="text-xs text-slate-400">WPM</span>
              </div>
            </div>

            <input
              aria-label="Speed Slider"
              type="range"
              min={40}
              max={120}
              step={5}
              value={Math.min(120, Math.max(40, targetWpm))}
              onChange={(e) => onTargetWpmChange(Number(e.target.value))}
              className="w-full accent-indigo-500 cursor-pointer"
            />

            <div className="flex flex-wrap gap-1.5">
              {SPEED_PRESET_OPTIONS.map((wpmOpt) => (
                <button
                  key={wpmOpt}
                  type="button"
                  onClick={() => onTargetWpmChange(wpmOpt)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-mono transition cursor-pointer ${
                    targetWpm === wpmOpt
                      ? "bg-indigo-600 text-white font-semibold"
                      : "bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200"
                  }`}
                >
                  {wpmOpt}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 4. Custom Timer / Duration Controls (for Both Modes) */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-sm font-medium text-slate-200">
              4. Duration (Minutes)
            </label>
            <span className="text-xs text-slate-400">
              {trainingMode === "dictation"
                ? `Target dictation: ~${maxDictationWords} words`
                : `Exact countdown: ${formatTime(Math.max(30, Math.round(durationMinutes * 60)))}`}
            </span>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {DURATION_QUICK_OPTIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => onDurationMinutesChange(mins)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-medium transition cursor-pointer ${
                    durationMinutes === mins
                      ? "bg-indigo-600 text-white font-semibold"
                      : "bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700"
                  }`}
                >
                  {mins} {mins === 1 ? "min" : "mins"}
                </button>
              ))}

              <div className="ml-auto flex items-center gap-2">
                <span className="text-xs text-slate-400">Custom:</span>
                <input
                  aria-label="Custom Duration Minutes"
                  type="number"
                  min={0.5}
                  max={30}
                  step={0.5}
                  value={durationMinutes}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (!Number.isNaN(val) && val > 0) {
                      onDurationMinutesChange(Math.min(30, Math.max(0.5, val)));
                    }
                  }}
                  className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-right text-sm font-mono font-semibold text-emerald-300 focus:border-indigo-500 focus:outline-none"
                />
                <span className="text-xs text-slate-400">min</span>
              </div>
            </div>

            {exceedsTimerWords && (
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
                <p className="text-xs text-slate-300">
                  Selected passage has <span className="font-mono text-white">{sourceWordCount}</span> words, which exceeds{" "}
                  <span className="font-mono text-indigo-300">
                    {durationMinutes}m × {targetWpm} WPM = {maxDictationWords}
                  </span>{" "}
                  words. Truncate dictation to fit timer?
                </p>
                <button
                  type="button"
                  role="switch"
                  aria-checked={truncateDictationToTimer}
                  onClick={() => onTruncateDictationToTimerChange(!truncateDictationToTimer)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                    truncateDictationToTimer ? "bg-indigo-600" : "bg-slate-700"
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                      truncateDictationToTimer ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* 5. Dictation Playback Rules & Voice Settings (only for Steno Dictation Mode) */}
        {trainingMode === "dictation" && (
          <>
            <section className="space-y-3">
              <label className="block text-sm font-medium text-slate-200">
                5. Dictation Playback Rules
              </label>
              <div className="grid sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onExamModeChange("practice")}
                  className={`rounded-xl border p-4 text-left transition cursor-pointer ${
                    examMode === "practice"
                      ? "border-emerald-500 bg-emerald-500/10 text-white"
                      : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="text-sm font-semibold">Practice Mode</div>
                  <p className="mt-1 text-xs text-slate-400">
                    Allows Play/Pause and Rewind Phrase on the dictation audio.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => onExamModeChange("strict")}
                  className={`rounded-xl border p-4 text-left transition cursor-pointer ${
                    examMode === "strict"
                      ? "border-amber-500 bg-amber-500/10 text-white"
                      : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="text-sm font-semibold">Strict Exam Mode</div>
                  <p className="mt-1 text-xs text-slate-400">
                    Single continuous dictation playthrough with no rewind.
                  </p>
                </button>
              </div>
            </section>

            {/* 6. Voice Settings & Exam Punctuation Cues */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="setup-neural-voice" className="block text-sm font-medium text-slate-200">
                  6. Voice Settings
                </label>
                {previewEngine && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border ${
                      previewEngine === "neural"
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                        : "bg-sky-500/10 border-sky-500/30 text-sky-300"
                    }`}
                  >
                    {previewEngine === "neural" ? "Cloud AI Audio Active" : "Instant Browser Voice Active"}
                  </span>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onVoiceEngineChange("browser");
                    setPreviewEngine(null);
                  }}
                  className={`rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                    voiceEngine === "browser"
                      ? "border-emerald-500 bg-emerald-500/10 text-white"
                      : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="text-xs font-semibold">Instant Browser Voice (Recommended)</div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Starts in &lt; 50ms with zero network stalls after full stops.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onVoiceEngineChange("cloud");
                    setPreviewEngine(null);
                  }}
                  className={`rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                    voiceEngine === "cloud"
                      ? "border-indigo-500 bg-indigo-500/10 text-white"
                      : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="text-xs font-semibold">Cloud AI Voice</div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Uses /api/tts neural audio (2.5s timeout, auto-fallback).
                  </p>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  id="setup-neural-voice"
                  value={selectedVoice}
                  onChange={(e) => onSelectedVoiceChange(e.target.value as NeuralVoiceId)}
                  className="flex-1 min-w-[220px] rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                >
                  {NEURAL_VOICES.map((voice) => (
                    <option key={voice.id} value={voice.id}>
                      {voice.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleTestVoice}
                  disabled={isTestingVoice}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  {isTestingVoice ? "Playing Preview..." : "🔊 Test Voice"}
                </button>
              </div>

              {voiceTestError && <p className="text-xs text-rose-400">{voiceTestError}</p>}

              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3">
                <div className="pr-4">
                  <div className="text-sm font-medium text-slate-200">
                    Speak Punctuation Cues (Exam Style)
                  </div>
                  <p className="text-xs text-slate-400">
                    Reads &ldquo;comma&rdquo;, &ldquo;full stop&rdquo;, &ldquo;semicolon&rdquo;, and &ldquo;next paragraph&rdquo; cues like real SSC/Court examiners.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={speakPunctuation}
                  onClick={() => onSpeakPunctuationChange(!speakPunctuation)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                    speakPunctuation ? "bg-indigo-600" : "bg-slate-700"
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                      speakPunctuation ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            </section>
          </>
        )}

        {/* Start Action */}
        <div className="pt-2 flex items-center justify-between gap-4 border-t border-slate-800">
          <p className="text-xs text-slate-400">
            {activePassageText
              ? trainingMode === "typing"
                ? `Typing countdown timer: ${formatTime(estimatedTimerSeconds)}`
                : `Dictating ${effectiveDictationWords} words at ${targetWpm} WPM • Total timer: ${formatTime(estimatedTimerSeconds)}`
              : "Enter, select, or generate a passage to begin."}
          </p>
          <button
            type="button"
            disabled={!activePassageText}
            onClick={() => {
              previewAbortRef.current?.abort();
              onStartTest();
            }}
            className="rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
          >
            {trainingMode === "dictation" ? "Start Skill Test" : "Start Typing Practice"}
          </button>
        </div>

        {/* Recent Sessions (Local Progress History) */}
        {sessionHistory.length > 0 && (
          <section className="pt-4 border-t border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-200">Recent Sessions</h2>
              <button
                type="button"
                onClick={onClearHistory}
                className="text-xs font-medium text-slate-400 hover:text-rose-300 transition cursor-pointer"
              >
                Clear History
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Date</th>
                    <th className="px-3.5 py-2.5 font-medium">Mode</th>
                    <th className="px-3.5 py-2.5 font-medium">Exam Preset</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Net WPM</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Error %</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Verdict</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-slate-200">
                  {sessionHistory.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-900/50">
                      <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-400">{item.date}</td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap capitalize">
                        {item.mode === "dictation" ? "Dictation" : "Typing"}
                      </td>
                      <td className="px-3.5 py-2.5">{item.examPreset}</td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-indigo-300">
                        {item.netWpm}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono">
                        <span>{item.errorPercent.toFixed(2)}%</span>
                        {item.scoringScope && (
                          <span className="ml-1.5 text-[10px] text-slate-500">
                            ({item.scoringScope === "attempted" ? "Typed" : "Full"})
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            item.passed
                              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                              : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                          }`}
                        >
                          {item.passed ? "PASS" : "FAIL"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
