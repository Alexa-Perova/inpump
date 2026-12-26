using System;
using System.IO;
using System.Net;
using System.Text;
using System.Drawing;
using System.Windows.Forms;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
partial class Player:Form {
 readonly WebView2 ui=new WebView2{Dock=DockStyle.Fill};
 readonly JavaScriptSerializer json=new JavaScriptSerializer();
 int discoveryRequests;
 readonly string root=AppDomain.CurrentDomain.BaseDirectory;
 const string origin="https://inpump.example/";

 [STAThread]static void Main(string[] args){
 Application.EnableVisualStyles();Application.Run(new Player());
 }
 Player(){Text="inPump 2.7.3   /   SCOUT";ClientSize=new Size(420,Math.Min(900,Screen.PrimaryScreen.WorkingArea.Height-48));MinimumSize=new Size(350,610);BackColor=Color.FromArgb(18,25,30);Controls.Add(ui);AddPlayerChrome();Shown+=Start;}

 async void Start(object sender,EventArgs args){
 try{
 ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
 var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"inPump","Profile"));
 await ui.EnsureCoreWebView2Async(env);
 var core=ui.CoreWebView2;
 core.SetVirtualHostNameToFolderMapping("inpump.example",Path.Combine(root,"app"),CoreWebView2HostResourceAccessKind.Deny);
 core.NavigationStarting+=(o,e)=>{if(!e.Uri.StartsWith(origin))e.Cancel=true;};
 core.PermissionRequested+=(o,e)=>e.State=CoreWebView2PermissionState.Deny;
 core.WebMessageReceived+=Receive;
 ConfigureRadioRelay(core);
 core.NewWindowRequested+=(o,e)=>{
 e.Handled=true;
 Uri link;
 if(e.IsUserInitiated&&Discovery.PublicUrl(e.Uri,out link))
     System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(link.AbsoluteUri){UseShellExecute=true});
 };

 if(Environment.GetEnvironmentVariable("INPUMP_ART_DIAGNOSTICS")=="1")
     await core.AddScriptToExecuteOnDocumentCreatedAsync("window.inPumpArtDiagnostics=true;");
 core.Navigate(origin+"index.html");
 }catch(Exception ex){MessageBox.Show(ex.Message);Close();}
 }
 async void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs ev){
 if(!ev.Source.StartsWith(origin))return;
 string msg=ev.TryGetWebMessageAsString();
 if(HandleChrome(msg)||HandleRadioRelay(msg))return;
 if(msg.StartsWith("radio:trace:",StringComparison.Ordinal)){
     WriteRadioTrace(msg.Substring(12));
     return;
 }
 if(msg=="compact:toggle"){ToggleCompact();return;}
 int height;
 if(msg.StartsWith("compact:height:",StringComparison.Ordinal) && compact &&
     int.TryParse(msg.Substring(15),out height) && height>=200 && height<=1600){
     int target=Math.Min(Screen.FromControl(this).WorkingArea.Height,height);
     if(ClientSize.Height!=target)ClientSize=new Size(ClientSize.Width,target);
     return;
 }
 var lookup=Regex.Match(msg,@"^discover:(\d+):(page|audio):(.{1,1800})$");
 if(lookup.Success){
     if(discoveryRequests>=4)return;
     discoveryRequests++;
     try {
         var result=await Discovery.Read(lookup.Groups[3].Value,lookup.Groups[2].Value=="audio");
         if(!IsDisposed&&ui.CoreWebView2!=null)
             ui.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {lookupId=lookup.Groups[1].Value,result}));
     } finally {discoveryRequests--;}
     return;
 }

 var m=Regex.Match(msg,@"^(\d+):([a-z0-9-]{1,90}(?:/[a-z0-9-]{1,90})?)$");if(!m.Success)return;
 string html="";
 try{
 var req=(HttpWebRequest)WebRequest.Create("https://top-radio.ru/"+m.Groups[2].Value);
 req.AllowAutoRedirect=false;req.AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate;req.UserAgent="inPump/2.7.3";
 using(var timer=new System.Threading.Timer(x=>req.Abort(),null,8500,-1))
 using(var res=(HttpWebResponse)await req.GetResponseAsync())
 using(var reader=new StreamReader(res.GetResponseStream(),Encoding.UTF8)){
 var buf=new char[500000];int n=await reader.ReadBlockAsync(buf,0,buf.Length);
 if(res.StatusCode==HttpStatusCode.OK)html=new string(buf,0,n);
 }
 }catch(WebException){}catch(IOException){}catch(ObjectDisposedException){}
 if(!IsDisposed&&ui.CoreWebView2!=null)ui.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {id=m.Groups[1].Value,html=html}));
 }
}
