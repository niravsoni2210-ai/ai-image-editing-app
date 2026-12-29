# Edit Studio

AI photo and video editor for Android. React + TypeScript inside Capacitor, with a small Java plugin for gallery saving, sharing, the encrypted API key and files shared from other apps.

- `src/engine/`: rendering, masks, healing, AI requests, video timeline and export
- `src/engine/story.ts`: idea to video (script, voice, pictures, footage, music, assembly on the timeline); `own.ts` holds pasted scripts and adverts; `formats.ts` holds reels and dramas, `dub.ts` fits a fixed voice to filmed lips
- `src/ui/`: screens. `icons.tsx` holds the app's own two-tone icons, `Art.tsx` the logo and home pictures
- `src/look.ts`: which colours a screen has; `src/styles.css` opens with the colours themselves
- `android/app/src/main/java/com/twishiv/editstudio/`: native plugin
- `tests/`: unit tests (`npm test`) and phone-size browser tests (`npm run e2e`, needs Playwright and ffmpeg)

## What it does

The home screen has three ways to start, each with its own colour that stays with it everywhere: pink for photos, blue for videos, yellow for AI. Below them are your last projects and four common tools; the bar at the bottom opens all projects and all tools. The app is light or dark like the phone, or as chosen in Settings. The editors are always plain grey, so the colours of a picture are judged fairly. Each editor shows its most used tools, with the others under More. Google AI is connected once, the first time an AI tool is used.

Everything except the AI tools works with no internet and no key. When AI cannot be used, the app opens on the ordinary tools.

- **Photos**: edit one named part with AI (hair, clothes, a tapped object), light and colour, looks and colour tables (LUT), curves, heal and touch-ups, reshape, automatic make-up and face shaping, RAW camera files, lens blur, perspective, backdrop removal and new scenes, AI expand, AI restyle, text, stickers, ready designs, frames, collage and batch editing.
- **Video**: trim, split, speed curves, smooth slow motion (new in-between frames), freeze, reverse, steady, 39 effects (on a whole clip or only a part), 12 transitions, keyframes, green screen, person cut-out, overlays with blend modes and masks, text that follows an object, beat markers, pause removal, styles and an editing assistant (Ask AI).
- **Sound**: several tracks, voice recording, sound effects, voice changer, noise reduction, even loudness, read aloud, eight built-in tunes made on the phone and AI music.
- **Templates**: eight ready videos with words, music and cuts on the beat, and any video of your own saved as a template to fill with other photos and clips.
- **Talking presenter**: an invented person says the typed words. It never takes a photo, so nobody real can be made to speak. Longer texts become several clips with one chosen voice throughout.
- **Captions**: automatic, styled, word highlight, bulk edit, translation, two languages, and .srt files in and out. Without AI: type the words and tap along while the video plays, or let the phone place them by the pauses. If one is late or early, put it right and the ones around it follow.
- **Create from an idea**: script, voice, pictures or footage and music, opened in the editor.
- **Reels**: eight kinds, with a big opening title, fast cuts, word-by-word captions, a built-in tune, post text with hashtags, and suggested ideas.
- **Short dramas**: eight kinds, up to a minute and a half. An invented cast with fixed faces and voices, dialogue, pictures or acted scenes, and next episodes that continue the story.
- **Storyboard**: see every picture before voices and clips are paid for. Change one with words, make a new one, use your own photo, or bring the last one back.
- **Your own script**: paste it and every word is spoken as written. Names, feelings and directions are recognised; the AI only plans the pictures (`own.ts`).
- **Product advert**: up to five photos of what you sell and the facts you type. It ends on your own untouched photo with name, offer and what to do.
- **All in one go**: idea to finished video for one price shown first. If the script turns out dearer, it stops and asks.
- **Photo to video**: one photo, eight styles, four of them free and without internet (`fromphoto.ts`).
- **Long video to shorts**: finds the best parts of a talk of up to an hour and a half, keeps the frame on the speaker, adds a title and word-by-word captions, and saves them all in one go. Without AI, the phone can pick lively stretches by their sound instead; those have no captions.
- **Film yourself**: the camera with your script scrolling next to it, several takes, straight into the editor. Takes are kept if the app closes.
- **Auto edit**: for a video of somebody talking. Adds captions, pictures of what is said, zooms, sounds and quiet music. The plan and the price are shown before the pictures are made.
- **Eye contact**: turns the eyes of someone who reads beside the camera towards it, on the phone.
- **Voice and music apart**: keep only the voice or only the rest of a sound, on the phone.
- **Picture from words**: a new picture from a description, with up to two photos as a guide.
- **Speak instead of typing**: say what you want, in any language, wherever the AI takes a description. The words appear in the box first, so they can be corrected.
- **Wrong words in captions**: the AI points out words that were probably heard wrong. You choose which to correct.
- **Second photo**: put on the clothes, add the product or copy the style from another photo.
- **HDR video**: colours of HDR10 and HLG clips are corrected instead of washed out.
- **Moving text**: its own way in, way out and loop, each with its own time. Big key words: the important words of a title or caption are picked on the phone, made larger and arrive one after another.
- **45 sound effects**, worked out on the phone, in five groups.
- **Kits**: the colours, title style, caption style, look and music of one video, used on the next with one tap.
- **Find and replace** in captions, and in titles too when asked. The timing stays.
- **For you**: improvements that fit the open photo, each shown small first. On the phone, free.
- **Remove people behind, remove reflections**: one tap with AI. The people the photo is about keep their own pixels when others are taken out.
- **Sharing**: after saving, one tap sends the photo, video or set of pictures to Instagram, WhatsApp, Facebook, YouTube and other apps on the phone, with your text. Nothing is posted until you say so in that app.
- **Best of similar photos**: puts photos of the same thing together and marks the sharpest with open eyes. Nothing is deleted.
- **Saved people**: an invented character with a fixed face and voice can play in other dramas.
- **Cut by words**: strike words or "um" sounds out of the text and they leave the video too. Also speaks a video in another language, with an invented voice for each speaker.
- **For reels**: keep the person in view in any shape, pulse, flash or shake on the beat, and a guide that shows where app buttons cover the picture.
- **Hide faces**: covers every face in a video or photo, also turned away or in something placed on top, or any spot you choose, with squares, blur or a solid shape that follows along. Done on the phone.
- **Several cameras**: two to four recordings of the same scene are lined up by their sound, music included. Tap a camera to cut to it, or let the app switch in the pauses.
- **Best moments**: picks the sharp, lively parts and the faces from many photos and clips and cuts them to music, on the phone.
- **Change a clip with words**: remove or add something, or change the style of up to ten seconds of a clip. The price is shown first, and the original stays.
- **Swipe post**: up to twenty numbered pictures with words, or one wide photo over several pages.
- **Balance all sound, versions and alignment lines**: speech on top in one tap, states of a project to come back to, and lines that show what is in line.
- **Projects**: autosave, backup and restore, brand kit and own fonts.

RAW: Canon's compact format (C-RAW), Sigma and damaged files open as the full-size picture the camera stored in them; other RAW files are developed from the sensor data.

Limits: smooth slow motion works on up to 60 seconds of footage at a time, the person cut-out and eye contact on up to 5 minutes. Eye contact leaves blinks, far glances and turned heads as they were filmed, and needs a face that fills a good part of the picture.

Titles, stickers, pictures and sounds move with the clip they start on. This can be turned off under Shape.

Build: `npm install`, `npm run sync`, then `cd android && ./gradlew assembleRelease`.

Release signing reads `android/signing.properties` and `android/edit-studio.keystore`. Both are ignored by git and must never be committed. Without that keystore, an update cannot be installed over an existing copy of the app.

All AI requests go straight from the phone to Google with the owner's key. Everything else runs on the phone.

`prototype/` is the first web-only trial, kept for reference. To run it, it also needs `models/selfie_multiclass_256x256.tflite` (a copy is in `public/models/`) and the `@mediapipe/tasks-vision` package files in `vendor/tasks-vision/`.

## Third-party files

- `public/raw/`: [LibRaw](https://www.libraw.org) (LGPL 2.1 or CDDL 1.0), unchanged, compiled to WebAssembly by [libraw-wasm](https://github.com/ybouane/LibRaw-Wasm) 1.1.0 (ISC). It is a separate file and can be replaced by another build. Later versions need shared memory, which Android's WebView does not have.
- `public/models/vocals.fp16.onnx`: the voice half of [Spleeter](https://github.com/deezer/spleeter) 2stems by Deezer (MIT), converted to ONNX by [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache 2.0). It runs on [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT).
- `public/models/face_landmarker.task`: Google MediaPipe face model (Apache 2.0).
