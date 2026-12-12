using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;

namespace DiceScore
{
    /// <summary>Крошечный HTTP-сервер: раздаёт страницу, хранит партию, принимает аудио для Vosk.</summary>
    public sealed class MiniServer : IDisposable
    {
        const int BasePort = 48117;
        readonly TcpListener listener;
        readonly string webRoot;
        readonly string stateFile;
        readonly VoskEngine vosk;
        readonly CancellationTokenSource cts = new CancellationTokenSource();
        int failed;

        public int Port { get; private set; }
        public DateTime LastSeen { get; private set; } = DateTime.Now;
        public bool SeenOnce { get; private set; }

        public MiniServer(string webRoot, string stateFile, VoskEngine vosk)
        {
            this.webRoot = webRoot;
            this.stateFile = stateFile;
            this.vosk = vosk;
            Port = PickPort(BasePort);
            listener = new TcpListener(IPAddress.Loopback, Port);
        }

        static int PickPort(int start)
        {
            for (int p = start; p < start + 20; p++)
            {
                try
                {
                    var probe = new TcpListener(IPAddress.Loopback, p);
                    probe.Start(); probe.Stop();
                    return p;
                }
                catch (SocketException) { }
            }
            return start;
        }

        public void Start()
        {
            listener.Start();
            ThreadPool.QueueUserWorkItem(delegate
            {
                while (!cts.IsCancellationRequested)
                {
                    TcpClient client;
                    try { client = listener.AcceptTcpClient(); }
                    catch { return; }
                    ThreadPool.QueueUserWorkItem(delegate { try { Handle(client); } catch (Exception e) { AppLog.Write("соединение: " + e.Message); } finally { SafeClose(client); } });
                }
            });
        }

        static void SafeClose(TcpClient c) { try { c.Close(); } catch { } }

        void Handle(TcpClient client)
        {
            client.NoDelay = true;
            var stream = client.GetStream();
            var header = ReadHeaders(stream);
            if (header == null) return;

            string requestLine = header.Length > 0 ? header[0] : "";
            var parts = requestLine.Split(' ');
            if (parts.Length < 2) return;
            string method = parts[0];
            string rawPath = parts[1];
            string path = rawPath.Split('?')[0];

            var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 1; i < header.Length; i++)
            {
                int colon = header[i].IndexOf(':');
                if (colon <= 0) continue;
                headers[header[i].Substring(0, colon).Trim()] = header[i].Substring(colon + 1).Trim();
            }

            if (path.StartsWith("/ws"))
            {
                if (headers.TryGetValue("Upgrade", out var up) && up.ToLowerInvariant().Contains("websocket"))
                    VoiceSession.Run(stream, headers, vosk);
                return;
            }

            byte[] body = null;
            if (headers.TryGetValue("Content-Length", out var cl) && int.TryParse(cl, out int len) && len > 0)
            {
                if (len > 8 * 1024 * 1024) { Respond(stream, 413, "text/plain", Encoding.UTF8.GetBytes("too big")); return; }
                body = ReadExact(stream, len);
                if (body == null) return;
            }

            if (path == "/api/health")
            {
                var json = "{\"ok\":true,\"vosk\":" + (vosk != null && vosk.Ready ? "true" : "false") +
                           ",\"grammar\":" + (VoskEngine.GrammarSupported ? "true" : "false") +
                           ",\"port\":" + Port + ",\"voskError\":\"" + Json.Escape(vosk == null ? "" : vosk.Error) + "\"}";
                Respond(stream, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
                return;
            }
            if (path == "/api/ping")
            {
                LastSeen = DateTime.Now; SeenOnce = true;
                Respond(stream, 200, "application/json", Encoding.UTF8.GetBytes("{\"ok\":true}"));
                return;
            }
            if (path == "/api/update")
            {
                try
                {
                    if (method == "POST")
                    {
                        string msg = Updater.UpdateNowAsync().GetAwaiter().GetResult();
                        Respond(stream, 200, "application/json; charset=utf-8",
                            Encoding.UTF8.GetBytes("{\"ok\":true,\"message\":\"" + Json.Escape(msg) + "\"}"));
                    }
                    else
                    {
                        var info = Updater.CheckAsync().GetAwaiter().GetResult();
                        Respond(stream, 200, "application/json; charset=utf-8",
                            Encoding.UTF8.GetBytes(JsonSerializer.Serialize(info)));
                    }
                }
                catch (Exception e)
                {
                    Respond(stream, 500, "application/json; charset=utf-8",
                        Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"" + Json.Escape(e.Message) + "\"}"));
                }
                return;
            }
            if (path == "/api/state")
            {
                if (method == "POST" && body != null)
                {
                    try
                    {
                        WriteAtomic(stateFile, body);
                        Respond(stream, 200, "application/json", Encoding.UTF8.GetBytes("{\"ok\":true}"));
                    }
                    catch (Exception e)
                    {
                        Respond(stream, 500, "application/json; charset=utf-8",
                            Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"" + Json.Escape(e.Message) + "\"}"));
                    }
                    return;
                }
                byte[] data = File.Exists(stateFile) ? File.ReadAllBytes(stateFile) : Encoding.UTF8.GetBytes("{}");
                Respond(stream, 200, "application/json; charset=utf-8", data);
                return;
            }

            if (method != "GET" && method != "HEAD") { Respond(stream, 405, "text/plain", new byte[0]); return; }
            ServeFile(stream, path);
        }

        void ServeFile(NetworkStream stream, string path)
        {
            string rel = path == "/" || path.Length == 0 ? "index.html" : path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            if (rel.IndexOf("..", StringComparison.Ordinal) >= 0) { Respond(stream, 403, "text/plain", new byte[0]); return; }
            string full = Path.Combine(webRoot, rel);
            if (!File.Exists(full))
            {
                Interlocked.Increment(ref failed);
                Respond(stream, 404, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("not found: " + rel));
                return;
            }
            Respond(stream, 200, ContentType(full), File.ReadAllBytes(full));
        }

        static string ContentType(string path)
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            switch (ext)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js": return "text/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".svg": return "image/svg+xml";
                case ".png": return "image/png";
                case ".ico": return "image/x-icon";
                case ".wasm": return "application/wasm";
                default: return "application/octet-stream";
            }
        }

        static void WriteAtomic(string file, byte[] data)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            string tmp = file + ".tmp";
            File.WriteAllBytes(tmp, data);
            if (File.Exists(file)) File.Replace(tmp, file, null);
            else File.Move(tmp, file);
        }

        static void Respond(NetworkStream s, int code, string type, byte[] body)
        {
            string head = "HTTP/1.1 " + code + " " + Reason(code) + "\r\n" +
                          "Content-Type: " + type + "\r\n" +
                          "Content-Length: " + body.Length + "\r\n" +
                          "Cache-Control: no-store\r\n" +
                          "Referrer-Policy: no-referrer\r\n" +
                          "Connection: close\r\n\r\n";
            var h = Encoding.ASCII.GetBytes(head);
            s.Write(h, 0, h.Length);
            if (body.Length > 0) s.Write(body, 0, body.Length);
            s.Flush();
        }

        static string Reason(int code)
        {
            switch (code)
            {
                case 200: return "OK";
                case 403: return "Forbidden";
                case 404: return "Not Found";
                case 405: return "Method Not Allowed";
                case 413: return "Payload Too Large";
                default: return "Server Error";
            }
        }

        static string[] ReadHeaders(NetworkStream s)
        {
            var buf = new MemoryStream(4096);
            int crlf = 0;
            while (true)
            {
                int b;
                try { b = s.ReadByte(); } catch { break; }
                if (b < 0) break;
                buf.WriteByte((byte)b);
                if (b == '\n') { crlf++; if (crlf >= 2) break; }
                else if (b != '\r') crlf = 0;
                if (buf.Length > 64 * 1024) return null;
            }
            if (buf.Length == 0) return null;
            var text = Encoding.UTF8.GetString(buf.ToArray()).Replace("\r\n", "\n");
            var lines = text.Split('\n');
            return lines;
        }

        static byte[] ReadExact(NetworkStream s, int count)
        {
            var data = new byte[count];
            int got = 0;
            while (got < count)
            {
                int n;
                try { n = s.Read(data, got, count - got); } catch { return null; }
                if (n <= 0) return null;
                got += n;
            }
            return data;
        }

        public void Dispose()
        {
            try { cts.Cancel(); listener.Stop(); } catch { }
        }
    }

    public static class Json
    {
        public static string Escape(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            var sb = new StringBuilder(s.Length + 8);
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 32) sb.Append("\\u").Append(((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            return sb.ToString();
        }

        /// <summary>Собирает грамматический список для Vosk: ["иван","шанс","[unk]"].</summary>
        public static string GrammarFromWords(IEnumerable<string> words)
        {
            var seen = new HashSet<string>();
            var sb = new StringBuilder("[");
            bool first = true;
            foreach (var w in words)
            {
                if (string.IsNullOrWhiteSpace(w)) continue;
                var clean = w.Trim().ToLowerInvariant();
                if (clean == "[unk]") continue;
                if (!seen.Add(clean)) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append('"').Append(Escape(clean)).Append('"');
            }
            if (!first) sb.Append(',');
            sb.Append("\"[unk]\"]");
            return sb.ToString();
        }
    }
}
