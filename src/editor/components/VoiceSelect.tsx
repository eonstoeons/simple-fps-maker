/**
 * VOICE: the voice picker for a speaker and a story sequence. First the voice types that work on any device (a female or
 * male voice, matched on the player's device when the line is spoken: project/voices.ts), then this device's own
 * voices by name, marked female or male where the name tells.
 */
import { VOICE_VARIANTS, voiceKind, voiceLabel, voiceSpec, voiceTypeOf, type VoiceKind } from '../../project/voices';

const KINDS: readonly VoiceKind[] = ['female', 'male'];

export function VoiceSelect({
  value,
  voices,
  testId,
  onChange,
}: {
  value: string;
  voices: readonly SpeechSynthesisVoice[];
  testId: string;
  onChange: (voice: string) => void;
}) {
  const missing = !!value && !voiceTypeOf(value) && !voices.some((v) => v.name === value);
  return (
    <select className="select" value={value} data-testid={testId} onChange={(e) => onChange(e.target.value)}>
      <option value="">The device's usual voice</option>
      <optgroup label="Any device (the player's own voice of the kind)">
        {KINDS.flatMap((k) =>
          Array.from({ length: VOICE_VARIANTS }, (_, n) => {
            const spec = voiceSpec(k, n);
            return (
              <option key={spec} value={spec}>
                {voiceLabel(spec)}
              </option>
            );
          }),
        )}
      </optgroup>
      {voices.length > 0 && (
        <optgroup label="This device's voices">
          {voices.map((v) => {
            const kind = voiceKind(v);
            return (
              <option key={v.name} value={v.name}>
                {v.name} ({v.lang}){kind ? ` · ${kind}` : ''}
              </option>
            );
          })}
        </optgroup>
      )}
      {missing && <option value={value}>{value} (not on this device)</option>}
    </select>
  );
}

/** The hint under a voice picker. */
export const VOICE_HINT = 'A female or male voice works on any device: the player hears their own device voice of that kind. A voice by name is used where the device has it.';
