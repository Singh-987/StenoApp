import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";

interface GeneratePassageBody {
  examType?: unknown;
  wpm?: unknown;
  durationMinutes?: unknown;
  topic?: unknown;
}

const EXAM_STYLE_GUIDES: Record<string, string> = {
  "ssc-parliamentary":
    "SSC Parliamentary / General style: formal parliamentary address, ministerial statement, or national policy debate (e.g., 'Mr. Speaker, Sir,' / 'Honourable Members,'), covering governance, economy, infrastructure, or public welfare.",
  "court-legal":
    "DSSSB / Court Legal style: authentic High Court or Supreme Court judgment and procedural prose, referencing appellant, respondent, learned counsel, statutory authority, natural justice, and reasoned judicial findings.",
  "departmental-editorial":
    "HSSC / State Departmental & Editorial style: formal administrative circular, institutional reform, or editorial commentary on public administration, ethics, education, and civic planning.",
};

function extractResponseText(response: { text?: string | (() => string) }): string {
  const raw = typeof response.text === "function" ? response.text() : response.text;
  return (raw ?? "").trim();
}

export async function POST(request: NextRequest) {
  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY is missing. Please configure it in .env.local." },
        { status: 500 }
      );
    }

    const body = (await request.json()) as GeneratePassageBody;
    const examType =
      typeof body.examType === "string" && body.examType in EXAM_STYLE_GUIDES
        ? body.examType
        : "ssc-parliamentary";

    const wpm = typeof body.wpm === "number" && body.wpm > 0 ? body.wpm : 80;
    const durationMinutes =
      typeof body.durationMinutes === "number" && body.durationMinutes > 0
        ? body.durationMinutes
        : 5;
    const topic = typeof body.topic === "string" ? body.topic.trim() : "";

    const targetWordCount = Math.min(1000, Math.max(150, Math.round(wpm * durationMinutes)));
    const styleGuide = EXAM_STYLE_GUIDES[examType];

    const prompt = [
      `You are an expert Indian stenography skill-test examiner (SSC, DSSSB, High Court, HSSC).`,
      `Write an authentic shorthand dictation passage of approximately ${targetWordCount} words.`,
      `Style: ${styleGuide}`,
      topic ? `Focus topic / keywords: ${topic}.` : "",
      `Requirements:`,
      `- Use formal Indian English vocabulary, realistic punctuation (commas, periods, semicolons, hyphens), and well-structured paragraphs.`,
      `- Output ONLY the plain passage text itself.`,
      `- Do NOT include any title, markdown headers, bullet points, word count notes, or introductory/concluding remarks.`,
    ]
      .filter(Boolean)
      .join("\n");

    const ai = new GoogleGenAI({ apiKey });

    let response;
    try {
      response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: prompt,
      });
    } catch (primaryErr) {
      console.warn("gemini-3.5-flash-lite failed, falling back to gemini-3.5-flash:", primaryErr);
      response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
      });
    }

    const rawText = extractResponseText(response as { text?: string | (() => string) });
    const passage = rawText.replace(/^```[\w]*\n?|\n?```$/g, "").trim();

    if (!passage) {
      return NextResponse.json(
        { error: "Gemini returned an empty passage. Please try again." },
        { status: 500 }
      );
    }

    const wordCount = passage.split(/\s+/).filter(Boolean).length;
    return NextResponse.json({ passage, wordCount });
  } catch (err) {
    console.error("Generate passage error:", err);
    const message = err instanceof Error && err.message ? err.message : "Failed to generate passage";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
