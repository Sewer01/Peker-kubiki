using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using Vosk;

namespace DiceScore
{
    /// <summary>Загружает офлайн-модель Vosk и раздаёт распознаватели подключениям.</summary>
    public sealed class VoskEngine : IDisposable
    {
        readonly string modelPath;
        readonly object gate = new object();
        Model model;

        public bool Ready { get { lock (gate) return model != null; } }
        public string Error { get; private set; }
        public string ModelPath { get { return modelPath; } }

        static readonly bool GrammarUsable = ProbeGrammar();

        /// <summary>
        /// Привязка Vosk передаёт грамматику как ANSI-строку, а движок ждёт UTF-8.
        /// Значит список слов сработает только если кодовая страница процесса — UTF-8
        /// (включается манифестом). Проверяем это один раз; если нет — распознаём без грамматики.
        /// </summary>
        static bool ProbeGrammar()
        {
            try
            {
                var want = Encoding.UTF8.GetBytes("шанс");
                IntPtr p = System.Runtime.InteropServices.Marshal.StringToHGlobalAnsi("шанс");
                try
                {
                    var bytes = new System.Collections.Generic.List<byte>();
                    for (int i = 0; ; i++)
                    {
                        byte b = System.Runtime.InteropServices.Marshal.ReadByte(p, i);
                        if (b == 0) break;
                        bytes.Add(b);
                        if (bytes.Count > 32) break;
                    }
                    if (bytes.Count != want.Length) return false;
                    for (int i = 0; i < want.Length; i++) if (bytes[i] != want[i]) return false;
                    return true;
                }
                finally { System.Runtime.InteropServices.Marshal.FreeHGlobal(p); }
            }
            catch (Exception) { return false; }
        }

        public VoskEngine(string modelPath) { this.modelPath = modelPath; }

        public void LoadInBackground()
        {
            if (string.IsNullOrEmpty(modelPath) || !Directory.Exists(modelPath))
            {
                Error = "модель не найдена";
                return;
            }
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    try { Vosk.Vosk.SetLogLevel(0); } catch { }
                    var m = new Model(modelPath);
                    lock (gate) model = m;
                    Error = null;
                }
                catch (Exception e) { Error = e.Message; }
            });
        }

        public VoskRecognizer Create(string grammar)
        {
            lock (gate)
            {
                if (model == null) return null;
                try
                {
                    if (GrammarUsable) return new VoskRecognizer(model, 16000.0f, grammar);
                    return new VoskRecognizer(model, 16000.0f);
                }
                catch (Exception e) { Error = e.Message; return null; }
            }
        }

        public static bool GrammarSupported { get { return GrammarUsable; } }

        public void Dispose()
        {
            lock (gate) { try { model?.Dispose(); } catch { } model = null; }
        }
    }

    /// <summary>Одно голосовое подключение: кадры WebSocket → Vosk → текст обратно в страницу.</summary>
    public static class VoiceSession
    {
        const string Guid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

        public static void Run(NetworkStream stream, Dictionary<string, string> headers, VoskEngine vosk)
        {
            if (!headers.TryGetValue("Sec-WebSocket-Key", out var k)) return;
            string accept;
            using (var sha = SHA1.Create())
                accept = Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(k.Trim() + Guid)));

            var handshake = "HTTP/1.1 101 Switching Protocols\r\n" +
                            "Upgrade: websocket\r\n" +
                            "Connection: Upgrade\r\n" +
                            "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
            var hb = Encoding.ASCII.GetBytes(handshake);
            stream.Write(hb, 0, hb.Length);
            stream.Flush();

            var ws = new WsConn(stream);
            VoskRecognizer rec = null;
            string lastPartial = "";
            try
            {
                ws.SendText("{\"type\":\"status\",\"vosk\":" + (vosk != null && vosk.Ready ? "true" : "false") +
                            ",\"error\":\"" + Json.Escape(vosk == null ? "нет модели" : vosk.Error) + "\"}");

                while (true)
                {
                    var f = ws.ReadFrame();
                    if (f == null || f.Opcode == 8) break;
                    if (f.Opcode == 9) { ws.Send(10, f.Payload); continue; }
                    if (f.Opcode == 2)
                    {
                        if (rec == null) continue;
                        bool endpoint;
                        try { endpoint = rec.AcceptWaveform(f.Payload, f.Payload.Length); }
                        catch (Exception e) { ws.SendText("{\"type\":\"error\",\"message\":\"" + Json.Escape(e.Message) + "\"}"); break; }
                        if (endpoint)
                        {
                            var text = Text(rec.Result());
                            ws.SendText("{\"type\":\"result\",\"text\":\"" + Json.Escape(text) + "\"}");
                            lastPartial = "";
                        }
                        else
                        {
                            var text = Text(rec.PartialResult());
                            if (text != lastPartial && text.Length > 0)
                            {
                                lastPartial = text;
                                ws.SendText("{\"type\":\"partial\",\"text\":\"" + Json.Escape(text) + "\"}");
                            }
                        }
                        continue;
                    }
                    if (f.Opcode != 1) continue;

                    string msg = Encoding.UTF8.GetString(f.Payload);
                    string type = Field(msg, "type");
                    if (type == "start" || type == "grammar")
                    {
                        var words = Words(msg);
                        var grammar = Json.GrammarFromWords(words);
                        try { rec?.Dispose(); } catch { }
                        rec = vosk.Create(grammar);
                        AppLog.Write("голос: распознаватель " + (rec == null ? "не создан" : "готов") +
                                  ", слов в грамматике " + words.Count);
                        if (rec == null)
                        {
                            ws.SendText("{\"type\":\"error\",\"message\":\"офлайн-модель не готова: " +
                                        Json.Escape(vosk == null ? "нет" : vosk.Error) + "\"}");
                        }
                        else ws.SendText("{\"type\":\"ready\",\"words\":" + words.Count + "}");
                        lastPartial = "";
                    }
                    else if (type == "stop")
                    {
                        if (rec != null)
                        {
                            var text = Text(rec.FinalResult());
                            if (text.Length > 0) ws.SendText("{\"type\":\"result\",\"text\":\"" + Json.Escape(text) + "\"}");
                        }
                    }
                    else if (type == "ping") ws.SendText("{\"type\":\"pong\"}");
                }

                if (rec != null)
                {
                    var text = Text(rec.FinalResult());
                    if (text.Length > 0) ws.SendText("{\"type\":\"result\",\"text\":\"" + Json.Escape(text) + "\"}");
                }
            }
            catch (IOException e) { AppLog.Write("голос: поток закрыт — " + e.Message); }
            catch (SocketException e) { AppLog.Write("голос: обрыв связи — " + e.Message); }
            catch (Exception e) { AppLog.Write("голос: сбой — " + e); }
            finally { try { rec?.Dispose(); } catch { } ws.Close(); }
        }

        static string Text(string json)
        {
            if (string.IsNullOrEmpty(json)) return "";
            var t = Field(json, "text");
            if (string.IsNullOrEmpty(t)) return "";
            return t.Replace("[unk]", " ").Replace("  ", " ").Trim();
        }

        static string Field(string json, string name)
        {
            try
            {
                using (var doc = JsonDocument.Parse(json))
                {
                    JsonElement root = doc.RootElement;
                    if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty(name, out var v))
                    {
                        if (v.ValueKind == JsonValueKind.String) return v.GetString();
                        return v.ToString();
                    }
                    // Vosk кладёт текст и в массив альтернатив
                    if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("alternatives", out var al)
                        && al.ValueKind == JsonValueKind.Array && al.GetArrayLength() > 0)
                    {
                        var first = al[0];
                        if (first.TryGetProperty("text", out var t)) return t.GetString();
                    }
                }
            }
            catch (Exception) { }
            return null;
        }

        static List<string> Words(string json)
        {
            var list = new List<string>();
            try
            {
                using (var doc = JsonDocument.Parse(json))
                {
                    if (doc.RootElement.TryGetProperty("grammar", out var g) && g.ValueKind == JsonValueKind.Array)
                        foreach (var w in g.EnumerateArray())
                            if (w.ValueKind == JsonValueKind.String) list.Add(w.GetString());
                }
            }
            catch (Exception) { }
            if (list.Count == 0) list.Add("[unk]");
            return list;
        }
    }

    /// <summary>Минимальный WebSocket поверх обычного потока: только текст и бинарные кадры.</summary>
    public sealed class WsConn
    {
        readonly Stream s;
        readonly object writeGate = new object();

        public WsConn(Stream s) { this.s = s; }

        public sealed class Frame
        {
            public int Opcode;
            public byte[] Payload;
        }

        byte[] ReadN(int n)
        {
            var b = new byte[n];
            int got = 0;
            while (got < n)
            {
                int k = s.Read(b, got, n - got);
                if (k <= 0) return null;
                got += k;
            }
            return b;
        }

        public Frame ReadFrame()
        {
            var h = ReadN(2);
            if (h == null) return null;
            int opcode = h[0] & 0x0F;
            bool masked = (h[1] & 0x80) != 0;
            long len = h[1] & 0x7F;
            if (len == 126)
            {
                var e = ReadN(2); if (e == null) return null;
                len = (e[0] << 8) | e[1];
            }
            else if (len == 127)
            {
                var e = ReadN(8); if (e == null) return null;
                len = 0;
                for (int i = 0; i < 8; i++) len = (len << 8) | e[i];
            }
            if (len > 32L * 1024 * 1024) return null;

            byte[] mask = masked ? ReadN(4) : null;
            if (masked && mask == null) return null;

            var payload = ReadN((int)len);
            if (payload == null) return null;
            if (masked) for (int i = 0; i < payload.Length; i++) payload[i] ^= mask[i % 4];
            return new Frame { Opcode = opcode, Payload = payload };
        }

        public void SendText(string text) { Send(1, Encoding.UTF8.GetBytes(text)); }

        public void Send(int opcode, byte[] payload)
        {
            lock (writeGate)
            {
                var head = new List<byte>(10) { (byte)(0x80 | opcode) };
                if (payload.Length < 126) head.Add((byte)payload.Length);
                else if (payload.Length <= 0xFFFF)
                {
                    head.Add(126);
                    head.Add((byte)(payload.Length >> 8));
                    head.Add((byte)(payload.Length & 0xFF));
                }
                else
                {
                    head.Add(127);
                    for (int i = 7; i >= 0; i--) head.Add((byte)(((long)payload.Length) >> (8 * i)));
                }
                var h = head.ToArray();
                s.Write(h, 0, h.Length);
                if (payload.Length > 0) s.Write(payload, 0, payload.Length);
                s.Flush();
            }
        }

        public void Close()
        {
            try { Send(8, new byte[0]); } catch { }
            try { s.Close(); } catch { }
        }
    }
}
