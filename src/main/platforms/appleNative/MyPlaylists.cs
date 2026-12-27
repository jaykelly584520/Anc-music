using System;
using System.Drawing;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

internal static partial class ApplePlayer
{
    // A read-only library tab. HWND_MESSAGE is WebView2's windowless parent.
    // Never navigate the playback or sign-in controllers to read a playlist.
    private sealed class LibraryRead
    {
        public CoreWebView2Controller View;
        public readonly TaskCompletionSource<bool> Cancelled = new TaskCompletionSource<bool>();

        public void Close()
        {
            Cancelled.TrySetResult(true);
            if (View == null) return;
            try { View.Close(); } catch { }
            View = null;
        }
    }

    private static LibraryRead libraryRead;
    private const string LibraryFailed = "{\"status\":\"failed\"}";
    private const string LibrarySignin = "{\"status\":\"signin\"}";

    private static void CancelPlaylists()
    {
        var pending = libraryRead;
        libraryRead = null;
        if (pending != null) pending.Close();
    }

    private static void LibraryResult(string sequence, string json)
    {
        Emit("library " + sequence + " " + Convert.ToBase64String(Encoding.UTF8.GetBytes(json)));
    }

    private static async void ReadPlaylists(string sequence, string region, string id)
    {
        if (closing || clearing || libraryRead != null || (region != "cn" && region != "tw") ||
            id == null || (id.Length != 0 && !Regex.IsMatch(id, @"\A(?:p|pl)\.[A-Za-z0-9][A-Za-z0-9_-]{0,119}\z")))
        {
            LibraryResult(sequence, LibraryFailed);
            return;
        }
        var request = new LibraryRead();
        libraryRead = request;
        string answer = LibraryFailed;
        try
        {
            var read = ReadLibraryPage(request, region, id);
            if (await Task.WhenAny(read, request.Cancelled.Task, Task.Delay(16000)) == read)
                answer = await read;
        }
        catch { /* Never forward a page URL or an exception to the renderer. */ }
        finally
        {
            if (libraryRead == request)
            {
                CancelPlaylists();
                if (!closing && !clearing) LibraryResult(sequence, answer);
            }
        }
    }

    // A storefront redirect can land on the site's start page before Apple
    // displays its sign-in control. The script never reads recommendations there.
    private static bool LibraryDestination(string path, string id)
    {
        if (Regex.IsMatch(path, @"\A(?:/[a-z]{2})?(?:/(?:home|new|browse|listen-now|discover))?\z")) return true;
        string route = Regex.Replace(path, @"\A/(?:cn|tw)(?=/)", "");
        if (id.Length == 0) return route == "/library/playlists" || route == "/library/songs";
        var match = Regex.Match(route, @"\A/(?:library/)?playlist/(?:[^/]+/)?([^/]+)\z");
        return match.Success && match.Groups[1].Value == id;
    }

    private static async Task<string> ReadLibraryPage(LibraryRead request, string region, string id)
    {
        try
        {
            var tab = await environment.CreateCoreWebView2ControllerAsync(new IntPtr(-3));
            if (libraryRead != request) { tab.Close(); return LibraryFailed; }
            request.View = tab;
            tab.IsVisible = false;
            tab.Bounds = new Rectangle(0, 0, 1440, 2160);
            var web = tab.CoreWebView2;
            web.IsMuted = true;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.IsWebMessageEnabled = false;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreDefaultScriptDialogsEnabled = false;
            web.Settings.IsGeneralAutofillEnabled = false;
            web.Settings.IsPasswordAutosaveEnabled = false;
            web.NewWindowRequested += (s,e) => { e.Handled = true; };
            web.LaunchingExternalUriScheme += (s,e) => { e.Cancel = true; };
            web.DownloadStarting += (s,e) => { e.Cancel = true; e.Handled = true; };
            web.PermissionRequested += (s,e) => { e.State = CoreWebView2PermissionState.Deny; };
            web.FrameNavigationStarting += (s,e) => { e.Cancel = true; };
            web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.Media);
            web.WebResourceRequested += (s,e) => {
                e.Response = environment.CreateWebResourceResponse(null, 403, "Forbidden", "");
            };

            // The CN storefront returns 404 on /library/playlists. The regular
            // library page exposes the user's own playlist links in its sidebar.
            string section = region == "cn" ? "songs" : "playlists";
            string path = "/" + region + "/library/" + (id.Length == 0 ? section : "playlist/" + id);
            bool ready = false, failed = false, signIn = false;
            ulong navigation = 0;
            web.NavigationStarting += (s,e) => {
                ready = false;
                navigation = e.NavigationId;
                if (Allowed(e.Uri, true)) {
                    var next = new Uri(e.Uri).AbsolutePath.TrimEnd('/');
                    if (LibraryDestination(next, id)) return;
                    signIn = Regex.IsMatch(next, @"\A(?:/[a-z]{2})?/login\z");
                } else signIn = Allowed(e.Uri, false);
                e.Cancel = failed = true;
            };
            web.NavigationCompleted += (s,e) => {
                if (e.NavigationId != navigation || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
                if (e.HttpStatusCode == 401) signIn = true;
                if (!e.IsSuccess || e.HttpStatusCode >= 400) failed = true;
            };
            web.DOMContentLoaded += (s,e) => { if (e.NavigationId == navigation) ready = true; };
            web.ProcessFailed += (s,e) => { failed = true; };
            web.Navigate("https://music.apple.com" + path);

            // The URL consists only of constants and the validated region and ID.
            string script = LibraryScript + "('" + path + "',";
            string previous = null, route = null;
            ulong document = 0;
            int samples = 0, matching = 0;
            for (int count = 0; count < 39; ++count)
            {
                await Task.Delay(375);
                if (libraryRead != request || clearing || closing) return LibraryFailed;
                if (failed) return signIn ? LibrarySignin : LibraryFailed;
                if (!ready || !Allowed(web.Source, true)) continue;
                string current = new Uri(web.Source).AbsolutePath;
                if (navigation != document || current != route)
                {
                    document = navigation;
                    route = current;
                    previous = null;
                    samples = 0;
                }
                // Give the main grid a chance to hydrate before falling back to the sidebar.
                string result;
                try { result = await web.ExecuteScriptAsync(script + (++samples >= 9 ? "true)" : "false)")); }
                catch {
                    if (navigation != document || !ready) continue;
                    throw;
                }
                if (libraryRead != request || clearing || closing) return LibraryFailed;
                if (navigation != document || !ready || !Allowed(web.Source, true) ||
                    new Uri(web.Source).AbsolutePath != route) continue;
                if (result == null || result == "null") { previous = null; continue; }
                // ExecuteScriptAsync can sort object keys before serializing.
                if (result.Length < 2 || result.Length > 450000 || result[0] != '{')
                    return LibraryFailed;
                // A signed-in session may initially show the guest navigation.
                // Require sustained evidence on this document before prompting.
                matching = previous == result ? matching + 1 : 1;
                previous = result;
                if (result == LibrarySignin) {
                    if (matching >= 9 && count >= 15) return LibrarySignin;
                } else if (matching >= 2 && (samples >= 9 || result.Contains("\"status\":\"ok\""))) return result;
            }
            return LibraryFailed;
        }
        catch { return LibraryFailed; }
    }

    // Top document only. Collect metadata from visible library items, never
    // embedded data, account controls, browser storage, media or network bodies.
    private const string LibraryScript = @"((path, allowSidebar = true) => {
      if (location.origin !== 'https://music.apple.com' || location.username || location.password) return null
      const route = location.pathname.replace(/\/$/, '')
      const landing = /^(?:\/[a-z]{2})?(?:\/(?:home|new|browse|listen-now|discover))?$/.test(route)
      const fromSongs = path.endsWith('/library/songs')
      const listing = fromSongs || path.endsWith('/playlists')
      const sidebarOnly = fromSongs && /^\/(?:(?:cn|tw)\/)?library\/songs$/.test(route)
      const playlist = /^\/(?:(?:cn|tw)\/)?(library\/)?playlist\/(?:[^/]+\/)?((?:p|pl)\.[a-zA-Z0-9][a-zA-Z0-9_-]{0,119})\/?$/
      if (!landing) {
        if (listing) {
          if (!sidebarOnly && !/^\/(?:(?:cn|tw)\/)?library\/playlists$/.test(route)) return null
        } else if (playlist.exec(route)?.[2] !== path.split('/').pop()) return null
      }
      const shown = el => {
        if (!el.getClientRects().length || el.closest('[aria-hidden=true],[inert]')) return false
        const css = getComputedStyle(el)
        return css.visibility !== 'hidden' && css.opacity !== '0'
      }
      const all = (root, selector) => root ? Array.from(root.querySelectorAll(selector)).filter(shown) : []
      const text = value => (value || '').replace(/\s+/g, ' ').trim().slice(0,160)
      const sidebar = 'aside,nav,[role=navigation],[data-testid=sidebar],[data-testid=navigation],.sidebar,.navigation'
      const signin = () => {
        const prompt = all(document, '[data-testid=sign-in-button],[data-testid=auth-sign-in-button],.auth-button--sign-in').length ||
          all(document, 'header button, :is(' + sidebar + ') button')
            .some(b => /^(登录|登入|登錄|sign in|log in)$/i.test(text(b.innerText || b.getAttribute('aria-label'))))
        if (!prompt) return null
        const account = all(document,'[data-testid=account-button],[data-testid=user-menu-button],.account-button,.user-menu__button').length
        const sections = new Set(all(document,'a[href*=""/library/""]').map(a => {
          const u = link(a)
          return u && /\/library\/(songs|albums|artists|recently-added|playlists)\/?$/.exec(u.pathname)?.[1]
        }).filter(Boolean))
        if (sections.size >= 3 || (sections.size >= 2 && account)) return null
        return {status:'signin'}
      }
      const image = root => {
        const img = all(root, 'img')[0]
        if (!img) return ''
        try {
          const u = new URL(img.currentSrc || img.getAttribute('src'))
          return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
            /^[a-z0-9.-]+\.mzstatic\.com$/.test(u.hostname) && u.pathname.length < 512
              ? u.origin + u.pathname : ''
        } catch { return '' }
      }
      const link = a => {
        try {
          const u = new URL(a.getAttribute('href'), location.origin)
          return u.origin === location.origin && !u.username && !u.password ? u : null
        } catch { return null }
      }
      if (landing) return signin()
      const main = all(document, 'main,[role=main]')[0] || all(document, '#scrollable-page,.web-main')[0]
      const empty = !sidebarOnly && all(main,'[data-testid=empty-state],[data-testid=empty-library],.empty-state').length > 0
      const data = {status:'ok',playlists:[],tracks:[],name:'',cover:''}
      const seen = new Set()
      if (listing) {
        const collect = (root, fallback) => {
          for (const a of all(root,'a[href*=""/playlist/""]')) {
            if (!!a.closest(sidebar) !== fallback) continue
            const u = link(a)
            const m = u && playlist.exec(u.pathname)
            if (!m || (fallback && !m[1]) || seen.has(m[2])) continue
            const card = a.closest('[data-testid=track-lockup],[data-testid=grid-item],[data-testid=product-lockup],.product-lockup,li,[role=listitem]') || a
            const title = all(card, '[data-testid=title],[data-testid=product-lockup-title],.product-lockup__title')[0]
            const name = text(title?.innerText || a.innerText || a.getAttribute('aria-label') || a.getAttribute('title'))
            if (!name) continue
            data.playlists.push({id:m[2],name,cover:image(card)})
            seen.add(m[2])
            if (seen.size >= 200) break
          }
        }
        if (!sidebarOnly) collect(main, false)
        if (!seen.size && !empty && allowSidebar) collect(document, true)
      } else {
        data.name = text(all(main,'h1,[data-testid=non-editable-product-title]')[0]?.innerText)
        const banner = all(main,'header,.product-header,[data-testid=product-header]')[0]
        data.cover = banner ? image(banner) : ''
        for (const row of all(main,'.songs-list-row,[data-testid=track-lockup],[data-testid=song-lockup],[role=row],tr')) {
          let id = ['data-catalog-id','data-song-id','data-track-id'].map(key => row.getAttribute(key)).find(v => /^[1-9]\d{0,18}$/.test(v))
          let titleLink
          for (const a of all(row,'a[href]')) {
            const u = link(a)
            if (!u) continue
            const song = u.pathname.match(/^\/(?:(?:cn|tw)\/)?song\/(?:[^/]+\/)?([1-9]\d{0,18})\/?$/)
            const track = song ? song[1] : /^\/(?:(?:cn|tw)\/)?album\/(?:[^/]+\/)?[1-9]\d{0,18}\/?$/.test(u.pathname) && u.searchParams.get('i')
            if (track && /^[1-9]\d{0,18}$/.test(track)) { id = track; titleLink = a; break }
          }
          if (!/^[1-9]\d{0,18}$/.test(id) || seen.has(id)) continue
          const label = all(row,'[data-testid=track-title],[data-testid=song-title],.songs-list-row__song-name,.song-name')[0]
          const title = text(label?.innerText || titleLink?.innerText)
          if (!title) continue
          const credit = all(row,'[data-testid=track-subtitle],.songs-list-row__by-line,.songs-list-row__artist-name,a[href*=""/artist/""]')[0]
          data.tracks.push({id,title,artist:text(credit?.innerText),cover:image(row)})
          seen.add(id)
          if (seen.size >= 300) break
        }
      }
      if (seen.size) return data
      return empty ? {status:'empty'} : signin()
    })";
}
