import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { Communicate } from "edge-tts-universal";

const GEMINI_TIMEOUT_MS = 2500;
const EDGE_TIMEOUT_MS = 2500;

function getTtsProvider(): "edge" | "gemini" {
  const configured = process.env.TTS_PROVIDER?.trim().toLowerCase();
  if (configured === "gemini") return "gemini";
  return "edge";
}

interface TtsRequestBody {
  text?: unknown;
  voice?: unknown;
  rate?: unknown;
}

interface VoicePair {
  geminiVoice: "Charon" | "Kore";
  edgeVoice: "en-IN-PrabhatNeural" | "en-IN-NeerjaNeural";
}

function resolveVoicePair(requestedVoice: string): VoicePair {
  const normalized = requestedVoice.toLowerCase();
  if (normalized.includes("prabhat")) {
    return {
      geminiVoice: "Charon",
      edgeVoice: "en-IN-PrabhatNeural",
    };
  }
  return {
    geminiVoice: "Kore",
    edgeVoice: "en-IN-NeerjaNeural",
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  });
}

/**
 * Prepends a valid 44-byte RIFF/WAV header (24000 Hz, 1 channel, 16-bit PCM)
 * to raw linear PCM audio so browsers can play it natively via <audio>.
 */
function wrapPcmInWav(pcmBuffer: Buffer, sampleRate = 24000, channels = 1, bitDepth = 16): Buffer {
  const byteRate = (sampleRate * channels * bitDepth) / 8;
  const blockAlign = (channels * bitDepth) / 8;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // Linear PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function rateToPaceInstruction(rate: string): string {
  const match = rate.match(/^([+-]?\d+)%$/);
  const pct = match ? Number(match[1]) : 0;

  if (pct <= -30) {
    return "at a slow, deliberate dictation pace";
  }
  if (pct <= -16) {
    return "at a calm, measured dictation pace";
  }
  if (pct <= 0) {
    return "at a steady, moderate dictation pace";
  }
  return "at a brisk, clear dictation pace";
}

async function callGeminiTtsModel(
  ai: GoogleGenAI,
  model: string,
  text: string,
  geminiVoice: "Charon" | "Kore",
  rate: string
): Promise<Buffer> {
  const paceInstruction = rateToPaceInstruction(rate);
  const prompt = `Say ${paceInstruction}:\n\n${text}`;

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: geminiVoice,
          },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    if (part.inlineData?.data) {
      const rawBuffer = Buffer.from(part.inlineData.data, "base64");
      if (rawBuffer.length === 0) continue;

      // If already a RIFF WAV container, return as-is; otherwise prepend 44-byte WAV header
      const isRiffWav =
        rawBuffer.length >= 4 && rawBuffer.subarray(0, 4).toString("ascii") === "RIFF";
      if (isRiffWav) {
        return rawBuffer;
      }

      const mimeType = (part.inlineData.mimeType ?? "").toLowerCase();
      const rateMatch = mimeType.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      return wrapPcmInWav(rawBuffer, sampleRate, 1, 16);
    }
  }

  throw new Error(`Model ${model} returned no inline audio data`);
}

async function synthesizeGeminiAudio(
  text: string,
  geminiVoice: "Charon" | "Kore",
  rate: string,
  apiKey: string
): Promise<Buffer> {
  const ai = new GoogleGenAI({ apiKey });
  return await callGeminiTtsModel(ai, "gemini-2.5-flash-preview-tts", text, geminiVoice, rate);
}

async function synthesizeEdgeAudio(
  text: string,
  edgeVoice: "en-IN-PrabhatNeural" | "en-IN-NeerjaNeural",
  rate: string
): Promise<Buffer> {
  const communicate = new Communicate(text, {
    voice: edgeVoice,
    rate,
    connectionTimeout: EDGE_TIMEOUT_MS,
  });

  const audioChunks: Buffer[] = [];
  for await (const chunk of communicate.stream()) {
    if (chunk.type === "audio" && chunk.data) {
      audioChunks.push(chunk.data);
    }
  }

  const buffer = Buffer.concat(audioChunks);
  if (buffer.length === 0) {
    throw new Error("Edge TTS returned empty audio buffer");
  }
  return buffer;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as TtsRequestBody;
    const text = typeof body.text === "string" ? body.text.trim() : "";

    if (!text) {
      return NextResponse.json(
        { error: "TTS failed: text is required" },
        { status: 400 }
      );
    }

    const requestedVoice = typeof body.voice === "string" ? body.voice.trim() : "";
    const { geminiVoice, edgeVoice } = resolveVoicePair(requestedVoice);
    const rate =
      typeof body.rate === "string" && /^[+-]\d+%$/.test(body.rate.trim())
        ? body.rate.trim()
        : "+0%";

    // Only try Gemini TTS when TTS_PROVIDER is explicitly set to "gemini"
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (getTtsProvider() === "gemini" && apiKey) {
      try {
        const wavBuffer = await withTimeout(
          synthesizeGeminiAudio(text, geminiVoice, rate, apiKey),
          GEMINI_TIMEOUT_MS,
          "Gemini TTS"
        );
        return new NextResponse(new Uint8Array(wavBuffer), {
          status: 200,
          headers: {
            "Content-Type": "audio/wav",
            "X-TTS-Engine": "gemini",
            "Cache-Control": "no-store",
          },
        });
      } catch (err) {
        console.error("Gemini TTS error:", err);
      }
    }

    // Default / Fallback: Edge Neural TTS (6000ms timeout) -> MP3 audio
    try {
      const mp3Buffer = await withTimeout(
        synthesizeEdgeAudio(text, edgeVoice, rate),
        EDGE_TIMEOUT_MS,
        "Edge TTS"
      );
      return new NextResponse(new Uint8Array(mp3Buffer), {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "X-TTS-Engine": "edge",
          "Cache-Control": "no-store",
        },
      });
    } catch (edgeError) {
      const reason = edgeError instanceof Error ? `${edgeError.name}: ${edgeError.message}` : String(edgeError);
      console.error(`Edge TTS error (${edgeVoice}, rate=${rate}): ${reason}`, edgeError);
    }

    // Tier 3: Both server engines failed -> client uses gender-matched browser fallback
    return NextResponse.json({ error: "TTS failed" }, { status: 502 });
  } catch (error) {
    console.error("TTS route error:", error);
    return NextResponse.json({ error: "TTS failed" }, { status: 502 });
  }
}
