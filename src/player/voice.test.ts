import { expect, test } from 'vitest';
import { speakLine, VOICE_LOG_SIZE, voiceLog } from './voice';

test('a long game keeps only the last lines said, not every one', () => {
  const opts = { voice: '', pitch: 1, rate: 1, volume: 1, radio: false };
  for (let i = 0; i < VOICE_LOG_SIZE + 50; i++) speakLine(`Line ${i}`, opts, () => {});
  expect(voiceLog).toHaveLength(VOICE_LOG_SIZE);
  expect(voiceLog[0].text).toBe('Line 50');
  expect(voiceLog.at(-1)!.text).toBe(`Line ${VOICE_LOG_SIZE + 49}`);
});
