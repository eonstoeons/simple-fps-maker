import { describe, expect, it } from 'vitest';
import { defaultPackageId, normalizeExportSettings, packageIdProblem, withoutSigningKey, type AndroidSigningKey } from './exporting';
import { normalizeProject, serializeProject } from './normalize';
import { createProjectFromTemplate } from './templates';

const key: AndroidSigningKey = { privateKey: 'AAAA', publicKey: 'BBBB', certificate: 'CCCC', created: '2026-12-06T12:00:00.000Z' };

describe('Android export settings', () => {
  it('makes a valid app id from any title', () => {
    expect(defaultPackageId('Night Run')).toBe('com.example.nightrun');
    expect(defaultPackageId('2048 Doom!')).toBe('com.example.game2048doom');
    expect(defaultPackageId('Ünïcödé Hëll')).toBe('com.example.unicodehell');
    expect(defaultPackageId('Класс')).toBe('com.example.game');
    expect(defaultPackageId('Class')).toBe('com.example.classgame');
    for (const t of ['Night Run', '2048', '', '!!!', 'new', 'A'.repeat(200), 'Ночь']) expect(packageIdProblem(defaultPackageId(t))).toBe('');
  });

  it('refuses app ids Android tools cannot use', () => {
    expect(packageIdProblem('com.example.new')).toMatch(/"new"/);
    expect(packageIdProblem('com.example.newgame')).toBe('');
  });

  it('keeps a signing key, drops a damaged one, and leaves it out of exported games', () => {
    const p = createProjectFromTemplate('Keys', 'empty');
    expect(p.settings.export.signingKey).toBeNull();
    const withKey = { ...p, settings: { ...p.settings, export: { ...p.settings.export, signingKey: key } } };
    // Saved and opened again: the key is still there.
    expect(normalizeProject(JSON.parse(serializeProject(withKey))).project.settings.export.signingKey).toEqual(key);
    expect(normalizeExportSettings({ signingKey: { ...key, privateKey: 'not base64!' } }, 'T', () => null).signingKey).toBeNull();
    expect(normalizeExportSettings({ signingKey: 'x' }, 'T', () => null).signingKey).toBeNull();
    const game = withoutSigningKey(withKey);
    expect(game.settings.export.signingKey).toBeNull();
    expect(serializeProject(game)).not.toContain('CCCC');
    expect(withKey.settings.export.signingKey).toEqual(key);
    expect(withoutSigningKey(p)).toBe(p);
  });
});
