const fs = require('fs');
const path = require('path');

const { parseAlsFile, extractChordCutTimes } = require('../parsers/alsParser');
const { parseSampleFilename, analyzeWavFile } = require('../parsers/audioAnalyzer');
const { loadCatalog, pickClipsForSample } = require('../media/animeFetcher');

const AUDIO_EXTENSIONS = new Set(['.wav', '.mp3', '.flac', '.ogg', '.m4a']);

/**
 * Finds a user supplied song for a template. A file named after the preset id in the demos root
 * wins, then the first audio file in a folder named after the preset id. The studio analyses the
 * audio in the browser, so any format the upload path accepts works here too.
 */
function findTemplateAudio(demosDir, presetId) {
  if (!demosDir) return null;
  const safeId = String(presetId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) return null;

  const audioFiles = (dir) => {
    try {
      return fs.readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b));
    } catch {
      return [];
    }
  };

  const direct = audioFiles(demosDir).find((name) => path.parse(name).name === safeId);
  if (direct) {
    return {
      filename: direct,
      url: `/presets/demos/${encodeURIComponent(direct)}`
    };
  }

  const nested = audioFiles(path.join(demosDir, safeId))[0];
  if (nested) {
    return {
      filename: nested,
      url: `/presets/demos/${encodeURIComponent(safeId)}/${encodeURIComponent(nested)}`
    };
  }

  return null;
}

/**
 * Resolves built-in starter and demo project payloads without requiring an Express server.
 */
function createStarterService({ presetsDir, demosDir }) {
  let cachedStarterProject = null;

  function getMeadowsProject() {
    const wavName = '#1 - meadows - bmaj - 132bpm.wav';
    const alsName = '#1 - meadows - bmaj - 132bpm.als';
    const wavPath = path.join(presetsDir, wavName);
    const alsPath = path.join(presetsDir, alsName);

    if (!fs.existsSync(wavPath)) return null;
    if (cachedStarterProject) return cachedStarterProject;

    const meta = parseSampleFilename(wavName);
    const wavAnalysis = analyzeWavFile(wavPath, meta.bpm);
    let midiData = { sourceType: 'audio-fallback', bpm: meta.bpm, tracks: [] };

    if (fs.existsSync(alsPath)) {
      midiData = parseAlsFile(alsPath, meta.bpm);
    }
    if (!midiData.tracks || midiData.tracks.length === 0) {
      midiData.tracks = [
        {
          id: 'fallback_0',
          name: 'Audio Transcribed',
          noteCount: wavAnalysis.fallbackNotes.length,
          startBar: 1,
          endBar: Math.ceil((wavAnalysis.duration * (meta.bpm / 60)) / 4),
          defaultSelected: true,
          notes: wavAnalysis.fallbackNotes
        }
      ];
    }

    const effectiveStarterBpm = midiData.bpm || meta.bpm;
    const chordCutTimes = extractChordCutTimes(
      midiData.tracks,
      wavAnalysis.dropTime,
      effectiveStarterBpm,
      wavAnalysis.duration
    );

    cachedStarterProject = {
      id: 'starter_meadows',
      brand: 'aesttc',
      sampleNumber: meta.sampleNumber || '',
      title: (meta.title || 'starter').toLowerCase(),
      key: (meta.key || '').toLowerCase(),
      bpm: effectiveStarterBpm,
      audioUrl: `/presets/meadows/${encodeURIComponent(wavName)}`,
      duration: wavAnalysis.duration,
      dropBar: wavAnalysis.dropBar,
      dropTime: wavAnalysis.dropTime,
      peaks: wavAnalysis.peaks,
      sourceType: midiData.sourceType,
      tracks: midiData.tracks,
      chordCutTimes,
      impactTimes: wavAnalysis.impactTimes || [wavAnalysis.dropTime]
    };
    return cachedStarterProject;
  }

  function getStarterPayload(requestedPresetRaw = 'constellations') {
    const requestedPreset = String(requestedPresetRaw || 'constellations').trim();

    if (requestedPreset === 'new_blank' || requestedPreset === 'blank') {
      return {
        status: 200,
        body: {
          project: null,
          starterAudio: null,
          clips: [],
          recommendedClips: []
        }
      };
    }

    const catalog = loadCatalog();

    if (requestedPreset !== 'constellations') {
      const starterAudio = findTemplateAudio(demosDir, requestedPreset);
      const searchText = starterAudio ? parseSampleFilename(starterAudio.filename).title : requestedPreset;
      const matched = pickClipsForSample(catalog, searchText || requestedPreset);
      return {
        status: 200,
        body: {
          project: null,
          starterAudio,
          clips: catalog,
          recommendedClips: matched.slice(0, 6)
        }
      };
    }

    const project = getMeadowsProject();
    if (!project) {
      return {
        status: 404,
        body: { error: 'Starter sample not found' }
      };
    }

    const matchedClips = pickClipsForSample(catalog, project.title);
    return {
      status: 200,
      body: {
        project,
        starterAudio: null,
        clips: catalog,
        recommendedClips: matchedClips.slice(0, 6)
      }
    };
  }

  return { getStarterPayload };
}

module.exports = { createStarterService, findTemplateAudio };
