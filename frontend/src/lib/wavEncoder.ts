/**
 * Encode an AudioBuffer into a clean mono/stereo PCM 16-bit WAV Blob.
 * Used so live browser microphone recordings export directly as studio WAV files.
 */
export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1; // PCM
  const bitDepth = 16;

  const numSamples = buffer.length;
  const dataByteLength = numSamples * numChannels * (bitDepth / 8);
  const arrayBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitDepth / 8), true);
  view.setUint16(32, numChannels * (bitDepth / 8), true);
  view.setUint16(34, bitDepth, true);
  writeString(36, 'data');
  view.setUint32(40, dataByteLength, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

export async function decodeBlobToWavFile(blob: Blob, filename: string): Promise<File> {
  const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  try {
    const arr = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arr);
    const wavBlob = audioBufferToWavBlob(audioBuffer);
    return new File([wavBlob], filename.endsWith('.wav') ? filename : `${filename}.wav`, {
      type: 'audio/wav',
    });
  } finally {
    await ctx.close();
  }
}

export interface DecodedWaveformData {
  peaks: Float32Array;
  duration: number;
  sampleRate: number;
  channels: number;
  rmsDb: number;
  peakDb: number;
  dcOffset: number;
}

export async function decodeAudioForWaveform(
  src: string | File | Blob,
  barCount = 160
): Promise<DecodedWaveformData> {
  const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  try {
    const arr =
      typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : await src.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arr);
    const channelData = audioBuffer.getChannelData(0);
    const len = channelData.length;
    const blockSize = Math.max(1, Math.floor(len / barCount));
    const peaks = new Float32Array(barCount);

    let sumSq = 0;
    let sum = 0;
    let globalPeak = 0;
    for (let i = 0; i < len; i++) {
      const s = channelData[i];
      sum += s;
      sumSq += s * s;
      const a = Math.abs(s);
      if (a > globalPeak) globalPeak = a;
    }

    for (let b = 0; b < barCount; b++) {
      const start = b * blockSize;
      const end = Math.min(len, start + blockSize);
      let max = 0;
      for (let i = start; i < end; i++) {
        const a = Math.abs(channelData[i]);
        if (a > max) max = a;
      }
      peaks[b] = max;
    }

    const rms = len > 0 ? Math.sqrt(sumSq / len) : 0;
    return {
      peaks,
      duration: audioBuffer.duration,
      sampleRate: audioBuffer.sampleRate,
      channels: audioBuffer.numberOfChannels,
      rmsDb: Math.round(20 * Math.log10(Math.max(rms, 1e-6)) * 10) / 10,
      peakDb: Math.round(20 * Math.log10(Math.max(globalPeak, 1e-6)) * 10) / 10,
      dcOffset: len > 0 ? Math.round((sum / len) * 10000) / 10000 : 0,
    };
  } finally {
    await ctx.close();
  }
}
