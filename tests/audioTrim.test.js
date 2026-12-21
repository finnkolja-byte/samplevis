// trims are written as pcm wav slices; the byte layout and envelope helper are pinned here so a
// sample upload can be cut without loading a second audio encoder.

global.window = {};
const trim = require('../public/js/services/audioTrim.js');

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(52)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

const channel = Float32Array.from([0, 0.5, -0.5, 1, -1, 0.25, -0.25, 0]);
const buffer = {
  sampleRate: 4,
  numberOfChannels: 1,
  length: channel.length,
  duration: channel.length / 4,
  getChannelData: () => channel
};

const peaks = trim.computePeaks(buffer, 4);
check('peak buckets stay normalized', peaks, [0.5, 1, 1, 0.25]);

(async () => {
  const blob = trim.encodeTrimmedWav(buffer, 0.5, 1.5);
  const bytes = new DataView(await blob.arrayBuffer());
  check('trimmed blob is pcm wav', blob.type, 'audio/wav');
  check('wav header keeps 4 trimmed frames', bytes.getUint32(40, true), 8);
  check('wav total bytes match header', blob.size, 52);
  check('wav sample rate', bytes.getUint32(24, true), 4);
  check('wav channels', bytes.getUint16(22, true), 1);
  check('wav bits per sample', bytes.getUint16(34, true), 16);
  check('first trimmed sample', bytes.getInt16(44, true), -16384);
  check('positive peak clamps', bytes.getInt16(46, true), 32767);
  check('negative peak clamps', bytes.getInt16(48, true), -32768);
  check('last trimmed sample', bytes.getInt16(50, true), 8192);

  console.log(failures === 0
    ? '\naudio trim: all checks passed'
    : `\naudio trim: ${failures} check(s) failed`);
  if (failures > 0) process.exit(1);
})();
