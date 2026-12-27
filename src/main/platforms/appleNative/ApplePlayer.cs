// Windows child view for the Apple Music web player. The parent owns all chrome.
// The protocol carries a bounded rectangle, validated Apple navigation and status
// flags only. Web content has no host objects, filesystem or Electron bridge.
using System;
using System.Collections.Concurrent;
using System.Drawing;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal static partial class ApplePlayer
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr h, out Rect r);
    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int width, int height, uint flags);

    // Give WebView2 a parent on its own UI thread. Electron can reorder its
    // renderer child HWNDs independently of the controller's IsVisible flag.
    private sealed class PlayerHost : NativeWindow
    {
        private const int WS_CHILD = 0x40000000, WS_CLIPCHILDREN = 0x02000000, WS_CLIPSIBLINGS = 0x04000000;
        private const uint SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40, SWP_HIDEWINDOW = 0x80;

        internal PlayerHost(IntPtr owner)
        {
            CreateHandle(new CreateParams {
                Parent = owner, Style = WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
                Width = 1, Height = 1
            });
        }

        internal void Position(Rectangle rect, bool show)
        {
            // HWND_TOP only reorders siblings. Never activate the top-level window.
            if (!SetWindowPos(Handle, IntPtr.Zero, rect.X, rect.Y, Math.Max(1, rect.Width),
                Math.Max(1, rect.Height), SWP_NOACTIVATE | (show ? SWP_SHOWWINDOW : SWP_HIDEWINDOW)))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        }

        protected override void WndProc(ref Message m)
        {
            const int WM_SETFOCUS = 0x0007, WM_DPICHANGED_AFTERPARENT = 0x02E3;
            base.WndProc(ref m);
            if (closing || clearing || main == null) return;
            if (m.Msg == WM_DPICHANGED_AFTERPARENT) Layout();
            if (m.Msg == WM_SETFOCUS && (sheet ?? main).IsVisible)
                (sheet ?? main).MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
        }
    }

    private static PlayerHost host;
    private static bool hasDocument;
    private static readonly ConcurrentQueue<string> Inbox = new ConcurrentQueue<string>();
    private static IntPtr parent;
    private static CoreWebView2Environment environment;
    private static CoreWebView2Controller main, sheet;
    private static readonly int[] bounds = new int[4];
    private static bool visible, closing, clearing, checking, openingSheet, loaded;
    private static int lastStatus, nextCheck, guestChecks;
    private static int accountRevision;
    private static string lastTarget;
    private static ulong primaryNavigation;
    private static volatile bool disconnected;
    private static CoreWebView2 Page { get { return main.CoreWebView2; } }

    private static void Emit(string name)
    {
        if (closing) return;
        try { Console.WriteLine(name); } catch { disconnected = true; }
    }
    private static void Quit()
    {
        if (closing) return;
        closing = true;
        CancelPlaylists();
        try { if (sheet != null) sheet.Close(); } catch { }
        try { if (main != null) main.Close(); } catch { }
        if (host != null && host.Handle != IntPtr.Zero) host.DestroyHandle();
        Application.ExitThread();
    }
    private static bool Allowed(string raw, bool musicOnly)
    {
        Uri u;
        if (!Uri.TryCreate(raw, UriKind.Absolute, out u) || u.Scheme != "https" ||
            !u.IsDefaultPort || !String.IsNullOrEmpty(u.UserInfo)) return false;
        if (u.Host == "music.apple.com") return true;
        if (musicOnly) return false;
        switch (u.Host)
        {
            case "account.apple.com": case "idmsa.apple.com": case "appleid.apple.com":
            case "account.apple.com.cn": case "idmsa.apple.com.cn": case "appleid.apple.com.cn":
            case "auth.music.apple.com": case "buy.music.apple.com": return true;
            default: return false;
        }
    }

    // Coordinates are fractions of the Electron client area, in millionths.
    // Resolve them against the real parent pixels even after a monitor/DPI change.
    private static void Layout()
    {
        Rect r;
        if (main == null || closing || !GetClientRect(parent, out r)) return;
        int width = r.Right, height = r.Bottom;
        var rect = Rectangle.FromLTRB(
            (int)Math.Round(width * (bounds[0] / 1e6)), (int)Math.Round(height * (bounds[1] / 1e6)),
            (int)Math.Round(width * (bounds[2] / 1e6)), (int)Math.Round(height * (bounds[3] / 1e6)));
        bool show = visible && !clearing && (hasDocument || sheet != null) && rect.Width > 0 && rect.Height > 0;
        host.Position(rect, show);
        // A direct song can start before the user has ever opened the panel.
        // Give the hidden document a desktop layout even without a visible slot.
        var local = new Rectangle(Point.Empty, !show && (songId != null || rect.Width < 2) ? new Size(1280, 800) : rect.Size);
        foreach (var view in new [] { main, sheet })
        {
            if (view == null) continue;
            if (local.Width > 0 && local.Height > 0 && view.Bounds != local) view.Bounds = local;
            view.NotifyParentWindowPositionChanged();
            view.IsVisible = show && (sheet ?? main) == view;
        }
    }

    private static void DismissSheet()
    {
        if (sheet == null) return;
        var old = sheet;
        sheet = null;
        old.Close();
        Layout();
        Emit("sheet-closed");
        nextCheck = 0;
    }
    // Apple sign-in may use window.open. Keep its opener relationship, with
    // a second child controller in the same slot instead of a desktop popup.
    private static async void NewSheet(object sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled = true;
        if (openingSheet || sheet != null || !visible || clearing || sender != Page ||
            !(Allowed(e.Uri, false) || e.Uri == "about:blank" || String.IsNullOrEmpty(e.Uri))) return;
        var deferral = e.GetDeferral();
        openingSheet = true;
        try
        {
            var child = await environment.CreateCoreWebView2ControllerAsync(host.Handle);
            if (closing || clearing || !visible) { child.Close(); return; }
            sheet = child;
            Configure(child, false);
            e.NewWindow = child.CoreWebView2;
            Layout();
            Emit("sheet");
        }
        catch { DismissSheet(); Emit("navigation-error"); }
        finally { openingSheet = false; deferral.Complete(); }
    }

    private static void Configure(CoreWebView2Controller view, bool primary)
    {
        view.IsVisible = false;
        view.BoundsMode = CoreWebView2BoundsMode.UseRawPixels;
        view.ShouldDetectMonitorScaleChanges = true;
        view.DefaultBackgroundColor = Color.FromArgb(30, 30, 32);
        var web = view.CoreWebView2;
        var settings = web.Settings;
        settings.AreHostObjectsAllowed = false;
        settings.IsWebMessageEnabled = false;
        settings.AreDevToolsEnabled = false;
        settings.AreDefaultContextMenusEnabled = false;
        settings.IsPasswordAutosaveEnabled = false;
        settings.IsGeneralAutofillEnabled = false;
        settings.IsStatusBarEnabled = false;
        settings.AreBrowserAcceleratorKeysEnabled = false;
        settings.IsZoomControlEnabled = false;
        web.DownloadStarting += (s,e) => { e.Cancel = true; e.Handled = true; };
        web.LaunchingExternalUriScheme += (s,e) => { e.Cancel = true; };
        web.PermissionRequested += (s,e) => {
            if (e.PermissionKind != CoreWebView2PermissionKind.Autoplay &&
                e.PermissionKind != CoreWebView2PermissionKind.PersistentStorage)
                e.State = CoreWebView2PermissionState.Deny;
        };
        web.NewWindowRequested += NewSheet;
        web.WindowCloseRequested += (s,e) => {
            if (!primary && sheet == view) DismissSheet();
        };
        web.NavigationStarting += (s,e) => {
            if (e.Uri == "about:blank" && (!primary || clearing)) return;
            if (!Allowed(e.Uri, false)) { e.Cancel = true; return; }
            if (primary) { ResetAccountCheck(); primaryNavigation = e.NavigationId; loaded = false; Emit("loading"); }
        };
        if (primary) web.DOMContentLoaded += (s,e) => {
            if (closing || clearing || e.NavigationId != primaryNavigation || hasDocument || !Allowed(web.Source, false)) return;
            hasDocument = true;
            Layout();
        };
        web.NavigationCompleted += (s,e) => {
            if (closing || clearing || !primary || e.NavigationId != primaryNavigation || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
            loaded = e.IsSuccess && e.HttpStatusCode < 400;
            hasDocument = loaded;
            Layout();
            Emit(loaded ? "loaded" : "navigation-error");
            nextCheck = 0;
        };
        web.ProcessFailed += (s,e) => {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                disconnected = true;
        };
        if (!primary) return;
        web.IsDocumentPlayingAudioChanged += (s,e) => Emit(web.IsDocumentPlayingAudio ? "playing" : "paused");
        web.SourceChanged += (s,e) => ResetAccountCheck();
    }

    // Look only at the presence of Apple Music's public navigation controls.
    // Don't inspect login frames, account names, cookies, storage or media URLs.
    private const string StatusScript = @"(() => {
      if(location.origin!=='https://music.apple.com') return 0
      const visible = e => e.getClientRects().length && !e.closest('[aria-hidden=true],[inert]') &&
        getComputedStyle(e).visibility!=='hidden' && getComputedStyle(e).opacity!=='0'
      const any = s => [...document.querySelectorAll(s)].some(visible)
      const library = new Set([...document.querySelectorAll('a[href*=""/library/""]')]
        .filter(a => visible(a) && a.origin===location.origin && /\/library\/(songs|albums|artists|recently-added|playlists)(\/|$)/.test(a.pathname))
        .map(a => a.pathname))
      const account = any('[data-testid=account-button],[data-testid=user-menu-button],[data-testid=account-menu-button],.account-button,.user-menu__button,.user-account__button,button[class*=account-button],button[class*=profile],button[class*=user-menu]')
      if (library.size>=3 || (library.size>=2 && account)) return 1
      const nav = 'header button,aside button,nav button,[role=navigation] button,.navigation button,.sidebar button,[data-testid=sidebar] button,[data-testid=navigation] button'
      const login = any('[data-testid=sign-in-button],[data-testid=auth-sign-in-button],.auth-button--sign-in') ||
        [...document.querySelectorAll(nav)].some(e => visible(e) && /^(登录|登入|登錄|sign in|log in)$/i.test((e.innerText || e.getAttribute('aria-label') || '').trim()))
      return login ? -1 : 0
    })()";
    private static void ResetAccountCheck()
    {
        ++accountRevision;
        lastStatus = guestChecks = nextCheck = 0;
    }

    private static async void Check()
    {
        if (!loaded || checking || clearing || sheet != null || !Allowed(Page.Source, true)) return;
        checking = true;
        try
        {
            int revision = accountRevision;
            string result = await Page.ExecuteScriptAsync(StatusScript);
            if (revision != accountRevision || sheet != null) return;
            if (closing || clearing || !loaded || !Allowed(Page.Source, true)) return;
            int status = result == "1" ? 1 : result == "-1" ? -1 : 0;
            // Apple renders the guest navigation before it restores a signed-in session.
            guestChecks = status < 0 ? Math.Min(guestChecks + 1, 4) : 0;
            if (status < 0 && guestChecks < 4) { nextCheck = 38; return; }
            if (status != 0 && status != lastStatus)
            {
                lastStatus = status;
                Emit(status > 0 ? "signed-in" : "signed-out");
            }
        }
        catch { /* A navigation can replace the document during the check. */ }
        finally { checking = false; }
    }

    // Mini-player buttons forward one explicit user action to the existing
    // official transport. Never select a preview, subscribe or purchase control.
    private static bool controlling;
    private static async void Transport(bool play)
    {
        if (controlling || clearing || closing) return;
        if (!loaded || sheet != null || !Allowed(Page.Source, true)) { Emit("reveal"); return; }
        if (Page.IsDocumentPlayingAudio == play) { Emit(play ? "playing" : "paused"); return; }
        controlling = true;
        try
        {
            var action = play ? "play" : "pause";
            var result = await Page.ExecuteScriptAsync(
                "(()=>{if(location.origin!=='https://music.apple.com')return false;" +
                "const b=document.querySelector('button.playback-play__" + action + "');" +
                "if(!b||b.disabled||b.getAttribute('aria-disabled')==='true')return false;b.click();return true})()");
            if (result == "true") await Task.Delay(1500);
            if (!closing && !clearing && Page.IsDocumentPlayingAudio != play) Emit("reveal");
        }
        catch { Emit("reveal"); }
        finally { controlling = false; }
    }

    private static async void Logout()
    {
        clearing = true;
        CancelPlaylists();
        ResetTrack();
        try
        {
            DismissSheet();
            Layout();
            Page.IsMuted = true;
            Page.Stop();
            var blank = new TaskCompletionSource<bool>();
            Page.NavigationCompleted += (s,e) => {
                if (Page.Source == "about:blank" && e.IsSuccess) blank.TrySetResult(true);
            };
            Page.Navigate("about:blank");
            if (await Task.WhenAny(blank.Task, Task.Delay(4000)) != blank.Task) throw new TimeoutException();
            await Page.Profile.ClearBrowsingDataAsync();
            Emit("cleared");
        }
        catch { Emit("clear-error"); }
        finally { Quit(); }
    }
    private static void Command(string line)
    {
        if (line == "close") { Quit(); return; }
        if (clearing || closing) return;
        if (line == "clear") { Logout(); return; }
        if (HandleTrackCommand(line)) return;
        if (line == "hide") { visible = false; Layout(); return; }
        if (line == "layout") { Layout(); return; }
        if (line == "check") { ResetAccountCheck(); Layout(); return; }
        if (line == "pause" || line == "resume") { Transport(line == "resume"); return; }
        if (line == "back") {
            if (sheet != null) DismissSheet();
            else if (Page.CanGoBack) Page.GoBack();
            else Emit("at-start");
            return;
        }
        if (line == "reload") { (sheet ?? main).CoreWebView2.Reload(); return; }
        if (line.StartsWith("bounds ", StringComparison.Ordinal)) {
            string[] parts = line.Substring(7).Split(' ');
            if (parts.Length != 4) return;
            for (int i=0; i<4; i++) {
                if (!Int32.TryParse(parts[i], out bounds[i]) || bounds[i] < 0 || bounds[i] > 1000000) return;
            }
            visible = true;
            Layout();
            return;
        }
        if (!line.StartsWith("open ", StringComparison.Ordinal)) return;
        ResetTrack();
        Page.IsMuted = false;
        string url = line.Substring(5);
        if (!Allowed(url, true)) return;
        DismissSheet();
        if (loaded && url == lastTarget && Page.IsDocumentPlayingAudio) { Emit("loaded"); return; }
        lastTarget = url;
        Page.Navigate(url);
    }

    private static async Task Start(string dir)
    {
        try
        {
            host = new PlayerHost(parent);
            environment = await CoreWebView2Environment.CreateAsync(null, dir);
            if (closing) return;
            main = await environment.CreateCoreWebView2ControllerAsync(host.Handle);
            Configure(main, true);
            Emit("ready");
        }
        catch (WebView2RuntimeNotFoundException) { Emit("no-runtime"); Quit(); }
        catch { Emit("startup-error"); Quit(); }
    }
    [STAThread]
    public static void Main(string[] args)
    {
        long hwnd;
        if (args.Length != 2 || !Int64.TryParse(args[0], NumberStyles.None, CultureInfo.InvariantCulture, out hwnd)) return;
        parent = new IntPtr(hwnd);
        if (!IsWindow(parent)) return;
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (s,e) => { Emit("startup-error"); Quit(); };
        Task.Run(() => {
            try {
                string line;
                while ((line = Console.ReadLine()) != null) {
                    if (line.Length <= 5000) Inbox.Enqueue(line);
                    if (line == "close") return;
                }
            }
            finally { disconnected = true; }
        });
        var timer = new Timer { Interval = 32 };
        bool started = false;
        timer.Tick += async (s,e) => {
            if (disconnected || !IsWindow(parent)) { Quit(); return; }
            if (!started) { started = true; await Start(args[1]); return; }
            if (main == null || closing) return;
            string cmd;
            while (!closing && Inbox.TryDequeue(out cmd)) Command(cmd);
            if (!closing) TrackTick();
            if (!closing && !clearing && --nextCheck <= 0) {
                nextCheck = visible || lastStatus == 0 ? 52 : 550;
                Check();
            }
        };
        timer.Start();
        Application.Run();
    }
}
