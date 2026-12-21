// shared project-state contract for silent clips. app.js owns the DOM and renderer side effects;
// this module owns what a silent project is and which timeline metadata must survive a save/open.
(function () {
  'use strict';

  function clampSensitivity(value) {
    if (typeof window !== 'undefined' && window.impactCuts?.clampSensitivity) {
      try { return window.impactCuts.clampSensitivity(value); } catch { }
    }
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0.5, Math.min(2, n)) : 1;
  }

  function clampDuration(value, fallback = 8) {
    return Math.max(1, Number(value) || fallback);
  }

  function clampBpm(value, fallback = 120) {
    return Math.max(40, Math.min(240, Number(value) || fallback));
  }

  /**
   * The song and everything derived from it go away; identity, timing edits and the drop accent
   * stay so the edit does not move underfoot when the track is removed.
   */
  function convertToSilent(project, { duration, bpm } = {}) {
    if (!project || typeof project !== 'object') return project;
    const next = {
      ...project,
      silent: true,
      sourceType: 'silent',
      audioUrl: null,
      bpm: clampBpm(bpm === undefined ? project.bpm : bpm),
      duration: clampDuration(duration === undefined ? project.duration : duration),
      peaks: [],
      tracks: [],
      sections: [],
      chordTimelineMarkers: [],
      chordCutTimes: []
    };
    // the removed song's analysis must not come back as the default impacts on the next load
    delete next._defaultImpactTimes;
    return next;
  }

  /**
   * The projectMeta document. Keep this shape in sync with applyMeta; the two are the save/open
   * pair, and a field added to one without the other is a silent data loss.
   */
  function buildMeta(project, { aspectRatio = '9:16', selectedTrackIds = null, trackLoopStates = null } = {}) {
    if (!project) return null;
    return {
      brand: project.brand,
      sampleNumber: project.sampleNumber,
      title: project.title,
      key: project.key,
      bpm: project.bpm,
      silent: Boolean(project.silent),
      duration: Number.isFinite(Number(project.duration)) ? Number(project.duration) : null,
      aspectRatio,
      dropBar: Number.isFinite(Number(project.dropBar)) ? Number(project.dropBar) : null,
      dropTime: Number.isFinite(Number(project.dropTime)) ? Number(project.dropTime) : null,
      selectedTrackIds: Array.isArray(selectedTrackIds) ? [...selectedTrackIds] : null,
      trackLoopStates: trackLoopStates && Object.keys(trackLoopStates).length > 0 ? { ...trackLoopStates } : null,
      impactTimes: Array.isArray(project.impactTimes) ? [...project.impactTimes] : null,
      impactTimesEdited: Boolean(project._impactTimesEdited),
      impactSensitivity: clampSensitivity(project.impactSensitivity),
      customCutTimes: Array.isArray(project.customCutTimes) ? [...project.customCutTimes] : null,
      customCues: (project._customCues && typeof project._customCues === 'object')
        ? JSON.parse(JSON.stringify(project._customCues))
        : null
    };
  }

  /**
   * Applies a stored projectMeta over the project the studio opened on (often the starter song).
   * Returns the same project for callers that want to log what changed.
   */
  function applyMeta(project, meta) {
    if (!project || !meta || typeof meta !== 'object') return project;
    if (meta.brand !== undefined) project.brand = meta.brand || '';
    if (meta.sampleNumber !== undefined) project.sampleNumber = meta.sampleNumber || '';
    if (meta.title !== undefined) project.title = meta.title || '';
    if (meta.key !== undefined) project.key = meta.key || '';
    if (Number.isFinite(Number(meta.bpm)) && Number(meta.bpm) > 0) project.bpm = Number(meta.bpm);

    if (meta.silent === true) {
      project.silent = true;
      project.audioUrl = null;
      project.peaks = [];
      project.tracks = [];
      project.sections = [];
      project.chordTimelineMarkers = [];
      project.chordCutTimes = [];
      const savedDuration = Number(meta.duration);
      if (Number.isFinite(savedDuration) && savedDuration > 0) project.duration = savedDuration;
    }

    if (Number.isFinite(Number(meta.dropBar))) project.dropBar = Number(meta.dropBar);
    if (Number.isFinite(Number(meta.dropTime))) project.dropTime = Number(meta.dropTime);
    if (Number.isFinite(Number(meta.impactSensitivity))) {
      project.impactSensitivity = clampSensitivity(meta.impactSensitivity);
    }
    if (Array.isArray(meta.impactTimes)) {
      project.impactTimes = [...meta.impactTimes];
      project._impactTimesEdited = Boolean(meta.impactTimesEdited);
    }
    if (Array.isArray(meta.customCutTimes)) project.customCutTimes = [...meta.customCutTimes];
    if (meta.customCues && typeof meta.customCues === 'object' && !Array.isArray(meta.customCues)) {
      project._customCues = JSON.parse(JSON.stringify(meta.customCues));
    }
    return project;
  }

  const api = { clampSensitivity, clampDuration, clampBpm, convertToSilent, buildMeta, applyMeta };
  if (typeof window !== 'undefined') window.SilentProject = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
