using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

internal sealed class RadioStream : Stream {
    private readonly Process process;
    private readonly Stream output;
    private long position;
    internal string MediaType { get; private set; }
    internal string SourceUrl { get; private set; }
    sealed class Connection {
        internal RadioStream Stream;
        internal string[] Next = new string[0];
    }

    private RadioStream(Process process, Stream output, string type, string sourceUrl) {
        this.process=process;this.output=output;MediaType=type;SourceUrl=sourceUrl;
    }

    internal static async Task<RadioStream> Open(string value, CancellationToken stop) {
        var pending=new Queue<string>();
        var visited=new HashSet<string>(StringComparer.Ordinal);
        pending.Enqueue(value);
        while(pending.Count>0&&visited.Count<6&&!stop.IsCancellationRequested){
            var candidate=pending.Dequeue();
            if(!visited.Add(candidate))continue;
            try{
                Uri url;
                if(!Discovery.PublicUrl(candidate,out url))continue;
                var lookup=Dns.GetHostAddressesAsync(url.IdnHost);
                if(await Task.WhenAny(lookup,Task.Delay(2000,stop))!=lookup)continue;
                var address=(await lookup).FirstOrDefault(Discovery.PublicAddress);
                if(address==null||stop.IsCancellationRequested)continue;
                var response=await Task.Run(()=>Connect(url,address,stop),stop);
                if(response.Stream!=null)return response.Stream;
                foreach(var next in response.Next)if(!visited.Contains(next))pending.Enqueue(next);
            }catch(IOException){}catch(System.Net.Sockets.SocketException){}
            catch(InvalidOperationException){}catch(UriFormatException){}
            catch(System.ComponentModel.Win32Exception){}catch(OperationCanceledException){}
        }
        return null;
    }

    private static Connection Connect(Uri url, IPAddress address, CancellationToken stop) {
        // A validated public IP is pinned for every connection, including redirects.
        var args="-q --silent --no-buffer --http1.1 --proto =https --globoff --noproxy * --include "
            +"--connect-timeout 6 --speed-limit 128 --speed-time 16 --resolve "+url.IdnHost+":"+url.Port+":"+address
            +" -- \""+url.AbsoluteUri+"\"";
        var options=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"curl.exe"),args){
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true
        };
        Process child=Process.Start(options);
        try {
            var pipe=child.StandardOutput.BaseStream;
            string[] lines;
            using(var timeout=CancellationTokenSource.CreateLinkedTokenSource(stop)){
                timeout.CancelAfter(17000);
                using(timeout.Token.Register(()=>Kill(child))){
                    lines=ReadHeaders(pipe);
                }
            }
            int status;
            var first=lines[0].Split(' ');
            if(first.Length<2||!int.TryParse(first[1],out status)||stop.IsCancellationRequested)
                return new Connection();
            if(status>=300&&status<400){
                var location=Discovery.Header(lines,"Location");
                return location.Length==0?new Connection():
                    new Connection{Next=new[]{new Uri(url,location).AbsoluteUri}};
            }
            if(status!=200&&status!=206)return new Connection();
            var type=Discovery.Header(lines,"Content-Type");
            if(IsPlaylist(type,url.AbsolutePath)){
                var buffer=new byte[32768];
                int size=0;
                using(var timeout=CancellationTokenSource.CreateLinkedTokenSource(stop)){
                    timeout.CancelAfter(4000);
                    using(timeout.Token.Register(()=>Kill(child))){
                        while(size<buffer.Length){
                            int read=pipe.Read(buffer,size,buffer.Length-size);
                            if(read==0)break;
                            size+=read;
                        }
                    }
                }
                return new Connection{Next=PlaylistUrls(Encoding.UTF8.GetString(buffer,0,size),url)};
            }
            var mime=MediaTypeFor(type,url.AbsolutePath);
            if(mime==null)return new Connection();
            var stream=new RadioStream(child,pipe,mime,url.AbsoluteUri);
            child=null;
            return new Connection{Stream=stream};
        } finally {
            if(child!=null){Kill(child);child.Dispose();}
        }
    }

    static bool IsPlaylist(string header,string path){
        var mime=header.Split(';')[0].Trim().ToLowerInvariant();
        return mime=="audio/x-scpls"||mime=="audio/scpls"||mime=="application/pls+xml"||
            mime=="audio/x-mpegurl"||mime=="audio/mpegurl"||mime=="application/x-mpegurl"||
            path.EndsWith(".m3u",StringComparison.OrdinalIgnoreCase)||path.EndsWith(".pls",StringComparison.OrdinalIgnoreCase);
    }

    internal static string[] PlaylistUrls(string text,Uri source){
        if(text.IndexOf("#EXT-X-",StringComparison.OrdinalIgnoreCase)>=0)return new string[0];
        var urls=new List<string>();
        foreach(var raw in text.Split('\n')){
            var line=raw.Trim().TrimStart('\ufeff');
            if(line.StartsWith("File",StringComparison.OrdinalIgnoreCase)){
                int equals=line.IndexOf('=');
                int index;
                if(equals<=4||!int.TryParse(line.Substring(4,equals-4),out index))continue;
                line=line.Substring(equals+1).Trim();
            }else if(line.Length==0||line[0]=='#'||line[0]=='['||
                line.Contains("=")&&!line.Contains("://")&&!line.Contains("?")){
                continue;
            }
            Uri url;
            if(Uri.TryCreate(source,line,out url)&&Discovery.PublicUrl(url.AbsoluteUri,out url)&&
                !urls.Contains(url.AbsoluteUri))urls.Add(url.AbsoluteUri);
            if(urls.Count==5)break;
        }
        return urls.ToArray();
    }

    internal static string[] ReadHeaders(Stream input) {
        var text=new StringBuilder();
        for(int i=0;i<16384;i++){
            int next=input.ReadByte();
            if(next<0)throw new EndOfStreamException();
            text.Append((char)next);
            int n=text.Length;
            if(n>=4&&text[n-4]=='\r'&&text[n-3]=='\n'&&text[n-2]=='\r'&&text[n-1]=='\n')
                return text.ToString().Split(new[]{"\r\n"},StringSplitOptions.None);
        }
        throw new IOException("Invalid radio response headers.");
    }

    internal static string MediaTypeFor(string header,string path){
        switch(header.Split(';')[0].Trim().ToLowerInvariant()){
            case "audio/mpeg":case "audio/mp3":case "audio/x-mp3":return "audio/mpeg";
            case "audio/aac":case "audio/aacp":case "audio/x-aac":return "audio/aac";
            case "audio/mp4":return "audio/mp4";
            case "":case "application/octet-stream":
                if(path.EndsWith(".mp3",StringComparison.OrdinalIgnoreCase))return "audio/mpeg";
                if(path.EndsWith(".aac",StringComparison.OrdinalIgnoreCase))return "audio/aac";
                return null;
            default:return null;
        }
    }

    private static void Kill(Process child){
        try{if(!child.HasExited)child.Kill();}
        catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){}
    }
    public override bool CanRead { get { return true; } }
    public override bool CanSeek { get { return false; } }
    public override bool CanWrite { get { return false; } }
    public override long Length { get { throw new NotSupportedException(); } }
    public override long Position {get{return position;}set{throw new NotSupportedException();}}
    public override int Read(byte[] buffer,int offset,int count){
        int read=output.Read(buffer,offset,count);
        if(position==0&&count>0)Player.WriteRadioTrace("Relay first read "+read+" bytes");
        if(position<32768&&position+read>=32768)Player.WriteRadioTrace("Relay delivered 32 KiB");
        if(position>0&&read==0&&count>0)Player.WriteRadioTrace("Relay ended at "+position+" bytes");
        position+=read;return read;
    }
    public override void Flush(){}
    public override long Seek(long offset,SeekOrigin origin){throw new NotSupportedException();}
    public override void SetLength(long value){throw new NotSupportedException();}
    public override void Write(byte[] buffer,int offset,int count){throw new NotSupportedException();}
    protected override void Dispose(bool disposing){
        if(disposing){Kill(process);output.Dispose();process.Dispose();}
        base.Dispose(disposing);
    }
}
