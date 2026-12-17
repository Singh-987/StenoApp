"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatForExamDictation } from "@/lib/dictationPacer";
import {
  prefetchPhraseAudio,
  speakPhrase,
  type PrefetchedAudio,
  type SpeechEngine,
  type SpeechPlaybackControls,
} from "@/lib/speakPhrase";
import {
  NEURAL_VOICES,
  countWords,
  formatTime,
  type DictationStatus,
  type ExamMode,
  type ExamPreset,
  type NeuralVoiceId,
  type TrainingMode,
  type VoiceEngineMode,
  type WordToken,
} from "@/lib/stenoConfig";

interface SkillTestWorkspaceProps {
  trainingMode: TrainingMode;
  examMode: ExamMode;
  selectedPreset: ExamPreset;
  targetWpm: number;
  activePassageText: string;
  sourceTokens: WordToken[];
  totalDurationSeconds: number;
  voiceEngine: VoiceEngineMode;
  selectedVoice: NeuralVoiceId;
  speakPunctuation: boolean;
  onBackToSetup: () => void;
  onFinishTest: (typedText: string, autoSubmitted: boolean, elapsedSeconds: number) => void;
}

export default function SkillTestWorkspace({
  trainingMode,
  examMode,
  selectedPreset,
  targetWpm,
  activePassageText,
  sourceTokens,
  totalDurationSeconds,
  voiceEngine,
  selectedVoice,
  speakPunctuation,
  onBackToSetup,
  onFinishTest,
}: SkillTestWorkspaceProps) {
  const [typedText, setTypedText] = useState<string>("");
  const [secondsLeft, setSecondsLeft] = useState<number>(totalDurationSeconds);
  const [timerStarted, setTimerStarted] = useState<boolean>(trainingMode === "typing");
  const [dictationStatus, setDictationStatus] = useState<DictationStatus>("idle");
  const [currentPhraseIdx, setCurrentPhraseIdx] = useState<number>(0);
  const [audioEngine, setAudioEngine] = useState<SpeechEngine | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const typedTextRef = useRef<string>("");
  const pauseTimeoutRef = useRef<number | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const activeControlsRef = useRef<SpeechPlaybackControls | null>(null);
  const pendingNextChunkIdxRef = useRef<number | null>(null);
  const serverTtsFailedRef = useRef<boolean>(voiceEngine === "browser");
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const prefetchMapRef = useRef<Map<number, Promise<PrefetchedAudio>>>(new Map());
  const isPlayingRef = useRef<boolean>(false);
  const hasAutoSubmittedRef = useRef<boolean>(false);
  const playPhraseAtRef = useRef<(idx: number) => Promise<void>>(async () => {});

  const sourceWordCount = sourceTokens.length;
  const typedWordCount = useMemo(() => countWords(typedText), [typedText]);

  const dictationPlan = useMemo(
    () => formatForExamDictation(activePassageText, targetWpm, speakPunctuation),
    [activePassageText, targetWpm, speakPunctuation]
  );

  const voiceLabel = useMemo(
    () => NEURAL_VOICES.find((v) => v.id === selectedVoice)?.label ?? selectedVoice,
    [selectedVoice]
  );

  useEffect(() => {
    typedTextRef.current = typedText;
  }, [typedText]);

  /** Pre-fetches a chunk into the in-memory promise cache (2-chunk look-ahead). */
  const ensurePrefetched = useCallback(
    (idx: number): Promise<PrefetchedAudio> | undefined => {
      if (serverTtsFailedRef.current) return undefined;
      if (idx < 0 || idx >= dictationPlan.phrases.length) return undefined;

      const existing = prefetchMapRef.current.get(idx);
      if (existing) return existing;

      if (!prefetchAbortRef.current || prefetchAbortRef.current.signal.aborted) {
        prefetchAbortRef.current = new AbortController();
      }

      const phrase = dictationPlan.phrases[idx];
      const promise = prefetchPhraseAudio({
        text: phrase.ttsText,
        voice: selectedVoice,
        rate: dictationPlan.ttsRate,
        signal: prefetchAbortRef.current.signal,
      }).catch((err) => {
        // Evict failed entry so fallback can handle it without stalling
        prefetchMapRef.current.delete(idx);
        throw err;
      });

      prefetchMapRef.current.set(idx, promise);
      return promise;
    },
    [dictationPlan.phrases, dictationPlan.ttsRate, selectedVoice]
  );

  // Immediately pre-buffer the first 3 chunks when using Cloud AI Voice
  useEffect(() => {
    if (trainingMode !== "dictation" || voiceEngine === "browser") return;

    const controller = new AbortController();
    prefetchAbortRef.current = controller;
    const map = prefetchMapRef.current;

    for (let i = 0; i < Math.min(3, dictationPlan.phrases.length); i++) {
      void ensurePrefetched(i)?.catch(() => {});
    }

    return () => {
      controller.abort();
      map.clear();
    };
  }, [dictationPlan.phrases.length, ensurePrefetched, trainingMode, voiceEngine]);

  /** Stops any active audio/speech synthesis and clears inter-chunk pause timers. */
  const stopAudioPlayback = useCallback(() => {
    isPlayingRef.current = false;
    pendingNextChunkIdxRef.current = null;
    activeControlsRef.current = null;
    if (pauseTimeoutRef.current !== null) {
      window.clearTimeout(pauseTimeoutRef.current);
      pauseTimeoutRef.current = null;
    }
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
  }, []);

  /**
   * Plays a sentence chunk using pre-buffered audio, triggers look-ahead
   * pre-fetching (unless server TTS already failed), and schedules a crisp
   * examiner-like inter-chunk pause (phrase.pauseAfterMs).
   */
  const playPhraseAt = useCallback(
    async (idx: number) => {
      if (idx >= dictationPlan.phrases.length) {
        isPlayingRef.current = false;
        setDictationStatus("completed");
        return;
      }

      stopAudioPlayback();
      const controller = new AbortController();
      activeAbortRef.current = controller;
      isPlayingRef.current = true;

      setAudioError(null);
      setCurrentPhraseIdx(idx);
      setDictationStatus("playing");
      setTimerStarted(true);

      const useBrowserDirectly = voiceEngine === "browser" || serverTtsFailedRef.current;

      // Look-ahead pre-buffering while current chunk plays (skip if server TTS already failed)
      if (!useBrowserDirectly) {
        void ensurePrefetched(idx + 1)?.catch(() => {});
        void ensurePrefetched(idx + 2)?.catch(() => {});
      }

      const phrase = dictationPlan.phrases[idx];
      const prefetched = useBrowserDirectly ? undefined : ensurePrefetched(idx);

      try {
        const result = await speakPhrase({
          text: phrase.ttsText,
          voice: selectedVoice,
          rate: dictationPlan.ttsRate,
          wpm: targetWpm,
          signal: controller.signal,
          prefetched,
          forceBrowserFallback: useBrowserDirectly,
          onEngineSelected: (engine) => {
            setAudioEngine(engine);
            if (engine === "browser") {
              serverTtsFailedRef.current = true;
              prefetchAbortRef.current?.abort();
              prefetchMapRef.current.clear();
            }
          },
          onControlsReady: (controls) => {
            if (activeAbortRef.current === controller) {
              activeControlsRef.current = controls;
            }
          },
        });

        if (result.aborted || !isPlayingRef.current || controller.signal.aborted) {
          return;
        }

        if (idx + 1 >= dictationPlan.phrases.length) {
          isPlayingRef.current = false;
          setDictationStatus("completed");
          return;
        }

        // Crisp examiner-like inter-chunk pause (400–1400ms standard, ~1600ms paragraph break)
        const pauseMs = phrase.pauseAfterMs;
        pendingNextChunkIdxRef.current = idx + 1;

        pauseTimeoutRef.current = window.setTimeout(() => {
          pendingNextChunkIdxRef.current = null;
          if (isPlayingRef.current && !controller.signal.aborted) {
            void playPhraseAtRef.current(idx + 1);
          }
        }, pauseMs);
      } catch {
        if (!controller.signal.aborted) {
          isPlayingRef.current = false;
          setDictationStatus("paused");
          setAudioError("Audio playback failed. Press Play to retry.");
        }
      }
    },
    [
      dictationPlan.phrases,
      dictationPlan.ttsRate,
      ensurePrefetched,
      targetWpm,
      selectedVoice,
      stopAudioPlayback,
      voiceEngine,
    ]
  );

  useEffect(() => {
    playPhraseAtRef.current = playPhraseAt;
  }, [playPhraseAt]);

  const handlePlayPause = useCallback(() => {
    if (examMode === "strict") {
      if (dictationStatus === "idle") {
        void playPhraseAt(0);
      }
      return;
    }

    if (dictationStatus === "playing") {
      isPlayingRef.current = false;
      if (pauseTimeoutRef.current !== null) {
        window.clearTimeout(pauseTimeoutRef.current);
        pauseTimeoutRef.current = null;
      }
      activeControlsRef.current?.pause();
      setDictationStatus("paused");
    } else if (dictationStatus === "paused") {
      if (pendingNextChunkIdxRef.current !== null) {
        const nextIdx = pendingNextChunkIdxRef.current;
        pendingNextChunkIdxRef.current = null;
        void playPhraseAt(nextIdx);
      } else if (activeControlsRef.current) {
        isPlayingRef.current = true;
        activeControlsRef.current.resume();
        setDictationStatus("playing");
      } else {
        void playPhraseAt(currentPhraseIdx);
      }
    } else if (dictationStatus === "completed") {
      void playPhraseAt(0);
    } else {
      void playPhraseAt(currentPhraseIdx);
    }
  }, [currentPhraseIdx, dictationStatus, examMode, playPhraseAt]);

  /** Rewinds one sentence chunk in Practice Mode. */
  const handleRewindPhrase = useCallback(() => {
    if (examMode !== "practice" || dictationPlan.phrases.length === 0) return;

    const targetIdx = Math.max(0, currentPhraseIdx - 1);
    setCurrentPhraseIdx(targetIdx);

    if (dictationStatus === "playing") {
      void playPhraseAt(targetIdx);
    } else if (dictationStatus === "completed") {
      setDictationStatus("paused");
    }
  }, [currentPhraseIdx, dictationPlan.phrases.length, dictationStatus, examMode, playPhraseAt]);

  // Countdown timer effect — only ticks once timerStarted is true (on Play in dictation mode)
  useEffect(() => {
    if (!timerStarted || secondsLeft <= 0) return;

    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [secondsLeft, timerStarted]);

  // Trigger auto-submit outside the state updater so React never warns during render
  useEffect(() => {
    if (!timerStarted || secondsLeft !== 0 || hasAutoSubmittedRef.current) return;
    hasAutoSubmittedRef.current = true;
    stopAudioPlayback();
    onFinishTest(typedTextRef.current, true, totalDurationSeconds);
  }, [onFinishTest, secondsLeft, stopAudioPlayback, timerStarted, totalDurationSeconds]);

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      stopAudioPlayback();
      prefetchAbortRef.current?.abort();
    };
  }, [stopAudioPlayback]);

  const isStrictLocked =
    examMode === "strict" && (dictationStatus === "playing" || dictationStatus === "completed");
  const isLowTime = timerStarted && secondsLeft <= 30;
  const totalPhrases = dictationPlan.phrases.length;
  const dictationProgressPercent =
    totalPhrases > 0
      ? dictationStatus === "completed"
        ? 100
        : Math.min(
            100,
            Math.round(((currentPhraseIdx + (dictationStatus === "idle" ? 0 : 1)) / totalPhrases) * 100)
          )
      : 0;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Exam Status Bar */}
      <header className="sticky top-0 z-10 border-b border-slate-800 bg-slate-900/95 backdrop-blur px-4 sm:px-8 py-3.5">
        <div className="mx-auto max-w-5xl flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-lg bg-indigo-500/15 border border-indigo-500/30 px-3 py-1 text-xs font-semibold text-indigo-300">
              {selectedPreset.shortLabel.split("•")[0].trim()} • {targetWpm} WPM
            </span>
            {trainingMode === "dictation" ? (
              <span
                className={`rounded-lg px-2.5 py-1 text-xs font-medium border ${
                  examMode === "practice"
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                    : "bg-amber-500/10 border-amber-500/30 text-amber-300"
                }`}
              >
                Steno Dictation • {examMode === "practice" ? "Practice Mode" : "Strict Exam Mode"}
              </span>
            ) : (
              <span className="rounded-lg px-2.5 py-1 text-xs font-medium border bg-emerald-500/10 border-emerald-500/30 text-emerald-300">
                Pure Typing Practice
              </span>
            )}
          </div>

          <div className="flex items-center gap-6">
            <div className="text-right">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Typed Words</div>
              <div className="text-lg font-mono font-semibold text-white">{typedWordCount}</div>
            </div>

            <div className="text-right">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                {timerStarted ? "Time Remaining" : "Starts on Play"}
              </div>
              <div
                className={`text-lg font-mono font-semibold ${
                  !timerStarted
                    ? "text-slate-300"
                    : isLowTime
                    ? "text-rose-400 animate-pulse"
                    : "text-emerald-400"
                }`}
              >
                {formatTime(secondsLeft)}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="mx-auto w-full max-w-5xl flex-1 flex flex-col gap-5 px-4 sm:px-8 py-6">
        {trainingMode === "dictation" ? (
          /* Audio Dictation Controls (Source text remains hidden) */
          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-200">
                    Audio Dictation • {voiceLabel}
                  </h2>
                  {audioEngine && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border ${
                        audioEngine === "neural"
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                          : "bg-amber-500/10 border-amber-500/30 text-amber-300"
                      }`}
                    >
                      {audioEngine === "neural" ? "Neural Audio" : "Indian Browser Fallback"}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">
                  {dictationStatus === "idle"
                    ? `Ready: ${totalPhrases} sentence chunks pre-buffering at ${targetWpm} WPM. Press Play to start dictation & timer.`
                    : dictationStatus === "playing"
                    ? `Dictating chunk ${currentPhraseIdx + 1} of ${totalPhrases} • ${targetWpm} WPM Exam Pace`
                    : dictationStatus === "paused"
                    ? `Paused at chunk ${currentPhraseIdx + 1} of ${totalPhrases}.`
                    : "Dictation completed. Continue transcribing before the timer expires."}
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                {examMode === "practice" && (
                  <button
                    type="button"
                    onClick={handleRewindPhrase}
                    disabled={dictationStatus === "idle"}
                    className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    ↺ Rewind Chunk
                  </button>
                )}

                <button
                  type="button"
                  onClick={handlePlayPause}
                  disabled={isStrictLocked}
                  className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  {examMode === "strict"
                    ? dictationStatus === "playing"
                      ? "Playing (Continuous)"
                      : dictationStatus === "completed"
                      ? "Dictation Complete"
                      : "▶ Start Dictation"
                    : dictationStatus === "playing"
                    ? "⏸ Pause"
                    : dictationStatus === "paused"
                    ? "▶ Resume"
                    : dictationStatus === "completed"
                    ? "↻ Replay"
                    : "▶ Play"}
                </button>
              </div>
            </div>

            {audioError && <p className="text-xs text-rose-400">{audioError}</p>}

            {/* Subtle progress bar without revealing source text */}
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-indigo-500 transition-all duration-300"
                  style={{ width: `${dictationProgressPercent}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>
                  {speakPunctuation ? "Spoken punctuation cues enabled" : "Natural punctuation pauses"}
                </span>
                <span>{dictationProgressPercent}%</span>
              </div>
            </div>
          </section>
        ) : (
          /* Pure Typing Practice Mode: Source Passage with Live Word-by-Word Highlighting */
          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-emerald-300">
                Source Passage (Pure Typing Practice)
              </h2>
              <span className="text-xs text-slate-400">
                {Math.min(typedWordCount, sourceWordCount)} / {sourceWordCount} words
              </span>
            </div>

            <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm font-mono leading-relaxed select-none">
              {(() => {
                const trimmed = typedText.trim();
                const typedWords = trimmed ? trimmed.split(/\s+/) : [];
                const endsWithSpace = /\s$/.test(typedText);
                const activeIdx = endsWithSpace
                  ? typedWords.length
                  : Math.max(0, typedWords.length - 1);

                return sourceTokens.map((tok, idx) => {
                  if (idx < activeIdx) {
                    const isMatch = typedWords[idx] === tok.word;
                    return (
                      <span
                        key={idx}
                        className={
                          isMatch
                            ? "text-emerald-400/90"
                            : "text-rose-300 underline decoration-rose-400/70"
                        }
                      >
                        {tok.word}{" "}
                      </span>
                    );
                  }
                  if (idx === activeIdx) {
                    return (
                      <span
                        key={idx}
                        className="rounded bg-indigo-500/25 border border-indigo-400/40 px-1 py-0.5 text-indigo-100"
                      >
                        {tok.word}
                      </span>
                    );
                  }
                  return (
                    <span key={idx} className="text-slate-300">
                      {" "}
                      {tok.word}
                    </span>
                  );
                });
              })()}
            </div>
          </section>
        )}

        {/* Distraction-Free Exam Writing Area */}
        <section className="flex-1 flex flex-col">
          <label htmlFor="transcription-area" className="sr-only">
            Transcription Area
          </label>
          <textarea
            id="transcription-area"
            value={typedText}
            onChange={(e) => setTypedText(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            onPaste={(e) => e.preventDefault()}
            placeholder="Begin typing your transcription here... (Paste, spellcheck, and autocorrect are disabled)"
            className="w-full flex-1 min-h-[380px] rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-base leading-relaxed text-slate-100 placeholder-slate-600 font-mono focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 resize-none"
          />
        </section>

        {/* Footer Actions */}
        <footer className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => {
              stopAudioPlayback();
              onBackToSetup();
            }}
            className="rounded-xl border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 transition cursor-pointer"
          >
            Cancel / Back to Setup
          </button>

          <button
            type="button"
            onClick={() => {
              stopAudioPlayback();
              onFinishTest(typedText, false, totalDurationSeconds - secondsLeft);
            }}
            className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-500 transition cursor-pointer"
          >
            Submit Transcription
          </button>
        </footer>
      </div>
    </main>
  );
}
