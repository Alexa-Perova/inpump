package app.inpump.receiver;
import android.app.*;
import android.media.AudioManager;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.*;
import android.webkit.*;
import android.content.*;
import android.net.Uri;
import android.view.*;
import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import org.json.JSONObject;
public class Player extends Activity {
 android.widget.FrameLayout root;WebView web,suno;boolean imeShown;
 ValueCallback<Uri[]> chooser;
 static final String HOME="https://inpump.example/index.html";
 static Player active;
 final ExecutorService pool=Executors.newFixedThreadPool(2);
 public void onCreate(Bundle b){
 super.onCreate(b);active=this;
 volumeManager=getSystemService(AudioManager.class);setVolumeControlStream(AudioManager.STREAM_MUSIC);
 web=new WebView(this);
 root=new android.widget.FrameLayout(this);
 root.setBackgroundColor(0xff172029);root.addView(web);setContentView(root);
 if(Build.VERSION.SDK_INT>=30){
 getWindow().setDecorFitsSystemWindows(false);
 root.setOnApplyWindowInsetsListener((v,w)->{android.graphics.Insets i=w.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());if(imeShown&&!w.isVisible(WindowInsets.Type.ime()))js("document.activeElement?.blur()");imeShown=w.isVisible(WindowInsets.Type.ime());v.setPadding(i.left,i.top,i.right,i.bottom);return w;});
 }
 WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setUseWideViewPort(true);s.setLoadWithOverviewMode(false);s.setTextZoom(100);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMediaPlaybackRequiresUserGesture(false);
 web.setWebViewClient(new WebViewClient(){
 public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
 if("https".equals(r.getUrl().getScheme())&&"inpump.example".equals(r.getUrl().getHost())&&r.getUrl().getPath()!=null&&r.getUrl().getPath().startsWith("/starter/")){
  return starterResource(r,r.getUrl().getPath().substring(1));
 }
 if("https".equals(r.getUrl().getScheme())&&"inpump.example".equals(r.getUrl().getHost())){
  String path=r.getUrl().getPath();
  String type=null;
  if("/discovery.js".equals(path)||"/places.js".equals(path)||"/covers.js".equals(path)||"/groove.js".equals(path)||"/glass.js".equals(path))type="text/javascript";
  if("/turntable-metal.png".equals(path)||"/turntable-base.png".equals(path)||"/turntable-arm-reference.png".equals(path))type="image/png";
  if(type!=null)try{return new WebResourceResponse(type,"image/png".equals(type)?null:"utf-8",getAssets().open(path.substring(1)));}
  catch(IOException ignored){return new WebResourceResponse("text/plain","utf-8",null);}
 }
 if(HOME.equals(r.getUrl().toString()))try{return new WebResourceResponse("text/html","utf-8",getAssets().open("index.html"));}catch(IOException ex){return new WebResourceResponse("text/plain","utf-8",null);}
 return null;
 }
 public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
 if(HOME.equals(r.getUrl().toString()))return false;
 if(r.isForMainFrame()&&"https".equals(r.getUrl().getScheme()))try{startActivity(new Intent(Intent.ACTION_VIEW,r.getUrl()));}catch(Exception ignored){}
 return true;}
 public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon){if(!HOME.equals(url))v.stopLoading();}
 });
 web.setWebChromeClient(new WebChromeClient(){
 public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> cb,FileChooserParams p){
 if(chooser!=null)chooser.onReceiveValue(null);chooser=cb;
 try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true),55);return true;}
 catch(Exception e){chooser=null;return false;}
 }});
 web.addJavascriptInterface(new Host(),"Receiver");
 web.loadUrl(HOME);
 }
 private WebResourceResponse starterResource(WebResourceRequest request,String path){
 if(path.equals("starter/playlist.js")){
  try{return new WebResourceResponse("text/javascript","utf-8",getAssets().open(path.replace('/','-')));}
  catch(IOException ignored){return new WebResourceResponse("text/plain","utf-8",null);}
 }
 if(!path.matches("starter/0[1-6]\\.mp3"))return null;
 try{
  android.content.res.AssetFileDescriptor file=getAssets().openFd(path.replace('/','-'));
  long length=file.getLength(),first=0,last=length-1;
  String range=null;
  for(java.util.Map.Entry<String,String> field:request.getRequestHeaders().entrySet())
   if("Range".equalsIgnoreCase(field.getKey())){range=field.getValue();break;}
  boolean partial=range!=null&&range.matches("bytes=[0-9]{1,12}-[0-9]{0,12}");
  if(partial){
   String[] parts=range.substring(6).split("-",-1);
   first=Long.parseLong(parts[0]);
   if(!parts[1].isEmpty())last=Math.min(last,Long.parseLong(parts[1]));
  }
  java.util.Map<String,String> headers=new java.util.HashMap<>();
  headers.put("Accept-Ranges","bytes");
  if(first>last){
   file.close();
   headers.put("Content-Range","bytes */"+length);
   return new WebResourceResponse("audio/mpeg",null,416,"Range Not Satisfiable",headers,null);
  }
  InputStream input=file.createInputStream();
  if(first>0&&input.skip(first)!=first){input.close();throw new EOFException();}
  long bytes=last-first+1;
  headers.put("Content-Length",Long.toString(bytes));
  if(partial)headers.put("Content-Range","bytes "+first+"-"+last+"/"+length);
  InputStream body=new FilterInputStream(input){
   long remaining=bytes;
   @Override public int read()throws IOException{
    if(remaining==0)return -1;
    int value=super.read();if(value>=0)remaining--;return value;
   }
   @Override public int read(byte[] buffer,int offset,int count)throws IOException{
    if(count==0)return 0;
    if(remaining==0)return -1;
    int read=super.read(buffer,offset,(int)Math.min(remaining,count));
    if(read>0)remaining-=read;return read;
   }
  };
  return new WebResourceResponse("audio/mpeg",null,partial?206:200,partial?"Partial Content":"OK",headers,body);
 }catch(IOException ignored){return new WebResourceResponse("text/plain","utf-8",null);}
 }

 protected void onActivityResult(int code,int result,Intent i){
 super.onActivityResult(code,result,i);
 if(code!=55||chooser==null)return;
 Uri[] a=null;
 if(i!=null&&result==RESULT_OK){
 ClipData c=i.getClipData();if(c!=null){a=new Uri[c.getItemCount()];for(int j=0;j<a.length;j++)a[j]=c.getItemAt(j).getUri();}
 else if(i.getData()!=null)a=new Uri[]{i.getData()};
 }
 chooser.onReceiveValue(a);chooser=null;
 }
 void js(String code){runOnUiThread(()->{if(active==this&&HOME.equals(web.getUrl()))web.evaluateJavascript(code,null);});}
 private AudioManager volumeManager;
 private final Handler volumeEvents=new Handler(Looper.getMainLooper());
 private int previous=-2;
 private int level(){
 if(volumeManager==null||volumeManager.isVolumeFixed())return -1;
 int max=volumeManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
 return max<=0?-1:Math.round(volumeManager.getStreamVolume(AudioManager.STREAM_MUSIC)*100f/max);
 }
 private final Runnable reflectVolume=new Runnable(){
 public void run(){
 if(active!=Player.this)return;
 int value=level();
 if(value>=0&&value!=previous){previous=value;js("window.syncSystemVolume && window.syncSystemVolume("+value+")");}
 volumeEvents.postDelayed(this,250);
 }};
 protected void onResume(){super.onResume();previous=-2;volumeEvents.removeCallbacks(reflectVolume);volumeEvents.post(reflectVolume);}
 protected void onPause(){volumeEvents.removeCallbacks(reflectVolume);super.onPause();}

 boolean safeMusic(Uri u){String h=u.getHost();return "https".equals(u.getScheme())&&h!=null&&(h.equals("suno.com")||h.endsWith(".suno.com"));}
 void closeMusic(){if(suno!=null){root.removeView(suno);suno.stopLoading();suno.destroy();suno=null;}}
 void musicBack(){if(suno!=null&&suno.canGoBack())suno.goBack();else{closeMusic();js("exitMusic()");}}
 private final Handler radioHandler=new Handler(Looper.getMainLooper());
 private MediaPlayer nativeRadio;
 private int radioGeneration;

 private boolean currentRadio(MediaPlayer player,int generation){
  return nativeRadio==player&&radioGeneration==generation;
 }

 private void releaseRadio(){
  radioHandler.removeCallbacksAndMessages(null);
  if(nativeRadio!=null){
   nativeRadio.release();
   nativeRadio=null;
  }
 }

 private void reportRadio(int generation,String state){
  js("window.androidRadioState?.("+generation+","+JSONObject.quote(state)+")");
 }

 private void failRadio(MediaPlayer player,int generation){
  if(!currentRadio(player,generation))return;
  releaseRadio();
  reportRadio(generation,"FAILED");
 }

 private void waitForRadio(MediaPlayer player,int generation){
  if(!currentRadio(player,generation))return;
  try{
   if(player.getCurrentPosition()>0){
    radioHandler.removeCallbacksAndMessages(null);
    reportRadio(generation,"LIVE");
   }else radioHandler.postDelayed(()->waitForRadio(player,generation),120);
  }catch(IllegalStateException failure){failRadio(player,generation);}
 }

 private void startRadio(String url,int generation){
  if(active!=this||isFinishing()||isDestroyed())return;
  releaseRadio();
  if(Discovery.publicUrl(url)==null){
   reportRadio(generation,"FAILED");
   return;
  }
  MediaPlayer player=new MediaPlayer();
  nativeRadio=player;
  radioGeneration=generation;
  try{
   player.setAudioAttributes(new AudioAttributes.Builder()
       .setUsage(AudioAttributes.USAGE_MEDIA)
       .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
   player.setVolume(0f,0f);
   player.setOnErrorListener((failed,what,extra)->{failRadio(failed,generation);return true;});
   player.setOnCompletionListener(finished->failRadio(finished,generation));
   player.setOnPreparedListener(prepared->{
    if(!currentRadio(prepared,generation))return;
    try{
     prepared.start();
     waitForRadio(prepared,generation);
    }catch(IllegalStateException failure){failRadio(prepared,generation);}
   });
   player.setDataSource(url);
   player.prepareAsync();
   radioHandler.postDelayed(()->failRadio(player,generation),20000);
  }catch(IOException|RuntimeException failure){failRadio(player,generation);}
 }

 public class Host{
 @JavascriptInterface public void radioStart(String url,int generation){
  runOnUiThread(()->startRadio(url,generation));
 }
 @JavascriptInterface public void radioUnmute(int generation){
  runOnUiThread(()->{
   if(nativeRadio!=null&&radioGeneration==generation)nativeRadio.setVolume(1f,1f);
  });
 }
 @JavascriptInterface public void radioStop(int generation){
  runOnUiThread(()->{if(radioGeneration==generation)releaseRadio();});
 }


 @JavascriptInterface public void music(String action,double x,double y,double width){
 if(action==null||action.length()>2000)return;
 runOnUiThread(()->{
 if(isFinishing()||isDestroyed())return;
 if("exit".equals(action)){closeMusic();return;}
 if("back".equals(action)){musicBack();return;}
 boolean resize="resize".equals(action);
 if(!resize&&!safeMusic(Uri.parse(action)))return;
 if(suno==null){
 if(resize)return;
 suno=new WebView(Player.this);
 WebSettings st=suno.getSettings();st.setJavaScriptEnabled(true);st.setDomStorageEnabled(true);st.setAllowFileAccess(false);st.setAllowContentAccess(false);st.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
 suno.setWebViewClient(new WebViewClient(){
 public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return r.isForMainFrame()&&!safeMusic(r.getUrl());}
 });
 suno.setWebChromeClient(new WebChromeClient());
 root.addView(suno);
 }
 int w=web.getWidth();
 android.widget.FrameLayout.LayoutParams lp=new android.widget.FrameLayout.LayoutParams((int)(width*w),-1);
 lp.leftMargin=(int)(x*w);lp.topMargin=(int)Math.ceil(y*w);lp.bottomMargin=w/45;suno.setLayoutParams(lp);
 if(!resize)suno.loadUrl(action);
 });
 }
 @JavascriptInterface public int volume(){return level();}
 @JavascriptInterface public int setLevel(int percent){
 if(level()<0)return Math.max(0,Math.min(100,percent));
 final int max=volumeManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
 int next=percent<=0?0:Math.max(1,Math.round(Math.min(100,percent)*max/100f));
 try{volumeManager.setStreamVolume(AudioManager.STREAM_MUSIC,next,0);}catch(SecurityException ignored){}
 return level();
 }
 @JavascriptInterface public void status(String title){
 runOnUiThread(()->{if(active!=Player.this)return;
 try{Intent i=new Intent(Player.this,Playback.class);if(title.isEmpty())stopService(i);else startForegroundService(i.putExtra("title",title));}catch(Exception ignored){}});
 }
 @JavascriptInterface public void discover(String id,String url,boolean sample){
  if(id==null||!id.matches("[0-9]{1,9}")||Discovery.publicUrl(url)==null)return;
  try{pool.execute(()->{
   JSONObject result=Discovery.read(url,sample);
   js("androidDiscoveryResult("+JSONObject.quote(id)+","+(result==null?"null":result.toString())+")");
  });}catch(RejectedExecutionException ignored){}
 }
 @JavascriptInterface public void openSource(String url){
  if(Discovery.publicUrl(url)==null)return;
  runOnUiThread(()->{
   try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}catch(ActivityNotFoundException ignored){}
  });
 }
 @JavascriptInterface public void send(String msg){
 if(!msg.matches("[0-9]{1,9}:[a-z0-9-]{1,90}(/[a-z0-9-]{1,90})?"))return;
 String[] args=msg.split(":");
 pool.execute(()->{
 String html="";HttpURLConnection conn=null;
 try{
 conn=(HttpURLConnection)new URL("https://top-radio.ru/"+args[1]).openConnection();
 conn.setInstanceFollowRedirects(false);conn.setConnectTimeout(4500);conn.setReadTimeout(5000);conn.setRequestProperty("User-Agent","inPump/2.6");
 if(conn.getResponseCode()==200)try(Reader r=new InputStreamReader(conn.getInputStream(),"UTF-8")){
 char[] buf=new char[8192];StringBuilder text=new StringBuilder();int n;while(text.length()<500000&&(n=r.read(buf))>0)text.append(buf,0,n);html=text.toString();}
 }catch(Exception ignored){}finally{if(conn!=null)conn.disconnect();}
 js("androidResult('"+args[0]+"',"+JSONObject.quote(html)+")");
 });
 }
 }
 public void onBackPressed(){if(suno!=null){musicBack();return;}
 web.evaluateJavascript("(()=>{if(!$('options').hidden)$('dismiss').click();else if($('drawer').classList.contains('open'))closeDrawer();else if(document.body.classList.contains('orbit'))$('back').click();else if(trackArtMode&&!radio)$('coverBack').click();else if(artMode&&radio)$('artSwitch').click();else return false;return true})()",v->{if(!"true".equals(v))moveTaskToBack(true);});
 }
 protected void onDestroy(){
 releaseRadio();closeMusic();active=null;stopService(new Intent(this,Playback.class));pool.shutdownNow();web.destroy();super.onDestroy();
 }
}
