/**
 * Client-side speech helper with 3-tier fail-safe support:
 * 1. /api/tts (Gemini Native TTS WAV -> Edge Neural TTS MP3 fallback on server)
 * 2. Pre-buffered Blob playback via HTMLAudioElement
 * 3. Gender-matched browser speechSynthesis final safety net
 */

export type SpeechEngine = "neural" | "browser";

export interface PrefetchedAudio {
  blob: Blob;
  engine: SpeechEngine;
}

export interface SpeakPhraseOptions {
  text: string;
  voice?: string;
  rate?: string;
  wpm?: number;
  signal?: AbortSignal;
  prefetched?: Promise<PrefetchedAudio> | PrefetchedAudio;
  onEngineSelected?: (engine: SpeechEngine) => void;
}

export interface SpeakPhraseResult {
  engine: SpeechEngine;
  durationMs: number;
  aborted: boolean;
}

// Server allows up to 6s for Gemini + 1.5s for Edge fallback = 7.5s max
const FETCH_TIMEOUT_MS = 8500;

/**
 * Selects a gender-matched browser voice for fallback playback:
 * - Male (prabhat): en-IN male (Prabhat/Ravi/Male) -> any en- male (David/Mark/UK Male)
 * - Female (neerja): en-IN female (Neerja/Heera/Female/Google हिन्दी) -> any en- female (Zira/UK Female)
 */
function pickGenderMatchedBrowserVoice(
  voices: SpeechSynthesisVoice[],
  preferredNeuralVoice?: string
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  const preferMale = preferredNeuralVoice?.toLowerCase().includes("prabhat") ?? false;
  const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const enInVoices = enVoices.filter((v) => {
    const lang = v.lang.toLowerCase();
    const name = v.name.toLowerCase();
    return lang.includes("en-in") || name.includes("english (india)") || name.includes("india");
  });

  if (preferMale) {
    const enInMale = enInVoices.find((v) => {
      const n = v.name.toLowerCase();
      return n.includes("prabhat") || n.includes("rishi") || n.includes("ravi") || n.includes("male");
    });
    if (enInMale) return enInMale;

    const anyEnMale = enVoices.find((v) => {
      const n = v.name.toLowerCase();
      return (
        n.includes("david") ||
        n.includes("mark") ||
        n.includes("george") ||
        n.includes("daniel") ||
        n.includes("guy") ||
        n.includes("male")
      );
    });
    return anyEnMale ?? null;
  }

  // Female (Neerja)
  const enInFemale = enInVoices.find((v) => {
    const n = v.name.toLowerCase();
    return (
      n.includes("neerja") ||
      n.includes("heera") ||
      n.includes("female")
    );
  });
  if (enInFemale) return enInFemale;

  const hindiOrEnIn =
    voices.find((v) => v.name.toLowerCase().includes("google हिन्दी")) ?? enInVoices[0];
  if (hindiOrEnIn) return hindiOrEnIn;

  const anyEnFemale = enVoices.find((v) => {
    const n = v.name.toLowerCase();
    return (
      n.includes("zira") ||
      n.includes("hazel") ||
      n.includes("susan") ||
      n.includes("samantha") ||
      n.includes("female")
    );
  });
  return anyEnFemale ?? null;
}

/**
 * Fetches an audio chunk from /api/tts with a timeout so callers can
 * pre-buffer upcoming chunks in the background.
 */
export async function prefetchPhraseAudio(options: {
  text: string;
  voice?: string;
  rate?: string;
  signal?: AbortSignal;
}): Promise<PrefetchedAudio> {
  const { text, voice = "en-IN-NeerjaNeural", rate = "+0%", signal } = options;

  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const timeoutController = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutController.abort(), FETCH_TIMEOUT_MS);
  const onExternalAbort = () => timeoutController.abort();
  signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const response = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice, rate }),
      signal: timeoutController.signal,
    });

    if (!response.ok) {
      throw new Error(`TTS endpoint returned HTTP ${response.status}`);
    }

    const blob = await response.blob();
    if (!blob || blob.size === 0) {
      throw new Error("TTS endpoint returned empty audio blob");
    }

    return { blob, engine: "neural" };
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}

/** Plays a pre-fetched audio Blob via HTMLAudioElement and measures exact duration. */
async function playAudioBlob(
  prefetched: PrefetchedAudio,
  signal?: AbortSignal,
  onEngineSelected?: (engine: SpeechEngine) => void
): Promise<SpeakPhraseResult> {
  if (signal?.aborted) {
    return { engine: prefetched.engine, durationMs: 0, aborted: true };
  }

  const blobUrl = URL.createObjectURL(prefetched.blob);
  const audio = new Audio(blobUrl);
  onEngineSelected?.(prefetched.engine);

  const startedAt = performance.now();

  return await new Promise<SpeakPhraseResult>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener("abort", handleAbort);
      audio.onended = null;
      audio.onerror = null;
      URL.revokeObjectURL(blobUrl);
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      audio.pause();
      cleanup();
      resolve({
        engine: prefetched.engine,
        durationMs: Math.round(performance.now() - startedAt),
        aborted: true,
      });
    };

    if (signal?.aborted) {
      handleAbort();
      return;
    }

    signal?.addEventListener("abort", handleAbort, { once: true });

    audio.onended = () => {
      if (settled) return;
      settled = true;
      const durationMs =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.round(audio.duration * 1000)
          : Math.round(performance.now() - startedAt);
      cleanup();
      resolve({ engine: prefetched.engine, durationMs, aborted: false });
    };

    audio.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("HTMLAudioElement playback error"));
    };

    audio.play().catch((err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });
  });
}

/** Final fallback playback using gender-matched browser speechSynthesis. */
function speakWithBrowserFallback(options: SpeakPhraseOptions): Promise<SpeakPhraseResult> {
  const { text, voice, signal, onEngineSelected } = options;

  return new Promise<SpeakPhraseResult>((resolve, reject) => {
    if (signal?.aborted) {
      resolve({ engine: "browser", durationMs: 0, aborted: true });
      return;
    }

    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      reject(new Error("Browser speechSynthesis is unavailable"));
      return;
    }

    onEngineSelected?.("browser");
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const chosenVoice = pickGenderMatchedBrowserVoice(voices, voice);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang;
    } else {
      utterance.lang = "en-IN";
    }

    utterance.rate = 0.95;
    utterance.pitch = 1;

    const startedAt = performance.now();
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener("abort", handleAbort);
      utterance.onend = null;
      utterance.onerror = null;
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.cancel();
      cleanup();
      resolve({
        engine: "browser",
        durationMs: Math.round(performance.now() - startedAt),
        aborted: true,
      });
    };

    signal?.addEventListener("abort", handleAbort, { once: true });

    utterance.onend = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        engine: "browser",
        durationMs: Math.round(performance.now() - startedAt),
        aborted: false,
      });
    };

    utterance.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        engine: "browser",
        durationMs: Math.round(performance.now() - startedAt),
        aborted: false,
      });
    };

    window.speechSynthesis.speak(utterance);
  });
}

/**
 * Speaks a phrase using either a pre-buffered audio chunk or /api/tts,
 * automatically falling back to a gender-matched browser voice on failure.
 */
export async function speakPhrase(options: SpeakPhraseOptions): Promise<SpeakPhraseResult> {
  if (options.signal?.aborted) {
    return { engine: "neural", durationMs: 0, aborted: true };
  }

  try {
    const audioData = options.prefetched
      ? await options.prefetched
      : await prefetchPhraseAudio({
          text: options.text,
          voice: options.voice,
          rate: options.rate,
          signal: options.signal,
        });

    return await playAudioBlob(audioData, options.signal, options.onEngineSelected);
  } catch {
    if (options.signal?.aborted) {
      return { engine: "neural", durationMs: 0, aborted: true };
    }
    return await speakWithBrowserFallback(options);
  }
}
