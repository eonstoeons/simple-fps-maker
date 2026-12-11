import { Pause, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { SPOKEN_DOC_KINDS, type StoryDocument } from '../project/story';
import type { GameBundle } from './bundle';
import { usePrefs, voiceVolume } from './prefs';
import { canSpeak } from './SequencePlayer';
import { speakLine } from './voice';

/** The text of a document as it is said: no markup, page after page. */
export function spokenText(doc: StoryDocument): string {
  return doc.pages
    .map((p) => p.text)
    .join('\n\n')
    .replace(/[*_~`#>[\]]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Audio logs, radio messages, video and camera recordings and holograms that
 * have no recording of their own are said aloud with the device voice (the same
 * voices as dialogue). The voice of a speaker with the author's name is used,
 * and radio messages get the radio sound. They start by themselves when found in
 * the world; the button stops and plays them again.
 */
export function DocVoice({ bundle, doc, auto }: { bundle: GameBundle; doc: StoryDocument; auto: boolean }) {
  const prefs = usePrefs();
  const [speaking, setSpeaking] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const spoken = SPOKEN_DOC_KINDS.includes(doc.kind) && !doc.audio && !!spokenText(doc);
  const speaker = bundle.project.story.speakers.find((s) => s.name && doc.author && s.name.toLowerCase() === doc.author.toLowerCase());

  const play = () => {
    stop.current?.();
    setSpeaking(true);
    stop.current = speakLine(
      spokenText(doc),
      {
        voice: speaker?.voice ?? '',
        pitch: speaker?.pitch ?? (doc.kind === 'hologram' ? 1.15 : 1),
        rate: speaker?.rate ?? 1,
        volume: voiceVolume(prefs),
        radio: doc.kind === 'radio' || !!speaker?.radio,
      },
      () => setSpeaking(false),
    );
  };
  const halt = () => {
    stop.current?.();
    stop.current = null;
    setSpeaking(false);
  };

  useEffect(() => {
    if (spoken && auto && prefs.narration) play();
    return () => stop.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  if (!spoken) return null;
  return (
    <button
      className={`doc-voice${speaking ? ' on' : ''}`}
      data-testid="doc-voice"
      disabled={!canSpeak()}
      title={canSpeak() ? undefined : 'This device has no voice to read it aloud'}
      onClick={speaking ? halt : play}
    >
      {speaking ? <Pause size={15} /> : <Volume2 size={15} />} {speaking ? 'Stop' : 'Listen'}
    </button>
  );
}
