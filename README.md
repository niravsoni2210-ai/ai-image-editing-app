# Edit Studio

AI photo and video editor for Android. React + TypeScript inside Capacitor, with a small Java plugin for gallery saving, sharing, the encrypted API key and files shared from other apps.

- `src/engine/`: rendering, masks, healing, AI requests, video timeline and export
- `src/engine/story.ts`: idea to video (script, voice, pictures, footage, music, assembly on the timeline)
- `src/ui/`: screens
- `android/app/src/main/java/com/twishiv/editstudio/`: native plugin
- `tests/`: unit tests (`npm test`) and phone-size browser tests (`npm run e2e`, needs Playwright and ffmpeg)

Build: `npm install`, `npm run sync`, then `cd android && ./gradlew assembleRelease`.

Release signing reads `android/signing.properties` and `android/edit-studio.keystore`. Both are ignored by git and must never be committed. Without that keystore, an update cannot be installed over an existing copy of the app.

All AI requests go straight from the phone to Google with the owner's key. Everything else runs on the phone.

`prototype/` is the first web-only trial, kept for reference. To run it, it also needs `models/selfie_multiclass_256x256.tflite` (a copy is in `public/models/`) and the `@mediapipe/tasks-vision` package files in `vendor/tasks-vision/`.
