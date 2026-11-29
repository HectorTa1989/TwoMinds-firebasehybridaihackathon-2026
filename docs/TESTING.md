# Testing

This page says what is tested, how to check the rest by hand, and what has **not** been verified. Read the last section before you trust a claim.

## Automated: `npm test`

224 tests in 20 files (Vitest, strict TypeScript, no network, no model). `npm run verify` also typechecks, builds and checks the production bundle.

| Area | What the tests pin down |
| --- | --- |
| Schemas and model output | Per-item validation drops one bad item and keeps the page; numbers like `1,240.50` and `1.240,50`; a string with no digits fails instead of becoming 0; enums fall back; code fences are stripped; the Schema objects sent to the models match the zod parser. |
| Normalising | Currency codes, money rounding (half away from zero), date parsing, the day/month swap check. |
| Reconcile | Greedy amount matching, tolerance, label synonyms, duplicates, date swaps, party and obligation matching, the three red-flag phases, counts and the agreement score, document-level totals with missing sides. |
| Redaction | Emails, SSN-like numbers, phones, long digit runs (but not amounts or dates), labelled IDs, addresses, city-state-ZIP lines, tagged spans, numbered placeholders, restoring answers, and what is described to the person. |
| Router | Every call records source, latency, bytes and state; on-device calls report 0 bytes; the router flags a call that ran on the wrong side; the kill switch and offline checks do not attempt a request; backoff and retry-only-when-retryable. |
| Session pipeline | The acceptance scenarios with a fake backend: offline Pass A, then reconnect and consent, then Pass B; a page is never read twice; consent plans cannot be forged; retry reuses the approved payload; a non-JSON answer becomes a readable error on one page; stale work from an earlier document is ignored; cloud-only mode is marked unverified. |
| Digest and prompts | What the questions step sends; prompts never mention device or cloud; disagreement wording. |
| Saving | Only structured fields are written; redaction empties parties and scrubs strings; size and page caps; reading a saved document back. |
| Firebase config files | `firestore.rules` allows exactly the keys the app writes (and requires them all), uses the same format version and page cap, and is owner-only; the Remote Config template has exactly the four parameters and its defaults resolve to the in-app defaults; `firebase.json` hosts `dist` and never allows framing. |
| Interface rules | Text and status colours reach WCAG AA (4.5:1) in both themes; the automatic dark theme and the manual one define the same colours; no source file writes HTML from a string. |
| Dependencies | pdf.js and zod stay at or above the versions that fixed security advisories. |
| Other | Lens geometry, file sniffing (a `.pdf` name that is not a PDF), Chrome version detection, payload sizing. |

`npm run check:dist` (also run in CI after the build) fails if the development mock appears in `dist/`, if an App Check debug token from the environment appears in `dist/`, if a source map is published, or if the three samples are missing.

## By hand: the acceptance checks

Do these in Chrome 139+ on desktop with `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` set to Enabled, the on-device model downloaded, and a Firebase project configured.

1. **Offline, on device.** Load the app, then turn Wi-Fi off. Click the *Medical bill* sample (samples are prefetched while the page is idle, so it still opens). Expect a full Pass A result, an "unverified" state, and an Inference HUD that says *on this device* with **0 bytes out**.
2. **Reconnect, consent, Pass B.** Turn Wi-Fi back on. *Get a second opinion*, check the consent sheet (exact image or redacted text, size, model), tap Send. Expect Pass B to run and the page to show Agree, Disagree and One model only groups. Check the samples: in at least one the models should read some field differently. This is not guaranteed, and nothing in the app forces it. If no sample produces a Disagree, say so.
3. **Cloud error.** In the Firebase console set `cloud_pass_enabled` to `false` and publish (or block the request in DevTools). Expect Pass A to stay visible and the cloud steps to explain why they are off or to retry with backoff.
4. **Judge Mode in a fresh Chrome profile.** Open `/#/judge`. Expect the browser checks, the flag instructions, the Firebase status and a one-click sample run.
5. **Redaction.** In the consent sheet choose redacted text. Expect numbered placeholders instead of names, addresses, phones and ID-like numbers. Then confirm the answers show the real names again, on your device.
6. **Save.** Sign in (guest is fine), save a result, reload, open *Saved*, delete it. In the Firebase console confirm that the document holds no image data.

## What was verified in the build environment

Headless Chromium 157 with the development mock (`?mock=1`, scripted answers that are not model output):

- Every screen and state in light, dark and phone width: home, read, consent (image and text), running, reconciled, offline with second opinion pending then completing after reconnecting, cloud error with the 2/4/8 second backoff and the final error card, questions flow, Judge Mode, setup screen, saved list (empty).
- Page-by-page PDF rasterizing with pdf.js 6 on a 3-page image PDF and a 2-page text PDF; a file named `.pdf` that is not a PDF shows a readable error.
- The unmocked app in headless Chrome: Judge Mode reads the real `LanguageModel.availability()` (it said `downloadable`), and the setup screen shows when Firebase is not configured.
- The production bundle contains no mock code and no debug token.
- Playwright offline mode: after the page loads, going offline leaves the app working (samples, fonts and the PDF engine are fetched while idle).

## Not verified

- **Real on-device inference.** The sandbox's Chrome exposes the Prompt API but cannot download Gemini Nano, so Pass A on a real model, the `responseConstraint` behaviour and real output quality have not been seen. The first real run is yours.
- **Live Firebase.** AI Logic calls (cloud and hybrid), App Check (debug and reCAPTCHA Enterprise), anonymous and Google sign-in, Firestore reads and writes, Remote Config fetch, and Hosting have not been run against a project.
- **Firestore rules in the emulator.** The rules are checked by tests that compare their key list and limits with the code. They have not been run through `firebase emulators:exec` or a rules unit test.
- **The Content-Security-Policy** has not been tried against live services, which is why it ships as report-only.
- **Whether the models disagree on the samples.** Unknown by design.
- **Real documents, other browsers, real phones, screen readers.** Not tried. Layout was checked at phone width in a desktop browser. Focus styles and colour contrast exist and contrast is tested; a full accessibility audit has not been done.
