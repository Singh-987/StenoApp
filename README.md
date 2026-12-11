# StenoApp — Indian Competitive Exam Stenography Simulator

A full-stack web application built for **SSC (Grade C & D)**, **DSSSB / Court Legal**, and **HSSC** stenography skill test preparation. StenoApp replicates official exam dictation pacing, enforces exam-grade Longest Common Subsequence (LCS) mistake scoring, and generates custom practice passages on demand with Gemini.

## Live Demo

[https://stenoapp.vercel.app](https://stenoapp.vercel.app)

## Key Features

- **Dual Training Modes:**
  - **Steno Dictation Mode:** Hides the source passage during dictation, enforces exact WPM pacing across sentence-batched chunks, and unlocks the transcription workspace once dictation completes.
  - **Pure Typing Practice Mode:** Keeps the source passage visible with live word tracking for keyboard speed and accuracy drills.
- **Exam-Accurate Scoring Engine:**
  - Implements an LCS word-alignment diff engine to classify **Full Mistakes** (omissions, additions, wrong words) and **Half Mistakes** (spelling, capitalization, and punctuation errors) against official SSC/DSSSB/HSSC error thresholds.
  - Computes **Gross WPM**, **Net WPM**, and **Error Percentage** with a color-coded word-by-word diff breakdown.
- **AI Exam Passage Generator (`/api/generate-passage`):**
  - Powered by **Gemini (`gemini-3.5-flash-lite`)** to generate realistic parliamentary, legal/court judgment, and departmental shorthand passages scaled to your target WPM and test duration.
- **Resilient Indian English Audio Engine (`/api/tts` & `lib/speakPhrase.ts`):**
  - Multi-tier audio pipeline with look-ahead chunk pre-buffering, gender-matched voice selection (`Prabhat` / `Neerja`), and automatic browser `en-IN` fallback for uninterrupted offline-safe playback.
- **Local Progress Tracking:**
  - Persists recent exam runs in `localStorage` so candidates can monitor Net WPM and error percentage trends without creating an account.

## Tech Stack

- **Framework:** Next.js (App Router), React, TypeScript
- **Styling:** Tailwind CSS
- **AI & Audio:** Google Gen AI SDK (`@google/genai`), Edge Neural TTS, Web Speech API (`en-IN`)

## Local Setup

1. **Clone the repository:**
   ```bash
   git clone [https://github.com/Singh-987/stenoapp.git](https://github.com/Singh-987/stenoapp.git)
   cd stenoapp