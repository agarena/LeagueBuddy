using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

static class Program
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    static extern bool DeleteFile(string lpFileName);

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
        var parts = new List<string>();
        bool hasNoSandbox = false;
        if (args != null)
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--no-sandbox", StringComparison.OrdinalIgnoreCase)) hasNoSandbox = true;
                parts.Add(QuoteArgument(args[i]));
            }
        }
        if (!hasNoSandbox) parts.Add("--no-sandbox");
        return string.Join(" ", parts.ToArray());
    }

    static void UnblockDirectory(string dir)
    {
        try
        {
            DeleteFile(dir.TrimEnd('\\', '/') + ":Zone.Identifier");
        }
        catch { }
        try
        {
            if (!Directory.Exists(dir)) return;
            string[] files = Directory.GetFiles(dir, "*", SearchOption.AllDirectories);
            for (int i = 0; i < files.Length; i++)
            {
                try
                {
                    DeleteFile(files[i] + ":Zone.Identifier");
                }
                catch { }
            }
        }
        catch { }
    }

    [STAThread]
    static void Main(string[] args)
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string appDir = Path.Combine(baseDir, "程序文件");
        string exeName = Path.GetFileNameWithoutExtension(Application.ExecutablePath) + ".exe";
        string exe = Path.Combine(appDir, exeName);

        UnblockDirectory(baseDir);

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
