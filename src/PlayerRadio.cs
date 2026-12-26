using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

partial class Player {
    const string relayOrigin="https://inpump-radio.example/";
    sealed class RadioRelay {
        internal readonly string Url;
        internal readonly CancellationTokenSource Stop=new CancellationTokenSource();
        internal RadioStream Body;
        internal bool Claimed,Preparing,PullMode,Pulling;
        internal RadioRelay(string url){Url=url;}
    }
    readonly Dictionary<string,RadioRelay> radioRelays=new Dictionary<string,RadioRelay>();

    static readonly object radioTraceLock=new object();
    internal static void WriteRadioTrace(string message){
        if(Environment.GetEnvironmentVariable("INPUMP_RADIO_DIAGNOSTICS")!="1"||message.Length>=800)return;
        try{
            lock(radioTraceLock)File.AppendAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"radio-diagnostics.log"),
                DateTime.Now.ToString("HH:mm:ss.fff")+" "+message+Environment.NewLine);
        }catch(IOException){}
        catch(UnauthorizedAccessException){}
    }

    void ConfigureRadioRelay(CoreWebView2 core){
        core.AddWebResourceRequestedFilter(relayOrigin+"*",CoreWebView2WebResourceContext.All);
        core.WebResourceRequested+=ServeRadio;
        FormClosed+=(sender,args)=>{
            foreach(var id in new List<string>(radioRelays.Keys))CloseRadioRelay(id);
        };
    }

    bool HandleRadioRelay(string message){
        var close=Regex.Match(message,@"^relay:close:([a-f0-9-]{36})$");
        if(close.Success){
            CloseRadioRelay(close.Groups[1].Value);
            return true;
        }
        var prepare=Regex.Match(message,@"^relay:prepare:([a-f0-9-]{36})$");
        if(prepare.Success){
            PrepareRadio(prepare.Groups[1].Value);
            return true;
        }
        var pull=Regex.Match(message,@"^relay:pull:([a-f0-9-]{36})$");
        if(pull.Success){
            PullRadio(pull.Groups[1].Value);
            return true;
        }
        var open=Regex.Match(message,@"^relay:open:([a-f0-9-]{36}):(.{1,1800})$");
        if(!open.Success)return false;
        var id=open.Groups[1].Value;
        Uri url;
        string media=null;
        if(radioRelays.Count<3&&!radioRelays.ContainsKey(id)&&Discovery.PublicUrl(open.Groups[2].Value,out url)){
            radioRelays.Add(id,new RadioRelay(url.AbsoluteUri));
            media=relayOrigin+id;
        }
        ui.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {relayId=id,media}));
        return true;
    }

    void CloseRadioRelay(string id){
        RadioRelay relay;
        if(!radioRelays.TryGetValue(id,out relay))return;
        radioRelays.Remove(id);
        relay.Stop.Cancel();
        relay.Stop.Dispose();
        if(relay.Body!=null)relay.Body.Dispose();
    }

    async void PrepareRadio(string id){
        RadioRelay relay;
        if(!radioRelays.TryGetValue(id,out relay)||relay.Claimed||relay.Preparing)return;
        relay.Preparing=true;
        var token=relay.Stop.Token;
        try{
            var stream=await RadioStream.Open(relay.Url,token);
            if(token.IsCancellationRequested||IsDisposed){
                if(stream!=null)stream.Dispose();
                return;
            }
            relay.Body=stream;
            if(stream!=null)WriteRadioTrace("Relay opened "+new Uri(stream.SourceUrl).Host+" "+stream.MediaType);
            ui.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {
                relayId=id,relayPrepared=true,mime=stream==null?null:stream.MediaType
            }));
        }catch(InvalidOperationException){}
        catch(System.Runtime.InteropServices.COMException){}
        finally{relay.Preparing=false;}
    }

    async void PullRadio(string id){
        RadioRelay relay;
        if(!radioRelays.TryGetValue(id,out relay)||relay.Body==null||relay.Pulling||
            relay.Preparing||relay.Claimed&&!relay.PullMode)return;
        relay.Claimed=true;
        relay.PullMode=true;
        relay.Pulling=true;
        var token=relay.Stop.Token;
        var body=relay.Body;
        string chunk=null;
        try{
            var bytes=new byte[16384];
            int size=await Task.Run(()=>body.Read(bytes,0,bytes.Length),token);
            if(size>0)chunk=Convert.ToBase64String(bytes,0,size);
        }catch(IOException){}
        catch(InvalidOperationException){}
        catch(OperationCanceledException){}
        finally{relay.Pulling=false;}
        if(token.IsCancellationRequested||IsDisposed)return;
        ui.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {relayId=id,relayChunk=true,chunk}));
    }

    async void ServeRadio(object sender,CoreWebView2WebResourceRequestedEventArgs e){
        var core=(CoreWebView2)sender;
        const string headers="Cache-Control: no-store\r\nAccess-Control-Allow-Origin: https://inpump.example";
        var request=e.Request.Uri;
        RadioRelay relay;
        if(!request.StartsWith(relayOrigin,StringComparison.Ordinal)||
            !radioRelays.TryGetValue(request.Substring(relayOrigin.Length),out relay)||
            relay.Claimed||relay.Preparing||e.Request.Method!="GET"){
            e.Response=core.Environment.CreateWebResourceResponse(null,404,"Not Found",headers);
            return;
        }
        relay.Claimed=true;
        var token=relay.Stop.Token;
        using(var deferral=e.GetDeferral()){
            try{
                var stream=relay.Body??await RadioStream.Open(relay.Url,token);
                if(stream==null||token.IsCancellationRequested){
                    if(stream!=null)stream.Dispose();
                    e.Response=core.Environment.CreateWebResourceResponse(null,502,"Stream Unavailable",headers);
                    return;
                }
                relay.Body=stream;
                WriteRadioTrace("Relay opened "+new Uri(stream.SourceUrl).Host+" "+stream.MediaType);
                e.Response=core.Environment.CreateWebResourceResponse(stream,200,"OK",
                    "Content-Type: "+stream.MediaType+"\r\n"+headers);
            }catch(InvalidOperationException){}
            catch(System.Runtime.InteropServices.COMException){}
        }
    }
}
