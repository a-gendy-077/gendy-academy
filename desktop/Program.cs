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
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// نافذة ويندوز بتفتح نفس نظام الويب: نفس السيرفر ونفس الحسابات، وأي تحديث على الموقع بيوصل هنا لوحده
static class Program
{
#if TESTFEED
    public static readonly string Folder = Environment.GetEnvironmentVariable("ELGENDY_FOLDER");
#else
    public static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ElgendyAcademy");
#endif

    [STAThread]
    static void Main(string[] args)
    {
        Updater.WaitFor(args);
        using var only = new Mutex(true, "ElgendyAcademy.Window", out var first);
        if (!first)
        {
            using (var old = EventWaitHandle.TryOpenExisting(ShowEvent, out var e) ? e : null) if (Updater.TakeOver(old)) return;
            // النسخة الشغالة ممكن تكون مستخبية جنب الساعة، فبنقولها تظهر
            AllowSetForegroundWindow(-1);
            if (EventWaitHandle.TryOpenExisting(ShowEvent, out var show)) using (show) show.Set(); else ShowRunning();
            return;
        }
        // المكتبات محطوطة جوه الـ EXE نفسه عشان يفضل ملف واحد
        AppDomain.CurrentDomain.AssemblyResolve += (_, e) =>
        {
            var bytes = Resource(new AssemblyName(e.Name).Name + ".dll");
            return bytes == null ? null : Assembly.Load(bytes);
        };
        Run(args.Contains(Background));
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Run(bool hidden)
    {
        Updater.Clean();
        Updater.WaitForProfile(Folder);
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
        using var wake = new EventWaitHandle(false, EventResetMode.AutoReset, ShowEvent);
        using var window = new MainWindow(hidden);
        _ = window.Handle;
        ThreadPool.RegisterWaitForSingleObject(wake, (_, _) => { try { window.BeginInvoke((Action)window.Reveal); } catch (InvalidOperationException) { /* البرنامج بيقفل */ } }, null, -1, false);
        Application.Run(window);
    }

    public const string Background = "--background";
    const string ShowEvent = "ElgendyAcademy.Show", RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", RunName = "ElgendyAcademy";
    public static bool StartsWithWindows
    {
        get { using var k = Registry.CurrentUser.OpenSubKey(RunKey); return k?.GetValue(RunName) is string s && s.IndexOf(Application.ExecutablePath, StringComparison.OrdinalIgnoreCase) >= 0; }
        set
        {
            using var k = Registry.CurrentUser.CreateSubKey(RunKey);
            if (value) k.SetValue(RunName, $"\"{Application.ExecutablePath}\" {Background}"); else k.DeleteValue(RunName, false);
        }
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
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
}

sealed class MainWindow : Form
{
    static readonly Uri Home = new Uri("https://elgendy-center.gendy-academy.workers.dev/");
    static readonly Color Black = Color.FromArgb(4, 3, 2);
    readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Black };
    readonly Panel offline = new Panel { Dock = DockStyle.Fill, Visible = false, BackColor = Black };

    readonly NotifyIcon tray = new NotifyIcon { Text = "ELGENDY ACADEMY" };
    string target; // الصفحة اللي الإشعار بيفتحها
    bool leaving, told;

    public MainWindow(bool hidden)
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
        var auto = new ToolStripMenuItem("يفتح مع تشغيل ويندوز") { CheckOnClick = true };
        auto.Click += (_, _) => Program.StartsWithWindows = auto.Checked;
        var menu = new ContextMenuStrip { RightToLeft = RightToLeft.Yes };
        menu.Opening += (_, _) => auto.Checked = Program.StartsWithWindows;
        menu.Items.Add("فتح", null, (_, _) => Reveal());
        menu.Items.Add(auto);
        menu.Items.Add("خروج", null, (_, _) => { leaving = true; Close(); });
        tray.Icon = Icon; tray.ContextMenuStrip = menu; tray.Visible = true;
        tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) Reveal(); };
        tray.BalloonTipClicked += (_, _) => { Reveal(); if (target != null) web.CoreWebView2?.ExecuteScriptAsync($"location.hash='#/{target}'"); };
        // زرار القفل بيخبي البرنامج جنب الساعة عشان الإشعارات تفضل توصل، والخروج من القايمة هناك
        FormClosing += (_, e) =>
        {
            if (leaving || e.CloseReason != CloseReason.UserClosing) return;
            e.Cancel = true; Hide();
            if (!told) { told = true; Balloon(null, "البرنامج لسه شغال", "هيوصلك إشعار بالرسايل والمهام. للخروج، كليك يمين على العلامة جنب الساعة."); }
        };
        FormClosed += (_, _) => tray.Dispose();
        startHidden = hidden;
        Load += (_, _) => Begin();
    }

    bool startHidden, begun;
    // مع تشغيل ويندوز: البرنامج بيشتغل من غير ما النافذة تظهر خالص
    protected override void SetVisibleCore(bool value)
    {
        if (startHidden) { startHidden = false; value = false; Begin(); }
        base.SetVisibleCore(value);
    }
    async void Begin()
    {
        if (begun) return;
        begun = true;
        try { await Open(); }
        catch (Exception ex) { MessageBox.Show("البرنامج ما قدرش يفتح.\n" + ex.Message, Text); leaving = true; Close(); }
    }

    public void Reveal()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Maximized;
        // ويندوز بيمنع برنامج في الخلفية ياخد الشاشة، فبنطلع فوق الكل لحظة ونرجع عادي من غير ما نفضل لازقين
        TopMost = true; TopMost = false;
        Activate();
    }

    void Balloon(string page, string title, string text)
    {
        target = page;
        tray.ShowBalloonTip(5000, Cut(title, 60), Cut(text, 240), ToolTipIcon.None);
    }
    static string Cut(string s, int max) => string.IsNullOrWhiteSpace(s) ? " " : s.Length <= max ? s : s.Substring(0, max - 3) + "...";

    // الصفحة بتبعت: القسم، العنوان، النص، كل واحد في سطر
    void OnPageMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!Ours(e.Source)) return;
        string message; try { message = e.TryGetWebMessageAsString(); } catch (ArgumentException) { return; }
        var part = (message ?? "").Split(new[] { '\n' }, 3);
        if (part.Length == 3 && part[0] is "archive" or "tasks" or "calls") Balloon(part[0], part[1], part[2]);
        if (part[0] == "call") Reveal(); // حد بيرن: النافذة تطلع قدامه حتى لو مستخبية جنب الساعة
    }

    async System.Threading.Tasks.Task Open()
    {
        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Folder, "WebView"),
            new CoreWebView2EnvironmentOptions("--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --autoplay-policy=no-user-gesture-required")); // عشان الاتصال ما ينامش والبرنامج مستخبي، والرنة تشتغل من غير ما حد يدوس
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
        core.WebMessageReceived += OnPageMessage;
        await core.AddScriptToExecuteOnDocumentCreatedAsync("window.elgendyDesktop = 2; window.elgendyVersion = '" + Updater.Mine.ToString(3) + "'");
        core.Navigate(Home.AbsoluteUri);
        update.Tick += async (_, _) => { if (Updater.Ready) await Renew(); else if (ticks++ % CheckEvery == 0) await Updater.Check(); };
        update.Start();
    }

#if TESTFEED
    const int Tick = 1000, CheckEvery = 3;
#else
    const int Tick = 30000, CheckEvery = 60; // بيسأل عن الجديد كل نص ساعة
#endif
    readonly System.Windows.Forms.Timer update = new System.Windows.Forms.Timer { Interval = Tick };
    int ticks;
    // النسخة الجديدة نزلت: بنبدل والبرنامج مستخبي جنب الساعة بس، ومش في نص مكالمة أو كلام ما اتبعتش. غير كده بتشتغل مع أول فتح
    async System.Threading.Tasks.Task Renew()
    {
        if (Visible || leaving) return;
        var free = await web.CoreWebView2.ExecuteScriptAsync("!document.querySelector('dialog[open], .picked li, .recording') && !document.querySelector('#draft')?.value");
        if (free != "true" || Visible || leaving) return;
        leaving = true; update.Stop();
        Updater.Start(Application.ExecutablePath, Program.Background);
        Application.Exit();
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
