/**
 * CKGEN measure (not part of the normal run): PROG's plain-path count (playable/death.test.ts with SFM_PROG_DEATH and
 * SFM_PROG_PLAIN=1) with the placer's ON_WAY set by SFM_CK_ONWAY, so two settings are compared on the same tree and the
 * same fixed measure (the coordinator's ON_WAY rule). Without SFM_CK_ONWAY it is the plain run as it stands.
 */
import { vi } from 'vitest';
import '../playable/death.test';

vi.mock('./analyse', async (original) => {
  const m = await original<typeof import('./analyse')>();
  return process.env.SFM_CK_ONWAY ? { ...m, ON_WAY: Number(process.env.SFM_CK_ONWAY) } : m;
});
