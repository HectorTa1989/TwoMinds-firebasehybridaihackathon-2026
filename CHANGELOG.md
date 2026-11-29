# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-11-28

First release, for the #BuildHybridAI 2026 hackathon.

### Added

- Drop in a JPEG, PNG or PDF. PDFs are rasterized to one PNG per page in the browser with pdf.js, one page at a time.
- Pass A on the device (`ONLY_ON_DEVICE`) with a structured schema: document type, parties, amounts, dates, obligations, red flags (each with its quote) and a plain summary.
- Consent sheet showing the exact payload: the page image with drag-to-cover, or redacted text with numbered placeholders restored locally. Nothing is sent without a tap.
- Pass B in the cloud (`ONLY_IN_CLOUD`) with the same prompt, schema and page.
- Field-by-field reconcile with Agree, Disagree and One model only, an agreement score per page and per document, and a lens graphic that draws the score.
- Second, separately approved request that writes questions to ask and a one-page summary, on the cloud or on the device.
- Inference HUD: source, latency and bytes that left the device for every call; the router flags any call that ran on the wrong side.
- Designed states for no model, downloading, offline (second opinion pending), cloud error with backoff and retry, and the kill switch.
- Anonymous sign-in with upgrade to Google; saving structured results to Firestore with owner-only rules; delete one or all.
- Remote Config: `disagreement_tolerance`, `prompt_version`, `cloud_model`, `cloud_pass_enabled`.
- App Check: debug provider in development, reCAPTCHA Enterprise in production.
- Judge Mode with browser checks, flag instructions, Firebase status and a one-click sample run.
- Three synthetic, watermarked sample documents with deliberately ambiguous details.
- Light and dark themes, phone layout, reduced-motion support, keyboard focus styles, and an automated contrast check.
- Apache-2.0 license, README, architecture, testing and demo-script docs, CI workflow, Firebase Hosting config.

### Security

- pdf.js is 6.5.x (older 5.x releases had an advisory for script execution when opening a malicious PDF), zod is 4.6.x (memory exhaustion on oversized collections) and Vitest is 5.x. `npm audit` reports 0 vulnerabilities. A test keeps the pdf.js and zod floors.
- The App Check debug token can no longer reach a production bundle: `src/main.ts` names each environment variable instead of passing all of `import.meta.env`, and `npm run check:dist` fails if a token value from the environment is found in `dist/`.

### Notes

- The Content-Security-Policy is report-only until it has been checked against a live project.
- Not verified in the build environment: real on-device inference, live Firebase services and the Firestore emulator. See `docs/TESTING.md`.
