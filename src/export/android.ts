/**
 * Android export: an Android Studio project with the game inside. The app is
 * one screen holding a WebView that shows the game (assets/game.html), full
 * screen, with saves kept. Open the folder in Android Studio and choose
 * Build → Build APK(s), or Generate Signed Bundle / APK for the Play Store.
 *
 * This is the second Android choice. The main one, a signed .apk made right
 * in the browser, is in apk/.
 */
import { createZip, type ZipEntry } from '../project/zip';
import { defaultIconPng } from './desktop/common';

export interface AndroidOptions {
  title: string;
  packageId: string;
  version: string;
  versionCode: number;
  orientation: 'landscape' | 'portrait' | 'any';
  /** 512 × 512 PNG (optional). */
  iconPng?: Uint8Array | null;
}

const enc = new TextEncoder();

/**
 * Text for an Android string resource (res/values/strings.xml). Android's resource compiler reads an apostrophe or
 * a double quote as quoting (an apostrophe on its own stops the build), a backslash as an escape, and a leading @
 * or ? as a reference to another resource: all of those get a backslash. Line breaks become \n, then the XML
 * specials are escaped.
 */
export function androidString(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/\t/g, '\\t')
    .replace(/^[@?]/, (c) => `\\${c}`)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** The Gradle project's name: no characters Gradle refuses in project names, nothing that ends the quoted text. */
export function gradleProjectName(title: string): string {
  return title.replace(/[\u0000-\u001f\u007f/\\:<>"?*|$]/g, '').trim() || 'Game';
}

/**
 * The project folder's name: plain ASCII letters, digits, dots, dashes and underscores (accents are dropped, é is e).
 * The Android Gradle plugin on Windows refuses a project path with other letters, such as é or an emoji.
 */
export function androidFolderName(title: string): string {
  const name = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '')
    .slice(0, 60)
    .replace(/^[.-]+|\.+$/g, '');
  return `${name || 'Game'}-android`;
}

export async function buildAndroidProject(html: Uint8Array, o: AndroidOptions): Promise<Uint8Array> {
  const root = androidFolderName(o.title);
  const pkg = o.packageId;
  const pkgPath = pkg.replace(/\./g, '/');
  const orientation = o.orientation === 'landscape' ? 'sensorLandscape' : o.orientation === 'portrait' ? 'sensorPortrait' : 'fullSensor';
  const icon = o.iconPng?.length ? o.iconPng : await defaultIconPng(512);
  const text = (name: string, body: string): ZipEntry => ({ name: `${root}/${name}`, data: enc.encode(body) });
  const entries: ZipEntry[] = [
    text(
      'settings.gradle',
      `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "${gradleProjectName(o.title)}"
include ':app'
`,
    ),
    text(
      'build.gradle',
      `plugins {
    id 'com.android.application' version '8.5.2' apply false
}
`,
    ),
    text(
      'gradle.properties',
      'org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\nandroid.nonTransitiveRClass=true\n' +
        '# Build even when the folder sits inside a path with letters such as é (on Windows the plugin refuses those otherwise).\n' +
        'android.overridePathCheck=true\n',
    ),
    text(
      'gradle/wrapper/gradle-wrapper.properties',
      `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.7-bin.zip
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`,
    ),
    text(
      'app/build.gradle',
      `plugins {
    id 'com.android.application'
}

android {
    namespace '${pkg}'
    compileSdk 34

    defaultConfig {
        applicationId '${pkg}'
        minSdk 24
        targetSdk 34
        versionCode ${Math.max(1, Math.round(o.versionCode))}
        versionName '${o.version.replace(/['\\]/g, '')}'
    }

    buildTypes {
        release {
            minifyEnabled false
        }
    }
    compileOptions {
        sourceCompatibility JavaVersion.VERSION_1_8
        targetCompatibility JavaVersion.VERSION_1_8
    }
}
`,
    ),
    text(
      'app/src/main/AndroidManifest.xml',
      `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:hardwareAccelerated="true"
        android:theme="@android:style/Theme.Black.NoTitleBar.Fullscreen">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:screenOrientation="${orientation}"
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|keyboard|navigation">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
    ),
    text(
      `app/src/main/java/${pkgPath}/MainActivity.java`,
      `package ${pkg};

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

/** One full-screen WebView showing the game (app/src/main/assets/game.html). */
public class MainActivity extends Activity {
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        setContentView(web);
        hideBars();
        if (state != null) web.restoreState(state);
        else web.loadUrl("file:///android_asset/game.html");
    }

    private void hideBars() {
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) hideBars();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    public void onBackPressed() {
        // Back pauses the game (like Esc) instead of closing it at once. A key goes down and comes up again, as on a
        // keyboard, at what has the focus: a document or story screen open takes it, and the game does not pause as well.
        web.evaluateJavascript("(function(){var o={code:'Escape',key:'Escape',keyCode:27,bubbles:true,cancelable:true};"
                + "var t=document.activeElement||document.body;"
                + "t.dispatchEvent(new KeyboardEvent('keydown',o));"
                + "t.dispatchEvent(new KeyboardEvent('keyup',o));})()", null);
    }
}
`,
    ),
    text(
      'app/src/main/res/values/strings.xml',
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="app_name" formatted="false">${androidString(o.title)}</string>\n</resources>\n`,
    ),
    { name: `${root}/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png`, data: icon },
    { name: `${root}/app/src/main/assets/game.html`, data: html },
    text(
      'READ ME FIRST.txt',
      `${o.title} for Android
${'='.repeat(o.title.length + 12)}

This folder is an Android Studio project with your game inside
(app/src/main/assets/game.html). To make the app:

1. Install Android Studio (free, from developer.android.com/studio).
2. Unzip this file, then in Android Studio choose File > Open and pick the
   "${root}" folder. Let it download what it asks for (Gradle and the
   Android SDK) the first time; this can take a while.
3. To try it on your phone: turn on Developer options and USB debugging on the
   phone, plug it in, and press the green Run button.
4. To make an APK file: Build > Build App Bundle(s) / APK(s) > Build APK(s).
   Android Studio shows where it saved it (app/build/outputs/apk/debug).
5. For the Google Play Store: Build > Generate Signed App Bundle / APK, and
   follow the steps to make your own signing key. Keep that key safe: every
   update of the game must be signed with the same key.

App id: ${pkg}
Version: ${o.version} (version code ${o.versionCode})

The game runs in the phone's built-in web view, with on-screen controls. A
phone's Back button pauses the game.

Made with Simple FPS Maker - Retro.
`,
    ),
  ];
  return createZip(entries);
}
