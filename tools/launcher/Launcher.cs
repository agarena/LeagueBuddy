using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

static class Program
{
    static string QuoteArgument(string arg)
    {
        if (arg == null) arg = "";
        if (arg.Length == 0) return "\"\"";

        bool needsQuote = false;
        for (int i = 0; i < arg.Length; i++)
        {
            char c = arg[i];
            if (char.IsWhiteSpace(c) || c == '"')
            {
                needsQuote = true;
                break;
            }
        }
        if (!needsQuote) return arg;

        var sb = new StringBuilder();
        sb.Append('"');
        int backslashes = 0;
        for (int i = 0; i < arg.Length; i++)
        {
            char c = arg[i];
            if (c == '\\')
            {
                backslashes++;
            }
            else if (c == '"')
            {
                sb.Append('\\', backslashes * 2 + 1);
                sb.Append('"');
                backslashes = 0;
            }
            else
            {
                if (backslashes > 0)
                {
                    sb.Append('\\', backslashes);
                    backslashes = 0;
                }
                sb.Append(c);
            }
        }
        if (backslashes > 0) sb.Append('\\', backslashes * 2);
        sb.Append('"');
        return sb.ToString();
    }

    static string BuildArguments(string[] args)
    {
        if (args == null || args.Length == 0) return "";
        var parts = new List<string>();
        for (int i = 0; i < args.Length; i++) parts.Add(QuoteArgument(args[i]));
        return string.Join(" ", parts.ToArray());
    }

    [STAThread]
    static void Main(string[] args)
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string appDir = Path.Combine(baseDir, "程序文件");
        string exeName = Path.GetFileNameWithoutExtension(Application.ExecutablePath) + ".exe";
        string exe = Path.Combine(appDir, exeName);

        if (!File.Exists(exe))
        {
            MessageBox.Show(
                "找不到「程序文件\\" + exeName + "」。\n\n请确认整个文件夹是一起解压的，不要把 exe 单独拖出来。",
                "LeagueBuddy",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return;
        }

        var psi = new ProcessStartInfo
        {
            FileName = exe,
            WorkingDirectory = appDir,
            UseShellExecute = true,
            Arguments = BuildArguments(args),
        };

        try
        {
            Process.Start(psi);
        }
        catch (Exception e)
        {
            MessageBox.Show(
                "启动失败：" + e.Message,
                "LeagueBuddy",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }
}
