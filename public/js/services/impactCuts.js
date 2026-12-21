// impact-cut detection, shared by the browser studio and the node analysis path so a saved
// sensitivity regenerates exactly the markers the studio shows.
// sensitivity is a density multiplier: 1 reproduces the original detector thresholds, below 1
// asks for fewer cuts, above 1 for more. clamping lives here so both ends agree on the range.
(function () {
  const SENSITIVITY_MIN = 0.5;
  const SENSITIVITY_MAX = 2;
  const DEFAULT_SENSITIVITY = 1;

  function clampSensitivity(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return DEFAULT_SENSITIVITY;
    return Math.max(SENSITIVITY_MIN, Math.min(SENSITIVITY_MAX, n));
  }

  // peaks is the normalized (0..1) rms envelope the waveform already uses, so a slider move
  // regenerates from stored data instead of re-decoding audio.
  function detectImpactTimes(opts = {}) {
    const peaks = Array.isArray(opts.peaks) ? opts.peaks : [];
    const duration = Math.max(0.1, Number(opts.duration) || 0);
    const dropTime = Number(opts.dropTime);
    const startTime = Number.isFinite(dropTime) ? Math.max(0, dropTime) : 0;
    const first = Number(startTime.toFixed(3));

    if (peaks.length < 5) return [first];

    const sensitivity = clampSensitivity(opts.sensitivity);
    const bpm = Math.max(1, Number(opts.bpm) || 120);
    const minGap = ((60 / bpm) * 1.5) / sensitivity;
    const deltaThreshold = 0.12 / sensitivity;
    const peakGate = Math.max(0.12, Math.min(0.85, 0.42 - (sensitivity - 1) * 0.22));

    const times = [first];
    let last = first;
    const startIdx = Math.floor((Math.min(startTime, duration) / duration) * peaks.length);

    for (let i = Math.max(1, startIdx + 1); i < peaks.length - 1; i++) {
      const tSec = Number(((i / peaks.length) * duration).toFixed(3));
      if (tSec - last < minGap) continue;
      if (peaks[i] - peaks[i - 1] > deltaThreshold && peaks[i] > peakGate) {
        times.push(tSec);
        last = tSec;
      }
    }

    return times;
  }

  const api = {
    SENSITIVITY_MIN,
    SENSITIVITY_MAX,
    DEFAULT_SENSITIVITY,
    clampSensitivity,
    detectImpactTimes
  };

  if (typeof window !== 'undefined') {
    window.impactCuts = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
