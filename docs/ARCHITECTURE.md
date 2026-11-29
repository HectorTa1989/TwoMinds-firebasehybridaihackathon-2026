# Architecture

TwoMinds is a static web app: Vite, strict TypeScript, no framework, Firebase for AI, auth, data and config. Everything that decides what a person sees is plain functions with tests. The browser-only parts are thin.

```
 file ─▶ sniff ─▶ rasterize (PDF only, one page at a time) ─▶ encode ─▶ page in memory
                                                                          │
              Pass A  ONLY_ON_DEVICE  ◀───────────────────────────────────┤
                 │                                                        │
                 ▼                                                        │
        consent plan (exact payload, optional redaction, optional covers) │
                 │  person taps Send                                      │
                 ▼                                                        │
              Pass B  ONLY_IN_CLOUD   ◀───────────────────────────────────┘
                 │
                 ▼
     reconcile (normalise → match → label → score)
                 │
                 ▼
     questions plan ─▶ cloud (or device) ─▶ questions + one-page summary
                 │
                 ▼
     optional save: structured results only ─▶ Firestore users/{uid}/analyses
```

## The router (`src/ai/router.ts`)

One module decides where every AI call runs and records what happened. Pass A is always `ONLY_ON_DEVICE`. Pass B is always `ONLY_IN_CLOUD`. There is **no automatic fallback** from device to cloud, because a quiet fallback of a private call to the cloud is the one thing this app must never do. Moving to the cloud always goes through a consent sheet.

For every call the router records `{ source, latencyMs, fellBack, error }` plus attempts, bytes out and state, and the HUD renders that list. After each call it compares the SDK's own `inferenceSource` with the side it asked for and flags a mismatch as a violation on the HUD. Cloud calls check the Remote Config kill switch and `navigator.onLine` first; neither attempts a request when it fails. Retries use exponential backoff with jitter (about 2, 4 and 8 seconds) and only for errors that can succeed later (rate limits, server errors, offline).

Bytes out is the UTF-8 length of the text plus the base64 length of the image, counted for each attempt that reached the server. On-device calls count 0. It is an estimate and the UI says so.

The Firebase SDK sits behind a small `ModelBackend` interface (`src/ai/backend.ts`). Tests and the development mock use fakes behind the same interface, so the whole pipeline is tested without a network or a model.

## Schemas and untrusted output (`src/core/schema.ts`, `src/ai/schemas.ts`)

The same Schema object feeds the cloud `responseSchema` and, after cleaning, the on-device `responseConstraint`. Model JSON is still treated as untrusted: every answer goes through zod, item by item, so one bad amount is dropped and counted instead of failing the page. Strings are length-capped, enums fall back to `other`, numbers accept `1,240.50` and `1.240,50`, and a string with no digits fails instead of turning into 0. A test keeps the Schema objects and the zod parser in step.

## Prompts (`src/core/prompts.ts`)

Both models get **the same** extraction prompt and schema. The prompt never mentions device or cloud, so the two readings are independent. Prompt versions (`v1`, `v2`) are selected by Remote Config. The questions prompt says that a disagreement is not proof of an error and asks for "worth double-checking" wording. All calls are single-turn; there is no chat.

## Reconcile (`src/core/reconcile.ts`)

Amounts, dates, parties, obligations and red flags are compared by field:

- **Amounts** are matched one-to-one, greedily, by `0.65 × label similarity + 0.35 × value closeness` (threshold 0.3), after currency and number normalisation. Values within `disagreement_tolerance` agree.
- **Dates** are matched by label. A pair that differs only by day and month order (`03/04` vs `04/03`) is a Disagree with a note saying so.
- **Parties** match by token containment, **obligations** by Jaccard similarity (≥ 0.34).
- **Red flags** match in three phases: same type and text, same text with a different type, same type with different text.
- Each field is **agree**, **disagree**, **only-device** or **only-cloud**. The score is agree over everything compared. The lens in the header draws two circles whose overlap area equals that score.

## Consent and the session pipeline (`src/state/session.ts`)

Sending is two steps: build a **plan**, then run it. `buildPassBPlan` computes the exact payload (image or redacted text, covers burned in, bytes). The consent sheet renders that plan. `runPassB` accepts only a plan object the session itself built, so nothing can send content the person did not see. `retryPassB` reuses the approved payload. The same shape applies to the questions step.

Other guarantees in the session: an epoch counter makes stale async work from an earlier document harmless; a page that is already being read is not read twice; going offline mid-document marks the remaining pages `pending`, and the second opinion completes after the device is back online and the person has consented.

## Redaction (`src/core/redact.ts`)

A `Redactor` replaces sensitive spans with numbered placeholders (`[NAME 1]`, `[ADDRESS 2]`) and restores them locally in the answers. Sources of spans: pattern rules (emails, SSN-like numbers, phone numbers, long digit runs that are not amounts or dates, labelled account and policy numbers, labelled birthdates, street addresses, PO boxes, city-state-ZIP lines), spans tagged by the on-device model during the transcript pass, and the party names from Pass A. The same placeholder is reused for repeats.

## Persistence (`src/core/save.ts`, `src/data.ts`, `firestore.rules`)

Only structured results are stored, under `users/{uid}/analyses/{id}`. `serializeAnalysis` takes extractions, not files, so a page image cannot reach Firestore. When redaction is on at save time, `parties` is emptied and every string is scrubbed. `SAVED_KEYS` lists the allowed top-level keys; `firestore.rules` lists the same keys and a test keeps them in step. A saved document is read back through the same validation as model output.

Accounts start anonymous and upgrade with `linkWithPopup`. If the Google account already exists, the app signs in to it and says that guest history is not merged.

## Remote Config (`src/core/rc.ts`)

Four parameters: `disagreement_tolerance`, `prompt_version`, `cloud_model`, `cloud_pass_enabled`. Values are validated and clamped (tolerance 0–50, model name checked, only an explicit `false` disables the cloud). The app refreshes when the tab becomes visible and every five minutes, so the kill switch takes effect without a reload.

## App Check

The debug provider is used in development only (`import.meta.env.DEV`). The token comes from the environment or is printed once by the SDK; it is never in source control, and the production build does not read it (the env variables are named one by one in `src/main.ts`, because passing the whole `import.meta.env` would copy every `VITE_*` value into the bundle). Production uses `ReCaptchaEnterpriseProvider`. `npm run check:dist` fails the build if a token value from the environment appears in `dist/`.

## Development mock (`src/mock/`)

`?mock=1` on the dev server swaps in a scripted backend so every screen, including the degraded ones, can be viewed without a model or a network. A yellow banner says the answers are scripted. The mock is imported dynamically behind `import.meta.env.DEV`, its CSS lives with it, and `check:dist` fails if any of it reaches `dist/`.
