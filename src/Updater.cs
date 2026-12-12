using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace DiceScore
{
    /// <summary>Что нашли на странице релизов.</summary>
    public sealed class UpdateInfo
    {
        public bool available { get; set; }
        public string current { get; set; }
        public string version { get; set; }
        public string asset { get; set; }
        public string page { get; set; }
        public long size { get; set; }
        public string sha256 { get; set; }
        public bool installed { get; set; }
        public string error { get; set; }
    }

    /// <summary>
    /// Самообновление из GitHub Releases: смотрим последний релиз, скачиваем его установщик,
    /// сверяем размер и sha256, запускаем установщик тихо. Интернет не обязателен: без сети
    /// Check просто возвращает «обновлений нет».
    /// </summary>
    public static class Updater
    {
        const string Repo = "Sewer01/Peker-kubiki";
        const string AssetName = "Poker-na-kubikah-Setup.exe";
        static readonly string Api = "https://api.github.com/repos/" + Repo + "/releases/latest";
        static readonly string DownloadPrefix = "https://github.com/" + Repo + "/releases/download/";

        public static string CurrentVersion
        {
            get
            {
                var v = typeof(Updater).Assembly.GetName().Version;
                return v == null ? "0.0.0" : v.Major + "." + v.Minor + "." + (v.Build < 0 ? 0 : v.Build);
            }
        }

        /// <summary>Обновлять умеет только установленная копия (из %LOCALAPPDATA%\Programs\...).
        /// Папка разработчика и сборка «рядом с исходниками» сами себя не перезаписывают.</summary>
        public static bool InstalledCopy
        {
            get
            {
                try
                {
                    string dir = Path.GetDirectoryName(System.AppContext.BaseDirectory) ?? "";
                    string userPrograms = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs");
                    return dir.StartsWith(userPrograms, StringComparison.OrdinalIgnoreCase);
                }
                catch (Exception) { return false; }
            }
        }

        static HttpClient NewClient(int seconds)
        {
            var http = new HttpClient { Timeout = TimeSpan.FromSeconds(seconds) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("Poker-na-kubikah");
            http.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
            return http;
        }

        static Version Parse(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return null;
            var m = Regex.Match(raw.Trim(), @"^v?(\d+)\.(\d+)(?:\.(\d+))?");
            if (!m.Success) return null;
            return new Version(int.Parse(m.Groups[1].Value), int.Parse(m.Groups[2].Value),
                int.Parse(string.IsNullOrEmpty(m.Groups[3].Value) ? "0" : m.Groups[3].Value));
        }

        static string Str(JsonElement el, string name)
        {
            JsonElement v;
            return el.TryGetProperty(name, out v) && v.ValueKind == JsonValueKind.String ? v.GetString() : "";
        }

        public static async Task<UpdateInfo> CheckAsync()
        {
            var info = new UpdateInfo { current = CurrentVersion, installed = InstalledCopy };
            try
            {
                using (var http = NewClient(10))
                {
                    string json = await http.GetStringAsync(Api).ConfigureAwait(false);
                    using (var doc = JsonDocument.Parse(json))
                    {
                        var root = doc.RootElement;
                        JsonElement flag;
                        if (root.TryGetProperty("draft", out flag) && flag.ValueKind == JsonValueKind.True) return info;
                        if (root.TryGetProperty("prerelease", out flag) && flag.ValueKind == JsonValueKind.True) return info;

                        var newest = Parse(Str(root, "tag_name"));
                        var here = Parse(CurrentVersion);
                        info.page = Str(root, "html_url");
                        if (newest == null || here == null) return info;

                        JsonElement assets;
                        if (!root.TryGetProperty("assets", out assets) || assets.ValueKind != JsonValueKind.Array) return info;

                        foreach (var a in assets.EnumerateArray())
                        {
                            if (Str(a, "name") != AssetName) continue;
                            var url = Str(a, "browser_download_url");
                            if (!url.StartsWith(DownloadPrefix, StringComparison.OrdinalIgnoreCase)) return info;

                            info.version = newest.Major + "." + newest.Minor + "." + newest.Build;
                            info.asset = url;
                            long size = 0;
                            if (a.TryGetProperty("size", out var sz) && sz.ValueKind == JsonValueKind.Number) size = sz.GetInt64();
                            info.size = size;
                            var digest = Str(a, "digest");
                            if (digest.StartsWith("sha256:")) info.sha256 = digest.Substring(7);
                            info.available = newest > here;
                            return info;
                        }
                    }
                }
            }
            catch (Exception e) { info.error = e.Message; }
            return info;
        }

        /// <summary>Скачивает установщик во временную папку и сверяет с тем, что показал GitHub.</summary>
        public static async Task<string> DownloadAsync(UpdateInfo info)
        {
            if (string.IsNullOrEmpty(info.asset) || !info.asset.StartsWith(DownloadPrefix, StringComparison.OrdinalIgnoreCase))
                throw new Exception("Адрес обновления не с GitHub");

            string folder = Path.Combine(Path.GetTempPath(), "poker-kubiki-update");
            Directory.CreateDirectory(folder);
            string dest = Path.Combine(folder, AssetName);

            using (var http = NewClient(1800))
            using (var r = await http.GetAsync(info.asset, HttpCompletionOption.ResponseHeadersRead).ConfigureAwait(false))
            {
                if (!r.IsSuccessStatusCode) throw new Exception("GitHub ответил " + (int)r.StatusCode);
                using (var src = await r.Content.ReadAsStreamAsync().ConfigureAwait(false))
                using (var fs = new FileStream(dest, FileMode.Create, FileAccess.Write, FileShare.None))
                using (var sha = System.Security.Cryptography.SHA256.Create())
                {
                    var buffer = new byte[1 << 20];
                    long total = 0;
                    int read;
                    while ((read = await src.ReadAsync(buffer, 0, buffer.Length).ConfigureAwait(false)) > 0)
                    {
                        await fs.WriteAsync(buffer, 0, read).ConfigureAwait(false);
                        sha.TransformBlock(buffer, 0, read, null, 0);
                        total += read;
                    }
                    sha.TransformFinalBlock(new byte[0], 0, 0);
                    var hex = BitConverter.ToString(sha.Hash).Replace("-", "").ToLowerInvariant();

                    if (info.size > 0 && total != info.size)
                    { try { File.Delete(dest); } catch (Exception) { } throw new Exception("Размер файла не совпал"); }
                    if (!string.IsNullOrEmpty(info.sha256) && hex != info.sha256)
                    { try { File.Delete(dest); } catch ( Exception) { } throw new Exception("Контрольная сумма не совпала"); }
                }
            }
            return dest;
        }

        /// <summary>Запускает установщик отдельно: он закроет игру, заменит файлы и откроет её заново.</summary>
        public static void Run(string installer)
        {
            var psi = new ProcessStartInfo(installer, "/SILENT /SUPPRESSMSGBOXES /CLOSEAPPLICATIONS /NORESTART")
            {
                UseShellExecute = true
            };
            Process.Start(psi);
        }

        /// <summary>Проверить, скачать и запустить. Возвращает текст для человека.</summary>
        public static async Task<string> UpdateNowAsync()
        {
            var info = await CheckAsync().ConfigureAwait(false);
            if (!info.available) return "Обновлений нет — стоит версия " + info.current;
            string installer = await DownloadAsync(info).ConfigureAwait(false);
            Run(installer);
            return "Скачано " + info.version + ", устанавливаю";
        }
    }
}
