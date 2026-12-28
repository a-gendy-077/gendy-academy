using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// نافذة ويندوز بتفتح نفس نظام الويب: نفس السيرفر ونفس الحسابات، وأي تحديث على الموقع بيوصل هنا لوحده
static class Program
{
    public static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ElgendyAcademy");

    [STAThread]
    static void Main()
    {
        using var only = new Mutex(true, "ElgendyAcademy.Window", out var first);
        if (!first) { ShowRunning(); return; }
        // المكتبات محطوطة جوه الـ EXE نفسه عشان يفضل ملف واحد
        AppDomain.CurrentDomain.AssemblyResolve += (_, e) =>
        {
            var bytes = Resource(new AssemblyName(e.Name).Name + ".dll");
            return bytes == null ? null : Assembly.Load(bytes);
        };
        Run();
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Run()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            var lib = Path.Combine(Folder, "lib", Assembly.GetExecutingAssembly().GetName().Version.ToString());
            var loader = Path.Combine(lib, "WebView2Loader.dll");
            var bytes = Resource("WebView2Loader.dll");
            Directory.CreateDirectory(lib);
            if (!File.Exists(loader) || !File.ReadAllBytes(loader).SequenceEqual(bytes)) File.WriteAllBytes(loader, bytes);
            CoreWebView2Environment.SetLoaderDllFolderPath(lib);
            CoreWebView2Environment.GetAvailableBrowserVersionString();
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show("البرنامج محتاج WebView2 من مايكروسوفت، وهو مش موجود على الجهاز ده.\nهتتفتح صفحة التنزيل الرسمية. ثبته وشغل البرنامج تاني.", "ELGENDY ACADEMY", MessageBoxButtons.OK, MessageBoxIcon.Information, 0, MessageBoxOptions.RtlReading | MessageBoxOptions.RightAlign);
            Process.Start("https://developer.microsoft.com/microsoft-edge/webview2/");
            return;
        }
        Application.Run(new MainWindow());
    }

    static byte[] Resource(string name)
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        if (s == null) return null;
        using var m = new MemoryStream();
        s.CopyTo(m);
        return m.ToArray();
    }

    static void ShowRunning()
    {
        var me = Process.GetCurrentProcess();
        foreach (var p in Process.GetProcessesByName(me.ProcessName).Where(p => p.Id != me.Id && p.MainWindowHandle != IntPtr.Zero))
        {
            if (IsIconic(p.MainWindowHandle)) ShowWindow(p.MainWindowHandle, 9);
            SetForegroundWindow(p.MainWindowHandle);
        }
    }
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
}

sealed class MainWindow : Form
{
    static readonly Uri Home = new Uri("https://a-gendy-077.github.io/gendy-academy/");
    static readonly Color Black = Color.FromArgb(4, 3, 2);
    readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Black };
    readonly Panel offline = new Panel { Dock = DockStyle.Fill, Visible = false, BackColor = Black };

    public MainWindow()
    {
        Text = "ELGENDY ACADEMY";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = Black;
        MinimumSize = new Size(420, 600);
        Size = new Size(1360, 860);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;

        var retry = new Button { Text = "جرب تاني", AutoSize = true, Padding = new Padding(18, 6, 18, 6), Anchor = AnchorStyles.None, FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(255, 229, 0), ForeColor = Color.Black, Font = new Font("Segoe UI", 12, FontStyle.Bold) };
        retry.FlatAppearance.BorderSize = 0;
        retry.Click += (_, _) => { offline.Visible = false; web.CoreWebView2?.Navigate(Home.AbsoluteUri); };
        var text = new Label { Text = "مفيش اتصال بالإنترنت. اتأكد من الشبكة وجرب تاني.", RightToLeft = RightToLeft.Yes, AutoSize = true, Anchor = AnchorStyles.None, ForeColor = Color.White, Font = new Font("Segoe UI", 15), Margin = new Padding(0, 0, 0, 24) };
        var grid = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 4 };
        grid.RowStyles.Add(new RowStyle(SizeType.Percent, 50)); grid.RowStyles.Add(new RowStyle()); grid.RowStyles.Add(new RowStyle()); grid.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        grid.Controls.Add(text, 0, 1); grid.Controls.Add(retry, 0, 2);
        offline.Controls.Add(grid);
        Controls.Add(offline); Controls.Add(web);
        Load += async (_, _) =>
        {
            try { await Open(); }
            catch (Exception ex) { MessageBox.Show("البرنامج ما قدرش يفتح.\n" + ex.Message, Text); Close(); }
        };
    }

    async System.Threading.Tasks.Task Open()
    {
        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Folder, "WebView"));
        await web.EnsureCoreWebView2Async(env);
        var core = web.CoreWebView2;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        // النافذة للنظام بس: واتساب والاتصال وأي لينك تاني بيفتحوا في برامج الجهاز
        core.NavigationStarting += (_, e) => { if (!Ours(e.Uri)) { e.Cancel = true; if (e.IsUserInitiated) Outside(e.Uri); } };
        core.NewWindowRequested += (_, e) => { e.Handled = true; if (e.IsUserInitiated) Outside(e.Uri); };
        core.LaunchingExternalUriScheme += (_, e) => { e.Cancel = true; if (e.IsUserInitiated) Outside(e.Uri); };
        core.NavigationCompleted += (_, e) =>
        {
            if (e.IsSuccess) offline.Visible = false;
            else if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) offline.Visible = true;
        };
        core.Navigate(Home.AbsoluteUri);
    }

    static bool Ours(string url) => Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme == "https" && u.Host == Home.Host && u.AbsolutePath.StartsWith(Home.AbsolutePath);
    static void Outside(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || !(u.Scheme is "https" or "http" or "tel")) return;
        try { Process.Start(u.AbsoluteUri); } catch (System.ComponentModel.Win32Exception) { /* مفيش برنامج اتصال على الجهاز */ }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        var on = 1;
        DwmSetWindowAttribute(Handle, 20, ref on, 4); // شريط العنوان غامق
    }
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int what, ref int value, int size);
}
