/**
 * Plays a story sequence: full-screen slides with a picture, a portrait,
 * title and text, music, sound effects and narration (the creator's
 * recordings, or the device's voice reading the text). Players click or tap
 * to go on (or it goes on by itself), and can skip when the creator allows.
 */
import { ChevronRight, FastForward } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { StorySequence } from '../project/story';
import { useMusicUrl } from './musicUrl';
import { isPixelArt, pictureUrl, soundUrl, type GameBundle } from './bundle';
import { pressesFocused, screenKeys } from './focusKeys';
import { useScreenOwner } from './paneContext';
import { usePrefs, voiceVolume } from './prefs';
import { RichText } from './richText';
import { pickVoice } from '../project/voices';
import { logVoice } from './voice';

/** Can this device read text aloud? */
export function canSpeak(): boolean {
  return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
}

/** The device voices (the list may arrive a moment after the page opens). */
export function deviceVoices(): SpeechSynthesisVoice[] {
  return canSpeak() ? speechSynthesis.getVoices() : [];
}

/** Read text aloud with the device voice. Returns a function that stops it. */
export function speak(text: string, opts: { voice: string; rate: number; volume: number }, onEnd: () => void): () => void {
  // VOICE: a device voice by name, or a voice type ('@female', '@male:2') matched on this device (project/voices.ts).
  const picked = canSpeak() ? pickVoice(opts.voice, speechSynthesis.getVoices()) : { voice: null, pitch: 1 };
  if (text.trim()) logVoice({ kind: 'speech', text, voice: opts.voice, pitch: 1, rate: opts.rate, radio: false, device: picked.voice?.name ?? '' });
  if (!canSpeak() || !text.trim()) {
    onEnd();
    return () => {};
  }
  const u = new SpeechSynthesisUtterance(text);
  if (picked.voice) u.voice = picked.voice;
  u.pitch = Math.max(0, Math.min(2, picked.pitch));
  u.rate = Math.max(0.5, Math.min(2, opts.rate || 1));
  u.volume = Math.max(0, Math.min(1, opts.volume));
  let done = false;
  const end = () => {
    if (done) return;
    done = true;
    onEnd();
  };
  u.onend = end;
  u.onerror = end;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
  return () => {
    done = true;
    speechSynthesis.cancel();
  };
}

export function SequencePlayer({ bundle, sequence, onDone }: { bundle: GameBundle; sequence: StorySequence; onDone: () => void }) {
  /** Split-screen: the player whose part of the screen this is (their controller's keys only). */
  const owner = useScreenOwner();
  const prefs = usePrefs();
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const slide = sequence.slides[index];
  const doneRef = useRef(false);
  const advanceRef = useRef<() => void>(() => {});
  const musicRef = useRef<HTMLAudioElement | null>(null);
  const longVoiceRef = useRef<HTMLAudioElement | null>(null);

  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    musicRef.current?.pause();
    longVoiceRef.current?.pause();
    if (canSpeak()) speechSynthesis.cancel();
    onDone();
  };
  const advance = () => {
    if (index + 1 >= sequence.slides.length) finish();
    else {
      setShown(false);
      setIndex(index + 1);
    }
  };
  advanceRef.current = advance;

  // Nothing to show: go straight on.
  useEffect(() => {
    if (!sequence.slides.length) finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Music for the whole sequence (a tune made in the app starts once it is made), and its one long narration.
  const musicUrl = useMusicUrl(bundle, sequence.music);
  useEffect(() => {
    if (!musicUrl) return;
    const a = new Audio(musicUrl);
    a.loop = true;
    a.volume = 0.5 * prefs.volMusic * prefs.volMaster * (prefs.music ? 1 : 0);
    void a.play().catch(() => {});
    musicRef.current = a;
    return () => {
      a.pause();
      if (musicRef.current === a) musicRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [musicUrl]);
  useEffect(() => {
    const voice = prefs.narration ? soundUrl(bundle, sequence.narration) : null;
    if (voice) {
      const a = new Audio(voice);
      a.volume = voiceVolume(prefs);
      void a.play().catch(() => {});
      longVoiceRef.current = a;
    }
    return () => {
      longVoiceRef.current?.pause();
      longVoiceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sequence.id]);

  // Each slide: fade in, its sound, its narration, and moving on by itself.
  useEffect(() => {
    if (!slide) return;
    const t0 = setTimeout(() => setShown(true), slide.fade ? 30 : 0);
    const stops: (() => void)[] = [() => clearTimeout(t0)];
    const fx = soundUrl(bundle, slide.sound);
    if (fx) {
      const a = new Audio(fx);
      a.volume = prefs.volSfx * prefs.volMaster;
      void a.play().catch(() => {});
    }
    let narrated = false;
    const goOn = () => advanceRef.current();
    const voice = prefs.narration ? soundUrl(bundle, slide.narration) : null;
    if (voice) {
      narrated = true;
      const a = new Audio(voice);
      a.volume = voiceVolume(prefs);
      if (sequence.advance === 'narration') a.onended = goOn;
      a.onerror = () => {
        if (sequence.advance === 'narration') goOn();
      };
      void a.play().catch(() => {
        if (sequence.advance === 'narration') goOn();
      });
      stops.push(() => {
        a.onended = null;
        a.pause();
      });
    } else if (sequence.speak && prefs.narration && canSpeak() && !sequence.narration) {
      narrated = true;
      const text = [slide.title, slide.text].filter((s) => s.trim()).join('. ');
      stops.push(speak(text, { voice: sequence.voice, rate: sequence.rate, volume: voiceVolume(prefs) }, () => sequence.advance === 'narration' && goOn()));
    }
    // Timed slides, and narration-paced slides that have nothing to listen to.
    if (sequence.advance === 'timed' || (sequence.advance === 'narration' && !narrated)) {
      const t = setTimeout(goOn, Math.max(0.5, slide.seconds) * 1000);
      stops.push(() => clearTimeout(t));
    }
    return () => stops.forEach((s) => s());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, sequence.id]);

  // Keys: Enter, Space or the right arrow go on; Esc skips.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // A focused button (Skip, Next) takes its own Enter and Space.
      if (pressesFocused(e)) return;
      // Taken: nothing else sees the key, the game's own handler neither (not even for Android's Back, sent at window).
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'ArrowRight' || e.code === 'KeyE') {
        e.preventDefault();
        e.stopImmediatePropagation();
        advanceRef.current();
      } else if (e.code === 'Escape') {
        // Esc (Android's Back) skips a screen that can be skipped. On one that can't it does nothing: not a pause menu
        // opened out of sight behind the story screen.
        e.preventDefault();
        e.stopImmediatePropagation();
        if (sequence.skippable) finish();
      }
    };
    return screenKeys(key, owner);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sequence.id]);

  if (!slide) return null;
  const bg = pictureUrl(bundle, slide.image);
  const portrait = pictureUrl(bundle, slide.portrait);
  const hasText = !!(slide.title || slide.text || slide.subtext);
  return (
    <div className="story-seq" data-testid="story-sequence" role="dialog" aria-label={sequence.name} onClick={() => advanceRef.current()}>
      {bg && <img className={`story-bg${isPixelArt(bundle, slide.image) ? ' pixel' : ''}`} src={bg} alt="" draggable={false} />}
      <div className={`story-slide${shown || !slide.fade ? ' shown' : ''}${bg ? ' over-picture' : ''}`} key={slide.id}>
        {portrait && <img className={`story-portrait${isPixelArt(bundle, slide.portrait) ? ' pixel' : ''}`} src={portrait} alt="" draggable={false} />}
        {hasText && (
          <div className="story-text">
            {slide.subtext && <div className="story-subtext">{slide.subtext}</div>}
            {slide.title && (
              <h2 className="story-title" data-testid="story-slide-title">
                {slide.title}
              </h2>
            )}
            {slide.text && <RichText className="story-body" text={slide.text} />}
          </div>
        )}
      </div>
      <div className="story-controls" onClick={(e) => e.stopPropagation()}>
        <span className="story-count" data-testid="story-slide-index">
          {index + 1} / {sequence.slides.length}
        </span>
        {sequence.skippable && (
          <button className="story-btn" data-testid="story-skip" onClick={finish}>
            <FastForward size={14} /> Skip
          </button>
        )}
        <button className="story-btn primary" data-testid="story-next" onClick={() => advanceRef.current()}>
          {index + 1 >= sequence.slides.length ? 'Continue' : 'Next'} <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}
