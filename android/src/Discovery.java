package app.inpump.receiver;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

import android.util.Base64;
import org.json.JSONObject;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

final class Discovery {
    private static final OkHttpClient client = new OkHttpClient.Builder()
        .dns(Discovery::publicAddresses).proxy(Proxy.NO_PROXY)
        .followRedirects(false).followSslRedirects(false)
        .connectTimeout(4,TimeUnit.SECONDS).callTimeout(7,TimeUnit.SECONDS)
        .build();

    private static List<InetAddress> publicAddresses(String host) throws UnknownHostException {
        List<InetAddress> result = new ArrayList<>();
        for (InetAddress ip : InetAddress.getAllByName(host)) {
            byte[] bytes=ip.getAddress();
            if (bytes.length!=4 || ip.isAnyLocalAddress() || ip.isLoopbackAddress()
                || ip.isLinkLocalAddress() || ip.isSiteLocalAddress() || ip.isMulticastAddress()) continue;
            int a=bytes[0]&255,b=bytes[1]&255,c=bytes[2]&255;
            if (a==0 || a>=224 || (a==100&&b>=64&&b<=127) ||
                (a==192&&(b==0||b==2)) || (a==198&&(b==18||b==19||(b==51&&c==100))) ||
                (a==203&&b==0&&c==113)) continue;
            result.add(ip);
        }
        if(result.isEmpty())throw new UnknownHostException(host);
        return result;
    }

    static HttpUrl publicUrl(String value) {
        if(value==null||value.length()>1800)return null;
        HttpUrl url=HttpUrl.parse(value);
        if(url==null||!url.isHttps()||!url.encodedUsername().isEmpty()||!url.encodedPassword().isEmpty())return null;
        if(url.port()!=443&&(url.port()<8000||url.port()>8999))return null;
        String host=url.host();
        if(!host.matches("(?i)([a-z0-9-]+\\.)+[a-z][a-z0-9-]*")
            || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost"))return null;
        return url;
    }

    static JSONObject read(String value, boolean sample) {
        for(int attempt=0;attempt<3;attempt++){
            HttpUrl url=publicUrl(value);
            if(url==null)return null;
            Request request=new Request.Builder().url(url).header("User-Agent","inPump Android").build();
            try(Response response=client.newCall(request).execute()){
                if(response.isRedirect()){
                    String location=response.header("Location");
                    HttpUrl redirect=location==null?null:url.resolve(location);
                    if(redirect==null)return null;
                    value=redirect.toString();
                    continue;
                }
                if(!response.isSuccessful()||response.body()==null)return null;
                String type=response.header("Content-Type","").split(";",2)[0].trim().toLowerCase(Locale.ROOT);
                if(sample&&!type.startsWith("audio/")&&!type.equals("application/ogg")&&!type.equals("application/octet-stream"))return null;
                if(!sample&&type.startsWith("audio/")&&!type.equals("audio/x-mpegurl")
                    &&!type.equals("audio/mpegurl")&&!type.equals("audio/x-scpls"))return null;
                int left=sample?65536:900000;
                ByteArrayOutputStream body=new ByteArrayOutputStream();
                try(InputStream input=response.body().byteStream()){
                    byte[] chunk=new byte[8192];
                    while(left>0){
                        int count=input.read(chunk,0,Math.min(left,chunk.length));
                        if(count<0)break;
                        body.write(chunk,0,count);left-=count;
                    }
                }
                if(body.size()==0)return null;
                return new JSONObject().put("url",url.toString()).put("type",type).put("body",
                    sample?Base64.encodeToString(body.toByteArray(),Base64.NO_WRAP):
                        new String(body.toByteArray(),StandardCharsets.UTF_8));
            }catch(IOException|org.json.JSONException ignored){return null;}
        }
        return null;
    }
}

