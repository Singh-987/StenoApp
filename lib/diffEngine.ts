/**
 * Exam-accurate stenography diagnostic evaluation engine for StenoApp.
 *
 * Uses Longest Common Subsequence (LCS) word alignment to compare expected
 * source text against user-typed transcription without cascading shifted errors
 * when words are skipped or inserted. Classifies mistakes according to Indian
 * stenography skill-test rules (SSC Grade C/D, Court/DSSSB).
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TokenStatus =
  | "exact"
  | "omitted"
  | "substituted"
  | "extra"
  | "half_mistake";

export type HalfMistakeKind =
  | "spelling"
  | "capitalization"
  | "punctuation"
  | "case_and_punctuation";

export interface DiffToken {
  /** Classification of this aligned token. */
  status: TokenStatus;
  /** Expected word from the source passage (present for exact, omitted, substituted, half_mistake). */
  expected?: string;
  /** Word typed by the candidate (present for exact, substituted, extra, half_mistake). */
  typed?: string;
  /** Specific half-mistake category when status === "half_mistake". */
  halfMistakeKind?: HalfMistakeKind;
}

export interface MistakeBreakdown {
  omitted: number;
  substituted: number;
  extra: number;
  spelling: number;
  capitalization: number;
  punctuation: number;
}

export interface EvaluationInput {
  expectedText: string;
  typedText: string;
  timeTakenSeconds: number;
  targetWpm: number;
  errorLimitPercent: number;
}

export interface EvaluationResult {
  totalSourceWords: number;
  totalTypedWords: number;
  exactMatches: number;
  fullMistakes: number;
  halfMistakes: number;
  totalWeightedMistakes: number;
  errorPercentage: number;
  errorLimitPercent: number;
  passed: boolean;
  grossWpm: number;
  netWpm: number;
  breakdown: MistakeBreakdown;
  tokens: DiffToken[];
  whatsWorking: string[];
  areasToImprove: string[];
}

interface ParsedWord {
  raw: string;
  /** Letters/digits only, lowercased (used for LCS word matching). */
  normalized: string;
  /** Letters/digits only, preserving case (used for capitalization checks). */
  alphaCase: string;
  /** Non-alphanumeric characters extracted in order (used for punctuation checks). */
  punctSignature: string;
}

// ---------------------------------------------------------------------------
// Tokenization & String Helpers
// ---------------------------------------------------------------------------

const PUNCT_REGEX = /[^a-zA-Z0-9]/g;

function parseWord(raw: string): ParsedWord {
  const alphaCase = raw.replace(PUNCT_REGEX, "");
  const normalized = alphaCase.toLowerCase();
  const punctSignature = raw.replace(/[a-zA-Z0-9]/g, "");
  return {
    raw,
    normalized: normalized || raw.toLowerCase(),
    alphaCase: alphaCase || raw,
    punctSignature,
  };
}

function tokenize(text: string): ParsedWord[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  return trimmed.split(/\s+/).map(parseWord);
}

/** Standard Wagner-Fischer Levenshtein edit distance between two strings. */
function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);

  for (let j = 0; j <= n; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[n];
}

/**
 * Determines whether a mismatched word pair is a minor spelling slip
 * (Half Mistake) rather than a full word substitution (Full Mistake).
 */
function isSpellingSlip(expectedNorm: string, typedNorm: string): boolean {
  if (!expectedNorm || !typedNorm) return false;
  const maxLen = Math.max(expectedNorm.length, typedNorm.length);
  // Very short words (1-3 chars like "in"/"on", "the"/"she") are distinct words if altered.
  if (maxLen <= 3) return false;

  const dist = levenshteinDistance(expectedNorm, typedNorm);
  if (maxLen <= 5) {
    return dist === 1;
  }
  return dist <= 2 && dist / maxLen <= 0.35;
}

// ---------------------------------------------------------------------------
// LCS Word Alignment & Gap Resolution
// ---------------------------------------------------------------------------

interface Anchor {
  expIdx: number;
  typIdx: number;
}

/**
 * Computes Longest Common Subsequence anchors on normalized lowercase words
 * so skipped or inserted words do not shift subsequent alignments.
 */
function computeLcsAnchors(
  expected: ParsedWord[],
  typed: ParsedWord[]
): Anchor[] {
  const m = expected.length;
  const n = typed.length;
  const cols = n + 1;
  const dp = new Int32Array((m + 1) * cols);

  for (let i = m - 1; i >= 0; i--) {
    const expNorm = expected[i].normalized;
    const rowOffset = i * cols;
    const nextRowOffset = (i + 1) * cols;
    for (let j = n - 1; j >= 0; j--) {
      if (expNorm === typed[j].normalized) {
        dp[rowOffset + j] = 1 + dp[nextRowOffset + j + 1];
      } else {
        const down = dp[nextRowOffset + j];
        const right = dp[rowOffset + j + 1];
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  const anchors: Anchor[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (expected[i].normalized === typed[j].normalized) {
      anchors.push({ expIdx: i, typIdx: j });
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
      i++;
    } else {
      j++;
    }
  }

  return anchors;
}

/**
 * Resolves an unmatched gap between two LCS anchors using minimum-penalty
 * alignment so spelling slips are paired accurately even if a nearby word was omitted.
 */
function alignGap(
  gapExp: ParsedWord[],
  gapTyp: ParsedWord[]
): DiffToken[] {
  const m = gapExp.length;
  const n = gapTyp.length;

  if (m === 0 && n === 0) return [];
  if (m === 0) {
    return gapTyp.map((t) => ({ status: "extra", typed: t.raw }));
  }
  if (n === 0) {
    return gapExp.map((e) => ({ status: "omitted", expected: e.raw }));
  }

  // Minimum-penalty DP inside the gap:
  // Omit = 1.0, Extra = 1.0, Spelling slip = 0.5, Substitution = 1.0
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = 1; i <= m; i++) dp[i][0] = i * 1.0;
  for (let j = 1; j <= n; j++) dp[0][j] = j * 1.0;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const slip = isSpellingSlip(
        gapExp[i - 1].normalized,
        gapTyp[j - 1].normalized
      );
      const pairCost = slip ? 0.5 : 1.0;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1.0, // omit
        dp[i][j - 1] + 1.0, // extra
        dp[i - 1][j - 1] + pairCost // pair
      );
    }
  }

  // Backtrack optimal gap alignment
  const reversed: DiffToken[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const slip = isSpellingSlip(
        gapExp[i - 1].normalized,
        gapTyp[j - 1].normalized
      );
      const pairCost = slip ? 0.5 : 1.0;
      if (Math.abs(dp[i][j] - (dp[i - 1][j - 1] + pairCost)) < 1e-9) {
        if (slip) {
          reversed.push({
            status: "half_mistake",
            expected: gapExp[i - 1].raw,
            typed: gapTyp[j - 1].raw,
            halfMistakeKind: "spelling",
          });
        } else {
          reversed.push({
            status: "substituted",
            expected: gapExp[i - 1].raw,
            typed: gapTyp[j - 1].raw,
          });
        }
        i--;
        j--;
        continue;
      }
    }

    if (i > 0 && Math.abs(dp[i][j] - (dp[i - 1][j] + 1.0)) < 1e-9) {
      reversed.push({
        status: "omitted",
        expected: gapExp[i - 1].raw,
      });
      i--;
    } else {
      reversed.push({
        status: "extra",
        typed: gapTyp[j - 1].raw,
      });
      j--;
    }
  }

  return reversed.reverse();
}

/**
 * Classifies an LCS-matched word pair as exact or a half-mistake
 * (capitalization and/or punctuation mismatch).
 */
function classifyMatchedPair(exp: ParsedWord, typ: ParsedWord): DiffToken {
  if (exp.raw === typ.raw) {
    return {
      status: "exact",
      expected: exp.raw,
      typed: typ.raw,
    };
  }

  const caseMismatch = exp.alphaCase !== typ.alphaCase;
  const punctMismatch = exp.punctSignature !== typ.punctSignature;

  let halfMistakeKind: HalfMistakeKind = "punctuation";
  if (caseMismatch && punctMismatch) {
    halfMistakeKind = "case_and_punctuation";
  } else if (caseMismatch) {
    halfMistakeKind = "capitalization";
  }

  return {
    status: "half_mistake",
    expected: exp.raw,
    typed: typ.raw,
    halfMistakeKind,
  };
}

// ---------------------------------------------------------------------------
// Diagnostic Insights Generator
// ---------------------------------------------------------------------------

function buildDiagnosticInsights(params: {
  tokens: DiffToken[];
  expectedWords: ParsedWord[];
  totalSourceWords: number;
  totalTypedWords: number;
  exactMatches: number;
  fullMistakes: number;
  halfMistakes: number;
  errorPercentage: number;
  errorLimitPercent: number;
  passed: boolean;
  grossWpm: number;
  netWpm: number;
  targetWpm: number;
  breakdown: MistakeBreakdown;
}): { whatsWorking: string[]; areasToImprove: string[] } {
  const {
    tokens,
    expectedWords,
    totalSourceWords,
    totalTypedWords,
    exactMatches,
    errorPercentage,
    errorLimitPercent,
    passed,
    grossWpm,
    netWpm,
    targetWpm,
    breakdown,
  } = params;

  const whatsWorking: string[] = [];
  const areasToImprove: string[] = [];

  // Opening-quarter retention rate
  const sourceTokens = tokens.filter((t) => t.status !== "extra");
  const openingSliceCount = Math.max(1, Math.floor(sourceTokens.length * 0.25));
  const openingTokens = sourceTokens.slice(0, openingSliceCount);
  const openingExactOrHalf = openingTokens.filter(
    (t) => t.status === "exact" || t.status === "half_mistake"
  ).length;
  const openingRetentionPct =
    openingTokens.length > 0
      ? Math.round((openingExactOrHalf / openingTokens.length) * 100)
      : 0;

  // Punctuation & capitalization accuracy rates on applicable source words
  const expectedWithPunct = expectedWords.filter((w) => w.punctSignature.length > 0).length;
  const punctAccuracyPct =
    expectedWithPunct > 0
      ? Math.max(0, Math.round(((expectedWithPunct - breakdown.punctuation) / expectedWithPunct) * 100))
      : 100;

  const expectedCapitalized = expectedWords.filter(
    (w) => w.alphaCase !== w.alphaCase.toLowerCase()
  ).length;
  const caseAccuracyPct =
    expectedCapitalized > 0
      ? Math.max(0, Math.round(((expectedCapitalized - breakdown.capitalization) / expectedCapitalized) * 100))
      : 100;

  // --- Populate "What Is Working Right Now" (2-3 strengths) ---
  if (totalTypedWords > 0) {
    if (passed) {
      whatsWorking.push(
        `Exam-ready accuracy: ${errorPercentage.toFixed(2)}% error rate stays within the ${errorLimitPercent}% cutoff.`
      );
    }

    if (openingRetentionPct >= 80 && totalSourceWords >= 8) {
      whatsWorking.push(
        `Strong opening retention: ${openingRetentionPct}% word capture across the opening quarter of the passage.`
      );
    }

    if (expectedWithPunct > 0 && punctAccuracyPct >= 80) {
      whatsWorking.push(
        `Solid punctuation control: ${punctAccuracyPct}% of commas, periods, and hyphens matched accurately.`
      );
    }

    if (expectedCapitalized > 0 && caseAccuracyPct >= 85) {
      whatsWorking.push(
        `Consistent capitalization: ${caseAccuracyPct}% accuracy on proper nouns and sentence starts.`
      );
    }

    if (breakdown.omitted === 0 && totalSourceWords > 0) {
      whatsWorking.push(
        "Zero word omissions: you maintained continuous shorthand reading without skipping phrases."
      );
    }

    if (grossWpm > 0 && whatsWorking.length < 3) {
      whatsWorking.push(
        `Steady transcription pace at ${grossWpm} gross WPM (${netWpm} net WPM) with ${exactMatches} exact word matches.`
      );
    }
  }

  while (whatsWorking.length < 2) {
    if (totalTypedWords === 0) {
      whatsWorking.push("Session completed cleanly and ready for your next full transcription attempt.");
      whatsWorking.push(`Target benchmark calibrated for ${targetWpm} WPM (${errorLimitPercent}% max error).`);
    } else {
      whatsWorking.push(`Completed ${totalTypedWords} transcribed words against a ${totalSourceWords}-word passage.`);
    }
  }

  // --- Populate "Areas of Improvement" (2-3 concrete weaknesses) ---
  if (!passed) {
    const excess = (errorPercentage - errorLimitPercent).toFixed(2);
    areasToImprove.push(
      `Error rate (${errorPercentage.toFixed(2)}%) exceeds the ${errorLimitPercent}% exam cutoff by ${excess} percentage points.`
    );
  }

  if (breakdown.omitted > 0) {
    areasToImprove.push(
      `${breakdown.omitted} omitted ${breakdown.omitted === 1 ? "word" : "words"} (1.0 penalty each) — focus on keeping shorthand outlines unbroken during fast clauses.`
    );
  }

  if (breakdown.substituted > 0) {
    areasToImprove.push(
      `${breakdown.substituted} substituted/wrong ${breakdown.substituted === 1 ? "word" : "words"} (1.0 penalty each) — double-check vowel placement on similar outlines.`
    );
  }

  if (breakdown.punctuation > 0) {
    areasToImprove.push(
      `${breakdown.punctuation} punctuation ${breakdown.punctuation === 1 ? "mismatch" : "mismatches"} (missing/wrong commas, periods, or hyphens) costing ${(breakdown.punctuation * 0.5).toFixed(1)} marks.`
    );
  }

  if (breakdown.capitalization > 0) {
    areasToImprove.push(
      `${breakdown.capitalization} capitalization ${breakdown.capitalization === 1 ? "slip" : "slips"} on proper nouns or sentence starts.`
    );
  }

  if (breakdown.spelling > 0) {
    areasToImprove.push(
      `${breakdown.spelling} minor spelling ${breakdown.spelling === 1 ? "slip" : "slips"} — a quick final proofread can recover ${(breakdown.spelling * 0.5).toFixed(1)} marks.`
    );
  }

  if (breakdown.extra > 0) {
    areasToImprove.push(
      `${breakdown.extra} extra added ${breakdown.extra === 1 ? "word" : "words"} (1.0 penalty each) — avoid inserting unstated filler words.`
    );
  }

  if (areasToImprove.length === 0) {
    areasToImprove.push(
      `Flawless accuracy! Challenge yourself with Strict Exam Mode or a ${Math.max(100, targetWpm)} WPM legal passage next.`
    );
    areasToImprove.push(
      "Focus on sustaining zero-error precision across longer 800–1000 word endurance dictations."
    );
  } else if (areasToImprove.length === 1) {
    areasToImprove.push(
      `Reserve 60–90 seconds at the end of transcription to proofread punctuation, capitalization, and spelling.`
    );
  }

  return {
    whatsWorking: whatsWorking.slice(0, 3),
    areasToImprove: areasToImprove.slice(0, 3),
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Evaluates a candidate's typed transcription against the expected passage
 * using LCS word alignment and Indian stenography skill-test scoring rules.
 */
export function evaluateTranscription(input: EvaluationInput): EvaluationResult {
  const expectedWords = tokenize(input.expectedText);
  const typedWords = tokenize(input.typedText);

  const totalSourceWords = expectedWords.length;
  const totalTypedWords = typedWords.length;

  const anchors = computeLcsAnchors(expectedWords, typedWords);
  const tokens: DiffToken[] = [];

  let prevExp = -1;
  let prevTyp = -1;

  for (const anchor of anchors) {
    const gapExp = expectedWords.slice(prevExp + 1, anchor.expIdx);
    const gapTyp = typedWords.slice(prevTyp + 1, anchor.typIdx);
    tokens.push(...alignGap(gapExp, gapTyp));

    tokens.push(
      classifyMatchedPair(
        expectedWords[anchor.expIdx],
        typedWords[anchor.typIdx]
      )
    );

    prevExp = anchor.expIdx;
    prevTyp = anchor.typIdx;
  }

  // Trailing gap after the final LCS anchor
  tokens.push(
    ...alignGap(
      expectedWords.slice(prevExp + 1),
      typedWords.slice(prevTyp + 1)
    )
  );

  // Tally mistake breakdown
  const breakdown: MistakeBreakdown = {
    omitted: 0,
    substituted: 0,
    extra: 0,
    spelling: 0,
    capitalization: 0,
    punctuation: 0,
  };

  let exactMatches = 0;
  let fullMistakes = 0;
  let halfMistakes = 0;

  for (const token of tokens) {
    switch (token.status) {
      case "exact":
        exactMatches++;
        break;
      case "omitted":
        fullMistakes++;
        breakdown.omitted++;
        break;
      case "substituted":
        fullMistakes++;
        breakdown.substituted++;
        break;
      case "extra":
        fullMistakes++;
        breakdown.extra++;
        break;
      case "half_mistake":
        halfMistakes++;
        if (token.halfMistakeKind === "spelling") {
          breakdown.spelling++;
        } else if (token.halfMistakeKind === "capitalization") {
          breakdown.capitalization++;
        } else if (token.halfMistakeKind === "punctuation") {
          breakdown.punctuation++;
        } else if (token.halfMistakeKind === "case_and_punctuation") {
          breakdown.capitalization++;
          breakdown.punctuation++;
        }
        break;
    }
  }

  const totalWeightedMistakes = Number((fullMistakes + halfMistakes * 0.5).toFixed(1));
  const errorPercentage =
    totalSourceWords > 0
      ? Number(((totalWeightedMistakes / totalSourceWords) * 100).toFixed(2))
      : 0;

  const passed =
    totalSourceWords > 0 &&
    totalTypedWords > 0 &&
    errorPercentage <= input.errorLimitPercent;

  // WPM based on actual transcription time taken
  const effectiveMinutes =
    input.timeTakenSeconds > 0 ? input.timeTakenSeconds / 60 : 1 / 60;
  const grossWpm =
    totalTypedWords > 0 ? Math.round(totalTypedWords / effectiveMinutes) : 0;
  const netWpm =
    totalTypedWords > 0
      ? Math.max(
          0,
          Math.round((totalTypedWords - totalWeightedMistakes) / effectiveMinutes)
        )
      : 0;

  const { whatsWorking, areasToImprove } = buildDiagnosticInsights({
    tokens,
    expectedWords,
    totalSourceWords,
    totalTypedWords,
    exactMatches,
    fullMistakes,
    halfMistakes,
    errorPercentage,
    errorLimitPercent: input.errorLimitPercent,
    passed,
    grossWpm,
    netWpm,
    targetWpm: input.targetWpm,
    breakdown,
  });

  return {
    totalSourceWords,
    totalTypedWords,
    exactMatches,
    fullMistakes,
    halfMistakes,
    totalWeightedMistakes,
    errorPercentage,
    errorLimitPercent: input.errorLimitPercent,
    passed,
    grossWpm,
    netWpm,
    breakdown,
    tokens,
    whatsWorking,
    areasToImprove,
  };
}

/** Alias for evaluateTranscription. */
export const evaluateTranscript = evaluateTranscription;

export interface DualEvaluationResult {
  attemptedPortion: EvaluationResult;
  fullPassage: EvaluationResult;
  leftoverSourceWords: number;
  hasSignificantLeftover: boolean;
}

/**
 * Computes both:
 * 1) `attemptedPortion`: evaluates only up to the last aligned source word the user typed.
 * 2) `fullPassage`: evaluates against the entire passage (official exam rule).
 */
export function evaluateTranscriptDual(input: EvaluationInput): DualEvaluationResult {
  const fullPassage = evaluateTranscription(input);
  const expectedWords = input.expectedText.trim().split(/\s+/).filter(Boolean);

  if (expectedWords.length === 0 || fullPassage.totalTypedWords === 0) {
    return {
      attemptedPortion: fullPassage,
      fullPassage,
      leftoverSourceWords: expectedWords.length,
      hasSignificantLeftover: expectedWords.length >= 5,
    };
  }

  // Anchor the attempted slice to the last true match (exact or half_mistake)
  // that is NOT separated by a large gap (>= 5 consecutive omissions).
  let sourceCursor = 0;
  let typedCursor = 0;
  let consecutiveOmissions = 0;
  let lastAnchorSourceCount = 0;
  let lastAnchorTypedCount = 0;

  for (const token of fullPassage.tokens) {
    if (token.status === "extra") {
      typedCursor++;
      continue;
    }

    sourceCursor++;
    if (token.status === "omitted") {
      consecutiveOmissions++;
      continue;
    }

    typedCursor++;

    const isTrueMatch =
      token.status === "exact" ||
      (token.status === "half_mistake" && token.halfMistakeKind !== "spelling");

    if (isTrueMatch && consecutiveOmissions < 5) {
      lastAnchorSourceCount = sourceCursor;
      lastAnchorTypedCount = typedCursor;
    }

    consecutiveOmissions = 0;
  }

  const trailingTyped = Math.max(0, fullPassage.totalTypedWords - lastAnchorTypedCount);
  const slicedCount =
    lastAnchorSourceCount > 0
      ? Math.min(expectedWords.length, lastAnchorSourceCount + trailingTyped)
      : Math.min(expectedWords.length, fullPassage.totalTypedWords);

  const attemptedExpectedText = expectedWords.slice(0, slicedCount).join(" ");
  const attemptedPortion =
    slicedCount >= expectedWords.length
      ? fullPassage
      : evaluateTranscription({
          ...input,
          expectedText: attemptedExpectedText,
        });

  const leftoverSourceWords = Math.max(0, expectedWords.length - slicedCount);
  const hasSignificantLeftover = leftoverSourceWords > 0;

  return {
    attemptedPortion,
    fullPassage,
    leftoverSourceWords,
    hasSignificantLeftover,
  };
}
