# Security

## Reporting a problem

Open a private security advisory on the repository (Security → Report a vulnerability), or email the maintainers listed in the repository profile. Please do not file public issues for security problems. Include the steps to reproduce and what you saw. There is no bug bounty.

## What the app protects

- **Documents.** The photo or PDF and its page images stay in the browser's memory. They are never written to Firestore or any other storage. The only thing that leaves the device is what the consent sheet shows, after an explicit tap, to Firebase AI Logic.
- **Saved results.** Structured results only, under `users/{uid}/analyses`. `firestore.rules` allows only the owner to read, create and delete, accepts only the exact keys the app writes, and makes saved documents immutable.
- **Credentials.** The Firebase web config values in the build are public by design. They are not secrets. The App Check debug token is a secret: it is read only in development, is git-ignored, and `npm run check:dist` fails if a token from the environment ends up in `dist/`. Never commit a token or a service account.
- **Model output** is untrusted. Every answer is validated with zod, strings are length-capped, and the UI builds elements with `textContent`, never HTML from a model.
- **Dependencies.** The app opens PDFs that strangers made and validates JSON that a model made, so pdf.js (6.2.108 or newer) and zod (4.6.6 or newer) have version floors that a test enforces. `npm audit` reports 0 vulnerabilities at release. One advisory in a Node-only gRPC dependency of the Firebase SDK is cleared with an `overrides` entry; that package is not in the browser bundle.
- **Headers.** `firebase.json` sets `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` and a COOP that allows the sign-in popup. A Content-Security-Policy ships in report-only mode (see the README) until it has been checked against a live project.

## Known limits

- Redaction is best effort. Pattern rules and the on-device model's tags cannot catch every name or address. The consent sheet shows the exact result so the person can check it.
- The bytes-out figure in the HUD is an estimate of the request payload, not a network measurement.
- The app does not stop a person from sending a document that contains someone else's information. The consent sheet is the control.
- A browser extension or a compromised device can read anything the page can.
