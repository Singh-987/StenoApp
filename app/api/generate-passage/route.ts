import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";

interface GeneratePassageBody {
  examType?: unknown;
  wpm?: unknown;
  durationMinutes?: unknown;
  topic?: unknown;
}

const MODELS_IN_ORDER = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-3.5-flash-lite",
] as const;

const PER_MODEL_TIMEOUT_MS = 7000;

const EXAM_STYLE_GUIDES: Record<string, string> = {
  "ssc-parliamentary":
    "SSC Parliamentary / General style: formal parliamentary address, ministerial statement, or national policy debate (e.g., 'Mr. Speaker, Sir,' / 'Honourable Members,'), covering governance, economy, infrastructure, or public welfare.",
  "court-legal":
    "DSSSB / Court Legal style: authentic High Court or Supreme Court judgment and procedural prose, referencing appellant, respondent, learned counsel, statutory authority, natural justice, and reasoned judicial findings.",
  "departmental-editorial":
    "HSSC / State Departmental & Editorial style: formal administrative circular, institutional reform, or editorial commentary on public administration, ethics, education, and civic planning.",
};

// Structured sentence banks for randomized, full-length local exam fallback passages
const FALLBACK_BANKS: Record<string, { openers: string[]; body: string[]; closers: string[] }> = {
  "ssc-parliamentary": {
    openers: [
      "Mr. Speaker, Sir, I rise to place before this August House a comprehensive statement regarding recent initiatives in the field of {topic}, which continues to occupy a central place in the national development agenda.",
      "Honourable Members will recall that during the previous session, considerable concern was expressed across party lines about the pace of implementation in {topic} across both urban centres and remote rural districts.",
    ],
    body: [
      "Over the last financial year, the Government has taken decisive measures to streamline administrative procedures, eliminate avoidable delays, and ensure that public resources reach the intended beneficiaries without leakage.",
      "Through sustained coordination with state administrations and local self-government institutions, monitoring frameworks have been strengthened so that physical progress is verified alongside financial expenditure.",
      "Special attention has been accorded to underserved regions and aspirational districts, where targeted infrastructure investment is essential for generating durable employment and promoting inclusive growth.",
      "Honourable Members will appreciate that long-term progress in {topic} cannot be achieved through isolated schemes alone; it requires transparent governance, timely capacity building, and active citizen participation.",
      "Digital platforms have been deployed to simplify service delivery, facilitate paperless grievance redressal, and publish quarterly performance dashboards accessible to the general public.",
      "Training programmes for field-level officials have also been expanded so that technical standards are maintained uniformly across implementing agencies and supervisory offices.",
      "In parallel, independent audit mechanisms and periodic review meetings have helped identify procedural bottlenecks at an early stage, enabling corrective action before project timelines are adversely affected.",
      "Industry associations, academic institutions, and civil society stakeholders have been consulted extensively to ensure that policy guidelines remain practical, balanced, and responsive to emerging ground realities.",
      "Furthermore, budgetary allocations have been linked more closely to measurable outcomes, thereby encouraging greater accountability among departments entrusted with executing flagship public welfare missions.",
      "It is our firm conviction that cooperative federalism remains the cornerstone of effective nation-building, and the Centre will continue extending technical and financial assistance to every state working towards these shared objectives.",
    ],
    closers: [
      "I am confident that this August House will extend its constructive support to these reforms so that the vision of equitable and transparent progress in {topic} is realised swiftly.",
      "With these words, Sir, I assure the House that the Government remains fully committed to reviewing progress regularly and placing updated reports before Parliament in due course.",
    ],
  },
  "court-legal": {
    openers: [
      "Having heard the learned counsel appearing for the appellant as well as the learned standing counsel for the respondent State, and having perused the material placed on record concerning {topic}, this Court proceeds to decide the present appeal on merits.",
      "The present writ petition arises out of an impugned administrative order passed by the competent authority in proceedings relating to {topic}, wherein the petitioner has assailed the decision-making process as arbitrary and violative of settled legal principles.",
    ],
    body: [
      "It is a well-established principle of administrative jurisprudence that whenever a statutory authority exercises quasi-judicial powers affecting the civil rights, property, or livelihood of a citizen, strict adherence to the principles of natural justice is mandatory.",
      "Upon careful examination of the record, it is evident that neither a clear show-cause notice specifying the precise allegations nor an effective opportunity of personal hearing was afforded to the aggrieved party prior to passing the adverse order.",
      "Learned counsel for the respondent contended that the action was necessitated by administrative urgency; however, this Court has repeatedly held that mere administrative convenience cannot justify dispensing with fundamental procedural safeguards guaranteed by law.",
      "A speaking order must disclose the application of mind and record cogent reasons connecting the proved facts with the statutory conclusion; unsubstantiated observations in an internal preliminary report cannot substitute for independent adjudication.",
      "Furthermore, failure to supply copies of relied-upon documents to the affected party causes manifest prejudice and vitiates the entire proceeding at its very threshold, rendering the consequential order unsustainable in the eye of law.",
      "The statutory framework governing {topic} mandates periodic verification, proportionate exercise of discretion, and due observance of prescribed timelines so that public power is exercised strictly within the four corners of the enabling legislation.",
      "In a catena of authoritative pronouncements, the Supreme Court has emphasised that fairness in state action is an inseparable facet of equality before the law, and judicial review properly extends to correcting patent procedural illegality.",
      "Mere existence of an alternative remedy does not operate as an absolute bar to exercising writ jurisdiction where the impugned order has been passed in flagrant breach of statutory procedure or in denial of a fair hearing.",
      "Accordingly, the contentions raised on behalf of the respondents cannot be accepted in the absence of contemporaneous documentary proof demonstrating compliance with the mandatory notice and hearing requirements.",
      "This Court is of the considered view that the interest of justice would be best served by restoring the matter to the file of the primary authority for fresh consideration strictly in accordance with law and established precedent.",
    ],
    closers: [
      "Consequently, the impugned order is hereby quashed and set aside, and the matter is remanded to the competent authority to pass a reasoned speaking order afresh within eight weeks, with no order as to costs.",
      "The appeal is accordingly allowed in the aforesaid terms, leaving it open to the authority to initiate fresh proceedings relating to {topic} strictly after affording due opportunity of hearing to all concerned parties.",
    ],
  },
  "departmental-editorial": {
    openers: [
      "Recent policy deliberations across state departments have highlighted the pressing need to modernise institutional workflows and strengthen public accountability in the sphere of {topic}.",
      "At a time when administrative expectations are rising rapidly, delivering reliable, citizen-centric services in {topic} has become a defining test of institutional competence and governance reform.",
    ],
    body: [
      "For decades, reliance on fragmented manual records and multi-layered approval channels resulted in avoidable correspondence, uneven service standards, and protracted delays in routine departmental decisions.",
      "Transitioning toward integrated digital documentation and standardised operating procedures enables supervisory officers to monitor pendency in real time while reducing discretionary inconsistencies across regional offices.",
      "Equally vital is sustained investment in staff training, so that clerical and executive personnel remain well versed in updated rules, data security protocols, and professional communication standards.",
      "Field inspections and structured citizen feedback surveys have consistently demonstrated that minor procedural simplifications often yield far greater public satisfaction than costly structural reorganisations.",
      "Departments responsible for {topic} must therefore cultivate a culture of timely compliance, transparent record-keeping, and objective performance evaluation grounded in verifiable service benchmarks.",
      "Inter-departmental coordination committees play a crucial role in resolving overlapping mandates, particularly where regulatory clearances, budget releases, and local implementation responsibilities intersect.",
      "Transparent recruitment, clear delegation of financial powers, and predictable transfer policies further reinforce institutional stability and preserve valuable administrative memory within public organisations.",
      "Public libraries, vocational centres, and local grievance cells should work collaboratively to disseminate accurate procedural information so ordinary citizens are not compelled to depend on intermediaries.",
      "When institutional reforms are introduced gradually alongside measurable milestones and candid periodic review, initial resistance naturally gives way to stronger morale and higher operational efficiency.",
      "Ultimately, credible administration depends not merely on drafting sound circulars, but on ensuring disciplined execution at every desk where policy meets the everyday experience of the public.",
    ],
    closers: [
      "Strengthening these administrative foundations in {topic} is no longer an optional reform; it is an urgent prerequisite for responsive, equitable, and durable public governance.",
      "With sustained institutional discipline and transparent oversight, state departments can convert procedural modernisation into tangible improvements in service quality for every citizen.",
    ],
  },
};

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildFallbackPassage(examType: string, topic: string, targetWordCount: number): string {
  const bank = FALLBACK_BANKS[examType] ?? FALLBACK_BANKS["ssc-parliamentary"];
  const cleanTopic = topic.trim() || "public governance and institutional reform";
  const applyTopic = (s: string) => s.replaceAll("{topic}", cleanTopic);

  const opener = applyTopic(bank.openers[Math.floor(Math.random() * bank.openers.length)]);
  const closer = applyTopic(bank.closers[Math.floor(Math.random() * bank.closers.length)]);
  const shuffledBody = shuffle(bank.body).map(applyTopic);

  const selected: string[] = [opener];
  let wordCount = opener.split(/\s+/).filter(Boolean).length;
  const closerWords = closer.split(/\s+/).filter(Boolean).length;

  let bodyIdx = 0;
  while (wordCount + closerWords < targetWordCount && bodyIdx < 40) {
    const sentence = shuffledBody[bodyIdx % shuffledBody.length];
    selected.push(sentence);
    wordCount += sentence.split(/\s+/).filter(Boolean).length;
    bodyIdx++;
  }

  selected.push(closer);

  // Group into readable 3-4 sentence paragraphs
  const paragraphs: string[] = [];
  for (let i = 0; i < selected.length; i += 3) {
    paragraphs.push(selected.slice(i, i + 3).join(" "));
  }
  return paragraphs.join("\n\n");
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  });
}

function extractResponseText(response: { text?: string | (() => string) }): string {
  const raw = typeof response.text === "function" ? response.text() : response.text;
  return (raw ?? "").trim();
}

export async function POST(request: NextRequest) {
  let examType = "ssc-parliamentary";
  let topic = "";
  let targetWordCount = 400;

  try {
    const body = (await request.json()) as GeneratePassageBody;
    examType =
      typeof body.examType === "string" && body.examType in EXAM_STYLE_GUIDES
        ? body.examType
        : "ssc-parliamentary";

    const wpm = typeof body.wpm === "number" && body.wpm > 0 ? body.wpm : 80;
    const durationMinutes =
      typeof body.durationMinutes === "number" && body.durationMinutes > 0
        ? body.durationMinutes
        : 5;
    topic = typeof body.topic === "string" ? body.topic.trim() : "";
    targetWordCount = Math.min(1000, Math.max(150, Math.round(wpm * durationMinutes)));

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      console.warn("GEMINI_API_KEY missing; returning local fallback passage.");
      const passage = buildFallbackPassage(examType, topic, targetWordCount);
      return NextResponse.json({
        passage,
        wordCount: passage.split(/\s+/).filter(Boolean).length,
        source: "fallback",
      });
    }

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

    for (const model of MODELS_IN_ORDER) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              abortSignal: AbortSignal.timeout(PER_MODEL_TIMEOUT_MS),
            },
          }),
          PER_MODEL_TIMEOUT_MS,
          `Gemini ${model}`
        );

        const rawText = extractResponseText(response as { text?: string | (() => string) });
        const passage = rawText.replace(/^```[\w]*\n?|\n?```$/g, "").trim();
        if (passage) {
          return NextResponse.json({
            passage,
            wordCount: passage.split(/\s+/).filter(Boolean).length,
            source: "gemini",
          });
        }
      } catch (modelErr) {
        const reason = modelErr instanceof Error ? modelErr.message : String(modelErr);
        console.warn(`Generate passage failed on ${model}: ${reason}`);
      }
    }

    // All Gemini models failed or timed out -> return full-length local fallback passage
    const passage = buildFallbackPassage(examType, topic, targetWordCount);
    return NextResponse.json({
      passage,
      wordCount: passage.split(/\s+/).filter(Boolean).length,
      source: "fallback",
    });
  } catch (err) {
    console.error("Generate passage unexpected error, serving fallback:", err);
    const passage = buildFallbackPassage(examType, topic, targetWordCount);
    return NextResponse.json({
      passage,
      wordCount: passage.split(/\s+/).filter(Boolean).length,
      source: "fallback",
    });
  }
}
