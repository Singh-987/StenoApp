"use client";

import React, { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { PASSAGES, type Passage } from "@/data/passages";
import { evaluateTranscript } from "@/lib/diffEngine";
import {
  EXAM_PRESETS,
  HISTORY_STORAGE_KEY,
  calculateTotalTestSeconds,
  tokenizeWithOffsets,
  type ExamMode,
  type NeuralVoiceId,
  type ScreenState,
  type SessionHistoryItem,
  type SourceTab,
  type TrainingMode,
  type VoiceEngineMode,
} from "@/lib/stenoConfig";
import SetupScreen from "@/components/SetupScreen";
import SkillTestWorkspace from "@/components/SkillTestWorkspace";
import ResultDashboard from "@/components/ResultDashboard";

const EMPTY_HISTORY: SessionHistoryItem[] = [];
const HISTORY_EVENT = "stenoapp-history-updated";
let cachedRawHistory: string | null = null;
let cachedParsedHistory: SessionHistoryItem[] = EMPTY_HISTORY;

function subscribeHistory(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(HISTORY_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(HISTORY_EVENT, callback);
  };
}

function getHistorySnapshot(): SessionHistoryItem[] {
  if (typeof window === "undefined") return EMPTY_HISTORY;
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (raw === cachedRawHistory) return cachedParsedHistory;
    cachedRawHistory = raw;
    if (!raw) {
      cachedParsedHistory = EMPTY_HISTORY;
      return cachedParsedHistory;
    }
    const parsed = JSON.parse(raw);
    cachedParsedHistory = Array.isArray(parsed) ? parsed.slice(0, 10) : EMPTY_HISTORY;
    return cachedParsedHistory;
  } catch {
    return EMPTY_HISTORY;
  }
}

function getHistoryServerSnapshot(): SessionHistoryItem[] {
  return EMPTY_HISTORY;
}

export default function StenoAppPage() {
  // Top-level screen & configuration state
  const [screen, setScreen] = useState<ScreenState>("setup");
  const [trainingMode, setTrainingMode] = useState<TrainingMode>("dictation");
  const [sourceTab, setSourceTab] = useState<SourceTab>("sample");
  const [selectedPassageId, setSelectedPassageId] = useState<string>(PASSAGES[0].id);
  const [customText, setCustomText] = useState<string>("");
  const [aiPassageText, setAiPassageText] = useState<string>("");
  const [selectedPresetId, setSelectedPresetId] = useState<string>(EXAM_PRESETS[0].id);
  const [examMode, setExamMode] = useState<ExamMode>("practice");

  // Voice & TTS configuration (defaults to Instant Browser Voice for < 50ms playback)
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngineMode>("browser");
  const [selectedVoice, setSelectedVoice] = useState<NeuralVoiceId>("en-IN-NeerjaNeural");
  const [speakPunctuation, setSpeakPunctuation] = useState<boolean>(true);

  // Test session & output state
  const [totalDurationSeconds, setTotalDurationSeconds] = useState<number>(0);
  const [submittedText, setSubmittedText] = useState<string>("");
  const [timeTakenSeconds, setTimeTakenSeconds] = useState<number>(0);
  const [wasAutoSubmitted, setWasAutoSubmitted] = useState<boolean>(false);

  // Local progress history (latest 10 runs via useSyncExternalStore)
  const sessionHistory = useSyncExternalStore(
    subscribeHistory,
    getHistorySnapshot,
    getHistoryServerSnapshot
  );

  const selectedPreset = useMemo(
    () => EXAM_PRESETS.find((p) => p.id === selectedPresetId) ?? EXAM_PRESETS[0],
    [selectedPresetId]
  );

  const selectedSamplePassage: Passage = useMemo(
    () => PASSAGES.find((p) => p.id === selectedPassageId) ?? PASSAGES[0],
    [selectedPassageId]
  );

  const activePassageText = useMemo(() => {
    const raw =
      sourceTab === "sample"
        ? selectedSamplePassage.text
        : sourceTab === "custom"
        ? customText
        : aiPassageText;
    return raw.trim();
  }, [sourceTab, selectedSamplePassage, customText, aiPassageText]);

  const sourceTokens = useMemo(
    () => tokenizeWithOffsets(activePassageText),
    [activePassageText]
  );

  const evaluationResult = useMemo(() => {
    if (screen !== "result") return null;
    return evaluateTranscript({
      expectedText: activePassageText,
      typedText: submittedText,
      timeTakenSeconds,
      targetWpm: selectedPreset.wpm,
      errorLimitPercent: selectedPreset.errorLimitPercent,
    });
  }, [
    screen,
    activePassageText,
    submittedText,
    timeTakenSeconds,
    selectedPreset.wpm,
    selectedPreset.errorLimitPercent,
  ]);

  const handleStartTest = useCallback(() => {
    if (!activePassageText) return;
    setTotalDurationSeconds(calculateTotalTestSeconds(sourceTokens.length, selectedPreset.wpm));
    setSubmittedText("");
    setTimeTakenSeconds(0);
    setWasAutoSubmitted(false);
    setScreen("test");
  }, [activePassageText, selectedPreset.wpm, sourceTokens.length]);

  const handleFinishTest = useCallback(
    (typedText: string, autoSubmitted: boolean, elapsedSeconds: number) => {
      const evalSummary = evaluateTranscript({
        expectedText: activePassageText,
        typedText,
        timeTakenSeconds: elapsedSeconds,
        targetWpm: selectedPreset.wpm,
        errorLimitPercent: selectedPreset.errorLimitPercent,
      });

      const entry: SessionHistoryItem = {
        id: `${Date.now()}`,
        date: new Date().toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        }),
        mode: trainingMode,
        examPreset: selectedPreset.shortLabel,
        netWpm: evalSummary.netWpm,
        errorPercent: evalSummary.errorPercentage,
        passed: evalSummary.passed,
      };

      const updated = [entry, ...getHistorySnapshot()].slice(0, 10);
      try {
        window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
        window.dispatchEvent(new Event(HISTORY_EVENT));
      } catch {
        // Ignore storage quota errors
      }

      setSubmittedText(typedText);
      setTimeTakenSeconds(elapsedSeconds);
      setWasAutoSubmitted(autoSubmitted);
      setScreen("result");
    },
    [
      activePassageText,
      selectedPreset.errorLimitPercent,
      selectedPreset.shortLabel,
      selectedPreset.wpm,
      trainingMode,
    ]
  );

  const handleClearHistory = useCallback(() => {
    try {
      window.localStorage.removeItem(HISTORY_STORAGE_KEY);
      window.dispatchEvent(new Event(HISTORY_EVENT));
    } catch {
      // Ignore storage errors
    }
  }, []);

  if (screen === "setup") {
    return (
      <SetupScreen
        trainingMode={trainingMode}
        onTrainingModeChange={setTrainingMode}
        sourceTab={sourceTab}
        onSourceTabChange={setSourceTab}
        selectedPassageId={selectedPassageId}
        onSelectedPassageIdChange={setSelectedPassageId}
        selectedSamplePassage={selectedSamplePassage}
        customText={customText}
        onCustomTextChange={setCustomText}
        aiPassageText={aiPassageText}
        onAiPassageTextChange={setAiPassageText}
        activePassageText={activePassageText}
        sourceWordCount={sourceTokens.length}
        selectedPreset={selectedPreset}
        onSelectedPresetIdChange={setSelectedPresetId}
        examMode={examMode}
        onExamModeChange={setExamMode}
        voiceEngine={voiceEngine}
        onVoiceEngineChange={setVoiceEngine}
        selectedVoice={selectedVoice}
        onSelectedVoiceChange={setSelectedVoice}
        speakPunctuation={speakPunctuation}
        onSpeakPunctuationChange={setSpeakPunctuation}
        sessionHistory={sessionHistory}
        onClearHistory={handleClearHistory}
        onStartTest={handleStartTest}
      />
    );
  }

  if (screen === "test") {
    return (
      <SkillTestWorkspace
        trainingMode={trainingMode}
        examMode={examMode}
        selectedPreset={selectedPreset}
        activePassageText={activePassageText}
        sourceTokens={sourceTokens}
        totalDurationSeconds={totalDurationSeconds}
        voiceEngine={voiceEngine}
        selectedVoice={selectedVoice}
        speakPunctuation={speakPunctuation}
        onBackToSetup={() => setScreen("setup")}
        onFinishTest={handleFinishTest}
      />
    );
  }

  return (
    <ResultDashboard
      result={evaluationResult!}
      selectedPreset={selectedPreset}
      timeTakenSeconds={timeTakenSeconds}
      wasAutoSubmitted={wasAutoSubmitted}
      onBackToSetup={() => setScreen("setup")}
      onPracticeAgain={handleStartTest}
    />
  );
}
