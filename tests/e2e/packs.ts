/**
 * The tiny test packs (tests/fixtures/packs, made by make-packs.mjs), loaded into
 * the app before it starts through its test-only hook, globalThis.__SFM_TEST_PACKS__.
 */
import type { Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DIR = resolve('tests/fixtures/packs');

function pack(name: string) {
  const files: Record<string, string> = {};
  for (const f of readdirSync(join(DIR, name)))
    if (f.endsWith('.png')) files[f] = `data:image/png;base64,${readFileSync(join(DIR, name, f)).toString('base64')}`;
  return { json: JSON.parse(readFileSync(join(DIR, `${name}.json`), 'utf8')) as unknown, files };
}

export const TEST_PACKS = { creatures: [pack('test-creatures')], props: [pack('test-props')] };

/** Load the test packs in every page this test opens. */
export async function useTestPacks(page: Page): Promise<void> {
  await page.addInitScript((packs) => {
    (globalThis as { __SFM_TEST_PACKS__?: unknown }).__SFM_TEST_PACKS__ = packs;
  }, TEST_PACKS);
}

/** A list of cells x0…x1, y0…y1. */
export function cells(x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
}
