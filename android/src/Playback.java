package app.inpump.receiver;
import android.app.*;
import android.content.*;
import android.os.*;
import android.media.*;
import android.media.session.*;
public class Playback extends Service{
 MediaSession session;
 public IBinder onBind(Intent i){return null;}
 void command(String s){Player p=Player.active;if(p!=null)p.js(s);}
 public void onCreate(){
 super.onCreate();
 getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel("audio","Playback",NotificationManager.IMPORTANCE_LOW));
 session=new MediaSession(this,"inPump");
 session.setCallback(new MediaSession.Callback(){
 public void onStop(){command("stop()");stopSelf();}
 public void onPause(){command("stop(true)");stopSelf();}
 public void onSkipToNext(){command("step(1)");}
 public void onSkipToPrevious(){command("step(-1)");}
 });
 session.setActive(true);
 }
 Notification.Action action(String s,int icon,int id){
 Intent intent=new Intent(this,Playback.class).setAction(s);
 return new Notification.Action.Builder(icon,s,PendingIntent.getService(this,id,intent,PendingIntent.FLAG_IMMUTABLE)).build();
 }
 public int onStartCommand(Intent i,int flags,int start){
 if(i==null){stopSelf();return START_NOT_STICKY;}
 if(i.getAction()!=null){
 switch(i.getAction()){
 case "Previous":command("step(-1)");break;
 case "Next":command("step(1)");break;
 default:command("stop()");stopSelf();
 }
 return START_NOT_STICKY;
 }
 String title=i.getStringExtra("title");
 session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE,title).putString(MediaMetadata.METADATA_KEY_ARTIST,"inPump").build());
 session.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_STOP|PlaybackState.ACTION_PAUSE|PlaybackState.ACTION_SKIP_TO_NEXT|PlaybackState.ACTION_SKIP_TO_PREVIOUS).setState(PlaybackState.STATE_PLAYING,PlaybackState.PLAYBACK_POSITION_UNKNOWN,1).build());
 Notification n=new Notification.Builder(this,"audio").setSmallIcon(android.R.drawable.ic_media_play).setContentTitle(title).setContentText("inPump").setOngoing(true)
 .setContentIntent(PendingIntent.getActivity(this,0,new Intent(this,Player.class),PendingIntent.FLAG_IMMUTABLE))
 .addAction(action("Previous",android.R.drawable.ic_media_previous,1)).addAction(action("Stop",android.R.drawable.ic_media_pause,2)).addAction(action("Next",android.R.drawable.ic_media_next,3))
 .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0,1,2)).build();
 startForeground(26,n);return START_NOT_STICKY;
 }
 public void onDestroy(){session.release();super.onDestroy();}
}
