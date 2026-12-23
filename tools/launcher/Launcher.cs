using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Program
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    static extern bool DeleteFile(string lpFileName);

    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr hWnd);

    const int UnblockMaxFiles = 4000;
    static int unblockCount = 0;
    static DateTime unblockDeadline;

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

    const string InnerExeName = "LeagueBuddyCore.exe";

    static string BuildArguments(string[] args)
    {
        var parts = new List<string>();
        bool hasNoSandbox = false;
        bool hasFromLauncher = false;
        if (args != null)
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--no-sandbox", StringComparison.OrdinalIgnoreCase)) hasNoSandbox = true;
                if (string.Equals(args[i], "--from-launcher", StringComparison.OrdinalIgnoreCase)) hasFromLauncher = true;
                parts.Add(QuoteArgument(args[i]));
            }
        }
        if (!hasNoSandbox) parts.Add("--no-sandbox");
        if (!hasFromLauncher) parts.Add("--from-launcher");
        return string.Join(" ", parts.ToArray());
    }

    static void ShowNotice(string caption, string text, bool error)
    {
        try
        {
            MessageBox.Show(
                text,
                caption,
                MessageBoxButtons.OK,
                error ? MessageBoxIcon.Error : MessageBoxIcon.Information,
                MessageBoxDefaultButton.Button1,
                MessageBoxOptions.DefaultDesktopOnly);
        }
        catch
        {
            try
            {
                MessageBox.Show(text, caption, MessageBoxButtons.OK, error ? MessageBoxIcon.Error : MessageBoxIcon.Information);
            }
            catch { }
        }
    }

    static void WriteLauncherLog(string appDir, string message)
    {
        try
        {
            string dir = Path.Combine(appDir, "userdata");
            Directory.CreateDirectory(dir);
            string file = Path.Combine(dir, "startup.log");
            try
            {
                if (File.Exists(file) && new FileInfo(file).Length > 128 * 1024)
                {
                    string old = File.ReadAllText(file, Encoding.UTF8);
                    if (old.Length > 65536) old = old.Substring(old.Length - 65536);
                    File.WriteAllText(file, old, new UTF8Encoding(false));
                }
            }
            catch { }
            string line = "[" + DateTime.Now.ToString("yyyy-MM-ddTHH:mm:ss") + "] [launcher] " + message + "\r\n";
            File.AppendAllText(file, line, new UTF8Encoding(false));
        }
        catch { }
    }

    static void UnblockFile(string file)
    {
        try
        {
            if (File.Exists(file)) DeleteFile(file + ":Zone.Identifier");
        }
        catch { }
    }

    static void UnblockTree(string dir)
    {
        try
        {
            if (!Directory.Exists(dir)) return;
            if (unblockCount >= UnblockMaxFiles || DateTime.UtcNow > unblockDeadline) return;
            string[] files;
            try { files = Directory.GetFiles(dir); }
            catch { return; }
            for (int i = 0; i < files.Length; i++)
            {
                if (unblockCount >= UnblockMaxFiles || DateTime.UtcNow > unblockDeadline) return;
                unblockCount++;
                UnblockFile(files[i]);
            }
            string[] dirs;
            try { dirs = Directory.GetDirectories(dir); }
            catch { return; }
            for (int i = 0; i < dirs.Length; i++)
            {
                if (unblockCount >= UnblockMaxFiles || DateTime.UtcNow > unblockDeadline) return;
                UnblockTree(dirs[i]);
            }
        }
        catch { }
    }

    // 只处理程序自己的文件：即使压缩包被直接解压到盘符根目录（如 E:\），也不会递归扫描整个磁盘。
    static void UnblockAppFiles(string baseDir, string appDir, string selfExe)
    {
        unblockCount = 0;
        unblockDeadline = DateTime.UtcNow.AddSeconds(3);
        UnblockFile(selfExe);
        UnblockFile(Path.Combine(baseDir, "使用说明.txt"));
        UnblockTree(appDir);
    }

    static string DescribeSameNameProcesses(string name)
    {
        var sb = new StringBuilder();
        try
        {
            Process[] list = Process.GetProcessesByName(name);
            for (int i = 0; i < list.Length; i++)
            {
                try
                {
                    sb.AppendLine("  - PID " + list[i].Id + "（启动于 " + list[i].StartTime.ToString("yyyy-MM-dd HH:mm:ss") + "）");
                }
                catch
                {
                    sb.AppendLine("  - PID " + list[i].Id);
                }
            }
        }
        catch { }
        if (sb.Length == 0) return "  （未检测到同名进程，可能刚刚退出）";
        return sb.ToString().TrimEnd();
    }

    static bool TryActivateExistingWindow(string name)
    {
        try
        {
            Process[] list = Process.GetProcessesByName(name);
            for (int i = 0; i < list.Length; i++)
            {
                try
                {
                    list[i].Refresh();
                    IntPtr h = list[i].MainWindowHandle;
                    if (h != IntPtr.Zero)
                    {
                        if (IsIconic(h)) ShowWindow(h, 9);
                        else ShowWindow(h, 5);
                        SetForegroundWindow(h);
                        return true;
                    }
                }
                catch { }
            }
        }
        catch { }
        return false;
    }

    static bool HasWindow(Process proc)
    {
        try
        {
            proc.Refresh();
            return proc.MainWindowHandle != IntPtr.Zero;
        }
        catch
        {
            return false;
        }
    }

    [STAThread]
    static void Main(string[] args)
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string appDir = Path.Combine(baseDir, "程序文件");
        string exeName = InnerExeName;
        string exe = Path.Combine(appDir, exeName);
        string logPath = Path.Combine(appDir, "userdata", "startup.log");
        string argText = args == null || args.Length == 0 ? "（无）" : string.Join(" ", args);

        WriteLauncherLog(appDir, "启动器开始运行；baseDir=" + baseDir + "；系统=" + Environment.OSVersion.VersionString +
            "；64位系统=" + Environment.Is64BitOperatingSystem + "；.NET=" + Environment.Version + "；参数=" + argText);

        UnblockAppFiles(baseDir, appDir, Application.ExecutablePath);
        WriteLauncherLog(appDir, "已检查程序文件网络锁定，处理 " + unblockCount + " 个文件（只处理程序自身文件，不扫描解压目录之外的内容）");

        if (!Environment.Is64BitOperatingSystem)
        {
            WriteLauncherLog(appDir, "系统不是 64 位，已终止启动");
            ShowNotice(
                "LeagueBuddy 无法启动",
                "LeagueBuddy 仅支持 64 位 Windows。\n\n当前系统是 32 位系统，无法运行本程序。",
                true);
            return;
        }

        if (Environment.OSVersion.Version.Major < 10)
        {
            WriteLauncherLog(appDir, "系统版本低于 Windows 10，已终止启动");
            ShowNotice(
                "LeagueBuddy 无法启动",
                "LeagueBuddy 需要 Windows 10 及以上系统。\n\n当前系统版本：" + Environment.OSVersion.VersionString +
                "\n\n请升级系统后再打开。",
                true);
            return;
        }

        if (!File.Exists(exe))
        {
            WriteLauncherLog(appDir, "找不到主程序：" + exe);
            ShowNotice(
                "LeagueBuddy",
                "找不到「程序文件\\" + exeName + "」。\n\n请确认整个文件夹是一起解压的，不要把 exe 单独拖出来。\n\n如果是从压缩包里直接运行，请先完整解压再双击。",
                true);
            return;
        }

        var psi = new ProcessStartInfo
        {
            FileName = exe,
            WorkingDirectory = appDir,
            UseShellExecute = true,
            Arguments = BuildArguments(args),
        };

        Process proc;
        try
        {
            proc = Process.Start(psi);
        }
        catch (Exception e)
        {
            WriteLauncherLog(appDir, "启动主程序失败：" + e.Message);
            ShowNotice(
                "LeagueBuddy 启动失败",
                "启动 LeagueBuddy 主程序失败：" + e.Message + "\n\n" +
                "常见原因：杀毒软件拦截了程序文件，或程序文件缺失。\n" +
                "请把下面的启动日志发给开发者：\n" + logPath,
                true);
            return;
        }

        if (proc == null)
        {
            WriteLauncherLog(appDir, "启动主程序失败：Process.Start 返回空");
            ShowNotice(
                "LeagueBuddy 启动失败",
                "启动 LeagueBuddy 主程序失败（系统没有返回进程信息）。\n\n请把下面的启动日志发给开发者：\n" + logPath,
                true);
            return;
        }

        WriteLauncherLog(appDir, "已启动主程序，PID=" + proc.Id + "，参数=" + BuildArguments(args));

        const int maxWaitMs = 30000;
        Stopwatch watch = Stopwatch.StartNew();
        bool windowShown = false;
        bool exited = false;
        int exitCode = 0;

        while (watch.ElapsedMilliseconds < maxWaitMs)
        {
            if (proc.HasExited)
            {
                exited = true;
                try { exitCode = proc.ExitCode; } catch { exitCode = 0; }
                break;
            }
            if (HasWindow(proc))
            {
                windowShown = true;
                break;
            }
            Thread.Sleep(300);
        }

        if (windowShown)
        {
            WriteLauncherLog(appDir, "主程序窗口已出现，启动器退出（耗时约 " + watch.ElapsedMilliseconds + "ms）");
            return;
        }

        if (exited)
        {
            string codeText = "0x" + exitCode.ToString("X8");
            WriteLauncherLog(appDir, "主程序已退出，退出码 " + codeText + "（耗时约 " + watch.ElapsedMilliseconds + "ms）");
            if (exitCode == 0)
            {
                if (TryActivateExistingWindow(Path.GetFileNameWithoutExtension(exeName)))
                {
                    WriteLauncherLog(appDir, "主程序以退出码 0 退出，已激活现有的 LeagueBuddy 窗口");
                    return;
                }
                ShowNotice(
                    "LeagueBuddy 启动失败",
                    "LeagueBuddy 主程序启动后立即退出（退出码 0）。\n\n" +
                    "这通常表示电脑上已经有一个 LeagueBuddy 进程在后台运行（可能是上次异常关闭留下的残留进程），" +
                    "新启动的进程被它接管后直接退出了。\n\n" +
                    "解决方法：\n" +
                    "1. 按 Ctrl+Shift+Esc 打开任务管理器，结束所有 LeagueBuddy 进程后重新双击；\n" +
                    "2. 如果之前打开的 LeagueBuddy 窗口还在，请直接切到那个窗口；\n" +
                    "3. 仍然打不开时，请把下面的启动日志发给开发者：\n" + logPath + "\n\n" +
                    "当前检测到的 LeagueBuddy 进程：\n" + DescribeSameNameProcesses("LeagueBuddyCore") + "\n\n" +
                    "如果日志文件不存在，可能是安全软件（Windows 智能应用控制 / SmartScreen / 360 / 火绒等）拦截了程序，" +
                    "请在 Windows 安全中心「保护历史记录」或杀毒软件日志中查看拦截记录，并将整个文件夹加入白名单后重试。",
                    true);
            }
            else
            {
                ShowNotice(
                    "LeagueBuddy 启动失败",
                    "LeagueBuddy 主程序启动后立即退出（退出码 " + codeText + "）。\n\n" +
                    "启动器已清除文件网络锁定并使用 --no-sandbox 启动；仍无法打开时，请把下面的启动日志发给开发者：\n" + logPath + "\n\n" +
                    "常见原因：\n" +
                    "1. 系统不是 Windows 10 及以上，或缺少系统运行组件；\n" +
                    "2. 安全软件（Windows 智能应用控制 / SmartScreen / 360 / 火绒等）拦截了程序文件，请在保护历史记录中查看并加白；\n" +
                    "3. 解压不完整或程序文件损坏，请重新完整解压压缩包。",
                    true);
            }
            return;
        }

        WriteLauncherLog(appDir, "等待 " + (maxWaitMs / 1000) + " 秒未检测到主程序窗口，主程序 PID=" + proc.Id + " 仍在运行");
        ShowNotice(
            "LeagueBuddy 启动超时",
            "LeagueBuddy 主程序已运行，但 " + (maxWaitMs / 1000) + " 秒内没有出现窗口。\n\n" +
            "可能是系统、驱动或安全软件卡住了窗口创建。\n\n" +
            "解决方法：\n" +
            "1. 按 Ctrl+Shift+Esc 打开任务管理器，结束所有 LeagueBuddy 进程后重新双击；\n" +
            "2. 检查 Windows 安全中心和杀毒软件是否拦截了程序；\n" +
            "3. 把下面的启动日志发给开发者：\n" + logPath,
            true);
    }
}
