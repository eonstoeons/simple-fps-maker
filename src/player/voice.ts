/**
 * Voices for dialogue lines: the device's speech (with a voice, pitch and
 * speed per speaker), or a recording, with an optional radio sound.
 *
 * Browsers do not let a page change the sound of the device's speech, so the
 * radio sound for speech is static and squelch clicks round the voice. A
 * recording goes through a real radio filter (a narrow band and a little
 * distortion) as well.
 */
import { canSpeak } from './SequencePlayer';
import { pickVoice } from '../project/voices';

export interface SpeechOpts {
  voice: string;
  pitch: number;
  rate: number;
  volume: number;
  radio: boolean;
}

/** What was said, for tests (window.sfm.play.voices()). */
export interface VoiceRecord {
  kind: 'speech' | 'recording';
  text: string;
  voice: string;
  pitch: number;
  rate: number;
  radio: boolean;
  /** VOICE: the device voice used ('' : the device's usual one), for a voice type the one the device matched. */
  device?: string;
}

/** The last lines read aloud or played (newest last): a long game keeps only the last VOICE_LOG_SIZE. */
export const voiceLog: VoiceRecord[] = [];
export const VOICE_LOG_SIZE = 200;

/** Note a line read aloud or played (narration notes its slides here too). */
export function logVoice(r: VoiceRecord): void {
  voiceLog.push(r);
  if (voiceLog.length > VOICE_LOG_SIZE) voiceLog.splice(0, voiceLog.length - VOICE_LOG_SIZE);
}

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** A short squelch click, as a radio opens or closes. */
function click(volume: number, high: boolean): void {
  const a = audio();
  if (!a) return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = 'square';
  o.frequency.value = high ? 1350 : 900;
  g.gain.setValueAtTime(0.06 * volume, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.07);
  o.connect(g).connect(a.destination);
  o.start();
  o.stop(a.currentTime + 0.08);
}

/** Radio static while a voice speaks. Returns a function that stops it. */
function staticNoise(volume: number): () => void {
  const a = audio();
  if (!a) return () => {};
  const buf = a.createBuffer(1, a.sampleRate, a.sampleRate);
  const d = buf.getChannelData(0);
  // Seeded noise with crackles, so it sounds the same every time.
  let s = 12345;
  for (let i = 0; i < d.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const r = s / 0x7fffffff;
    d[i] = (r * 2 - 1) * (r > 0.995 ? 1 : 0.35);
  }
  const src = a.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const band = a.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 1900;
  band.Q.value = 0.8;
  const g = a.createGain();
  g.gain.value = 0.045 * volume;
  src.connect(band).connect(g).connect(a.destination);
  src.start();
  click(volume, true);
  let on = true;
  return () => {
    if (!on) return;
    on = false;
    g.gain.setTargetAtTime(0, a.currentTime, 0.03);
    src.stop(a.currentTime + 0.2);
    click(volume, false);
  };
}

/** Stops a voice for good; `hold(true)` pauses it (the game is paused) and `hold(false)` lets it go on. */
export type VoiceStop = (() => void) & { hold?: (on: boolean) => void };

/** Pause or go on with the voices' own sound (radio static and filtered recordings). */
function holdSound(on: boolean): void {
  if (!ctx) return;
  void (on ? ctx.suspend() : ctx.resume()).catch(() => {});
}

/**
 * Say a line with the device voice. Returns a function that stops it; `onEnd` runs when it is
 * over, with false when nothing could be heard (no voice on this device, or it failed).
 */
export function speakLine(text: string, o: SpeechOpts, onEnd: (heard: boolean) => void): VoiceStop {
  // VOICE: a device voice by name, or a voice type ('@female', '@male:2') matched on this device (project/voices.ts).
  const picked = canSpeak() ? pickVoice(o.voice, speechSynthesis.getVoices()) : { voice: null, pitch: 1 };
  logVoice({ kind: 'speech', text, voice: o.voice, pitch: o.pitch, rate: o.rate, radio: o.radio, device: picked.voice?.name ?? '' });
  if (!canSpeak() || !text.trim()) {
    onEnd(false);
    return () => {};
  }
  const u = new SpeechSynthesisUtterance(text);
  if (picked.voice) u.voice = picked.voice;
  // A radio voice sounds a little thinner and quicker.
  u.pitch = Math.max(0, Math.min(2, (o.pitch || 1) * picked.pitch * (o.radio ? 1.08 : 1)));
  u.rate = Math.max(0.5, Math.min(2, o.rate || 1));
  u.volume = Math.max(0, Math.min(1, o.volume));
  const stopStatic = o.radio ? staticNoise(o.volume) : () => {};
  let done = false;
  // Some devices never say that speech has ended: after as long as the line could take, it counts as said.
  const longest = (2 + text.length / 7 / u.rate) * 1000;
  let guard: ReturnType<typeof setTimeout> | undefined;
  const end = (heard: boolean) => {
    if (done) return;
    done = true;
    clearTimeout(guard);
    stopStatic();
    onEnd(heard);
  };
  guard = setTimeout(() => end(true), longest);
  u.onend = () => end(true);
  u.onerror = () => end(false);
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
  const stop: VoiceStop = () => {
    done = true;
    clearTimeout(guard);
    stopStatic();
    speechSynthesis.cancel();
    speechSynthesis.resume(); // a paused device voice would hold back the next line
  };
  stop.hold = (on) => {
    if (done) return;
    clearTimeout(guard);
    holdSound(on);
    if (on) speechSynthesis.pause();
    else {
      speechSynthesis.resume();
      guard = setTimeout(() => end(true), longest);
    }
  };
  return stop;
}

/** Play a recorded line (an <audio> URL). Returns a function that stops it; `onEnd` as for speakLine. */
export function playRecording(url: string, text: string, o: { volume: number; radio: boolean }, onEnd: (heard: boolean) => void): VoiceStop {
  logVoice({ kind: 'recording', text, voice: '', pitch: 1, rate: 1, radio: o.radio });
  const el = new Audio(url);
  let done = false;
  let stopStatic = () => {};
  const end = (heard: boolean) => {
    if (done) return;
    done = true;
    stopStatic();
    onEnd(heard);
  };
  el.onended = () => end(true);
  el.onerror = () => end(false);
  const a = o.radio ? audio() : null;
  if (a) {
    // The radio filter: only the middle of the sound, slightly overdriven.
    try {
      const src = a.createMediaElementSource(el);
      const hp = a.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 450;
      const lp = a.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2900;
      const shape = a.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i / 255) * 2 - 1;
        curve[i] = Math.tanh(x * 2.2);
      }
      shape.curve = curve;
      const g = a.createGain();
      g.gain.value = Math.max(0, Math.min(1, o.volume));
      src.connect(hp).connect(lp).connect(shape).connect(g).connect(a.destination);
      stopStatic = staticNoise(o.volume * 0.6);
    } catch {
      el.volume = Math.max(0, Math.min(1, o.volume));
    }
  } else el.volume = Math.max(0, Math.min(1, o.volume));
  void el.play().catch(() => end(false));
  const stop: VoiceStop = () => {
    done = true;
    stopStatic();
    el.onended = null;
    el.pause();
  };
  stop.hold = (on) => {
    if (done) return;
    holdSound(on);
    if (on) el.pause();
    else void el.play().catch(() => end(false));
  };
  return stop;
}
