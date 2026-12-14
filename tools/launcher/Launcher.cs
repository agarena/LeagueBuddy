using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

static class Program
{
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
            Arguments = args.Length > 0 ? "\"" + string.Join("\" \"", args) + "\"" : "",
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
