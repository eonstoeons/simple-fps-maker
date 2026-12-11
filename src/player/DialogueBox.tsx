/**
 * A dialogue line on screen: the speaker's name and portrait (or an intercom
 * look for a voice with no face), the words typing out, the voice, and the
 * player's choices. Space, Enter, E or a click shows the whole line, then
 * goes on; 1–6 or a click picks a choice; Esc skips (when allowed).
 *
 * A dialogue that does not pause the game plays over the action: it goes on
 * by itself once a line has been said and read. While the game is stopped
 * (the pause menu or a story screen is open, alone) it holds: no typing, no
 * voice, and it does not go on. Online the game never stops, so neither does it.
 */
import { ChevronRight, FastForward, Radio, Volume2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DialogueView } from '../runtime/talk';
import { isPixelArt, pictureUrl, soundUrl, type GameBundle } from './bundle';
import { pressesFocused, screenKeys } from './focusKeys';
import { useScreenOwner } from './paneContext';
import { TEXT_SPEEDS, usePrefs, voiceVolume } from './prefs';
import { canSpeak } from './SequencePlayer';
import { playRecording, speakLine, type VoiceStop } from './voice';

/** Seconds to read a line before an over-the-action dialogue goes on. */
function readTime(text: string): number {
  return Math.max(1.6, Math.min(8, 0.9 + text.length * 0.045));
}

export function DialogueBox({
  view,
  bundle,
  active = true,
  hold,
  caption = null,
  inCutscene = false,
  onNext,
  onChoose,
  onSkip,
}: {
  view: DialogueView;
  bundle: GameBundle;
  /** Keys work and the line goes on (not while the pause menu or a story screen is open: then it holds). */
  active?: boolean;
  /** The game is stopped: the line holds (no typing, no voice, no going on). Left out: while not active. */
  hold?: boolean;
  /** A cutscene's caption on screen now: shown just above the box, so neither covers the other. */
  caption?: string | null;
  /** A cutscene is on (it opened this conversation): Esc is left to it, so Esc still skips the cutscene. */
  inCutscene?: boolean;
  onNext: () => void;
  onChoose: (i: number) => void;
  onSkip: () => void;
}) {
  /** Split-screen: the player whose part of the screen this is (their controller's keys only). */
  const owner = useScreenOwner();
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

  /** How far the line has typed (letters, with fractions), and which line that is. */
  const pos = useRef(0);
  const posLine = useRef(-1);
  const showAll = () => {
    pos.current = text.length;
    setTyped(text.length);
  };

  const holding = hold ?? !active;

  // The box (and the caption above it) always stays on the screen, however small the screen and big the text: it is
  // never taller than the room above its bottom. Then the line scrolls (it follows the typing), and so do the choices.
  const boxRef = useRef<HTMLDivElement>(null);
  const capRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  const choicesRef = useRef<HTMLOListElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const box = boxRef.current;
      const parent = box?.offsetParent as HTMLElement | null | undefined;
      if (!box || !parent) return;
      const bottom = parseFloat(getComputedStyle(box).bottom) || 0;
      const cap = capRef.current ? capRef.current.offsetHeight + 8 : 0;
      setRoom(Math.max(60, Math.floor(parent.clientHeight - bottom - cap - 6)));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [caption, view.n, view.holds, view.choices.length, full, prefs.textSize]);
  useEffect(() => {
    const p = textRef.current;
    if (p && p.scrollHeight > p.clientHeight + 1) p.scrollTop = p.scrollHeight;
  }, [typed]);
  // A question in full, with its answers taking the room below: it is read from its first line.
  useEffect(() => {
    const p = textRef.current;
    if (p && full && view.choices.length) p.scrollTop = 0;
  }, [full, view.n, view.choices.length]);
  // The choice picked with the keys stays in sight.
  useEffect(() => {
    const list = choicesRef.current;
    const on = list?.children[pick] as HTMLElement | undefined;
    if (!list || !on) return;
    if (on.offsetTop < list.scrollTop) list.scrollTop = on.offsetTop;
    else if (on.offsetTop + on.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = on.offsetTop + on.offsetHeight - list.clientHeight;
  }, [pick, full]);

  // A new line: type it out from the start, and say it. The typing waits while the game is stopped.
  useEffect(() => {
    if (posLine.current !== view.n) {
      posLine.current = view.n;
      pos.current = 0;
      setPick(0);
    }
    const cps = TEXT_SPEEDS[prefs.textSpeed];
    if (!Number.isFinite(cps)) return showAll();
    setTyped(Math.min(text.length, Math.floor(pos.current)));
    if (holding || pos.current >= text.length) return;
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now();
      pos.current = Math.min(text.length, pos.current + ((now - last) / 1000) * cps);
      last = now;
      setTyped(Math.floor(pos.current));
      if (pos.current >= text.length) clearInterval(t);
    }, 30);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.n, holding]);

  // The voice: it pauses while the game is stopped.
  const voice = useRef<VoiceStop | null>(null);
  const voiceHeld = useRef(holding);
  useEffect(() => {
    if (voiceHeld.current === holding) return;
    voiceHeld.current = holding;
    voice.current?.hold?.(holding);
  }, [holding]);
  const keep = (stop: VoiceStop) => {
    voice.current = stop;
    if (voiceHeld.current) stop.hold?.(true);
    return () => {
      if (voice.current === stop) voice.current = null;
      stop();
    };
  };
  useEffect(() => {
    setSpeaking(false);
    setHeard(false);
    if (!view.line.voiced || !prefs.narration) return;
    const done = (ok: boolean) => {
      setSpeaking(false);
      if (!ok) setHeard(false);
    };
    const url = soundUrl(bundle, view.line.audio);
    const volume = voiceVolume(prefs);
    if (url) {
      setSpeaking(true);
      setHeard(true);
      return keep(playRecording(url, text, { volume, radio: !!speaker?.radio }, done));
    }
    if (speaker && !speaker.speak) return;
    setSpeaking(canSpeak());
    setHeard(canSpeak());
    return keep(speakLine(text, { voice: speaker?.voice ?? '', pitch: speaker?.pitch ?? 1, rate: speaker?.rate ?? 1, volume, radio: !!speaker?.radio }, done));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.n]);

  // Over the action: go on by itself once the line is typed, said and read (never while the game is paused).
  const said = full && !speaking;
  useEffect(() => {
    if (view.holds || view.remote || !said || holding) return;
    const t = setTimeout(onNext, readTime(text) * 1000 * 0.6);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.holds, said, view.n, holding]);

  const goOn = () => {
    if (!full) showAll();
    else if (!view.choices.length) onNext();
  };
  const goOnRef = useRef(goOn);
  goOnRef.current = goOn;
  const chooseRef = useRef({ pick, full, view, onChoose, onSkip });
  chooseRef.current = { pick, full, view, onChoose, onSkip };
  const inCutsceneRef = useRef(inCutscene);
  inCutsceneRef.current = inCutscene;

  // Keys, while the game waits for the dialogue.
  useEffect(() => {
    if (!view.holds || !active) return;
    const key = (e: KeyboardEvent) => {
      // A focused button (an answer, Skip) takes its own Enter and Space.
      if (pressesFocused(e)) return;
      const { pick, full, view, onChoose, onSkip } = chooseRef.current;
      const n = view.choices.length;
      const digit = /^Digit([1-6])$/.exec(e.code) ?? /^Numpad([1-6])$/.exec(e.code);
      let used = true;
      if (digit && full && Number(digit[1]) <= n) onChoose(Number(digit[1]) - 1);
      else if (n && full && (e.code === 'ArrowUp' || e.code === 'KeyW')) setPick((p) => (p + n - 1) % n);
      else if (n && full && (e.code === 'ArrowDown' || e.code === 'KeyS')) setPick((p) => (p + 1) % n);
      else if (n && full && (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE')) onChoose(pick);
      else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE') goOnRef.current();
      // A question is never skipped: only the player answers it.
      else if (e.code === 'Escape' && view.skippable && !n) onSkip();
      // FXC-1: in a cutscene (its question, or a line that can't be skipped) Esc goes on to the game, which skips the
      // cutscene as ever; the question stays for the player. No pause menu: the game's cutscene keys never pause.
      else if (e.code === 'Escape' && inCutsceneRef.current) used = false;
      // Otherwise Esc (Android's Back) and P do nothing here (a conversation that can't be skipped, or a question): not a
      // pause menu opened under the conversation box. The game plays on when the conversation ends.
      else if (e.code !== 'Escape' && e.code !== 'KeyP') used = false;
      if (used) {
        // Taken: nothing else sees the key, the game's own handler neither (not even for Android's Back, sent at window).
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    return screenKeys(key, owner);
  }, [view.holds, active]);

  const portrait = !radio ? pictureUrl(bundle, speaker?.portrait) : null;
  // Subtitles off: a spoken line shows who speaks, not the words (they show if no voice could be heard).
  const hideWords = !prefs.subtitles && heard;
  return (
    <div
      ref={boxRef}
      className={`dlg ${radio ? 'radio' : 'box'}${view.holds ? ' holds' : ' over'} size-${prefs.textSize}`}
      style={room !== null ? { maxHeight: room } : undefined}
      data-testid="dialogue"
      role="dialog"
      aria-label={speaker ? `${speaker.name} says` : 'Dialogue'}
      onClick={(e) => {
        e.stopPropagation();
        if (view.holds) goOn();
      }}
    >
      {caption && (
        <div className="dlg-caption" ref={capRef} data-testid="cutscene-caption">
          {caption}
        </div>
      )}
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
        <p ref={textRef} className={`dlg-text${hideWords ? ' hidden' : ''}`} data-testid="dialogue-text" data-full={full ? 'yes' : 'no'}>
          {hideWords ? '…' : text.slice(0, typed)}
          {!full && !hideWords && <span className="dlg-caret" aria-hidden />}
        </p>
        {full && view.choices.length > 0 && (
          <ol className="dlg-choices" ref={choicesRef} data-testid="dialogue-choices">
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
                  <kbd>{i + 1}</kbd> {c.trim() || '…'}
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
          {view.skippable && !view.choices.length && (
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
