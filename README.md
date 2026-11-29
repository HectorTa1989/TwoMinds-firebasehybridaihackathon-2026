# TwoMinds

**Two models read your document. You see exactly where they disagree.**

TwoMinds explains confusing paperwork (medical bills, leases, insurance letters, visa letters). A small model on your device reads the page first, privately. A larger cloud model reads the same page only after you review what would leave your device and tap Send. Then TwoMinds compares the two readings field by field and marks every difference, so you know which numbers and dates to check against the original.

A disagreement is a signal, not a verdict. The app never says either model is wrong. It says a field is **worth double-checking**.

> TwoMinds is not legal, medical or financial advice, and the app says so on every screen.

Built for the [#BuildHybridAI 2026](https://firebasehybridaihackathon.devpost.com/) hackathon with Firebase AI Logic hybrid inference. Apache-2.0, free to use.

## What it does

1. **Drop in a document.** A JPEG, a PNG or a PDF. PDFs are turned into one PNG per page in your browser with pdf.js, one page at a time.
2. **Pass A runs on your device** (`ONLY_ON_DEVICE`) and returns structured JSON for each page: document type, parties, amounts, dates, obligations, red flags, and a plain summary. Every amount, date and flag carries the exact quote it came from.
3. **A consent sheet shows what would leave your device**: the exact page image, or redacted text. You can cover parts of the image, or switch to redacted text. A toggle hides names, addresses and ID-like numbers first. Nothing is sent without an explicit tap.
4. **Pass B runs in the cloud** (`ONLY_IN_CLOUD`) with the same prompt, the same schema and the same page.
5. **Reconcile.** Amounts and dates are normalised, then compared field by field. Each field is labelled **Agree** (green), **Disagree** (amber, with both values and both quotes side by side) or **One model only** (blue). You get an agreement score per page and per document.
6. **A second request, approved separately,** turns the disagreements and red flags into "Questions to ask the biller / landlord / insurer" and a one-page plain-language summary you can copy. It can go to the cloud model (after you review it) or be written on your device with 0 bytes sent.
7. **Optionally save the structured results** (never the file) to your account. You start as an anonymous guest and can upgrade to Google.

An **Inference HUD** at the bottom of every screen shows, for every AI call, where it ran (on this device or in the cloud), how long it took and how many bytes left the device. On-device calls always show 0.

### When something is missing

| Situation | What you see |
| --- | --- |
| No on-device model, or still downloading | Download progress, plus the option to use the cloud only, marked **unverified by a second model**. |
| Offline | Pass A only, then a **second opinion pending** state. After you reconnect and consent, Pass B completes. |
| Cloud error or quota | Pass A stays visible. Retries use backoff (about 2, 4 and 8 seconds), then offer a manual retry with the same approved content. |
| Cloud pass switched off (Remote Config kill switch) | Reading on the device keeps working. The cloud steps explain why they are off. |

## Try it

### Judge Mode (fresh Chrome profile)

Open `/#/judge`. It checks the browser, checks `LanguageModel.availability()`, explains the Chrome flag, shows the Firebase and Remote Config status, and has a one-click run on the bundled samples.

You need **Chrome 139 or newer on desktop**, with this flag set to **Enabled** (then relaunch):

```
chrome://flags/#prompt-api-for-gemini-nano-multimodal-input
```

Chrome only lets a page start the model download from a click, so use the button on the Judge page or the app's own download button. The first download is large and takes a while.

### Run it yourself

```bash
npm ci
cp .env.example .env.local      # fill in your Firebase web app config (see below)
npm run dev                     # http://localhost:5175
```

Other commands:

```bash
npm run typecheck   # strict TypeScript
npm test            # Vitest
npm run build       # production build into dist/
npm run verify      # typecheck + tests + build + dist check, in that order
```

## Firebase setup

TwoMinds needs one Firebase project with a web app. Everything below is done in the Firebase console, except the deploy.

1. **AI Logic.** Turn on Firebase AI Logic and choose the Gemini Developer API. Check the current free-tier limits for the model you use.
2. **App Check.** Register the web app with **reCAPTCHA Enterprise** and put the site key in `VITE_RECAPTCHA_SITE_KEY`. Enforce App Check for AI Logic and Firestore. For local development, run the app once, copy the debug token the SDK prints to the browser console, and register it under *App Check → Apps → Manage debug tokens*. Put it in `.env.local` as `VITE_APPCHECK_DEBUG_TOKEN` if you want to keep it between sessions. **Never commit it.** `.env*` is git-ignored, and the production build ignores this variable on purpose (a test and `npm run check:dist` verify that).
3. **Authentication.** Enable **Anonymous** and **Google** sign-in. Add your hosting domain to the authorized domains.
4. **Firestore.** Create the database, then deploy the rules: `firebase deploy --only firestore`. The rules allow only the owner to read, create and delete documents under `users/{uid}/analyses`, accept only the exact keys the app writes, and make saved documents immutable.
5. **Remote Config.** Publish the template: `firebase deploy --only remoteconfig`. It defines four parameters:

   | Parameter | Meaning | Default |
   | --- | --- | --- |
   | `disagreement_tolerance` | Largest difference between two readings of an amount, in currency units, that still counts as the same. | `0.01` |
   | `prompt_version` | Extraction prompt both models receive (`v1` or `v2`). | `v1` |
   | `cloud_model` | Model name for the cloud reading and the questions step. | `gemini-3.5-flash-lite` |
   | `cloud_pass_enabled` | Kill switch for every cloud call. | `true` |

6. **Hosting.** `cp .firebaserc.example .firebaserc`, set your project id, then:

   ```bash
   npm run build
   npm run check:dist
   firebase deploy --only hosting
   ```

   `firebase.json` sets caching and security headers. The Content-Security-Policy is shipped as **report-only** because it could not be tried against a live project here. Deploy, open the browser console, and if there are no violations, rename the header to `Content-Security-Policy` in `firebase.json`.

## Privacy: what leaves your device

- **Pass A never leaves it.** The on-device model runs in your browser. The HUD shows 0 bytes for these calls.
- **Pass B and the questions step send only what the consent sheet shows**, only after you tap Send, and only to Firebase AI Logic. The sheet lists the exact bytes and the model name.
- **Redaction** replaces names, addresses, emails, phone numbers and ID-like numbers with numbered placeholders such as `[NAME 1]`. The answers come back with the placeholders and are swapped back **on your device**. Pattern rules catch most of it. Names and street addresses that no pattern catches are found only when the on-device model tags them. Nothing can catch everything, so read the preview before you send.
- **Saving stores structured results only**: amounts, dates, quotes, summaries, questions. Never the photo, the PDF or any page image. You can delete one result or everything from the Saved page.
- The consent sheet's byte count is an estimate of the request payload (text plus base64 image). It leaves out network framing.

## Honest limits

- **Disagreement is not guaranteed.** On a given document the two models may agree on everything. The samples are built with real ambiguity, but the app never fakes or forces a Disagree, and nothing in the code knows what the samples should produce.
- **Text mode is a weaker second reading.** When you send redacted text instead of the image, the text was transcribed by the on-device model, so a misreading there is shared by both models. The consent sheet says so.
- **Saving needs every page read on the device.** A document read in cloud-only mode cannot be saved.
- **Google sign-in does not merge guest history.** If you sign in to an account that already exists, results saved as a guest stay with the guest session.
- **Questions need both passes.** They are generated from the disagreements and red flags.
- **Chrome desktop only** for on-device reading (Prompt API with image input). Other browsers can still use the cloud-only path.
- Small on-device models misread photos, especially blurry or skewed ones. That is part of what this app surfaces.
- See [docs/TESTING.md](docs/TESTING.md) for exactly what has and has not been tested.

## Samples

`public/samples/` holds three clearly labelled **synthetic** documents (a medical bill, a lease and an insurance letter). Every name, number and date is invented, and each page says so twice. Each has hard-to-read details on purpose: a smudged digit and a repeated line item, a rent amount crossed out and rewritten by hand, a coffee-stained total. See [docs/SAMPLES.md](docs/SAMPLES.md).

## Project layout

```
src/core/     pure logic with tests: schemas, reconcile, redaction, prompts, backoff, save format
src/ai/       the router (one place that picks the side and records every call) and the Firebase backend
src/state/    the session pipeline: read, consent plans, Pass B, questions, save input
src/pdf/      file sniffing, image encoding, pdf.js rasterizing
src/ui/       the interface, the consent sheets, the HUD, Judge Mode
src/mock/     development-only mock backend (never in the production build)
public/samples/   the three synthetic sample documents
docs/         architecture, testing, demo script, samples
```

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The 3-minute demo script is in [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).

## License

Apache-2.0. See [LICENSE](LICENSE) and [CHANGELOG.md](CHANGELOG.md). Report security issues as described in [SECURITY.md](SECURITY.md).
