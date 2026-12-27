using System;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;

internal static partial class ApplePlayer
{
    private static string transportScript;
    private static string songId, requestId, lastReport, pendingCommand;
    private static int transportValue, level, pollDelay;
    private static bool sampling, sent, startedSong;
    private static DateTime attempted, sentAt;
    private static void ResetTrack()
    {
        songId = requestId = lastReport = pendingCommand = null;
        sent = startedSong = false;
        pollDelay = 0;
    }

    private static void ReportTrack(string status)
    {
        if (songId == null || status == lastReport) return;
        lastReport = status;
        Emit("track " + requestId + " " + status);
    }

    private static bool HandleTrackCommand(string line)
    {
        if (line.StartsWith("library ", StringComparison.Ordinal)) {
            var args = line.Split(' ');
            if ((args.Length == 3 || args.Length == 4) && Regex.IsMatch(args[1], @"^[1-9]\d{0,15}$") &&
                (args[2] == "cn" || args[2] == "tw"))
                ReadPlaylists(args[1], args[2], args.Length == 4 ? args[3] : "");
            return true;
        }
        if (line.StartsWith("song ", StringComparison.Ordinal)) {
            var args = line.Split(' ');
            int initial;
            if (args.Length != 5 || (args[2] != "cn" && args[2] != "tw") ||
                !Regex.IsMatch(args[1], @"^[1-9]\d{0,15}$") || !Regex.IsMatch(args[3], @"^[1-9]\d{0,18}$") ||
                !int.TryParse(args[4],out initial) || initial < 0 || initial > 1000) return true;
            ResetTrack();
            ResetAccountCheck();
            DismissSheet();
            visible = loaded = hasDocument = false;
            requestId = args[1];
            songId = args[3];
            Layout();
            level = initial;
            Page.IsMuted = level == 0;
            attempted = DateTime.UtcNow;
            lastTarget = "https://music.apple.com/" + args[2] + "/song/" + songId;
            Page.Navigate(lastTarget);
            return true;
        }
        if (songId == null) return false;
        if (line == "pause" || line == "resume") {
            pendingCommand = line;
            pollDelay = 0;
            return true;
        }
        var parts = line.Split(' ');
        int value;
        if (parts.Length != 2 || !int.TryParse(parts[1],out value) || value < 0) return false;
        if (parts[0] == "seek" && value <= 86400000) {
            pendingCommand = "seek"; transportValue = value; pollDelay = 0;
            return true;
        }
        if (parts[0] == "volume" && value <= 1000) {
            level = value; Page.IsMuted = value == 0; pollDelay = 0;
            return true;
        }
        return false;
    }

    // A visible, enabled full-song button for this exact song is the only start action.
    // Do not touch a trial, a preview, the sign-in page, or a suggested song.
    private static async void TrackTick()
    {
        if (songId == null || sampling || clearing || closing || sheet != null || --pollDelay > 0) return;
        pollDelay = startedSong ? 14 : 8;
        var now = DateTime.UtcNow;
        if (!startedSong && (now - attempted).TotalSeconds > 21) {
            ReportTrack("failed"); ResetTrack(); return;
        }
        if (!hasDocument || !Allowed(Page.Source, true)) return;
        var request = requestId;
        sampling = true;
        try {
            if (transportScript == null) {
                using (var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("Transport.js")))
                    transportScript = reader.ReadToEnd();
            }
            var command = sent ? (pendingCommand ?? "state") : "start";
            pendingCommand = null;
            var result = await Page.ExecuteScriptAsync(transportScript + "('" + songId + "','" + command + "'," +
                transportValue.ToString(CultureInfo.InvariantCulture) + "," + level.ToString(CultureInfo.InvariantCulture) + "/1000)");
            if (request != requestId || closing || clearing) return;
            var answer = result.Trim('"');
            if (!sent) {
                if (answer == "sent") { sent = true; sentAt = now; }
                else if ((now - attempted).TotalSeconds > 7 && ((lastStatus < 0 && guestChecks >= 4) || answer == "restricted")) {
                    ReportTrack(lastStatus < 0 && guestChecks >= 4 ? "signin" : "restricted");
                    ResetTrack();
                }
                else if ((now - attempted).TotalSeconds > 15) { ReportTrack("manual"); ResetTrack(); }
                return;
            }
            if (answer == "ended" && startedSong) { ReportTrack("ended"); ResetTrack(); return; }
            if (answer.StartsWith("playing ",StringComparison.Ordinal)) {
                startedSong = true; ReportTrack(answer); return;
            }
            if (startedSong && answer.StartsWith("paused ",StringComparison.Ordinal)) { ReportTrack(answer); return; }
            if (Page.IsDocumentPlayingAudio) { startedSong = true; ReportTrack("playing"); return; }
            if (answer == "manual") { ReportTrack("manual"); ResetTrack(); return; }
            if (startedSong && answer == "wait" && level > 0) ReportTrack("paused");
            if (!startedSong && (now - sentAt).TotalSeconds > 7) {
                ReportTrack("manual"); ResetTrack();
            }
        }
        catch { /* A navigation can replace the previous document in flight. */ }
        finally { sampling = false; }
    }
}
