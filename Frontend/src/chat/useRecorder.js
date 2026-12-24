import { useCallback, useEffect, useRef, useState } from "react";

const MAX_SECONDS = 300;
const BARS = 40;

const pickType = () =>
  ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(
    (type) => window.MediaRecorder?.isTypeSupported(type),
  );

// Squeezes the loudness samples into a fixed number of bars.
const toWaveform = (samples) => {
  if (!samples.length) return [];
  const peak = Math.max(...samples, 0.01);
  return Array.from({ length: BARS }, (_, i) => {
    const from = Math.floor((i * samples.length) / BARS);
    const to = Math.max(from + 1, Math.floor(((i + 1) * samples.length) / BARS));
    return +(Math.max(...samples.slice(from, to)) / peak).toFixed(2);
  });
};

// Records a voice message from the microphone.
export default function useRecorder({ onFinish, onError }) {
  const [state, setState] = useState(null); // { seconds, levels } while recording
  const session = useRef(null);
  // The latest callbacks, even if they change while recording.
  const callbacks = useRef({ onFinish, onError });
  useEffect(() => {
    callbacks.current = { onFinish, onError };
  });

  const release = useCallback(() => {
    const current = session.current;
    if (!current) return;
    session.current = null;
    clearInterval(current.meter);
    current.stream.getTracks().forEach((track) => track.stop());
    current.audio?.close().catch(() => {});
    setState(null);
  }, []);

  const stop = useCallback((send) => {
    const current = session.current;
    if (!current) return;
    current.send = send;
    current.recorder.stop();
  }, []);

  const start = useCallback(async () => {
    if (session.current) return false;
    const type = pickType();
    if (!type || !navigator.mediaDevices) {
      callbacks.current.onError("This browser can't record audio.");
      return false;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      callbacks.current.onError(
        "The microphone is blocked. Allow it in your browser, or open the app in its own tab.",
      );
      return false;
    }

    const recorder = new MediaRecorder(stream, { mimeType: type });
    const current = { stream, recorder, chunks: [], samples: [], send: false };
    session.current = current;

    let analyser;
    try {
      current.audio = new AudioContext();
      analyser = current.audio.createAnalyser();
      analyser.fftSize = 512;
      current.audio.createMediaStreamSource(stream).connect(analyser);
    } catch {
      analyser = null; // no level meter, recording still works
    }
    const buffer = new Uint8Array(512);
    const startedAt = Date.now();
    current.meter = setInterval(() => {
      let level = 0;
      if (analyser) {
        analyser.getByteTimeDomainData(buffer);
        for (const value of buffer) {
          level = Math.max(level, Math.abs(value - 128) / 128);
        }
      }
      current.samples.push(level);
      const seconds = (Date.now() - startedAt) / 1000;
      setState({ seconds, levels: current.samples.slice(-32) });
      if (seconds >= MAX_SECONDS) stop(true);
    }, 100);

    recorder.ondataavailable = (e) => e.data.size && current.chunks.push(e.data);
    recorder.onstop = () => {
      const seconds = (Date.now() - startedAt) / 1000;
      const { send, chunks, samples } = current;
      release();
      if (!send || seconds < 0.6 || !chunks.length) return;
      const mime = recorder.mimeType || type;
      const extension = mime.includes("mp4") ? "m4a" : mime.split(/[/;]/)[1];
      callbacks.current.onFinish({
        file: new File(chunks, `voice.${extension}`, { type: mime }),
        duration: Math.round(seconds * 10) / 10,
        waveform: toWaveform(samples),
      });
    };
    recorder.start(250);
    setState({ seconds: 0, levels: [] });
    return true;
  }, [release, stop]);

  useEffect(() => () => {
    if (session.current) session.current.send = false;
    release();
  }, [release]);

  return { recording: state, start, stop };
}
