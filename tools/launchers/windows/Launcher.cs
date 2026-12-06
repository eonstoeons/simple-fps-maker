// Simple FPS Maker - Windows game launcher.
//
// An exported game .exe is this small program with the game appended to it:
//
//   [this launcher][game.html bytes][config JSON bytes][24-byte footer]
//
// footer = html length (uint64 LE), config length (uint32 LE),
//          footer version (uint32 LE, = 1), magic "SFMGAME1".
//
// When run, it copies game.html to
//   %LOCALAPPDATA%\Simple FPS Maker Games\<gameId>\game.html
// (only when it changed) and opens it as an app window in Microsoft Edge,
// else Google Chrome, else the default browser. Saves live in the browser
// profile next to it (<that folder>\profile), so every game keeps its own.
//
// Hidden test switches (nothing is opened):
//   --extract-only <dir>   write <dir>\game.html, print its path, exit
//   --print-command        print the browser command line, exit
//
// Compile with the C# compiler that ships with Windows (.NET Framework 4.x):
//   csc /target:winexe /win32icon:AppIcon.ico /r:System.Windows.Forms.dll Launcher.cs
// tools/launchers/build.mjs does this and embeds the result in the editor.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Simple FPS Maker game")]
[assembly: AssemblyDescription("Opens a game made with Simple FPS Maker.")]
[assembly: AssemblyProduct("Simple FPS Maker")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace SimpleFpsMaker
{
    internal sealed class GameConfig
    {
        public string Title = "Game";
        public string GameId = "game";
        public string Version = "1.0";
        public bool Fullscreen;
        public int Width = 1280;
        public int Height = 800;
    }

    internal sealed class LauncherError : Exception
    {
        public LauncherError(string message) : base(message) { }
    }

    internal static class Program
    {
        private const string Magic = "SFMGAME1";
        private const int FooterSize = 24;
        private const string GamesFolder = "Simple FPS Maker Games";

        [STAThread]
        private static int Main(string[] args)
        {
            bool testMode = args.Length > 0 && (args[0] == "--extract-only" || args[0] == "--print-command");
            GameConfig config = null;
            try
            {
                string self = Assembly.GetEntryAssembly().Location;
                byte[] html = ReadPayload(self, out config);

                if (args.Length > 0 && args[0] == "--extract-only")
                {
                    if (args.Length < 2) throw new LauncherError("--extract-only needs a folder.");
                    string dir = Path.GetFullPath(args[1]);
                    Directory.CreateDirectory(dir);
                    string file = Path.Combine(dir, "game.html");
                    WriteIfChanged(file, html);
                    Print(file);
                    return 0;
                }

                string gameDir = Path.Combine(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), GamesFolder), config.GameId);
                string htmlPath = Path.Combine(gameDir, "game.html");
                string profile = Path.Combine(gameDir, "profile");

                string browser = FindBrowser();
                if (args.Length > 0 && args[0] == "--print-command")
                {
                    Print(browser == null ? "(default browser) " + Quote(htmlPath) : Quote(browser) + " " + BrowserArguments(config, htmlPath, profile));
                    return 0;
                }

                Directory.CreateDirectory(gameDir);
                WriteIfChanged(htmlPath, html);

                if (browser != null)
                {
                    var start = new ProcessStartInfo(browser, BrowserArguments(config, htmlPath, profile));
                    start.UseShellExecute = false;
                    start.WorkingDirectory = gameDir;
                    Process.Start(start);
                }
                else
                {
                    // No Edge or Chrome: the default browser, in a normal window.
                    var start = new ProcessStartInfo(htmlPath);
                    start.UseShellExecute = true;
                    Process.Start(start);
                }
                return 0;
            }
            catch (Exception e)
            {
                string message = e is LauncherError ? e.Message : "The game could not be started.\n\n" + e.Message;
                if (testMode)
                {
                    PrintError(message);
                }
                else
                {
                    MessageBox.Show(message, config != null ? config.Title : "Simple FPS Maker game", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                return 1;
            }
        }

        // ---- The appended game -------------------------------------------------

        private static byte[] ReadPayload(string path, out GameConfig config)
        {
            const string damaged = "This game file is damaged or incomplete. Please download or export it again.";
            using (var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                long length = f.Length;
                if (length < FooterSize) throw new LauncherError(damaged);
                byte[] footer = new byte[FooterSize];
                f.Seek(length - FooterSize, SeekOrigin.Begin);
                ReadExactly(f, footer);
                if (Encoding.ASCII.GetString(footer, 16, 8) != Magic) throw new LauncherError("This launcher has no game attached to it.");
                long htmlLength = BitConverter.ToInt64(footer, 0);
                long configLength = BitConverter.ToUInt32(footer, 8);
                long start = length - FooterSize - configLength - htmlLength;
                if (htmlLength <= 0 || htmlLength > int.MaxValue || configLength > 1 << 20 || start < 0) throw new LauncherError(damaged);

                byte[] html = new byte[htmlLength];
                byte[] json = new byte[configLength];
                f.Seek(start, SeekOrigin.Begin);
                ReadExactly(f, html);
                ReadExactly(f, json);
                config = ParseConfig(Encoding.UTF8.GetString(json));
                return html;
            }
        }

        private static void ReadExactly(Stream s, byte[] buffer)
        {
            int at = 0;
            while (at < buffer.Length)
            {
                int n = s.Read(buffer, at, buffer.Length - at);
                if (n <= 0) throw new LauncherError("This game file is cut short. Please download or export it again.");
                at += n;
            }
        }

        private static GameConfig ParseConfig(string json)
        {
            var values = MiniJson.ParseFlatObject(json);
            var c = new GameConfig();
            object v;
            if (values.TryGetValue("title", out v) && v is string) c.Title = (string)v;
            if (values.TryGetValue("gameId", out v) && v is string) c.GameId = SafeId((string)v);
            if (values.TryGetValue("version", out v) && v is string) c.Version = (string)v;
            if (values.TryGetValue("fullscreen", out v) && v is bool) c.Fullscreen = (bool)v;
            if (values.TryGetValue("width", out v) && v is double) c.Width = Clamp((double)v, 320, 7680, 1280);
            if (values.TryGetValue("height", out v) && v is double) c.Height = Clamp((double)v, 240, 4320, 800);
            return c;
        }

        private static int Clamp(double v, int min, int max, int fallback)
        {
            if (double.IsNaN(v)) return fallback;
            return (int)Math.Max(min, Math.Min(max, Math.Round(v)));
        }

        /// The game id becomes a folder name: keep it to letters, digits, '.', '_' and '-'.
        private static string SafeId(string id)
        {
            var sb = new StringBuilder();
            foreach (char ch in id.ToLowerInvariant())
            {
                bool ok = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '.' || ch == '_' || ch == '-';
                if (ok) sb.Append(ch);
                else if (sb.Length > 0 && sb[sb.Length - 1] != '-') sb.Append('-');
                if (sb.Length >= 64) break;
            }
            string s = sb.ToString().Trim('-', '.');
            return s.Length == 0 ? "game" : s;
        }

        private static void WriteIfChanged(string path, byte[] data)
        {
            if (File.Exists(path))
            {
                var info = new FileInfo(path);
                if (info.Length == data.Length && SameBytes(File.ReadAllBytes(path), data)) return;
            }
            string temp = path + ".new";
            File.WriteAllBytes(temp, data);
            if (File.Exists(path)) File.Delete(path);
            File.Move(temp, path);
        }

        private static bool SameBytes(byte[] a, byte[] b)
        {
            if (a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
            return true;
        }

        // ---- The browser -------------------------------------------------------

        private static string FindBrowser()
        {
            string edge = FindInstalled("msedge.exe", @"Microsoft\Edge\Application\msedge.exe");
            if (edge != null) return edge;
            return FindInstalled("chrome.exe", @"Google\Chrome\Application\chrome.exe");
        }

        private static string FindInstalled(string exe, string relative)
        {
            // 1. "App Paths", where installers register their programs.
            string key = @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe;
            foreach (RegistryHive hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
            {
                foreach (RegistryView view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
                {
                    try
                    {
                        using (var root = RegistryKey.OpenBaseKey(hive, view))
                        using (var k = root.OpenSubKey(key))
                        {
                            string value = k == null ? null : k.GetValue(null) as string;
                            if (!string.IsNullOrEmpty(value))
                            {
                                value = Environment.ExpandEnvironmentVariables(value.Trim().Trim('"'));
                                if (File.Exists(value)) return value;
                            }
                        }
                    }
                    catch (Exception) { }
                }
            }
            // 2. The usual install folders.
            foreach (string baseDir in new[] {
                Environment.GetEnvironmentVariable("ProgramFiles(x86)"),
                Environment.GetEnvironmentVariable("ProgramW6432"),
                Environment.GetEnvironmentVariable("ProgramFiles"),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) })
            {
                if (string.IsNullOrEmpty(baseDir)) continue;
                string candidate = Path.Combine(baseDir, relative);
                if (File.Exists(candidate)) return candidate;
            }
            return null;
        }

        private static string BrowserArguments(GameConfig c, string htmlPath, string profile)
        {
            var a = new List<string>();
            a.Add("--app=" + FileUrl(htmlPath));
            a.Add("--user-data-dir=" + profile);
            a.Add("--no-first-run");
            a.Add("--no-default-browser-check");
            // Without these, Edge signs the new game profile in to the Windows
            // account and shows a "now syncing your browsing data" dialog.
            a.Add("--disable-features=msImplicitSignin");
            a.Add("--disable-sync");
            a.Add("--autoplay-policy=no-user-gesture-required");
            a.Add("--window-size=" + c.Width.ToString(CultureInfo.InvariantCulture) + "," + c.Height.ToString(CultureInfo.InvariantCulture));
            if (c.Fullscreen) a.Add("--start-fullscreen");
            var parts = new List<string>();
            foreach (string s in a) parts.Add(Quote(s));
            return string.Join(" ", parts.ToArray());
        }

        /// file:///C:/path/to/game.html with everything but plain ASCII percent-encoded.
        private static string FileUrl(string path)
        {
            string p = path.Replace('\\', '/');
            string prefix = "file:///";
            if (p.StartsWith("//")) { prefix = "file:"; }
            var sb = new StringBuilder(prefix);
            foreach (byte b in Encoding.UTF8.GetBytes(p))
            {
                char ch = (char)b;
                bool plain = (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || "-._~/:".IndexOf(ch) >= 0;
                if (plain) sb.Append(ch);
                else sb.Append('%').Append(b.ToString("X2", CultureInfo.InvariantCulture));
            }
            return sb.ToString();
        }

        /// Quote one argument the way CommandLineToArgvW reads it back.
        private static string Quote(string arg)
        {
            if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return arg;
            var sb = new StringBuilder("\"");
            int slashes = 0;
            foreach (char ch in arg)
            {
                if (ch == '\\') { slashes++; continue; }
                if (ch == '"') { sb.Append('\\', slashes * 2 + 1); }
                else { sb.Append('\\', slashes); }
                slashes = 0;
                sb.Append(ch);
            }
            sb.Append('\\', slashes * 2);
            sb.Append('"');
            return sb.ToString();
        }

        // ---- Output for the test switches --------------------------------------

        [DllImport("kernel32.dll")]
        private static extern bool AttachConsole(int processId);

        [DllImport("kernel32.dll")]
        private static extern IntPtr GetStdHandle(int handle);

        private static void Print(string line) { Write(-11, line); }

        private static void PrintError(string line) { Write(-12, line); }

        private static void Write(int which, string line)
        {
            // A window program has no console: use the redirected output if there
            // is one (scripts, tests), else the console of the caller.
            IntPtr h = GetStdHandle(which);
            if (h == IntPtr.Zero || h == new IntPtr(-1)) AttachConsole(-1);
            Stream s = which == -11 ? Console.OpenStandardOutput() : Console.OpenStandardError();
            byte[] bytes = new UTF8Encoding(false).GetBytes(line + Environment.NewLine);
            s.Write(bytes, 0, bytes.Length);
            s.Flush();
        }
    }

    /// Just enough JSON to read the launcher's flat config object.
    internal static class MiniJson
    {
        public static Dictionary<string, object> ParseFlatObject(string s)
        {
            var result = new Dictionary<string, object>();
            int i = 0;
            Skip(s, ref i);
            Expect(s, ref i, '{');
            Skip(s, ref i);
            if (Peek(s, i) == '}') return result;
            while (true)
            {
                Skip(s, ref i);
                string key = ReadString(s, ref i);
                Skip(s, ref i);
                Expect(s, ref i, ':');
                Skip(s, ref i);
                result[key] = ReadValue(s, ref i);
                Skip(s, ref i);
                char ch = Peek(s, i);
                i++;
                if (ch == '}') return result;
                if (ch != ',') throw new FormatException("Bad game settings.");
            }
        }

        private static object ReadValue(string s, ref int i)
        {
            char ch = Peek(s, i);
            if (ch == '"') return ReadString(s, ref i);
            if (string.CompareOrdinal(s, i, "true", 0, 4) == 0) { i += 4; return true; }
            if (string.CompareOrdinal(s, i, "false", 0, 5) == 0) { i += 5; return false; }
            if (string.CompareOrdinal(s, i, "null", 0, 4) == 0) { i += 4; return null; }
            int start = i;
            while (i < s.Length && "+-.0123456789eE".IndexOf(s[i]) >= 0) i++;
            double d;
            if (i == start || !double.TryParse(s.Substring(start, i - start), NumberStyles.Float, CultureInfo.InvariantCulture, out d)) throw new FormatException("Bad game settings.");
            return d;
        }

        private static string ReadString(string s, ref int i)
        {
            Expect(s, ref i, '"');
            var sb = new StringBuilder();
            while (true)
            {
                char ch = Peek(s, i++);
                if (ch == '"') return sb.ToString();
                if (ch != '\\') { sb.Append(ch); continue; }
                char e = Peek(s, i++);
                switch (e)
                {
                    case 'n': sb.Append('\n'); break;
                    case 'r': sb.Append('\r'); break;
                    case 't': sb.Append('\t'); break;
                    case 'b': sb.Append('\b'); break;
                    case 'f': sb.Append('\f'); break;
                    case 'u':
                        if (i + 4 > s.Length) throw new FormatException("Bad game settings.");
                        sb.Append((char)int.Parse(s.Substring(i, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture));
                        i += 4;
                        break;
                    default: sb.Append(e); break;
                }
            }
        }

        private static char Peek(string s, int i)
        {
            if (i >= s.Length) throw new FormatException("Bad game settings.");
            return s[i];
        }

        private static void Expect(string s, ref int i, char ch)
        {
            if (Peek(s, i) != ch) throw new FormatException("Bad game settings.");
            i++;
        }

        private static void Skip(string s, ref int i)
        {
            while (i < s.Length && char.IsWhiteSpace(s[i])) i++;
        }
    }
}
