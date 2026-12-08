import { describe, expect, it } from 'vitest';
import { buildPackage, packageFileName, readPackage } from './package';
import { createProjectFromTemplate } from './templates';
import { crc32, createZip, readZip } from './zip';
import { ProjectError } from './normalize';

const enc = new TextEncoder();

describe('zip', () => {
  it('computes CRC-32', () => {
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926);
  });

  it('round-trips stored and deflated entries', async () => {
    const big = enc.encode('hospital '.repeat(5000));
    const small = new Uint8Array([1, 2, 3]);
    const zip = await createZip([
      { name: 'a/big.txt', data: big },
      { name: 'small.bin', data: small },
      { name: 'ünïcode.txt', data: enc.encode('ok') },
    ]);
    expect(zip.length).toBeLessThan(big.length / 10);
    const files = await readZip(zip);
    expect(files.get('a/big.txt')).toEqual(big);
    expect(files.get('small.bin')).toEqual(small);
    expect(new TextDecoder().decode(files.get('ünïcode.txt'))).toBe('ok');
  });

  it('detects damage', async () => {
    const zip = await createZip([{ name: 'x.txt', data: enc.encode('hello hello hello hello hello hello hello hello hello hello hello') }]);
    const broken = zip.slice();
    broken[40] ^= 0xff;
    await expect(readZip(broken)).rejects.toThrow(/damaged/);
    await expect(readZip(enc.encode('not a zip at all'))).rejects.toThrow(/not a ZIP/);
  });
});

describe('project packages', () => {
  it('round-trips a project with its files', async () => {
    const p = createProjectFromTemplate('Package Test', 'two-rooms');
    p.assets.push({ id: 'img_1', name: 'My Wall', kind: 'texture', mime: 'image/png', size: 3 });
    const files = new Map([['img_1', new Uint8Array([9, 8, 7])]]);
    const bytes = await buildPackage(p, files);
    const back = await readPackage(bytes);
    expect(back.project).toEqual(p);
    expect(back.files.get('img_1')).toEqual(new Uint8Array([9, 8, 7]));
    expect(back.repairs).toEqual([]);
  });

  it('carries pixel art under its current file version', async () => {
    const p = createProjectFromTemplate('Art', 'starter-room');
    p.assets.push({ id: 'tex_a', name: 'Moss', kind: 'texture', mime: 'image/png', size: 2, width: 16, height: 16, file: 'tex_a.v2', category: 'floor', pixelArt: true });
    // An older version of the picture is still stored, but only the current one goes in the package.
    const files = new Map([
      ['tex_a.v1', new Uint8Array([1, 1])],
      ['tex_a.v2', new Uint8Array([2, 2])],
    ]);
    const back = await readPackage(await buildPackage(p, files));
    expect(back.project.assets[0]).toEqual(p.assets[0]);
    expect([...back.files.keys()]).toEqual(['tex_a.v2']);
    expect(back.files.get('tex_a.v2')).toEqual(new Uint8Array([2, 2]));
  });

  it('drops asset entries whose file is missing, and says so', async () => {
    const p = createProjectFromTemplate('Missing', 'starter-room');
    p.assets.push({ id: 'img_2', name: 'Lost Sprite', kind: 'sprite', mime: 'image/png', size: 3 });
    const back = await readPackage(await buildPackage(p));
    expect(back.project.assets).toEqual([]);
    expect(back.repairs[0]).toMatch(/Lost Sprite/);
  });

  it('accepts a bare project.json and refuses other files', async () => {
    const p = createProjectFromTemplate('Json', 'empty');
    const back = await readPackage(enc.encode(JSON.stringify(p)));
    expect(back.project.name).toBe('Json');
    await expect(readPackage(enc.encode('PK? nope'))).rejects.toThrow(ProjectError);
    const zip = await createZip([{ name: 'readme.txt', data: enc.encode('hi') }]);
    await expect(readPackage(zip)).rejects.toThrow(/no Simple FPS Maker - Retro project inside/);
  });

  it('makes safe file names', () => {
    expect(packageFileName('My: Game?')).toBe('My Game.sfm');
    expect(packageFileName('///')).toBe('project.sfm');
  });
});
