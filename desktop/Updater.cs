using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

// التحديث التلقائي: بينزل النسخة الجديدة من موقع الأكاديمية، ويقبلها بس لو موقعة بمفتاح الأكاديمية وأحدث من اللي شغالة
static class Updater
{
#if TESTFEED
    static readonly string Feed = Environment.GetEnvironmentVariable("ELGENDY_FEED"), Key = Environment.GetEnvironmentVariable("ELGENDY_KEY");
#else
    const string Feed = "https://elgendy-center.gendy-academy.workers.dev/app/";
    // المفتاح العام. السري في tools/update-key.local.pem على جهاز صاحب البرنامج بس
    const string Key = "x1ZzvyeYcPvf7LfOiOdYjWyJGK/q+QTX+vDTm8Hz97Kb6GX9Cg7QGJ2+ILWXnIYiDTX8dvjG6XXOc1UO8+HMM5qiKctKy0AfDh6JaaIW/p2zJ0EN0Vj7pr0suRNXGCXdpFqIa6s8V9A8P9J+hTGMF8N623gTWQ9PYkrN/xFRHG82Raya0iWgS08deaBxzDmu8Y5N/xZ/3uI8bKkbxK+6VcdICz+cMiEiJhuMfDw5jaFjCpegdJ4ArzL/mWFO4jXCy9tYltrAB0hg82XhhQObnEuF2GOiSxIG4pZz3NCwkqjAVQICz7AJkZnxkZuZiJDSIK09ddBETdXMWQPmtJeQfUa4Q0s28EqCPKGsFjn+csEpWQuNLoEx+3wiu32MoQ4vVS03aVzKDeVI9+Mij0APdQkx5wplyK+MQfOCzcaT8a1swQiQjOhnUaRP3H5VUuf7rlF8Hw1v2uvO505qTXNjFlGHW21Vt+PkN4nhD7fCEpiSc1dxV5tnJ2O1wL3uM9r5";
#endif
    public const string After = "--after";
    public static readonly Version Mine = Assembly.GetExecutingAssembly().GetName().Version;
    static string Self => Application.ExecutablePath;
    static bool busy;
    public static bool Ready { get; private set; }

    public static async Task Check()
    {
        if (busy || Ready) return;
        busy = true;
        var fresh = Self + ".new";
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(3) };
            var bust = "?t=" + DateTime.UtcNow.Ticks;
            var part = (await http.GetStringAsync(Feed + "version.txt" + bust)).Trim().Split('\n');
            if (part.Length != 3 || !Version.TryParse(part[0], out var v) || v <= Mine || !Signed(part[0] + "\n" + part[1], part[2])) return;
            var bytes = await http.GetByteArrayAsync(Feed + "ElgendyAcademy.exe" + bust);
            using (var sha = SHA256.Create()) if (!string.Equals(BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", ""), part[1], StringComparison.OrdinalIgnoreCase)) return;
            File.WriteAllBytes(fresh, bytes);
            Put(fresh, Self);
            Ready = true;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException or UnauthorizedAccessException or CryptographicException or FormatException) { /* هنجرب تاني بعدين، والنسخة الحالية شغالة */ }
        finally { busy = false; }
    }

    static bool Signed(string text, string signature)
    {
        using var rsa = new RSACng();
        rsa.ImportParameters(new RSAParameters { Modulus = Convert.FromBase64String(Key), Exponent = new byte[] { 1, 0, 1 } });
        return rsa.VerifyData(Encoding.UTF8.GetBytes(text), Convert.FromBase64String(signature), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
    }

    // ويندوز بيسمح نغير اسم البرنامج وهو شغال، فالجديد ياخد مكانه من غير ما نقفل حاجة
    static void Put(string fresh, string path)
    {
        var old = path + ".old";
        File.Delete(old);
        File.Move(path, old);
        try { File.Move(fresh, path); } catch { File.Move(old, path); throw; }
    }

    public static void Clean()
    {
        foreach (var f in new[] { Self + ".old", Self + ".new" })
            try { File.Delete(f); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* المرة الجاية */ }
    }

    public static void Start(string path, string more = "") =>
        Process.Start(new ProcessStartInfo(path, $"{more} {After} {Process.GetCurrentProcess().Id}".Trim()) { UseShellExecute = false }).Dispose();

    // النسخة الجديدة بتستنى اللي شغلتها تقفل خالص
    public static void WaitFor(string[] args)
    {
        var i = Array.IndexOf(args, After);
        if (i < 0 || i + 1 >= args.Length || !int.TryParse(args[i + 1], out var id)) return;
        try { using var p = Process.GetProcessById(id); p.WaitForExit(15000); } catch (ArgumentException) { /* قفل خلاص */ }
    }

    // المتصفح الداخلي للنسخة القديمة بيقفل بعدها بلحظة، ولازم يسيب ملفات الحساب الأول
    public static void WaitForProfile(string folder)
    {
        var held = Path.Combine(folder, "WebView", "EBWebView", "lockfile");
        for (var i = 0; i < 50 && File.Exists(held); i++) Thread.Sleep(200);
    }

    // حد فتح النسخة الجديدة والقديمة شغالة: الجديدة بتقفلها وتاخد مكانها، والاختصارات تفضل شغالة
    public static bool TakeOver(EventWaitHandle show)
    {
        using var me = Process.GetCurrentProcess();
        foreach (var p in Process.GetProcesses().Where(p => p.Id != me.Id && p.SessionId == me.SessionId && p.ProcessName.StartsWith("ElgendyAcademy", StringComparison.OrdinalIgnoreCase)))
        {
            string path;
            try
            {
                path = p.MainModule.FileName;
                var info = FileVersionInfo.GetVersionInfo(path);
                if (info.ProductName != "ELGENDY ACADEMY" || !Version.TryParse(info.FileVersion, out var v) || v >= Mine) continue;
            }
            catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException or FileNotFoundException) { continue; }
            // لازم النافذة تظهر الأول عشان تقفل نفسها عادي وتشيل علامتها من جنب الساعة
            show?.Set(); Thread.Sleep(800); p.Refresh();
            try { p.CloseMainWindow(); if (!p.WaitForExit(5000)) { p.Kill(); p.WaitForExit(5000); } } catch (InvalidOperationException) { /* قفلت لوحدها */ }
            var next = path;
            try { var fresh = path + ".new"; File.Copy(Self, fresh, true); Put(fresh, path); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { next = Self; } // المكان مقفول للكتابة: نشتغل من مكاننا
            Start(next);
            return true;
        }
        return false;
    }
}
