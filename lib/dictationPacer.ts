/**
 * Exam-accurate stenography dictation pacer for StenoApp.
 *
 * Groups passages into full, complete sentences (~30-to-50-word chunks)
 * with clean, natural punctuation so TTS voices never split words or pause
 * mid-sentence, and computes exact per-chunk WPM time budgets.
 */

export interface DictationPhrase {
  index: number;
  /** Original source text for this sentence chunk. */
  sourceText: string;
  /** Clean text formatted for TTS (natural punctuation, no artificial "..." tokens). */
  ttsText: string;
  /** Number of source words in this chunk. */
  sourceWordCount: number;
  /** Whether this chunk ends a paragraph (uses a ~1600ms break). */
  isParagraphEnd: boolean;
  /** Exact target duration budget (ms) for this chunk at the target WPM. */
  targetDurationMs: number;
  /** Estimated TTS speaking duration (ms). */
  estimatedSpeechMs: number;
  /** Crisp examiner-like inter-chunk pause (ms) after audio finishes. */
  pauseAfterMs: number;
}

export interface PacedDictationPlan {
  phrases: DictationPhrase[];
  totalSourceWords: number;
  targetDurationSeconds: number;
  wpm: number;
  ttsRate: string;
}

const ABBREVIATIONS = new Set([
  "mr.",
  "mrs.",
  "ms.",
  "dr.",
  "prof.",
  "sr.",
  "jr.",
  "st.",
  "no.",
  "rs.",
  "vs.",
  "etc.",
  "i.e.",
  "e.g.",
  "hon.",
  "govt.",
]);

/** Maps target WPM to a natural, crisp Edge Neural TTS rate string. */
export function wpmToEdgeTtsRate(wpm: number): string {
  if (wpm <= 85) return "-10%";
  if (wpm <= 105) return "-5%";
  return "+0%";
}

const PUNCTUATION_CUES: Record<string, string> = {
  ",": "comma,",
  ".": "full stop.",
  "?": "question mark?",
  ";": "semicolon;",
  ":": "colon:",
};

/**
 * Formats a chunk cleanly for TTS without injecting "..." or artificial tokens.
 * When `speakPunctuation` is enabled, replaces punctuation (even when followed
 * by closing quotes/brackets) with spoken exam cues followed by natural
 * punctuation so prosody remains smooth.
 */
function formatChunkForTts(
  chunkText: string,
  speakPunctuation: boolean,
  isParagraphEnd: boolean
): string {
  const cleaned = chunkText.replace(/\s+/g, " ").trim();
  if (!speakPunctuation) {
    return cleaned;
  }

  const words = cleaned.split(" ").filter(Boolean);
  const converted = words.map((word) => {
    const match = word.match(/^(.+?)([.,?;:])(["')\]”’]*)$/);
    if (match) {
      const [, stem, punct, closing] = match;
      if (ABBREVIATIONS.has(`${stem}${punct}`.toLowerCase())) {
        return word;
      }

      const cue = PUNCTUATION_CUES[punct];
      if (cue) {
        return `${stem} ${cue}${closing}`;
      }
    }
    return word;
  });

  if (isParagraphEnd) {
    converted.push("next paragraph.");
  }

  return converted.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Splits a paragraph into complete-sentence chunks targeting ~30-50 words each,
 * avoiding mid-sentence breaks.
 */
function splitParagraphIntoSentenceChunks(paragraph: string): string[] {
  const words = paragraph.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  // 1. Split into complete sentences (respecting abbreviations)
  const sentences: string[][] = [];
  let current: string[] = [];

  for (const word of words) {
    current.push(word);
    const lower = word.toLowerCase();
    const isAbbrev = ABBREVIATIONS.has(lower);
    if (!isAbbrev && /[.?!]$/.test(word)) {
      sentences.push(current);
      current = [];
    }
  }
  if (current.length > 0) {
    sentences.push(current);
  }

  // 2. Merge complete sentences into ~30-50 word chunks without splitting mid-sentence
  const chunks: string[] = [];
  let acc: string[] = [];

  for (const sentence of sentences) {
    if (acc.length === 0) {
      acc = [...sentence];
      continue;
    }

    if (acc.length < 30 && acc.length + sentence.length <= 50) {
      acc.push(...sentence);
    } else {
      chunks.push(acc.join(" "));
      acc = [...sentence];
    }
  }

  if (acc.length > 0) {
    if (acc.length < 18 && chunks.length > 0) {
      const prevWords = chunks[chunks.length - 1].split(/\s+/);
      if (prevWords.length + acc.length <= 58) {
        chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${acc.join(" ")}`;
      } else {
        chunks.push(acc.join(" "));
      }
    } else {
      chunks.push(acc.join(" "));
    }
  }

  return chunks;
}

/**
 * Formats a passage into complete-sentence dictation chunks (~30-50 words each)
 * with exact WPM time budgets and inter-chunk pause intervals.
 */
export function formatForExamDictation(
  text: string,
  wpm: number,
  speakPunctuation: boolean
): PacedDictationPlan {
  const safeWpm = Math.max(40, wpm);
  const paragraphs = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const rawEntries: { sourceText: string; isParagraphEnd: boolean }[] = [];

  paragraphs.forEach((paragraph, pIdx) => {
    const isLastParagraph = pIdx === paragraphs.length - 1;
    const chunks = splitParagraphIntoSentenceChunks(paragraph);
    chunks.forEach((chunk, cIdx) => {
      const isLastChunkInParagraph = cIdx === chunks.length - 1;
      rawEntries.push({
        sourceText: chunk,
        isParagraphEnd: !isLastParagraph && isLastChunkInParagraph,
      });
    });
  });

  const totalSourceWords = rawEntries.reduce(
    (sum, entry) => sum + entry.sourceText.split(/\s+/).filter(Boolean).length,
    0
  );
  const targetDurationSeconds =
    totalSourceWords > 0 ? Number(((totalSourceWords / safeWpm) * 60).toFixed(2)) : 0;

  const ttsRate = wpmToEdgeTtsRate(safeWpm);
  const rateMultiplier = ttsRate === "-10%" ? 0.9 : ttsRate === "-5%" ? 0.95 : 1.0;
  const effectiveSpeechWps = (145 * rateMultiplier) / 60;

  const phrases: DictationPhrase[] = rawEntries.map((entry, index) => {
    const sourceWordCount = entry.sourceText.split(/\s+/).filter(Boolean).length;
    const ttsText = formatChunkForTts(
      entry.sourceText,
      speakPunctuation,
      entry.isParagraphEnd
    );

    const ttsWordCount = ttsText.split(/\s+/).filter(Boolean).length;
    const targetDurationMs = Math.round(((sourceWordCount / safeWpm) * 60) * 1000);
    const estimatedSpeechMs = Math.round((ttsWordCount / effectiveSpeechWps) * 1000);
    // Crisp examiner-like pause: 350ms–800ms for sentences/clauses, ~1200ms at paragraph breaks
    const rawPauseMs = Math.round((targetDurationMs - estimatedSpeechMs) * 0.15);
    const pauseAfterMs = entry.isParagraphEnd
      ? 1200
      : Math.min(800, Math.max(350, rawPauseMs));

    return {
      index,
      sourceText: entry.sourceText,
      ttsText,
      sourceWordCount,
      isParagraphEnd: entry.isParagraphEnd,
      targetDurationMs,
      estimatedSpeechMs,
      pauseAfterMs,
    };
  });

  return {
    phrases,
    totalSourceWords,
    targetDurationSeconds,
    wpm: safeWpm,
    ttsRate,
  };
}
