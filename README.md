# SampleVis

[![tests](https://github.com/finnkolja-byte/samplevis/actions/workflows/test.yml/badge.svg)](https://github.com/finnkolja-byte/samplevis/actions/workflows/test.yml)

Turn audio samples, Ableton Live sets, and MIDI files into music visuals for social media. SampleVis is a browser and desktop studio that pairs WebGL fragment shaders with Canvas 2D overlays, syncs them to your track, and exports finished 9:16, 16:9, or 1:1 MP4s without leaving the app.

**Try it live: [samplevis.app](https://samplevis.app)**. The hosted edition adds accounts, cloud presets, and a community gallery. This repository is the standalone edition, which runs the studio on your machine with no account.

![SampleVis studio showing the Constellations preset with a demo track loaded](docs/screenshots/studio.png)

## Features

- **Three-box preset engine.** Each preset is portable JSON with a WebGL fragment shader (`shaderBox`), a 60 fps Canvas 2D overlay (`frontUiBox` with `initScript` and `drawScript`), and a control schema (`controlsBox`) that generates the inspector. Presets apply to any track.
- **Audio, MIDI, and Ableton analysis.** Drop in `.wav` or `.mp3` audio alongside a `.mid` file or an Ableton Live Set (`.als`). The studio decompresses `.als` projects in memory with `DecompressionStream`, extracts chords, key, tempo, structural sections, drops, and note data for piano rolls and note-triggered motion.
- **Lyrics and vocal sync.** Transcribe vocals in the browser with Whisper, or paste lyrics and align them to the vocal, then edit words and phrase grouping on the timeline.
- **Video clips.** Fetch reference clips or upload your own, cut them on chords, bars, impacts, or custom cues, and adjust trim, speed, and playlist order.
- **Audio trim.** Trim an uploaded sample directly on the waveform, with range handles and WAV slicing.
- **In-browser export.** Render a 60 fps H.264 MP4 at 1080×1920, 1920×1080, or 1080×1080 with WebCodecs `VideoEncoder` and `AudioEncoder`, muxed with `mp4-muxer`.
- **Design assistant (BYOK).** Connect an OpenCode Go, DeepSeek, OpenRouter, DeepInfra, Gemini, Claude, or OpenAI key, or a custom endpoint, and describe the visual you want. Requests go straight from your browser to your provider.
- **Project bundles.** Save and share `.samplevis.zip` projects containing the preset, media, and timing.

## Architecture

The studio is a static web app served by a thin Node runtime for local development and packaged in Electron for the desktop build.

- `public/index.html` and `public/js/app.js`: studio shell, editor state, and the export flow.
- `public/js/engine/`: WebGL shader background, Canvas 2D overlay, and the 60 fps render loop.
- `public/js/services/`: lyrics alignment, project bundles, preset storage, the design assistant provider, and preview caches.
- `src/parsers/` and `public/js/clientAnalyzer.js`: `.wav`, `.als`, and `.mid` analysis. `.als` files are gunzipped, stripped of plugin state, and parsed as XML.
- `src/media/`: clip fetching, the stream allowlist, and the local stream proxy.
- `electron/`: desktop shell with the `app://` protocol, file associations, and the preset store in `~/Documents/SampleVis/Presets/`.
- WebCodecs `VideoEncoder` and `AudioEncoder` with `mp4-muxer`: write the 60 fps H.264 video and audio into an MP4 in the browser.

Presets are portable `ReelPreset` JSON objects built from three parts:

1. `shaderBox`: a GLSL fragment shader that receives the audio spectrum, amplitude bands, MIDI note impulses, and video textures.
2. `frontUiBox`: two-stage Canvas 2D scripts. `initScript` analyzes the audio and MIDI on load, and `drawScript` runs at 60 fps over the WebGL background.
3. `controlsBox`: a schema that generates sidebar controls and maps them to shader uniforms and overlay state.

Because the contract is data, a preset can move between projects and apply to any song.

## Run It

Requirements:

- Node.js 20 or newer for the local runtime and packaging.
- A Chromium-based browser with WebCodecs for the browser runtime, or the Electron build.

```bash
git clone https://github.com/finnkolja-byte/samplevis.git
cd samplevis
npm install
npm start          # studio at http://localhost:3450
npm run electron   # desktop window
npm run dist       # package an installer with electron-builder
```

`npm start` runs the reference Node and Express runtime in `server.js`, the quickest way to iterate on the studio without packaging. The shipped desktop target is Electron.

Constellations opens with the bundled `meadows` starter track. Daylight Cutout and VHS open without a song: drop your own audio on the studio sample panel, or place it in `data/presets/demos/yuunagi-cutout/` or `data/presets/demos/vhs/` and reload the template. A file named `yuunagi-cutout.wav` or `vhs.mp3` directly in `data/presets/demos/` works too.

Audio, MIDI, and `.als` files are decoded on your machine, and presets and samples are stored on your disk. Some browser features need the network when you use them: Whisper model weights download on first transcription, reference clips are resolved and streamed on demand and cached in the browser, and the design assistant calls the provider you configure.

## Project Layout

```
public/            studio UI, engine, presets, self-hosted fonts
public/fonts/      13 OFL families, latin and latin-ext subsets, plus the Love Is Amour accent
src/parsers/       .wav, .als and .mid parsing
src/media/         clip fetching and the stream proxy
src/presets/       preset validation
electron/          desktop wrapper (app:// protocol, file associations)
tests/             Node-only checks, run with npm test
docs/screenshots/  screenshots used in this README
```

In Electron, presets are written to `~/Documents/SampleVis/Presets/`. The local Node runtime writes them to `data/presets/custom/`.

## Tests

```bash
npm test
```

The suite is plain Node. It covers parser round trips, preset validation, control wiring and options, shader contracts, lyric alignment and regrouping, render telemetry thresholds, dynamic color contrast, audio trimming, and project bundle round trips.

## Fonts

Typography is self-hosted, so the studio makes no third-party font requests. To regenerate the stylesheet and the manifest that the inspector and renderer read:

```bash
npm run fonts:sync
```

## Clips

Clips are links, not files. `data/anime-library.json` records each cut's source URL, and the studio streams it through the local `/api/clips/stream` proxy and caches the bytes in IndexedDB on first play. Nothing is written to `data/anime-clips`, and no footage ships with the app.

If the catalog loses a source URL, `npm run fetch-clips` resolves it again from the origin (metadata only, no downloads).

## License

MIT. See [LICENSE](LICENSE).
