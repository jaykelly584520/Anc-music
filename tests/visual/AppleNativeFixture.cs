// Compiled only by appleNative.cjs. The production executable never exposes
// the offline fixture, native handles, frame capture or script execution.
using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal static class SmokeTest
{
    [STAThread]
    public static int Main(string[] args)
    {
        Application.Idle += ApplePlayer.TestOnce;
        ApplePlayer.Main(args);
        return ApplePlayer.Passed ? 0 : 1;
    }
}

internal static partial class ApplePlayer
{
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] private static extern IntPtr ChildWindowFromPointEx(IntPtr h, Point p, uint flags);
    internal static bool Passed;

    private static void Require(bool ok, string message)
    {
        if (!ok) throw new InvalidOperationException(message);
    }

    private static async Task VerifySlot(int left, int top, int right, int bottom)
    {
        Rect owner, slot;
        Require(GetClientRect(parent, out owner), "Missing Electron parent");
        Require(GetClientRect(main.ParentWindow, out slot), "Missing WebView2 host");
        int w = owner.Right, h = owner.Bottom;
        int width = (int)Math.Round(w * right / 100d) - (int)Math.Round(w * left / 100d);
        int height = (int)Math.Round(h * bottom / 100d) - (int)Math.Round(h * top / 100d);
        var center = new Point(w / 2, h / 2);
        Require(main.IsVisible && IsWindowVisible(main.ParentWindow), "Child window hidden");
        Require(main.ParentWindow != parent && ChildWindowFromPointEx(parent, center, 7) == main.ParentWindow,
            "WebView2 does not own the center of the slot");
        Require(ChildWindowFromPointEx(parent, new Point(w / 2, 1), 7) != main.ParentWindow,
            "Child window covers toolbar");
        Require(slot.Right == width && slot.Bottom == height && main.Bounds == new Rectangle(0, 0, width, height),
            "WebView2 size or origin mismatch");
        for (int i = 0; i < 24; i++)
        {
            await Task.Delay(125);
            using (var stream = new MemoryStream())
            {
                await Page.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
                stream.Position = 0;
                using (var bitmap = new Bitmap(stream))
                {
                    Color px = bitmap.GetPixel(bitmap.Width / 2, bitmap.Height / 2);
                    if (px.G > 175 && px.R < 90 && px.B < 140)
                    {
                        Console.WriteLine("visible {0}x{1} {2:X}", width, height, px.ToArgb());
                        return;
                    }
                }
            }
        }
        throw new InvalidOperationException("WebView2 never rendered the fixture");
    }

    internal static async void TestOnce(object sender, EventArgs args)
    {
        Application.Idle -= TestOnce;
        try
        {
            while (main == null && !closing) await Task.Delay(40);
            if (closing) return;
            // Intercept every request before the first navigation. No remote
            // content, account, cookies or playback are used in this test.
            Page.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            Page.WebResourceRequested += (s,e) => {
                var data = System.Text.Encoding.UTF8.GetBytes(
                    "<!doctype html><body style='background:#31cf65'><button onclick='this.textContent=1'>0</button>" +
                    "<div class='song-header-page__buttons'><button onclick='window.activated=true'>" +
                    "<span data-testid='play-icon'></span>Play</button></div><audio></audio>" +
                    "<script>window.activated=false;const a=document.querySelector('audio');" +
                    "Object.defineProperties(a,{paused:{get:()=>!window.activated},duration:{value:142}," +
                    "currentTime:{value:4,writable:true},readyState:{value:3}});" +
                    "a.pause=()=>window.activated=false;a.play=async()=>window.activated=true;</script>");
                e.Response = environment.CreateWebResourceResponse(new MemoryStream(data), 200, "OK",
                    "Content-Type: text/html\r\nCache-Control: no-store");
            };
            // No media resource is loaded. The page returns synthetic transport
            // values, so timing, queue selection and visibility are deterministic.
            Command("song 7 cn 42 500");
            for (int i=0; i<150 && !startedSong; i++) await Task.Delay(70);
            Require(!main.IsVisible && main.Bounds.Width >= 800, "Missing hidden desktop viewport");
            Require(lastReport == "playing 4000 142000", "Direct start failed (" + lastReport + ")");
            Command("pause");
            for (int i=0; i<40 && lastReport!="paused 4000 142000"; i++) await Task.Delay(70);
            Require(lastReport=="paused 4000 142000", "Pause failed");
            Command("seek 11000");
            for (int i=0; i<40 && lastReport!="paused 11000 142000"; i++) await Task.Delay(70);
            Require(lastReport=="paused 11000 142000", "Seek failed");
            Command("resume");
            for (int i=0; i<40 && lastReport!="playing 11000 142000"; i++) await Task.Delay(70);
            Require(lastReport=="playing 11000 142000", "Resume failed");
            Command("open https://music.apple.com/cn/");
            Command("bounds 0 50000 1000000 1000000");
            while (!loaded && !closing) await Task.Delay(40);
            await VerifySlot(0, 5, 100, 100);
            string click = await Page.ExecuteScriptAsync(
                "(()=>{const b=document.querySelector('button');b.click();return !document.hidden && b.textContent==='1'})()");
            Require(click == "true", "Fixture was not interactive");
            Command("hide");
            Require(!main.IsVisible && !IsWindowVisible(main.ParentWindow), "Hidden slot still visible");
            Command("bounds 50000 100000 950000 950000");
            await VerifySlot(5, 10, 95, 95);
            // The guest shell is temporary. A generic button in content does
            // not indicate logout, and a working library takes precedence.
            await Page.ExecuteScriptAsync("document.body.innerHTML='<button>Sign In</button>'");
            Require(await Page.ExecuteScriptAsync(StatusScript) == "0", "Unrelated button counted as logout");
            await Page.ExecuteScriptAsync("document.body.innerHTML='<nav><button>Sign In</button></nav>'");
            Require(await Page.ExecuteScriptAsync(StatusScript) == "-1", "Missing guest controls");
            ResetAccountCheck();
            Check();
            await Task.Delay(240);
            Require(lastStatus==0 && guestChecks<4, "Transient login state committed");
            await Page.ExecuteScriptAsync("for(const key of ['songs','albums','playlists']){let a=document.createElement('a');a.href='/cn/library/'+key;a.textContent=key;document.body.append(a)}");
            Require(await Page.ExecuteScriptAsync(StatusScript) == "1", "Library lost to guest control");
            ResetAccountCheck();
            Check();
            for (int i=0; i<40 && lastStatus!=1; i++) await Task.Delay(75);
            Require(lastStatus==1, "Sign-in not reported");
            Passed = true;
        }
        catch (Exception error) { Console.Error.WriteLine(error); }
        finally { Quit(); }
    }
}
