using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace DiceScore
{
    static class Program
    {
        static MiniServer server;
        static VoskEngine vosk;
        static string logFile;
        static string dataDir;
        static string url = "";

        [STAThread]
        static void Main(string[] args)
        {
            try { Application.SetHighDpiMode(HighDpiMode.SystemAware); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            try { Run(args); }
            catch (Exception e)
            {
                Log("сбой: " + e);
                Fatal(e.Message);
            }
        }

        static void Run(string[] args)
        {
            var baseDir = System.AppContext.BaseDirectory;
            dataDir = PrepareDataDir(baseDir);
            logFile = Path.Combine(dataDir, "log.txt");
            AppLog.File = logFile;

            var only = new Mutex(true, "DiceScore_Kubiki_Single", out bool fresh);
            if (!fresh)
            {
                int otherPort = ReadPort();
                if (otherPort > 0) OpenBrowser("http://127.0.0.1:" + otherPort + "/");
                Log("второй экземпляр — открыто окно существующего");
                return;
            }

            string webRoot = FindUp(baseDir, "web");
            if (webRoot == null) { Fatal("Рядом с программой нет папки web с файлом index.html"); return; }

            string modelDir = FindModel(baseDir);
            vosk = modelDir != null ? new VoskEngine(modelDir) : null;
            if (vosk != null) vosk.LoadInBackground(); else Log("офлайн-модель Vosk не найдена — будет только онлайн-распознавание");

            server = new MiniServer(webRoot, Path.Combine(dataDir, "state.json"), vosk);
            server.Start();
            File.WriteAllText(Path.Combine(dataDir, "port.txt"), server.Port.ToString());
            url = "http://127.0.0.1:" + server.Port + "/";
            Log("сервер на " + url + ", web=" + webRoot + ", модель=" + (modelDir ?? "нет"));

            if (Array.IndexOf(args, "--no-browser") < 0) OpenBrowser(url);

            Application.Run(new AppContext(url));
            Cleanup();
        }

        static void Cleanup()
        {
            try { server?.Dispose(); } catch { }
            try { vosk?.Dispose(); } catch { }
        }

        /// <summary>Значок в трее: окно можно открыть заново, программу — закрыть.</summary>
        sealed class AppContext : ApplicationContext
        {
            bool toldNoWindow;
            readonly NotifyIcon icon;
            readonly System.Windows.Forms.Timer timer;
            readonly DateTime started = DateTime.Now;

            public AppContext(string url)
            {
                var menu = new ContextMenuStrip();
                menu.Items.Add("Открыть окно игры", null, (s, e) => OpenBrowser(url));
                menu.Items.Add("Проверить обновления", null, (s, e) => CheckUpdates());
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add("Выход", null, (s, e) => { ExitThread(); });

                Icon tray = null;
                try { tray = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
                icon = new NotifyIcon
                {
                    Icon = tray ?? SystemIcons.Application,
                    Text = "Покер на кубиках: " + url,
                    Visible = true,
                    ContextMenuStrip = menu
                };
                icon.DoubleClick += (s, e) => OpenBrowser(url);

                timer = new System.Windows.Forms.Timer { Interval = 5000 };
                timer.Tick += (s, e) => Watchdog();
                timer.Start();
            }

            void Watchdog()
            {
                var idle = (DateTime.Now - server.LastSeen).TotalSeconds;
                if (server.SeenOnce && idle > 45) { Log("страница закрыта — выхожу"); ExitThread(); }
                else if (!server.SeenOnce && !toldNoWindow && (DateTime.Now - started).TotalSeconds > 180)
                { toldNoWindow = true; Log("окно само не открылось — программа осталась в трее: открой её двойным кликом по значку или пунктом меню"); }
            }

            protected override void ExitThreadCore()
            {
                try { timer.Stop(); timer.Dispose(); } catch { }
                try { icon.Visible = false; icon.Dispose(); } catch { }
                base.ExitThreadCore();
            }
        }

        /* ---------- запуск браузера ---------- */
        static void OpenBrowser(string target)
        {
            string exe = FindBrowser();
            try
            {
                if (exe != null)
                {
                    string profile = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DiceScore", "browser");
                    Directory.CreateDirectory(profile);
                    var psi = new ProcessStartInfo(exe)
                    {
                        UseShellExecute = false,
                        Arguments = string.Join(" ", new[]
                        {
                            "--user-data-dir=\"" + profile + "\"",
                            "--app=" + target,
                            "--class=DiceScore",
                            // микрофон: разрешение спрашиваем у браузера один раз — фиктивный флаг
                            // --use-fake-ui-for-media-stream Edge показывает жёлтым предупреждением
                            "--autoplay-policy=no-user-gesture-required",
                            "--no-first-run", "--no-default-browser-check", "--disable-sync",
                            "--disable-session-crashed-bubble", "--hide-crash-restore-bubble",
                            "--window-size=1400,900"
                        })
                    };
                    Process.Start(psi);
                    Log("браузер: " + exe);
                    return;
                }
                Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
                Log("браузер: через проводник Windows");
            }
            catch (Exception e) { Log("не удалось открыть браузер: " + e.Message); }
        }

        static string FindBrowser()
        {
            var pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            var pf64 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var candidates = new[]
            {
                Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf64, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf64, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(local, @"Chromium\Application\chrome.exe"),
                Path.Combine(pf64, @"Chromium\Application\chrome.exe")
            };
            foreach (var c in candidates) if (File.Exists(c)) return c;
            return null;
        }

        /* ---------- поиск папок ---------- */
        static string PrepareDataDir(string baseDir)
        {
            string local = Path.Combine(baseDir, "data");
            try
            {
                Directory.CreateDirectory(local);
                var probe = Path.Combine(local, ".write");
                File.WriteAllText(probe, "x");
                File.Delete(probe);
                return local;
            }
            catch (Exception)
            {
                string alt = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DiceScore");
                Directory.CreateDirectory(alt);
                return alt;
            }
        }

        static string FindUp(string start, string name)
        {
            var dir = new DirectoryInfo(start);
            for (int i = 0; i < 4 && dir != null; i++, dir = dir.Parent)
            {
                string candidate = Path.Combine(dir.FullName, name);
                if (Directory.Exists(candidate)) return candidate;
            }
            return null;
        }

        static string FindModel(string baseDir)
        {
            var roots = new List<string>();
            var dir = new DirectoryInfo(baseDir);
            for (int i = 0; i < 3 && dir != null; i++, dir = dir.Parent)
            {
                roots.Add(Path.Combine(dir.FullName, "model"));
                roots.Add(dir.FullName);
            }
            foreach (var root in roots)
            {
                if (!Directory.Exists(root)) continue;
                if (LooksLikeModel(root)) return root;
                try
                {
                    foreach (var sub in Directory.GetDirectories(root, "vosk-model-*"))
                        if (LooksLikeModel(sub)) return sub;
                }
                catch (Exception) { }
            }
            return null;
        }

        static bool LooksLikeModel(string path)
        {
            return File.Exists(Path.Combine(path, "am", "final.mdl")) ||
                   Directory.Exists(Path.Combine(path, "conf")) && Directory.Exists(Path.Combine(path, "graph"));
        }

        static int ReadPort()
        {
            try
            {
                string f = Path.Combine(dataDir, "port.txt");
                if (File.Exists(f)) return int.TryParse(File.ReadAllText(f).Trim(), out int p) ? p : 0;
            }
            catch (Exception) { }
            return 0;
        }

        /* ---------- журнал ---------- */
        static void Log(string message) { AppLog.Write(message); }

        static void CheckUpdates()
        {
            var info = Updater.CheckAsync().GetAwaiter().GetResult();
            if (!info.installed)
            {
                MessageBox.Show("Есть версия " + (string.IsNullOrEmpty(info.version) ? "— обновления не найдены" : info.version) +
                    ". Эта копия запущена не из папки установки, поэтому сама себя она не перезаписывает." +
                    Environment.NewLine + Environment.NewLine + "Установи программу инсталлятором — тогда обновления будут приходить сами.",
                    "Покер на кубиках", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (!info.available)
            {
                MessageBox.Show("Обновлений нет. Стоит версия " + info.current + ".",
                    "Покер на кубиках", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (MessageBox.Show("Доступна версия " + info.version + " (сейчас " + info.current + ")." +
                    Environment.NewLine + "Скачать и установить? Игра закроется и откроется сама.",
                    "Покер на кубиках", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            try
            {
                string path = Updater.DownloadAsync(info).GetAwaiter().GetResult();
                Updater.Run(path);
            }
            catch (Exception e)
            {
                MessageBox.Show("Не получилось обновить: " + e.Message, "Покер на кубиках",
                    MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        static void Fatal(string message)
        {
            MessageBox.Show(message, "Покер на кубиках", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
