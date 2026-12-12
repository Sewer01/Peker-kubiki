using System;
using System.IO;

namespace DiceScore
{
    /// <summary>Журнал в data\log.txt — по нему видно, что произошло с голосом и сервером.</summary>
    public static class AppLog
    {
        public static string File;
        static readonly object gate = new object();

        public static void Write(string message)
        {
            string path = File;
            if (string.IsNullOrEmpty(path)) return;
            try
            {
                lock (gate)
                    System.IO.File.AppendAllText(path, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message + Environment.NewLine);
            }
            catch (Exception) { }
        }
    }
}
