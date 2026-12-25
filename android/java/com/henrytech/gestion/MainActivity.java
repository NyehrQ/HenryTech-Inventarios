package com.henrytech.gestion;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.os.Bundle;
import android.os.LocaleList;
import android.os.SystemClock;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.util.Base64;
import android.widget.LinearLayout;
import android.widget.Toast;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import java.io.ByteArrayInputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.HashMap;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public class MainActivity extends Activity {
    private WebView web;
    private PermissionRequest cameraRequest;
    private void answerCamera(PermissionRequest request){
        if(checkSelfPermission("android.permission.CAMERA")==android.content.pm.PackageManager.PERMISSION_GRANTED)
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else request.deny();
    }
    private SQLiteDatabase db;
    private byte[] pendingExport;
    private ValueCallback<Uri[]> pendingImport;
    private String googleReturn;
    private static final String HOST="app.henrytech.local";
    private static final String KEY="henrytech.database.v1";
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        receiveGoogle(getIntent());
        db=openOrCreateDatabase("gestion.sqlite",MODE_PRIVATE,null);
        db.execSQL("CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, iv BLOB NOT NULL, payload BLOB NOT NULL)");
        db.enableWriteAheadLogging();
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xfff2f4ef);
        root.setOnApplyWindowInsetsListener((v,insets)->{v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());return insets.consumeSystemWindowInsets();});
        web=new WebView(this){
            @Override public InputConnection onCreateInputConnection(EditorInfo info){
                InputConnection connection=super.onCreateInputConnection(info);
                if(info!=null)info.hintLocales=LocaleList.forLanguageTags("es-AR,es-ES");
                return connection;
            }
        };
        root.addView(web,new LinearLayout.LayoutParams(-1,-1));
        setContentView(root);
        WebSettings settings=web.getSettings();
        settings.setDefaultTextEncodingName("UTF-8");
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode((getApplicationInfo().flags & 2)!=0?WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE:WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setSupportMultipleWindows(false);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & 2)!=0);
        web.addJavascriptInterface(new Bridge(),"HenryNative");
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request){
                Uri origin=request.getOrigin();
                if(!"https".equals(origin.getScheme())||!HOST.equals(origin.getHost())||
                   (origin.getPort()!=-1&&origin.getPort()!=443)||cameraRequest!=null||
                   !java.util.Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)){
                    request.deny();return;
                }
                if(checkSelfPermission("android.permission.CAMERA")==android.content.pm.PackageManager.PERMISSION_GRANTED)
                    answerCamera(request);
                else{
                    cameraRequest=request;
                    requestPermissions(new String[]{"android.permission.CAMERA"},82);
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request){
                if(cameraRequest==request)cameraRequest=null;
            }
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(pendingImport!=null)pendingImport.onReceiveValue(null);
                pendingImport=callback;
                Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT);pick.addCategory(Intent.CATEGORY_OPENABLE);pick.setType("*/*");
                pick.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","text/csv","application/csv","application/vnd.ms-excel","text/comma-separated-values"});
                try{startActivityForResult(pick,43);}catch(Exception e){pendingImport.onReceiveValue(null);pendingImport=null;Toast.makeText(MainActivity.this,"No se pudo abrir el selector de archivos.",Toast.LENGTH_LONG).show();}
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest request){
                Uri uri=request.getUrl();if("https".equals(uri.getScheme())&&HOST.equals(uri.getHost()))return false;
                if(request.isForMainFrame())openBrowser(uri.toString());return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest request){
                Uri uri=request.getUrl();
                if(!HOST.equals(uri.getHost()))return null;
                if(!"https".equals(uri.getScheme()))return missing();
                String file=uri.getPath();if(file==null||file.contains("..")||file.contains("\\"))return missing();
                if("/".equals(file))file="/web/index.html";
                if(!(file.startsWith("/web/")||file.startsWith("/shared/")))return missing();
                String mime=file.endsWith(".html")?"text/html":file.endsWith(".mjs")?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".svg")?"image/svg+xml":null;
                if(mime==null)return missing();
                try {Map<String,String> headers=new HashMap<>();headers.put("X-Content-Type-Options","nosniff");headers.put("Cache-Control","no-store");return new WebResourceResponse(mime,"UTF-8",200,"OK",headers,getAssets().open(file.substring(1)));}catch(Exception e){return missing();}
            }
        });
        scheduleStoredReminders(this);
        web.loadUrl("https://"+HOST+"/web/index.html");
    }
    private WebResourceResponse missing(){return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",new HashMap<>(),new ByteArrayInputStream(new byte[0]));}
    private static SecretKey storageKey() throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(!ks.containsAlias(KEY)){KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");gen.init(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build());gen.generateKey();}
        return ((KeyStore.SecretKeyEntry)ks.getEntry(KEY,null)).getSecretKey();
    }
    private void openBrowser(String url){
        try{Uri uri=Uri.parse(url);if(!"https".equals(uri.getScheme())&&!("http".equals(uri.getScheme())&&("127.0.0.1".equals(uri.getHost())||"localhost".equals(uri.getHost()))))return;runOnUiThread(()->{try{startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE));}catch(Exception e){Toast.makeText(this,"No se encontró un navegador.",Toast.LENGTH_LONG).show();}});}catch(Exception ignored){}
    }
    public class Bridge {
        @JavascriptInterface public void requestNotificationPermission(){runOnUiThread(()->{if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=android.content.pm.PackageManager.PERMISSION_GRANTED)requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},81);});}
        @JavascriptInterface public synchronized void scheduleShipmentReminders(String value){
            if(value==null||value.length()>1000000)return;
            try{org.json.JSONArray incoming=new org.json.JSONArray(value),old=readReminders(MainActivity.this);if(incoming.length()>10000)return;
                for(int i=0;i<incoming.length();i++){org.json.JSONObject item=incoming.getJSONObject(i);if(!item.getString("id").matches("[a-zA-Z0-9_-]{6,100}")||item.optString("text").length()>300)return;for(int j=0;j<old.length();j++){org.json.JSONObject previous=old.getJSONObject(j);if(previous.optString("id").equals(item.getString("id"))&&previous.optLong("at")==item.optLong("at"))item.put("notified",previous.optBoolean("notified"));}}
                writeReminders(MainActivity.this,incoming);
                for(int i=0;i<old.length();i++){org.json.JSONObject item=old.getJSONObject(i);android.app.PendingIntent pending=reminderIntent(MainActivity.this,item.getString("id"));((android.app.AlarmManager)getSystemService(ALARM_SERVICE)).cancel(pending);}
                scheduleStoredReminders(MainActivity.this);
            }catch(Exception ignored){}
        }
        @JavascriptInterface public boolean isLocalTesting(){return (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0;}
        @JavascriptInterface public String takeGoogleReturn(){synchronized(MainActivity.this){String value=googleReturn;googleReturn=null;return value==null?"null":value;}}
        @JavascriptInterface public synchronized void acceptServerTime(long epochMillis){
            if(epochMillis<=0)return;
            int boot=Settings.Global.getInt(getContentResolver(),Settings.Global.BOOT_COUNT,-1);
            getSharedPreferences("clock",MODE_PRIVATE).edit().putLong("server",epochMillis).putLong("elapsed",SystemClock.elapsedRealtime()).putLong("wall",System.currentTimeMillis()).putLong("last",epochMillis).putInt("boot",boot).commit();
        }
        @JavascriptInterface public synchronized long trustedNow(){
            android.content.SharedPreferences clock=getSharedPreferences("clock",MODE_PRIVATE);
            int boot=Settings.Global.getInt(getContentResolver(),Settings.Global.BOOT_COUNT,-1);
            if(!clock.contains("server"))return -1;
            long elapsed=SystemClock.elapsedRealtime(),wall=System.currentTimeMillis(),last=clock.getLong("last",clock.getLong("server",0));
            if(clock.getInt("boot",-2)!=boot||elapsed<clock.getLong("elapsed",Long.MAX_VALUE)){
                long previousWall=clock.getLong("wall",wall),estimate=Math.max(last,clock.getLong("server",0)+Math.max(0,wall-previousWall));
                clock.edit().putLong("server",estimate).putLong("elapsed",elapsed).putLong("wall",wall).putLong("last",estimate).putInt("boot",boot).commit();
                return estimate;
            }
            long estimate=Math.max(last,clock.getLong("server",0)+elapsed-clock.getLong("elapsed",elapsed));
            if(estimate-last>=10000)clock.edit().putLong("last",estimate).apply();
            return estimate;
        }
        @JavascriptInterface public synchronized String load(){
            try(Cursor c=db.rawQuery("SELECT iv,payload FROM workspace WHERE id=1",null)){
                if(!c.moveToFirst())return "null";
                Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,storageKey(),new GCMParameterSpec(128,c.getBlob(0)));return new String(cipher.doFinal(c.getBlob(1)),StandardCharsets.UTF_8);
            }catch(Exception e){return "{\"fatalError\":\"No se pudo abrir la base local. No borres la app: contactá a soporte para conservar tus registros.\"}";}
        }
        @JavascriptInterface public synchronized boolean save(String value){
            if(value==null||value.length()>32000000)return false;
            try{Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,storageKey());byte[] encrypted=cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));db.beginTransaction();try{db.execSQL("INSERT OR REPLACE INTO workspace(id,iv,payload) VALUES(1,?,?)",new Object[]{cipher.getIV(),encrypted});db.setTransactionSuccessful();}finally{db.endTransaction();}return true;}catch(Exception e){return false;}
        }
        @JavascriptInterface public void openExternal(String url){openBrowser(url);}
        @JavascriptInterface public void exportJson(String name,String value){if(value==null||value.length()>32000000)return;exportDocument(name,value.getBytes(StandardCharsets.UTF_8),"application/json");}
        @JavascriptInterface public void exportBase64(String name,String value,String mime){
            if(value==null||value.length()>10000000||!("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".equals(mime)||"image/png".equals(mime)||"text/csv".equals(mime)))return;
            try{exportDocument(name,Base64.decode(value,Base64.DEFAULT),mime);}catch(Exception ignored){}
        }
    }
    private void exportDocument(String name,byte[] value,String mime){runOnUiThread(()->{pendingExport=value;Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType(mime);intent.putExtra(Intent.EXTRA_TITLE,name.replaceAll("[^\\p{L}\\p{M}\\p{N} ._-]","_"));try{startActivityForResult(intent,42);}catch(Exception e){pendingExport=null;Toast.makeText(MainActivity.this,"No se pudo abrir el selector de archivos.",Toast.LENGTH_LONG).show();}});}
    private synchronized void receiveGoogle(Intent intent){
        if(intent==null||intent.getData()==null)return;Uri uri=intent.getData();
        if(!"henrytechgestion".equals(uri.getScheme())||!"oauth".equals(uri.getHost()))return;
        String flow=uri.getQueryParameter("flow"),ticket=uri.getQueryParameter("ticket");
        if(flow==null||ticket==null||flow.length()>90||ticket.length()>100)return;
        try{org.json.JSONObject value=new org.json.JSONObject();value.put("flow",flow);value.put("ticket",ticket);googleReturn=value.toString();}catch(Exception ignored){}
    }

    private static org.json.JSONArray readReminders(android.content.Context context){
        try{android.content.SharedPreferences prefs=context.getSharedPreferences("delivery-reminders",MODE_PRIVATE);String value=prefs.getString("payload",null);if(value==null)return new org.json.JSONArray();Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,storageKey(),new GCMParameterSpec(128,Base64.decode(prefs.getString("iv",""),Base64.DEFAULT)));return new org.json.JSONArray(new String(cipher.doFinal(Base64.decode(value,Base64.DEFAULT)),StandardCharsets.UTF_8));}catch(Exception error){return new org.json.JSONArray();}
    }
    private static void writeReminders(android.content.Context context,org.json.JSONArray data)throws Exception{
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,storageKey());String payload=Base64.encodeToString(cipher.doFinal(data.toString().getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);if(!context.getSharedPreferences("delivery-reminders",MODE_PRIVATE).edit().putString("iv",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)).putString("payload",payload).commit())throw new java.io.IOException("No se pudo guardar el aviso.");
    }
    private static android.app.PendingIntent reminderIntent(android.content.Context context,String id){Intent intent=new Intent(context,DeliveryReminderReceiver.class);intent.setData(Uri.parse("henrytechgestion://delivery-reminder/"+Uri.encode(id)));intent.putExtra("shipment",id);return android.app.PendingIntent.getBroadcast(context,0,intent,android.app.PendingIntent.FLAG_UPDATE_CURRENT|android.app.PendingIntent.FLAG_IMMUTABLE);}
    private static void scheduleStoredReminders(android.content.Context context){
        try{org.json.JSONArray items=readReminders(context);android.app.AlarmManager alarms=(android.app.AlarmManager)context.getSystemService(ALARM_SERVICE);long now=System.currentTimeMillis();for(int i=0;i<items.length();i++){org.json.JSONObject item=items.getJSONObject(i);if(item.optBoolean("notified")||item.optLong("deliveryAt")<=now)continue;long when=Math.max(now+1000,item.optLong("at"));android.app.PendingIntent pending=reminderIntent(context,item.getString("id"));try{alarms.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP,when,pending);}catch(SecurityException error){alarms.set(android.app.AlarmManager.RTC_WAKEUP,when,pending);}}}catch(Exception ignored){}
    }
    public static class DeliveryReminderReceiver extends android.content.BroadcastReceiver {
        @Override public void onReceive(android.content.Context context,Intent intent){
            if(Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())){scheduleStoredReminders(context);return;}
            if(android.os.Build.VERSION.SDK_INT>=33&&context.checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=android.content.pm.PackageManager.PERMISSION_GRANTED)return;
            try{String id=intent.getStringExtra("shipment");org.json.JSONArray items=readReminders(context);long now=System.currentTimeMillis();for(int i=0;i<items.length();i++){org.json.JSONObject item=items.getJSONObject(i);if(!item.optString("id").equals(id)||item.optBoolean("notified")||item.optLong("at")>now||item.optLong("deliveryAt")<=now)continue;
                android.app.NotificationManager manager=(android.app.NotificationManager)context.getSystemService(NOTIFICATION_SERVICE);manager.createNotificationChannel(new android.app.NotificationChannel("deliveries","Avisos de entregas",android.app.NotificationManager.IMPORTANCE_DEFAULT));
                android.app.PendingIntent open=android.app.PendingIntent.getActivity(context,0,new Intent(context,MainActivity.class),android.app.PendingIntent.FLAG_UPDATE_CURRENT|android.app.PendingIntent.FLAG_IMMUTABLE);
                android.app.Notification notification=new android.app.Notification.Builder(context,"deliveries").setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Henrytech · Entrega programada").setContentText(item.optString("text")).setVisibility(android.app.Notification.VISIBILITY_PRIVATE).setContentIntent(open).setAutoCancel(true).build();manager.notify(id,0,notification);item.put("notified",true);writeReminders(context,items);
            }}catch(Exception ignored){}
        }
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);if(request==81)scheduleStoredReminders(this);
        if(request==82&&cameraRequest!=null){answerCamera(cameraRequest);cameraRequest=null;}}

    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);receiveGoogle(intent);}
    @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==43){if(pendingImport!=null){pendingImport.onReceiveValue(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);pendingImport=null;}return;}if(request==42){if(result==RESULT_OK&&data!=null&&data.getData()!=null&&pendingExport!=null){try(OutputStream out=getContentResolver().openOutputStream(data.getData())){out.write(pendingExport);Toast.makeText(this,"Archivo exportado.",Toast.LENGTH_SHORT).show();}catch(Exception e){Toast.makeText(this,"No se pudo exportar el archivo.",Toast.LENGTH_LONG).show();}}pendingExport=null;}}
    @Override public void onBackPressed(){web.evaluateJavascript("(function(){const d=document.querySelector('dialog[open]');if(d){d.close();return true;}return false;})()",result->{if(!"true".equals(result))MainActivity.super.onBackPressed();});}
    @Override protected void onDestroy(){if(pendingImport!=null){pendingImport.onReceiveValue(null);pendingImport=null;}if(web!=null){web.removeJavascriptInterface("HenryNative");web.destroy();}if(db!=null)db.close();super.onDestroy();}
}
