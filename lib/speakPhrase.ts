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

export interface SpeechPlaybackControls {
  pause: () => void;
  resume: () => void;
}

export interface SpeakPhraseOptions {
  text: string;
  voice?: string;
  rate?: string;
  wpm?: number;
  signal?: AbortSignal;
  prefetched?: Promise<PrefetchedAudio> | PrefetchedAudio;
  forceBrowserFallback?: boolean;
  onEngineSelected?: (engine: SpeechEngine) => void;
  onControlsReady?: (controls: SpeechPlaybackControls | null) => void;
}

export interface SpeakPhraseResult {
  engine: SpeechEngine;
  durationMs: number;
  aborted: boolean;
}

// Server caps TTS timeout at 2500ms so Cloud AI Voice fails over fast
const FETCH_TIMEOUT_MS = 3500;
const VOICES_READY_TIMEOUT_MS = 300;

let cachedVoices: SpeechSynthesisVoice[] = [];

function refreshCachedVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return [];
  }
  const voices = window.speechSynthesis.getVoices();
  if (voices.length > 0) {
    cachedVoices = voices;
  }
  return cachedVoices;
}

// Pre-warm browser voices immediately on module load
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  refreshCachedVoices();
  window.speechSynthesis.addEventListener("voiceschanged", refreshCachedVoices);
}

/**
 * Returns populated browser voices, waiting for `voiceschanged` (up to 300ms)
 * if `getVoices()` is still empty on the very first utterance.
 */
function getVoicesReady(timeoutMs = VOICES_READY_TIMEOUT_MS): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return Promise.resolve([]);
  }

  const immediate = refreshCachedVoices();
  if (immediate.length > 0) {
    return Promise.resolve(immediate);
  }

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.speechSynthesis.removeEventListener("voiceschanged", onVoicesChanged);
      resolve(refreshCachedVoices());
    };

    const onVoicesChanged = () => {
      if (refreshCachedVoices().length > 0) {
        finish();
      }
    };

    const timer = window.setTimeout(finish, timeoutMs);
    window.speechSynthesis.addEventListener("voiceschanged", onVoicesChanged);
  });
}

/**
 * Strictly selects an English-only (lang starting with "en") gender-matched
 * browser voice — never selects hi-IN (Google हिन्दी) for English dictation.
 *
 * Priority order:
 * 1. Indian English (en-IN) matched by gender
 * 2. British English (en-GB) matched by gender
 * 3. Any remaining English (en-US / en-*) matched by gender
 */
function pickGenderMatchedBrowserVoice(
  voices: SpeechSynthesisVoice[],
  preferredNeuralVoice?: string
): SpeechSynthesisVoice | null {
  const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  if (enVoices.length === 0) return null;

  const preferMale = preferredNeuralVoice?.toLowerCase().includes("prabhat") ?? false;

  const matchesGender = (voice: SpeechSynthesisVoice): boolean => {
    const n = voice.name.toLowerCase();
    if (preferMale) {
      return (
        n.includes("prabhat") ||
        n.includes("ravi") ||
        n.includes("rishi") ||
        n.includes("david") ||
        n.includes("mark") ||
        n.includes("george") ||
        n.includes("daniel") ||
        n.includes("guy") ||
        n.includes("male")
      );
    }
    return (
      n.includes("neerja") ||
      n.includes("heera") ||
      n.includes("zira") ||
      n.includes("hazel") ||
      n.includes("susan") ||
      n.includes("samantha") ||
      n.includes("female")
    );
  };

  const enInVoices = enVoices.filter((v) => v.lang.toLowerCase().startsWith("en-in"));
  const enGbVoices = enVoices.filter((v) => v.lang.toLowerCase().startsWith("en-gb"));

  return (
    enInVoices.find(matchesGender) ??
    enGbVoices.find(matchesGender) ??
    enVoices.find(matchesGender) ??
    enInVoices[0] ??
    enGbVoices[0] ??
    enVoices[0]
  );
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
  onEngineSelected?: (engine: SpeechEngine) => void,
  onControlsReady?: (controls: SpeechPlaybackControls | null) => void
): Promise<SpeakPhraseResult> {
  if (signal?.aborted) {
    return { engine: prefetched.engine, durationMs: 0, aborted: true };
  }

  const blobUrl = URL.createObjectURL(prefetched.blob);
  const audio = new Audio(blobUrl);
  onEngineSelected?.(prefetched.engine);
  onControlsReady?.({
    pause: () => {
      audio.pause();
    },
    resume: () => {
      void audio.play().catch(() => {});
    },
  });

  const startedAt = performance.now();

  return await new Promise<SpeakPhraseResult>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener("abort", handleAbort);
      audio.onended = null;
      audio.onerror = null;
      onControlsReady?.(null);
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
async function speakWithBrowserFallback(options: SpeakPhraseOptions): Promise<SpeakPhraseResult> {
  const { text, voice, wpm = 90, signal, onEngineSelected, onControlsReady } = options;

  if (signal?.aborted) {
    return { engine: "browser", durationMs: 0, aborted: true };
  }

  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    throw new Error("Browser speechSynthesis is unavailable");
  }

  // Wait for voices to populate so even the very first utterance matches gender
  const voices = await getVoicesReady(VOICES_READY_TIMEOUT_MS);
  if (signal?.aborted) {
    return { engine: "browser", durationMs: 0, aborted: true };
  }

  return await new Promise<SpeakPhraseResult>((resolve) => {
    onEngineSelected?.("browser");
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    const chosenVoice = pickGenderMatchedBrowserVoice(voices, voice);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang;
    } else {
      utterance.lang = "en-IN";
    }

    utterance.rate = Math.min(1.2, Math.max(0.7, Number((wpm / 115).toFixed(2))));
    utterance.pitch = 1;

    onControlsReady?.({
      pause: () => {
        window.speechSynthesis.pause();
      },
      resume: () => {
        window.speechSynthesis.resume();
      },
    });

    const startedAt = performance.now();
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener("abort", handleAbort);
      utterance.onend = null;
      utterance.onerror = null;
      onControlsReady?.(null);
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

  if (options.forceBrowserFallback) {
    return await speakWithBrowserFallback(options);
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

    return await playAudioBlob(
      audioData,
      options.signal,
      options.onEngineSelected,
      options.onControlsReady
    );
  } catch {
    if (options.signal?.aborted) {
      return { engine: "neural", durationMs: 0, aborted: true };
    }
    return await speakWithBrowserFallback(options);
  }
}
