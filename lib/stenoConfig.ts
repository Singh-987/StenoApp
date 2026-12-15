/**
 * Shared types, exam presets, neural voice definitions, and pure utility helpers for StenoApp.
 */

export type ScreenState = "setup" | "test" | "result";
export type SourceTab = "sample" | "custom" | "ai";
export type TrainingMode = "dictation" | "typing";
export type ExamMode = "practice" | "strict";
export type DictationStatus = "idle" | "playing" | "paused" | "completed";
export type NeuralVoiceId = "en-IN-NeerjaNeural" | "en-IN-PrabhatNeural";
export type VoiceEngineMode = "browser" | "cloud";
export type AiExamStyle = "ssc-parliamentary" | "court-legal" | "departmental-editorial";

export interface SessionHistoryItem {
  id: string;
  date: string;
  mode: TrainingMode;
  examPreset: string;
  netWpm: number;
  errorPercent: number;
  passed: boolean;
}

export const HISTORY_STORAGE_KEY = "stenoapp_session_history_v1";

export interface NeuralVoiceOption {
  id: NeuralVoiceId;
  label: string;
}

export const NEURAL_VOICES: NeuralVoiceOption[] = [
  {
    id: "en-IN-NeerjaNeural",
    label: "Neerja (Indian Female - Natural)",
  },
  {
    id: "en-IN-PrabhatNeural",
    label: "Prabhat (Indian Male - Natural)",
  },
];

export interface ExamPreset {
  id: string;
  label: string;
  shortLabel: string;
  wpm: 80 | 100;
  errorLimitPercent: number;
}

export const EXAM_PRESETS: ExamPreset[] = [
  {
    id: "ssc-grade-d",
    label: "SSC Grade D (80 WPM • 7% Error Limit)",
    shortLabel: "SSC Grade D • 80 WPM • 7% Limit",
    wpm: 80,
    errorLimitPercent: 7,
  },
  {
    id: "ssc-grade-c",
    label: "SSC Grade C (100 WPM • 5% Error Limit)",
    shortLabel: "SSC Grade C • 100 WPM • 5% Limit",
    wpm: 100,
    errorLimitPercent: 5,
  },
  {
    id: "court-legal",
    label: "Court / DSSSB Legal (100 WPM • 5% Error Limit)",
    shortLabel: "Court / DSSSB Legal • 100 WPM • 5% Limit",
    wpm: 100,
    errorLimitPercent: 5,
  },
];

export interface WordToken {
  word: string;
  startChar: number;
}

/** Counts whitespace-delimited words in a string. */
export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/** Tokenizes text into words with their starting character offsets. */
export function tokenizeWithOffsets(text: string): WordToken[] {
  const tokens: WordToken[] = [];
  const regex = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    tokens.push({ word: match[0], startChar: match.index });
  }
  return tokens;
}

/**
 * Calculates total test duration in seconds:
 * dictation time at target WPM + standard transcription buffer.
 */
export function calculateTotalTestSeconds(wordCount: number, targetWpm: number): number {
  const safeWords = Math.max(1, wordCount);
  const dictationSeconds = Math.ceil((safeWords / targetWpm) * 60);
  const transcriptionBufferSeconds = Math.max(120, Math.ceil(dictationSeconds * 2.5));
  return dictationSeconds + transcriptionBufferSeconds;
}

/** Formats seconds into MM:SS. */
export function formatTime(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
