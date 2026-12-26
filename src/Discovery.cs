using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading.Tasks;

internal static class Discovery {
    internal sealed class Result {
        public string url { get; set; }
        public string type { get; set; }
        public string body { get; set; }
    }

    internal static bool PublicUrl(string value, out Uri url) {
        return Uri.TryCreate(value, UriKind.Absolute, out url)
            && url.Scheme == Uri.UriSchemeHttps && (url.IsDefaultPort || (url.Port >= 8000 && url.Port <= 8999))
            && url.HostNameType == UriHostNameType.Dns && url.IdnHost.Contains(".")
            && !url.IdnHost.EndsWith(".local") && !url.IdnHost.EndsWith(".internal")
            && !url.IdnHost.EndsWith(".localhost") && url.UserInfo.Length == 0
            && url.AbsoluteUri.Length <= 1800
            && url.AbsoluteUri.IndexOfAny(new[] { '"', '\r', '\n', ' ' }) < 0;
    }

    internal static bool PublicAddress(IPAddress address) {
        if (address.AddressFamily != AddressFamily.InterNetwork) return false;
        var a = address.GetAddressBytes();
        return a[0] != 0 && a[0] != 10 && a[0] != 127 && a[0] < 224
            && !(a[0] == 100 && a[1] >= 64 && a[1] <= 127)
            && !(a[0] == 169 && a[1] == 254)
            && !(a[0] == 172 && a[1] >= 16 && a[1] <= 31)
            && !(a[0] == 192 && (a[1] == 168 || a[1] == 0 || a[1] == 2))
            && !(a[0] == 198 && (a[1] == 18 || a[1] == 19 || (a[1] == 51 && a[2] == 100)))
            && !(a[0] == 203 && a[1] == 0 && a[2] == 113);
    }

    internal static async Task<Result> Read(string value, bool sample) {
        try {
            for (int redirects = 0; redirects < 3; redirects++) {
                Uri url;
                if (!PublicUrl(value, out url)) return null;
                var lookup = Dns.GetHostAddressesAsync(url.IdnHost);
                if (await Task.WhenAny(lookup, Task.Delay(2000)) != lookup) return null;
                var address = (await lookup).FirstOrDefault(PublicAddress);
                if (address == null) return null;
                var result = await Task.Run(() => Download(url, address, sample));
                if (result == null || result.type != "redirect") return result;
                value = result.url;
            }
        } catch (IOException) {} catch (SocketException) {} catch (UriFormatException) {}
        catch (InvalidOperationException) {} catch (System.ComponentModel.Win32Exception) {}
        return null;
    }

    private static Result Download(Uri url, IPAddress address, bool sample) {
        // Pin the validated public address and validate each redirect independently.
        var command = "-q --silent --http1.1 --proto =https --globoff --noproxy * --include "
            + "--connect-timeout 4 --max-time 7 --resolve " + url.IdnHost + ":" + url.Port + ":" + address
            + " -- \"" + url.AbsoluteUri + "\"";
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "curl.exe"), command) {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true
        };
        using (var process = Process.Start(start)) {
            try {
                Stream output = process.StandardOutput.BaseStream;
                var headers = new StringBuilder();
                for (int i = 0; i < 16384; i++) {
                    int ch = output.ReadByte();
                    if (ch < 0) return null;
                    headers.Append((char)ch);
                    int n = headers.Length;
                    if (n >= 4 && headers[n-4]=='\r' && headers[n-3]=='\n' &&
                        headers[n-2]=='\r' && headers[n-1]=='\n') break;
                }
                var lines = headers.ToString().Split(new[] {"\r\n"}, StringSplitOptions.None);
                int status;
                var first = lines[0].Split(' ');
                if (first.Length < 2 || !int.TryParse(first[1], out status)) return null;
                if (status >= 300 && status < 400) {
                    var location = Header(lines, "Location");
                    return location.Length == 0 ? null :
                        new Result { type = "redirect", url = new Uri(url, location).AbsoluteUri };
                }
                if (status != 200 && status != 206) return null;
                var type = Header(lines, "Content-Type").Split(';')[0].Trim().ToLowerInvariant();
                if (sample && !type.StartsWith("audio/") && type != "application/ogg" &&
                    type != "application/octet-stream") return null;
                if (!sample && type.StartsWith("audio/") && type != "audio/x-mpegurl" &&
                    type != "audio/mpegurl" && type != "audio/x-scpls") return null;
                int limit = sample ? 65536 : 900000;
                var body = new byte[limit];
                int offset = 0;
                while (offset < limit) {
                    int read = output.Read(body, offset, limit - offset);
                    if (read == 0) break;
                    offset += read;
                }
                return offset == 0 ? null : new Result {
                    url = url.AbsoluteUri, type = type,
                    body = sample ? Convert.ToBase64String(body, 0, offset) : Encoding.UTF8.GetString(body, 0, offset)
                };
            } finally {
                if (!process.HasExited) process.Kill();
            }
        }
    }

    internal static string Header(string[] lines, string name) {
        var prefix = name + ":";
        var line = lines.FirstOrDefault(value => value.StartsWith(prefix, StringComparison.OrdinalIgnoreCase));
        return line == null ? "" : line.Substring(prefix.Length).Trim();
    }
}
