// The browser decoder understands its own MediaRecorder container. Send a uniform mono PCM WAV.
export function pcmWav(samples: Float32Array, rate: number) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const tag = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, bytes.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => {
    const s = Math.max(-1, Math.min(1, v));
    view.setInt16(44 + i * 2, Math.round(s * (s < 0 ? 32768 : 32767)), true);
  });
  return new Blob([bytes], { type: 'audio/wav' });
}
export async function startAnswerRecording() {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
    throw new Error('当前浏览器无法录音，请使用文字回答或更换浏览器。');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  const release = () => stream.getTracks().forEach((t) => t.stop());
  try {
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    const stopped = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => {
        release();
        resolve();
      };
      recorder.onerror = () => {
        release();
        reject(new Error('录音中断，请重新录制。'));
      };
    });
    void stopped.catch(() => {});
    recorder.start();
    function stop() {
      if (recorder.state !== 'inactive') recorder.stop();
      release();
    }
    return {
      stream,
      pause() {
        if (recorder.state === 'recording' && typeof recorder.pause === 'function')
          recorder.pause();
      },
      resume() {
        if (recorder.state === 'paused' && typeof recorder.resume === 'function') recorder.resume();
      },
      cancel: stop,
      async finish() {
        stop();
        await stopped;
        const audio = new OfflineAudioContext(1, 1, 16000);
        const decoded = await audio.decodeAudioData(
          await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer(),
        );
        const render = new OfflineAudioContext(1, decoded.length, decoded.sampleRate);
        const src = render.createBufferSource();
        src.buffer = decoded;
        src.connect(render.destination);
        src.start();
        const mono = await render.startRendering();
        return pcmWav(mono.getChannelData(0), mono.sampleRate);
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}
