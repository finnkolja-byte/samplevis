// decodes an uploaded sample and writes a trimmed slice as 16-bit pcm wav
(function () {
  'use strict';

  const MAX_CHANNELS = 2;

  async function decodeAudioFile(file) {
    if (!file) throw new Error('no audio file');
    const arrayBuffer = await file.arrayBuffer();
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error('web audio is unavailable');
    const audioCtx = new AudioContextClass();
    try {
      return await audioCtx.decodeAudioData(arrayBuffer);
    } finally {
      await audioCtx.close().catch(() => { });
    }
  }

  function computePeaks(audioBuffer, bucketCount = 240) {
    const buckets = Math.max(1, Math.floor(bucketCount));
    const peaks = new Array(buckets).fill(0);
    if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') return peaks;
    const channels = Math.max(1, Math.min(MAX_CHANNELS, audioBuffer.numberOfChannels || 1));
    const length = audioBuffer.length || 0;
    const samplesPerBucket = Math.max(1, Math.floor(length / buckets));
    const step = Math.max(1, Math.floor(samplesPerBucket / 96));
    let maxPeak = 0;

    for (let c = 0; c < channels; c++) {
      const data = audioBuffer.getChannelData(c);
      for (let i = 0; i < buckets; i++) {
        const start = i * samplesPerBucket;
        const end = Math.min(length, start + samplesPerBucket);
        let peak = 0;
        for (let f = start; f < end; f += step) {
          const value = Math.abs(data[f] || 0);
          if (value > peak) peak = value;
        }
        if (peak > peaks[i]) peaks[i] = peak;
        if (peak > maxPeak) maxPeak = peak;
      }
    }

    if (maxPeak > 0) {
      for (let i = 0; i < buckets; i++) peaks[i] = peaks[i] / maxPeak;
    }
    return peaks;
  }

  function writeAscii(view, offset, text) {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  }

  function encodeTrimmedWav(audioBuffer, startSec = 0, endSec = audioBuffer?.duration || 0) {
    if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') {
      throw new Error('audio data is unavailable');
    }
    const sampleRate = Math.max(1, Number(audioBuffer.sampleRate) || 44100);
    const totalFrames = Math.max(0, audioBuffer.length || 0);
    const sourceChannels = Math.max(1, audioBuffer.numberOfChannels || 1);
    const channels = Math.min(MAX_CHANNELS, sourceChannels);
    const startFrame = Math.max(0, Math.min(totalFrames, Math.floor((Number(startSec) || 0) * sampleRate)));
    const endFrame = Math.max(startFrame, Math.min(totalFrames, Math.floor((Number(endSec) || 0) * sampleRate)));
    const frames = endFrame - startFrame;
    const dataSize = frames * channels * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    writeAscii(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(view, 8, 'WAVE');
    writeAscii(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    writeAscii(view, 36, 'data');
    view.setUint32(40, dataSize, true);

    const sourceData = [];
    for (let c = 0; c < channels; c++) sourceData.push(audioBuffer.getChannelData(c));
    const extraData = [];
    for (let c = channels; c < sourceChannels; c++) extraData.push(audioBuffer.getChannelData(c));

    let offset = 44;
    for (let f = startFrame; f < endFrame; f++) {
      for (let c = 0; c < channels; c++) {
        let sample = sourceData[c][f] || 0;
        if (extraData.length > 0) {
          let sum = sample;
          for (const data of extraData) sum += data[f] || 0;
          sample = sum / (sourceChannels - channels + 1);
        }
        const clamped = Math.max(-1, Math.min(1, sample));
        const pcm = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
        view.setInt16(offset, pcm, true);
        offset += 2;
      }
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  window.SampleVisAudioTrim = {
    decodeAudioFile,
    computePeaks,
    encodeTrimmedWav
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = window.SampleVisAudioTrim;
})();
