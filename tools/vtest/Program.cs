using System;
using System.IO;
using System.Text;
using System.Text.Json;
using Vosk;

static class VTest
{
    static int Main(string[] args)
    {
        string modelPath = args.Length > 0 ? args[0] : @"..\model\vosk-model-small-ru-0.22";
        string wav = args.Length > 1 ? args[1] : Path.Combine(Path.GetTempPath(), "say-test.wav");
        bool useGrammar = args.Length <= 2 || args[2] != "free";
        Console.OutputEncoding = Encoding.UTF8;

        Console.WriteLine("модель: " + modelPath + " ; wav: " + wav + " ; грамматика: " + useGrammar);
        Vosk.Vosk.SetLogLevel(0);
        var model = new Model(modelPath);
        Console.WriteLine("модель загружена");

        string grammar = "[\"иван\",\"шанс\",\"тридцать\",\"три\",\"дцать\",\"ноль\",\"[unk]\"]";
        var rec = useGrammar ? new VoskRecognizer(model, 16000.0f, grammar) : new VoskRecognizer(model, 16000.0f);
        Console.WriteLine("распознаватель создан");

        var all = File.ReadAllBytes(wav);
        int at = DataOffset(all, out int len);
        Console.WriteLine("аудио байт: " + len + " с offset " + at);

        string lastPartial = "";
        int pos = at, end = at + len, chunk = 3200, frames = 0, endpoints = 0;
        while (pos < end)
        {
            int n = Math.Min(chunk, end - pos);
            var buf = new byte[n];
            Array.Copy(all, pos, buf, 0, n);
            pos += n; frames++;
            bool ep = rec.AcceptWaveform(buf, n);
            if (ep)
            {
                endpoints++;
                Console.WriteLine("КОНЕЦ ФРАЗЫ → " + rec.Result());
            }
            else
            {
                string p = rec.PartialResult();
                if (p != lastPartial && p != "{\"partial\":\"\"}" && p != "{\"partial\": \"\"}")
                {
                    lastPartial = p;
                    Console.WriteLine("часть: " + p);
                }
            }
        }
        Console.WriteLine("кадров: " + frames + ", концов фраз: " + endpoints);
        Console.WriteLine("ФИНАЛ: " + rec.FinalResult());
        rec.Dispose(); model.Dispose();
        return 0;
    }

    static int DataOffset(byte[] a, out int length)
    {
        for (int i = 12; i < a.Length - 8; i++)
        {
            if (a[i] == 'd' && a[i + 1] == 'a' && a[i + 2] == 't' && a[i + 3] == 'a')
            {
                length = BitConverter.ToInt32(a, i + 4);
                return i + 8;
            }
        }
        length = a.Length - 44;
        return 44;
    }
}
