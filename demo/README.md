# TwoMinds demo video

[`twominds-demo.mp4`](twominds-demo.mp4) is an English-narrated, 1080p walkthrough of the app's development mock mode. The medical bill and model answers are synthetic. The video shows the on-device read, inference HUD, payload consent, field comparison, separately approved questions step, and final summary.

[`twominds-live-firebase-demo.mp4`](twominds-live-firebase-demo.mp4) is the submission-ready English walkthrough from a live Firebase AI Logic cloud request. It uses the synthetic medical-bill image, labels the result cloud-only and unverified by a second model, and shows the live HUD count: zero device calls, one cloud call, and about 773 KB sent. It does not use mock results or claim an on-device pass.

To regenerate it, install the app dependencies, start Vite with `node node_modules/vite/bin/vite.js --config demo/vite.config.mjs`, then run `node demo/video/capture.mjs` and `python demo/video/render.py`. The capture config substitutes PDF and font imports because the walkthrough only uses a bundled PNG sample. Rendering needs Playwright, Chrome, Pillow, edge-tts, FFmpeg, and FFprobe. The capture script currently imports Playwright from the sibling Deadzone project; adjust that import if running elsewhere.
