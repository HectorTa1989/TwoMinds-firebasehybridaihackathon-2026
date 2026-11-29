# Demo script (3:00)

The video must show **real** model output. TwoMinds never forces or invents a disagreement, and neither should the video. If the two models agree on a sample, say so, and move on to another sample. Record what actually happens.

## Before you record

- [ ] Chrome 139 or newer on desktop, with `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` set to Enabled, and the on-device model already downloaded. Judge Mode (`/#/judge`) should show every check as Yes.
- [ ] `.env.local` has your Firebase web config. App Check is registered (debug token for local, reCAPTCHA Enterprise for the hosted demo). Remote Config is published with `cloud_pass_enabled = true`.
- [ ] Use the bundled **synthetic** samples only. Never film a real person's document.
- [ ] Open the Inference HUD (click its bar) so the "0 bytes out" line is visible for the whole video.
- [ ] Do one dry run first and note which sample produced a Disagree. Do not assume which one will.
- [ ] Screen at 1080p, browser zoom 110–125%, notifications off.

## Shot list

| Time | On screen | Say (adapt to what you see) |
| --- | --- | --- |
| 0:00–0:15 | Home page with the lens. | "Medical bills, leases and insurance letters are hard to read, and one wrong number matters. TwoMinds reads a document with two models and shows you exactly where they disagree." |
| 0:15–0:50 | Turn **Wi-Fi off**. Open the sample medical bill. Pass A fills in on its own. Point at the HUD. | "Wi-Fi is off. A small model on this device reads the page. The HUD says on this device, zero bytes out. Every amount and date carries the quote it came from. Nothing here is verified yet, and the app says so." |
| 0:50–1:20 | Turn **Wi-Fi on**. Tap *Get a second opinion*. In the consent sheet, drag a cover over the patient name, then show the redacted-text option and its placeholders. Tap **Send**. | "Nothing leaves the device until I tap Send. This sheet shows the exact picture, the exact size and the model name. I can cover anything I would rather not share, or send redacted text with placeholders that are swapped back on this device." |
| 1:20–2:00 | The reconcile view. Show the lens and the agreement score. Open one **Disagree** card if there is one: both values and both quotes side by side. Open one **One model only** card. | Narrate what actually appears. For a Disagree: "The two models read this amount differently. Here are both values and both quotes. This is worth double-checking against the original. It does not mean either one is wrong." If nothing disagrees: "On this sample the two readings match, which is also useful to know. Let me try the lease." |
| 2:00–2:30 | *Write questions and a summary*. Show the second consent sheet (it sends only the list of differences, not the page). Send. Copy the questions. | "A second, separate request turns the differences into questions I can ask the billing office, plus a plain-language summary I can copy. It says it is not legal, medical or financial advice." |
| 2:30–2:50 | In the Firebase console, set `cloud_pass_enabled` to false and publish. Return to the tab. Cloud steps show as off while the on-device reading still works. | "A Remote Config kill switch turns off every cloud call without a deploy. Reading on the device keeps working." |
| 2:50–3:00 | Judge Mode page, then the repo. | "Firebase AI Logic hybrid inference, App Check, Auth, Firestore, Remote Config and Hosting. Open source, Apache-2.0." |

## If something goes wrong on camera

- **No Disagree appears.** Say so. Try the lease or the insurance letter. Do not edit the output or re-run until you get one without saying that you did.
- **Cloud error or quota.** This is a designed state: Pass A stays visible, retries back off, and *Try again with the same content* resends the content you already approved. Show it; it is part of the story.
- **On-device model not ready.** The app shows download progress and offers cloud-only with an "unverified by a second model" badge. Wait for the download before recording the main take.

## Acceptance checks to show or mention

1. With Wi-Fi off, a sample yields a full Pass A result and the HUD shows on-device with 0 bytes sent.
2. After reconnecting and consenting, Pass B runs. A field that the two models really read differently is shown as Disagree. (If none does on a given take, the video says so.)
3. Judge Mode works in a fresh Chrome profile.
