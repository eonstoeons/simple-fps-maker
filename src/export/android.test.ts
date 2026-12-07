import { describe, expect, it } from 'vitest';
import { readZip } from '../project/zip';
import { androidFolderName, androidString, buildAndroidProject, gradleProjectName } from './android';

const GAMEPAD = '\u{1F3AE}';

describe('Android Studio project', () => {
  it('escapes a title for Android string resources', () => {
    expect(androidString("Bob's Game")).toBe("Bob\\'s Game");
    expect(androidString('Say "hi"')).toBe('Say \\"hi\\"');
    expect(androidString('@home')).toBe('\\@home');
    expect(androidString('?what')).toBe('\\?what');
    expect(androidString('a@b?c')).toBe('a@b?c');
    expect(androidString('back\\slash')).toBe('back\\\\slash');
    expect(androidString('two\nlines\r\nhere')).toBe('two\\nlines\\nhere');
    expect(androidString('tab\there')).toBe('tab\\there');
    expect(androidString('<Tom & Jerry>')).toBe('&lt;Tom &amp; Jerry&gt;');
    expect(androidString('bell\u0007')).toBe('bell');
    expect(androidString('100% fun')).toBe('100% fun');
  });

  it('keeps the Gradle project name free of characters Gradle refuses', () => {
    expect(gradleProjectName('What? A "Game": 1/2 <3 $x*|\\')).toBe('What A Game 12 3 x');
    expect(gradleProjectName("Bob's Game")).toBe("Bob's Game");
    expect(gradleProjectName('???')).toBe('Game');
  });

  it('names the project folder in plain ASCII (the Android Gradle plugin on Windows refuses other letters)', () => {
    expect(androidFolderName(`@Bob's Game&100%${GAMEPAD}`)).toBe('BobsGame100-android');
    expect(androidFolderName('Café Noël')).toBe('CafeNoel-android');
    expect(androidFolderName(`日本${GAMEPAD}`)).toBe('Game-android');
    expect(androidFolderName('...hidden.')).toBe('hidden-android');
    expect(androidFolderName('x'.repeat(100))).toBe(`${'x'.repeat(60)}-android`);
  });

  it('writes strings.xml, the folder, gradle.properties and the Back button so the project builds', async () => {
    const html = new TextEncoder().encode('<!doctype html><title>x</title>');
    const zip = await buildAndroidProject(html, {
      title: `@Bob's "Game" 100% ${GAMEPAD}`,
      packageId: 'com.example.bob',
      version: '1.0',
      versionCode: 1,
      orientation: 'landscape',
      iconPng: new Uint8Array([1, 2, 3]),
    });
    const files = await readZip(zip);
    const text = (end: string) => {
      const name = [...files.keys()].find((n) => n.endsWith(end));
      expect(name, end).toBeTruthy();
      return new TextDecoder().decode(files.get(name!)!);
    };
    expect(text('res/values/strings.xml')).toContain(`<string name="app_name" formatted="false">\\@Bob\\'s \\"Game\\" 100% ${GAMEPAD}</string>`);
    expect(text('settings.gradle')).toContain(`rootProject.name = "@Bob's Game 100% ${GAMEPAD}"`);
    expect(text('gradle.properties')).toContain('android.overridePathCheck=true');
    // Every file sits in one folder with a plain ASCII name.
    expect([...files.keys()].every((n) => n.startsWith('BobsGame100-android/'))).toBe(true);
    // Back: Esc goes down and up at what has the focus, not at window (where a document's handler cannot keep it from the game's).
    const activity = text('MainActivity.java');
    expect(activity).toContain("t.dispatchEvent(new KeyboardEvent('keydown',o))");
    expect(activity).toContain("t.dispatchEvent(new KeyboardEvent('keyup',o))");
    expect(activity).not.toContain('window.dispatchEvent');
  });
});
