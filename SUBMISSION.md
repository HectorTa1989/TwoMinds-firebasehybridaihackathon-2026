# TwoMinds - Hackathon Submission

## Elevator Pitch

Two models read your document. You see exactly where they disagree. A privacy-first fine-print decoder that runs on-device first, then in the cloud, and highlights every difference between the two readings.

---

## About the Project

### Inspiration

Fine-print documents—medical bills, leases, insurance letters—are deliberately confusing. People sign things they don't understand, then discover hidden costs or obligations later. AI can help read these, but sending sensitive documents to the cloud feels wrong. We asked: what if we could read the document twice—once privately on your device, once in the cloud—and show you exactly where the two readings disagree? A disagreement is a signal, not a verdict. It tells you which numbers and dates are worth double-checking against the original.

The Firebase Hybrid AI hackathon was the perfect opportunity to build this. Firebase AI Logic's hybrid inference lets us choose `ONLY_ON_DEVICE` or `ONLY_IN_CLOUD` for each call, giving us the control we need to keep the first reading truly private.

### What it does

TwoMinds explains confusing paperwork in six steps:

1. **Drop in a document**—JPEG, PNG, or PDF. PDFs are converted to images in your browser using pdf.js, one page at a time.

2. **Pass A runs on your device** (`ONLY_ON_DEVICE`) and returns structured JSON: document type, parties, amounts, dates, obligations, red flags, and a plain summary. Every amount, date, and flag carries the exact quote it came from.

3. **A consent sheet shows what would leave your device**—the exact page image, or redacted text. You can cover parts of the image, or switch to redacted text. A toggle hides names, addresses, and ID-like numbers first. Nothing is sent without an explicit tap.

4. **Pass B runs in the cloud** (`ONLY_IN_CLOUD`) with the same prompt, the same schema, and the same page.

5. **Reconcile.** Amounts and dates are normalized, then compared field by field. Each field is labeled **Agree** (green), **Disagree** (amber, with both values and quotes side by side), or **One model only** (blue). You get an agreement score per page and per document.

6. **A second request, approved separately,** turns disagreements and red flags into "Questions to ask the biller/landlord/insurer" and a one-page plain-language summary. It can run in the cloud (after you review) or on-device with 0 bytes sent.

An **Inference HUD** at the bottom of every screen shows, for every AI call: where it ran (on-device or cloud), how long it took, and how many bytes left the device. On-device calls always show 0.

### How we built it

TwoMinds is a static web app built with Vite, strict TypeScript, and no framework. Firebase provides AI, auth, data, and config. The architecture separates pure logic from UI:

- **`src/core/`**—pure logic with tests: schemas, reconciliation, redaction, prompts, backoff, save format
- **`src/ai/`**—the router (one place that picks the side and records every call) and the Firebase backend
- **`src/state/`**—the session pipeline: read, consent plans, Pass B, questions, save
- **`src/pdf/`**—file sniffing, image encoding, pdf.js rasterizing
- **`src/ui/`**—the interface, consent sheets, HUD, Judge Mode

**Key technical decisions:**

- **No automatic fallback** from device to cloud. A quiet fallback of a private call to the cloud is the one thing this app must never do. Moving to the cloud always goes through a consent sheet.
- **The router** (`src/ai/router.ts`) is the single module that decides where every AI call runs and records what happened. For every call it records `{ source, latencyMs, fellBack, error }` plus attempts, bytes out, and state.
- **Same prompt, same schema** for both models. The prompt never mentions device or cloud, so the two readings are independent.
- **Reconciliation algorithm** matches amounts greedily by $0.65 \times \text{label similarity} + 0.35 \times \text{value closeness}$ (threshold 0.3), after currency and number normalization. Dates match by label. Parties match by token containment. Obligations match by Jaccard similarity ($\ge 0.34$).
- **Redaction** replaces sensitive spans with numbered placeholders (`[NAME 1]`, `[ADDRESS 2]`) and restores them locally. Sources: pattern rules, spans tagged by the on-device model, and party names from Pass A.
- **Persistence** stores only structured results (amounts, dates, quotes, summaries, questions)—never the photo, PDF, or page image.
- **Remote Config** controls four parameters: `disagreement_tolerance`, `prompt_version`, `cloud_model`, and `cloud_pass_enabled` (kill switch).
- **App Check** with reCAPTCHA Enterprise protects AI Logic and Firestore. Debug tokens are used in development only and are never committed.

**Testing:**

- Pure logic modules have unit tests with Vitest
- The mock backend (`?mock=1`) lets every screen be viewed without a model or network
- A test keeps Schema objects and the zod parser in step
- A test keeps Firestore rules and the allowed save keys in step
- `npm run check:dist` fails if debug tokens or mock code reach the production build

### Challenges we ran into

1. **Chrome Prompt API availability.** The on-device model requires Chrome 139+ with a specific flag enabled. We built Judge Mode (`/#/judge`) to check browser support, explain the flag, and show Firebase/Remote Config status with a one-click run on bundled samples.

2. **No automatic fallback.** Implementing "no quiet fallback" meant building explicit consent sheets for every cloud call and handling all degraded states (offline, cloud error, quota, model still downloading). The session pipeline tracks pending pages and completes the second opinion after reconnection and consent.

3. **PDF handling in the browser.** We use pdf.js to rasterize one page at a time to keep memory usage low. The first download of the on-device model is large and takes time, so we show progress and offer a cloud-only fallback marked "unverified by a second model."

4. **Redaction reliability.** Pattern rules catch most sensitive data, but names and street addresses that no pattern catches are found only when the on-device model tags them. We make this limitation clear in the UI and encourage users to review the preview before sending.

5. **Schema validation.** Model JSON is treated as untrusted. Every answer goes through zod, item by item, so one bad amount is dropped and counted instead of failing the page. Strings are length-capped, enums fall back to `other`, numbers accept both `1,240.50` and `1.240,50` formats.

### Accomplishments that we're proud of

- **True privacy by design.** Pass A never leaves the device. The HUD shows 0 bytes for on-device calls. Sending is always opt-in with a consent sheet showing the exact payload.
- **Transparent inference.** The HUD shows where every call ran, how long it took, and how many bytes left the device. No hidden cloud calls.
- **Graceful degradation.** The app works offline (Pass A only, then "second opinion pending"), with cloud errors (retry with backoff), and without the on-device model (cloud-only with clear warning).
- **Clean architecture.** Pure logic is tested independently of UI. The mock backend lets every screen be developed without a real model.
- **Security best practices.** App Check enforced, Firestore rules restrict writes to owners and allowed keys only, CSP headers configured, debug tokens never in source control.
- **Honest about limits.** The README and UI clearly state what the app can and cannot do (e.g., disagreement not guaranteed, text mode weaker, Chrome desktop only for on-device).

### What we learned

- **Firebase AI Logic hybrid inference** is powerful but requires careful design to avoid accidental privacy leaks. The router pattern (single module deciding where calls run) gave us the control we needed.
- **On-device models are smaller and make more mistakes**—especially on blurry or skewed photos. That's exactly what this app is designed to surface.
- **Consent UX matters.** Showing the exact payload (image or redacted text, covers, byte count) before sending builds trust and helps users understand what's happening.
- **Remote Config is a great safety net.** The `cloud_pass_enabled` kill switch lets us disable cloud calls without redeploying.
- **Testing without a model is possible.** The mock backend and pure logic tests let us develop most of the app without waiting for model downloads or API calls.

### What's next for TwoMinds

- **Mobile support.** Add iOS/Android apps using Firebase's mobile SDKs to bring on-device reading to more platforms.
- **More document types.** Expand beyond medical bills, leases, and insurance letters to cover contracts, credit card agreements, and tax documents.
- **Better redaction.** Improve pattern rules and on-device tagging to catch more edge cases in names and addresses.
- **Export options.** Let users download the reconciliation report as PDF or share it directly.
- **Multi-language support.** Add prompts and schemas for documents in other languages.
- **Collaboration features.** Let users share analyses with trusted advisors (lawyers, accountants) while keeping the original document private.

---

## Built With

- Firebase AI Logic (Gemini Developer API)
- Firebase Authentication (Anonymous + Google)
- Firebase Firestore
- Firebase Remote Config
- Firebase App Check (reCAPTCHA Enterprise)
- Chrome Prompt API (Gemini Nano on-device)
- TypeScript
- Vite
- Vitest
- Zod
- pdf.js
- Apache-2.0 License

---

## Platform(s)

**Web (Chrome)**

TwoMinds is a progressive web app built for Chrome desktop (version 139+) with the Prompt API enabled. The on-device reading requires Chrome's built-in Gemini Nano model. Other browsers can use the cloud-only path.

---

## Technology Requirement

TwoMinds meets the main technology requirement by using **Firebase AI Logic hybrid inference** as the core of the application:

- **Pass A** uses `ONLY_ON_DEVICE` to run the extraction prompt on the user's device with Chrome's Prompt API (Gemini Nano). This ensures the first reading is completely private—0 bytes leave the device.
- **Pass B** uses `ONLY_IN_CLOUD` to run the same extraction prompt with a larger cloud model (gemini-3.5-flash-lite) via Firebase AI Logic.
- The app explicitly controls which side runs each call through a router module that records `{ source, latencyMs, fellBack, error }` for every inference.
- Remote Config controls the cloud model name and provides a kill switch (`cloud_pass_enabled`) to disable cloud calls without redeploying.
- The Inference HUD shows users exactly where each call ran (on-device or cloud), how long it took, and how many bytes left the device.

This hybrid approach gives users the privacy benefits of on-device AI with the accuracy benefits of cloud AI, while making the tradeoffs transparent through the reconciliation interface.

---

## Demo URL

https://twominds-demo.firebaseapp.com/#/judge

---

## Testing Instructions

**Judge Mode (recommended for judges):**

1. Open the demo URL in Chrome 139+ on desktop
2. Enable the Chrome flag: `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` (set to Enabled, then relaunch)
3. The Judge page will check browser support, show Firebase/Remote Config status, and offer a one-click run on bundled synthetic samples
4. Click "Run Sample Analysis" to see the full pipeline: on-device reading, consent sheet, cloud reading, reconciliation, and questions generation
5. The Inference HUD at the bottom shows where each call ran and how many bytes left the device

**Manual testing with your own document:**

1. Navigate to the main app (remove `#/judge` from the URL)
2. Drop in a JPEG, PNG, or PDF (medical bill, lease, insurance letter, or similar)
3. Watch Pass A run on-device (HUD shows 0 bytes)
4. Review the consent sheet showing what would leave your device
5. Tap Send to run Pass B in the cloud
6. See the reconciliation view with Agree/Disagree/One-model-only labels
7. Approve the questions step to generate "Questions to ask" and a summary

**No credentials required**—the app starts in anonymous guest mode. Google sign-in is optional for saving analyses across sessions.

**Note:** The first on-device model download is large and takes time. Use the cloud-only option if you want to skip the download (marked "unverified by a second model").
