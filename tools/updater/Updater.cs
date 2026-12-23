using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Threading;

class ApplyException : Exception
{
    public string Code;
    public ApplyException(string code, string message) : base(message)
    {
        Code = code;
    }
}

static class Program
{
    const string ZipRoot = "LeagueBuddy";
    const long MaxTotalBytes = 2560L * 1024 * 1024;
    const long MaxEntryBytes = 1024L * 1024 * 1024;
    const int MaxEntries = 20000;

    static string logPath = "";
    static string resultPath = "";
    static string targetPath = "";
    static string versionText = "";
    static string fromVersionText = "";

    static void Log(string message)
    {
        if (string.IsNullOrEmpty(logPath)) return;
        try
        {
            string dir = Path.GetDirectoryName(logPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            string line = "[" + DateTime.Now.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture) + "] " + message + Environment.NewLine;
            using (var fs = new FileStream(logPath, FileMode.Append, FileAccess.Write, FileShare.ReadWrite))
            using (var sw = new StreamWriter(fs, new UTF8Encoding(false)))
            {
                sw.Write(line);
            }
        }
        catch
        {
        }
    }

    static string JsonEscape(string value)
    {
        if (value == null) return "";
        var sb = new StringBuilder();
        for (int i = 0; i < value.Length; i++)
        {
            char c = value[i];
            switch (c)
            {
                case '\\': sb.Append("\\\\"); break;
                case '"': sb.Append("\\\""); break;
                case '\r': sb.Append("\\r"); break;
                case '\n': sb.Append("\\n"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.Append("\\u" + ((int)c).ToString("x4"));
                    else sb.Append(c);
                    break;
            }
        }
        return sb.ToString();
    }

    static void WriteResult(string status, string code, string message)
    {
        if (string.IsNullOrEmpty(resultPath)) return;
        try
        {
            string dir = Path.GetDirectoryName(resultPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            string json = "{" +
                "\"status\":\"" + JsonEscape(status) + "\"," +
                "\"code\":\"" + JsonEscape(code) + "\"," +
                "\"message\":\"" + JsonEscape(message) + "\"," +
                "\"version\":\"" + JsonEscape(versionText) + "\"," +
                "\"fromVersion\":\"" + JsonEscape(fromVersionText) + "\"," +
                "\"at\":\"" + DateTime.Now.ToString("o", CultureInfo.InvariantCulture) + "\"" +
                "}";
            File.WriteAllText(resultPath, json, new UTF8Encoding(false));
        }
        catch
        {
        }
    }

    static Dictionary<string, string> ParseArgs(string[] args)
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i];
            if (!a.StartsWith("--")) continue;
            string key = a.Substring(2);
            string value = "";
            int eq = key.IndexOf('=');
            if (eq >= 0)
            {
                value = key.Substring(eq + 1);
                key = key.Substring(0, eq);
            }
            else if (i + 1 < args.Length && !args[i + 1].StartsWith("--"))
            {
                value = args[++i];
            }
            map[key] = value;
        }
        return map;
    }

    static string ErrorCode(Exception ex, string fallback)
    {
        ApplyException applyEx = ex as ApplyException;
        if (applyEx != null) return applyEx.Code;
        if (ex is UnauthorizedAccessException) return "UPDATE_APPLY_PERMISSION";
        if (ex is IOException)
        {
            int hr = ex.HResult & 0xFFFF;
            if (hr == 32 || hr == 33) return "UPDATE_APPLY_LOCKED";
            if (hr == 112) return "UPDATE_DISK_FULL";
        }
        return fallback;
    }

    static bool IsSafeEntryName(string rawName, out string normalized)
    {
        normalized = "";
        if (string.IsNullOrEmpty(rawName)) return false;
        string name = rawName.Replace('\\', '/');
        if (name.StartsWith("/")) return false;
        if (name.IndexOf(':') >= 0) return false;
        string[] parts = name.Split('/');
        for (int i = 0; i < parts.Length; i++)
        {
            string part = parts[i];
            if (part == "..") return false;
            if (part.Length == 0) continue;
            if (part.EndsWith(" ") || part.EndsWith(".")) return false;
            for (int j = 0; j < part.Length; j++)
            {
                if (part[j] < 32) return false;
                if ("<>\"|?*".IndexOf(part[j]) >= 0) return false;
            }
        }
        if (!name.StartsWith(ZipRoot + "/", StringComparison.OrdinalIgnoreCase)) return false;
        string rel = name.Substring(ZipRoot.Length + 1);
        if (rel.Length == 0) return false;
        if (rel.StartsWith("程序文件/userdata/", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(rel, "程序文件/userdata", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }
        normalized = rel;
        return true;
    }

    static bool IsUnder(string fullPath, string rootDir)
    {
        string root = Path.GetFullPath(rootDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        string full = Path.GetFullPath(fullPath);
        return full.StartsWith(root, StringComparison.OrdinalIgnoreCase);
    }

    static int ExtractZipSafe(string zipPath, string stageDir)
    {
        byte[] buffer = new byte[1024 * 128];
        using (var fs = new FileStream(zipPath, FileMode.Open, FileAccess.Read, FileShare.Read))
        using (var archive = new ZipArchive(fs, ZipArchiveMode.Read, false, Encoding.UTF8))
        {
            if (archive.Entries.Count > MaxEntries) throw new ApplyException("UPDATE_PACKAGE_INVALID", "更新包条目数量异常");
            long total = 0;
            bool hasOuterExe = false;
            bool hasInnerExe = false;
            var files = new List<KeyValuePair<string, ZipArchiveEntry>>();
            foreach (ZipArchiveEntry entry in archive.Entries)
            {
                string normalized;
                if (!IsSafeEntryName(entry.FullName, out normalized))
                    throw new ApplyException("UPDATE_PACKAGE_INVALID", "更新包包含异常路径：" + entry.FullName);
                if (entry.Length < 0 || entry.Length > MaxEntryBytes)
                    throw new ApplyException("UPDATE_PACKAGE_INVALID", "更新包内单个文件体积异常：" + entry.FullName);
                total += entry.Length;
                if (total > MaxTotalBytes) throw new ApplyException("UPDATE_PACKAGE_INVALID", "更新包解压后体积超出限制");
                if (entry.CompressedLength > 0 && entry.Length > 64L * 1024 * 1024 && entry.Length / Math.Max(1L, entry.CompressedLength) > 200)
                    throw new ApplyException("UPDATE_PACKAGE_INVALID", "更新包压缩比异常，已拒绝解压");
                bool isDir = entry.FullName.EndsWith("/") || entry.FullName.EndsWith("\\");
                if (isDir) continue;
                if (string.Equals(normalized, "LeagueBuddy.exe", StringComparison.OrdinalIgnoreCase)) hasOuterExe = true;
                if (string.Equals(normalized, "程序文件/LeagueBuddyCore.exe", StringComparison.OrdinalIgnoreCase)) hasInnerExe = true;
                files.Add(new KeyValuePair<string, ZipArchiveEntry>(normalized, entry));
            }
            if (!hasOuterExe || !hasInnerExe)
                throw new ApplyException("UPDATE_PACKAGE_INVALID", "更新包缺少程序启动文件（LeagueBuddy.exe / 程序文件/LeagueBuddyCore.exe）");

            Directory.CreateDirectory(stageDir);
            foreach (var pair in files)
            {
                string dest = Path.Combine(stageDir, pair.Key.Replace('/', Path.DirectorySeparatorChar));
                if (!IsUnder(dest, stageDir))
                    throw new ApplyException("UPDATE_PACKAGE_INVALID", "更新包路径越界：" + pair.Key);
                string dir = Path.GetDirectoryName(dest);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                using (Stream input = pair.Value.Open())
                using (var output = new FileStream(dest, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    long written = 0;
                    int read;
                    while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        written += read;
                        if (written > pair.Value.Length || written > MaxEntryBytes)
                            throw new ApplyException("UPDATE_PACKAGE_INVALID", "更新包解压内容超出声明大小：" + pair.Key);
                        output.Write(buffer, 0, read);
                    }
                }
            }
            return files.Count;
        }
    }

    static void DeleteDirectorySafe(string dir)
    {
        try
        {
            if (Directory.Exists(dir)) Directory.Delete(dir, true);
        }
        catch
        {
        }
    }

    static void MoveItem(string source, string dest)
    {
        if (Directory.Exists(source))
        {
            if (Directory.Exists(dest))
            {
                string[] children = Directory.GetFileSystemEntries(source);
                foreach (string child in children)
                {
                    string name = Path.GetFileName(child);
                    MoveItem(child, Path.Combine(dest, name));
                }
                Directory.Delete(source, true);
            }
            else
            {
                Directory.Move(source, dest);
            }
        }
        else if (File.Exists(source))
        {
            if (File.Exists(dest)) File.Delete(dest);
            File.Move(source, dest);
        }
    }

    static void MoveRuntimeToBackup(string target, string backupDir)
    {
        Directory.CreateDirectory(backupDir);
        string targetProgram = Path.Combine(target, "程序文件");
        string backupProgram = Path.Combine(backupDir, "程序文件");
        Directory.CreateDirectory(backupProgram);

        foreach (string entry in Directory.GetFileSystemEntries(target))
        {
            string name = Path.GetFileName(entry);
            if (string.Equals(name, "程序文件", StringComparison.OrdinalIgnoreCase)) continue;
            MoveItem(entry, Path.Combine(backupDir, name));
        }
        if (Directory.Exists(targetProgram))
        {
            foreach (string entry in Directory.GetFileSystemEntries(targetProgram))
            {
                string name = Path.GetFileName(entry);
                if (string.Equals(name, "userdata", StringComparison.OrdinalIgnoreCase)) continue;
                MoveItem(entry, Path.Combine(backupProgram, name));
            }
        }
    }

    static void PlaceStaged(string stageDir, string target)
    {
        string targetProgram = Path.Combine(target, "程序文件");
        Directory.CreateDirectory(targetProgram);
        foreach (string entry in Directory.GetFileSystemEntries(stageDir))
        {
            string name = Path.GetFileName(entry);
            if (string.Equals(name, "程序文件", StringComparison.OrdinalIgnoreCase))
            {
                string stageProgram = Path.Combine(stageDir, name);
                foreach (string child in Directory.GetFileSystemEntries(stageProgram))
                {
                    string childName = Path.GetFileName(child);
                    if (string.Equals(childName, "userdata", StringComparison.OrdinalIgnoreCase))
                        throw new ApplyException("UPDATE_PACKAGE_INVALID", "更新包不允许覆盖 userdata");
                    MoveItem(child, Path.Combine(targetProgram, childName));
                }
            }
            else
            {
                MoveItem(entry, Path.Combine(target, name));
            }
        }
        string legacyEntry = Path.Combine(targetProgram, "LeagueBuddy.exe");
        string coreEntry = Path.Combine(targetProgram, "LeagueBuddyCore.exe");
        if (File.Exists(legacyEntry) && File.Exists(coreEntry))
        {
            try { File.Delete(legacyEntry); } catch { }
        }
    }

    static void RemoveRuntimeFromTarget(string target)
    {
        string targetProgram = Path.Combine(target, "程序文件");
        if (Directory.Exists(target))
        {
            foreach (string entry in Directory.GetFileSystemEntries(target))
            {
                string name = Path.GetFileName(entry);
                if (string.Equals(name, "程序文件", StringComparison.OrdinalIgnoreCase)) continue;
                if (Directory.Exists(entry)) Directory.Delete(entry, true);
                else File.Delete(entry);
            }
        }
        if (Directory.Exists(targetProgram))
        {
            foreach (string entry in Directory.GetFileSystemEntries(targetProgram))
            {
                string name = Path.GetFileName(entry);
                if (string.Equals(name, "userdata", StringComparison.OrdinalIgnoreCase)) continue;
                if (Directory.Exists(entry)) Directory.Delete(entry, true);
                else File.Delete(entry);
            }
        }
    }

    static void RestoreBackup(string backupDir, string target)
    {
        string backupProgram = Path.Combine(backupDir, "程序文件");
        Directory.CreateDirectory(target);
        foreach (string entry in Directory.GetFileSystemEntries(backupDir))
        {
            string name = Path.GetFileName(entry);
            if (string.Equals(name, "程序文件", StringComparison.OrdinalIgnoreCase)) continue;
            MoveItem(entry, Path.Combine(target, name));
        }
        if (Directory.Exists(backupProgram))
        {
            string targetProgram = Path.Combine(target, "程序文件");
            Directory.CreateDirectory(targetProgram);
            foreach (string entry in Directory.GetFileSystemEntries(backupProgram))
            {
                MoveItem(entry, Path.Combine(targetProgram, Path.GetFileName(entry)));
            }
        }
    }

    static bool WaitForProcess(int pid, int timeoutMs)
    {
        if (pid <= 0) return true;
        Stopwatch sw = Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < timeoutMs)
        {
            bool running = false;
            try
            {
                using (Process p = Process.GetProcessById(pid))
                {
                    running = !p.HasExited;
                }
            }
            catch
            {
                running = false;
            }
            if (!running) return true;
            Thread.Sleep(200);
        }
        bool stillRunning = false;
        try
        {
            using (Process p = Process.GetProcessById(pid)) stillRunning = !p.HasExited;
        }
        catch
        {
            stillRunning = false;
        }
        return !stillRunning;
    }

    [STAThread]
    static int Main(string[] args)
    {
        Dictionary<string, string> map = ParseArgs(args);
        string zipPath = map.ContainsKey("zip") ? map["zip"] : "";
        targetPath = map.ContainsKey("target") ? map["target"] : "";
        versionText = map.ContainsKey("version") ? map["version"] : "";
        fromVersionText = map.ContainsKey("from-version") ? map["from-version"] : "";
        int waitPid = 0;
        if (map.ContainsKey("wait-pid")) int.TryParse(map["wait-pid"], out waitPid);
        int waitTimeout = 60000;
        if (map.ContainsKey("wait-timeout")) int.TryParse(map["wait-timeout"], out waitTimeout);
        if (waitTimeout < 0 || waitTimeout > 300000) waitTimeout = 60000;
        logPath = map.ContainsKey("log") ? map["log"] : Path.Combine(targetPath, "程序文件", "userdata", "update.log");
        resultPath = map.ContainsKey("result") ? map["result"] : Path.Combine(targetPath, "程序文件", "userdata", "updates", "last-result.json");
        string relaunch = map.ContainsKey("relaunch") ? map["relaunch"] : "";

        string stageDir = "";
        string backupDir = "";
        bool movedToBackup = false;
        bool placedNew = false;
        try
        {
            if (string.IsNullOrEmpty(zipPath) || !File.Exists(zipPath))
                throw new ApplyException("UPDATE_PACKAGE_INVALID", "找不到已下载的更新包");
            if (string.IsNullOrEmpty(targetPath) || !Directory.Exists(targetPath))
                throw new ApplyException("UPDATE_PACKAGE_INVALID", "找不到当前安装目录");
            targetPath = Path.GetFullPath(targetPath).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            Log("开始安装更新 v" + versionText + "，目标：" + targetPath);
            Log("等待旧进程退出 PID=" + waitPid);
            if (!WaitForProcess(waitPid, waitTimeout))
                throw new ApplyException("UPDATE_APPLY_LOCKED", "等待旧程序退出超时，请关闭 LeagueBuddy 后重试");

            string parent = Path.GetDirectoryName(targetPath);
            if (string.IsNullOrEmpty(parent)) throw new ApplyException("UPDATE_APPLY_PERMISSION", "安装目录位置无效");
            string baseName = Path.GetFileName(targetPath);
            string guid = Guid.NewGuid().ToString("N");
            stageDir = Path.Combine(parent, "." + baseName + ".lb-stage-" + guid);
            backupDir = Path.Combine(parent, "." + baseName + ".lb-backup-" + guid);
            int fileCount = ExtractZipSafe(zipPath, stageDir);
            Log("更新包校验通过并已解压，文件数=" + fileCount);

            movedToBackup = true;
            MoveRuntimeToBackup(targetPath, backupDir);
            Log("已备份旧版运行文件（保留 userdata）");
            placedNew = true;
            PlaceStaged(stageDir, targetPath);
            Log("新版文件已替换完成");

            WriteResult("installed", "OK", "更新完成，正在启动新版本");
            DeleteDirectorySafe(backupDir);
            DeleteDirectorySafe(stageDir);
            Log("更新完成 v" + versionText);

            if (!string.IsNullOrEmpty(relaunch))
            {
                if (File.Exists(relaunch))
                {
                    var psi = new ProcessStartInfo
                    {
                        FileName = relaunch,
                        WorkingDirectory = targetPath,
                        UseShellExecute = true
                    };
                    Process.Start(psi);
                    Log("已重新启动新版本");
                }
                else
                {
                    Log("找不到重启入口：" + relaunch);
                }
            }
            return 0;
        }
        catch (Exception ex)
        {
            string code = ErrorCode(ex, "UPDATE_APPLY_FAILED");
            string message = ex.Message;
            Log("更新失败 " + code + ": " + ex.ToString());
            if (movedToBackup || placedNew)
            {
                try
                {
                    if (placedNew) RemoveRuntimeFromTarget(targetPath);
                    if (movedToBackup) RestoreBackup(backupDir, targetPath);
                    Log("已回滚到旧版本");
                    message += "（已回滚到旧版本）";
                }
                catch (Exception rollbackEx)
                {
                    Log("回滚失败: " + rollbackEx.ToString());
                    message += "；回滚失败：" + rollbackEx.Message;
                }
            }
            DeleteDirectorySafe(stageDir);
            DeleteDirectorySafe(backupDir);
            WriteResult("failed", code, message);
            return 1;
        }
    }
}
