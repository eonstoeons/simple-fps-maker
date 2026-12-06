/**
 * A dialogue line on screen: the speaker's name and portrait (or an intercom
 * look for a voice with no face), the words typing out, the voice, and the
 * player's choices. Space, Enter, E or a click shows the whole line, then
 * goes on; 1–6 or a click picks a choice; Esc skips (when allowed).
 *
 * A dialogue that does not pause the game plays over the action: it goes on
 * by itself once a line has been said and read.
 */
import { ChevronRight, FastForward, Radio, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DialogueView } from '../runtime/talk';
import { isPixelArt, pictureUrl, soundUrl, type GameBundle } from './bundle';
import { TEXT_SPEEDS, usePrefs } from './prefs';
import { canSpeak } from './SequencePlayer';
import { playRecording, speakLine } from './voice';

/** Seconds to read a line before an over-the-action dialogue goes on. */
function readTime(text: string): number {
  return Math.max(1.6, Math.min(8, 0.9 + text.length * 0.045));
}

export function DialogueBox({
  view,
  bundle,
  active = true,
  onNext,
  onChoose,
  onSkip,
}: {
  view: DialogueView;
  bundle: GameBundle;
  /** Keys work (not while the pause menu or a story screen is open). */
  active?: boolean;
  onNext: () => void;
  onChoose: (i: number) => void;
  onSkip: () => void;
}) {
  const prefs = usePrefs();
  const text = view.line.text;
  const [typed, setTyped] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  /** The line is being (or was) heard as a voice: with subtitles off, its words stay hidden. */
  const [heard, setHeard] = useState(false);
  const [pick, setPick] = useState(0);
  const full = typed >= text.length;
  const speaker = view.speaker;
  const radio = speaker?.style === 'radio';

  // A new line: type it out from the start, and say it.
  useEffect(() => {
    setPick(0);
    const cps = TEXT_SPEEDS[prefs.textSpeed];
    if (!Number.isFinite(cps)) setTyped(text.length);
    else {
      setTyped(0);
      const start = performance.now();
      const t = setInterval(() => {
        const n = Math.floor(((performance.now() - start) / 1000) * cps);
        setTyped(Math.min(text.length, n));
        if (n >= text.length) clearInterval(t);
      }, 30);
      return () => clearInterval(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.n]);

  useEffect(() => {
    setSpeaking(false);
    setHeard(false);
    if (!view.line.voiced || !prefs.narration) return;
    const done = (ok: boolean) => {
      setSpeaking(false);
      if (!ok) setHeard(false);
    };
    const url = soundUrl(bundle, view.line.audio);
    const volume = prefs.volVoice;
    if (url) {
      setSpeaking(true);
      setHeard(true);
      return playRecording(url, text, { volume, radio: !!speaker?.radio }, done);
    }
    if (speaker && !speaker.speak) return;
    setSpeaking(canSpeak());
    setHeard(canSpeak());
    return speakLine(text, { voice: speaker?.voice ?? '', pitch: speaker?.pitch ?? 1, rate: speaker?.rate ?? 1, volume, radio: !!speaker?.radio }, done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.n]);

  // Over the action: go on by itself once the line is typed, said and read.
  const said = full && !speaking;
  useEffect(() => {
    if (view.holds || view.remote || !said) return;
    const t = setTimeout(onNext, readTime(text) * 1000 * 0.6);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.holds, said, view.n]);

  const goOn = () => {
    if (!full) setTyped(text.length);
    else if (!view.choices.length) onNext();
  };
  const goOnRef = useRef(goOn);
  goOnRef.current = goOn;
  const chooseRef = useRef({ pick, full, view, onChoose, onSkip });
  chooseRef.current = { pick, full, view, onChoose, onSkip };

  // Keys, while the game waits for the dialogue.
  useEffect(() => {
    if (!view.holds || !active) return;
    const key = (e: KeyboardEvent) => {
      const { pick, full, view, onChoose, onSkip } = chooseRef.current;
      const n = view.choices.length;
      const digit = /^Digit([1-6])$/.exec(e.code) ?? /^Numpad([1-6])$/.exec(e.code);
      let used = true;
      if (digit && full && Number(digit[1]) <= n) onChoose(Number(digit[1]) - 1);
      else if (n && full && (e.code === 'ArrowUp' || e.code === 'KeyW')) setPick((p) => (p + n - 1) % n);
      else if (n && full && (e.code === 'ArrowDown' || e.code === 'KeyS')) setPick((p) => (p + 1) % n);
      else if (n && full && (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE')) onChoose(pick);
      else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE') goOnRef.current();
      else if (e.code === 'Escape' && view.skippable) onSkip();
      else used = false;
      if (used) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [view.holds, active]);

  const portrait = !radio ? pictureUrl(bundle, speaker?.portrait) : null;
  // Subtitles off: a spoken line shows who speaks, not the words (they show if no voice could be heard).
  const hideWords = !prefs.subtitles && heard;
  return (
    <div
      className={`dlg ${radio ? 'radio' : 'box'}${view.holds ? ' holds' : ' over'} size-${prefs.textSize}`}
      data-testid="dialogue"
      role="dialog"
      aria-label={speaker ? `${speaker.name} says` : 'Dialogue'}
      onClick={(e) => {
        e.stopPropagation();
        if (view.holds) goOn();
      }}
    >
      {portrait && <img className={`dlg-portrait${isPixelArt(bundle, speaker?.portrait) ? ' pixel' : ''}`} src={portrait} alt="" draggable={false} />}
      {radio && (
        <div className="dlg-radio" aria-hidden>
          <Radio size={22} />
          <span className="dlg-bars">
            <i />
            <i />
            <i />
            <i />
          </span>
        </div>
      )}
      <div className="dlg-body">
        {speaker && (
          <div className="dlg-name" style={{ color: speaker.color }} data-testid="dialogue-speaker">
            {radio && <span className="dlg-channel">{speaker.radio ? 'RADIO' : 'INTERCOM'}</span>}
            {speaker.name}
            {speaking && <Volume2 size={13} className="dlg-speaking" aria-label="speaking" />}
          </div>
        )}
        <p className={`dlg-text${hideWords ? ' hidden' : ''}`} data-testid="dialogue-text" data-full={full ? 'yes' : 'no'}>
          {hideWords ? '…' : text.slice(0, typed)}
          {!full && !hideWords && <span className="dlg-caret" aria-hidden />}
        </p>
        {full && view.choices.length > 0 && (
          <ol className="dlg-choices" data-testid="dialogue-choices">
            {view.choices.map((c, i) => (
              <li key={i}>
                <button
                  className={`dlg-choice${pick === i && !view.remote ? ' on' : ''}`}
                  data-testid={`dialogue-choice-${i}`}
                  disabled={view.remote}
                  onMouseEnter={() => setPick(i)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChoose(i);
                  }}
                >
                  <kbd>{i + 1}</kbd> {c}
                </button>
              </li>
            ))}
            {view.remote && (
              <li className="dlg-host-picks" data-testid="dialogue-host-picks">
                The host answers.
              </li>
            )}
          </ol>
        )}
      </div>
      {view.holds && (
        <div className="dlg-controls" onClick={(e) => e.stopPropagation()}>
          {view.skippable && (
            <button className="story-btn" data-testid="dialogue-skip" onClick={onSkip}>
              <FastForward size={13} /> Skip
            </button>
          )}
          {!view.choices.length && (
            <button className="story-btn primary" data-testid="dialogue-next" onClick={goOn}>
              {full ? 'Next' : 'Show'} <ChevronRight size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
