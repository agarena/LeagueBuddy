using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

// 兼容旧版更新器（旧更新器校验更新包里必须存在 程序文件\LeagueBuddy.exe）。
// 新版本主程序是 LeagueBuddyCore.exe，首次启动时主程序会删除这个转发入口。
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
        var parts = new List<string>();
        bool hasFromLauncher = false;
        if (args != null)
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--from-launcher", StringComparison.OrdinalIgnoreCase)) hasFromLauncher = true;
                parts.Add(QuoteArgument(args[i]));
            }
        }
        if (!hasFromLauncher) parts.Add("--from-launcher");
        return string.Join(" ", parts.ToArray());
    }

    [STAThread]
    static int Main(string[] args)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        string core = Path.Combine(dir, "LeagueBuddyCore.exe");
        if (!File.Exists(core))
        {
            MessageBox.Show(
                "找不到主程序，请回到上一级文件夹双击 LeagueBuddy.exe 启动。",
                "LeagueBuddy",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error,
                MessageBoxDefaultButton.Button1,
                MessageBoxOptions.DefaultDesktopOnly);
            return 1;
        }
        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = core,
                WorkingDirectory = dir,
                UseShellExecute = true,
                Arguments = BuildArguments(args),
            });
        }
        catch (Exception e)
        {
            MessageBox.Show(
                "启动失败：" + e.Message + "\n\n请回到上一级文件夹双击 LeagueBuddy.exe 启动。",
                "LeagueBuddy",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error,
                MessageBoxDefaultButton.Button1,
                MessageBoxOptions.DefaultDesktopOnly);
            return 1;
        }
        return 0;
    }
}
