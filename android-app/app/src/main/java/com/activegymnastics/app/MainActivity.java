package com.activegymnastics.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;

/**
 * Active Gymnastics for Android.
 * Shows the same app as the website (so updates pushed to GitHub arrive by themselves)
 * and adds what a browser normally gives: picking files, saving files, printing,
 * the microphone and speak-to-type.
 */
public class MainActivity extends Activity {
    static final String HOME = "https://rachel7442-max.github.io/Active-Gym-App/";
    static final int REQ_FILE = 1, REQ_MIC_WEB = 2, REQ_MIC_DICT = 3, REQ_NOTIF = 4;

    WebView web;
    String home = HOME, homeHost;
    ValueCallback<Uri[]> fileCallback;
    PermissionRequest pendingPermission;
    SpeechRecognizer recognizer;
    String pendingDictLang;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // Test builds can be pointed at a test copy of the app; the real app always opens the website.
        if (BuildConfig.DEBUG && getIntent() != null && getIntent().getStringExtra("url") != null)
            home = getIntent().getStringExtra("url");
        homeHost = Uri.parse(home).getHost();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        if (Build.VERSION.SDK_INT >= 30) {
            // Keep the app clear of the status bar, the navigation bar and the keyboard.
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(light, light);
            }
        }

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setUserAgentString(s.getUserAgentString() + " ActiveGymApp/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptCookie(true);

        web.addJavascriptInterface(new Bridge(), "AGNative");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        if (saved != null) web.restoreState(saved);
        if (web.getUrl() == null) web.loadUrl(home);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (recognizer != null) recognizer.destroy();
        super.onDestroy();
    }

    final java.util.concurrent.atomic.AtomicBoolean mailBusy = new java.util.concurrent.atomic.AtomicBoolean();
    boolean askedInSettings;

    /** Tells the page whether notifications may be shown. */
    void notifAnswer() { js("window.agNotif&&window.agNotif(" + Reminders.allowed(this) + ")"); }

    void openNotifSettings() {
        askedInSettings = true;
        startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()));
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (askedInSettings) { askedInSettings = false; notifAnswer(); }   // back from the phone's settings
    }

    boolean isAppUrl(Uri u) {
        return u != null && homeHost != null && homeHost.equalsIgnoreCase(u.getHost())
                && ("https".equals(u.getScheme()) || (BuildConfig.DEBUG && "http".equals(u.getScheme())));
    }

    void toast(String t) {
        runOnUiThread(() -> Toast.makeText(this, t, Toast.LENGTH_LONG).show());
    }

    void js(String code) {
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (isAppUrl(u)) return false;
            // Phone numbers, emails and other links open in the right app on the phone.
            try {
                Intent i = new Intent("tel".equals(u.getScheme()) ? Intent.ACTION_DIAL : Intent.ACTION_VIEW, u);
                startActivity(i);
            } catch (ActivityNotFoundException e) {
                toast("No app on this phone can open this link.");
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (!req.isForMainFrame()) return;
            // Only happens the very first time if there is no internet: after one good opening
            // the app keeps a saved copy and opens without internet.
            String retry = home.replace("\"", "");
            view.loadDataWithBaseURL(null,
                    "<html><head><meta name=viewport content='width=device-width,initial-scale=1'></head>"
                            + "<body style='font-family:sans-serif;text-align:center;padding:80px 28px;color:#222'>"
                            + "<h2>No internet</h2><p>Connect to Wi-Fi or mobile data once to finish setting up the app. "
                            + "After that it opens without internet too.</p>"
                            + "<p><a href=\"" + retry + "\" style='display:inline-block;margin-top:18px;padding:14px 26px;"
                            + "background:#5b2a86;color:#fff;border-radius:12px;text-decoration:none'>Try again</a></p></body></html>",
                    "text/html", "utf-8", null);
        }
    }

    class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = cb;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                startActivityForResult(Intent.createChooser(i, "Choose a file"), REQ_FILE);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                toast("No app on this phone can pick files.");
                return false;
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest req) {
            runOnUiThread(() -> {
                if (!isAppUrl(req.getOrigin())) { req.deny(); return; }
                boolean wantsMic = false;
                for (String r : req.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantsMic = true;
                if (!wantsMic) { req.deny(); return; }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    req.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    if (pendingPermission != null) pendingPermission.deny();
                    pendingPermission = req;
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC_WEB);
                }
            });
        }
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        if (req == REQ_FILE && fileCallback != null) {
            Uri[] picked = null;
            if (result == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    ArrayList<Uri> list = new ArrayList<>();
                    for (int k = 0; k < data.getClipData().getItemCount(); k++) list.add(data.getClipData().getItemAt(k).getUri());
                    picked = list.toArray(new Uri[0]);
                } else if (data.getData() != null) picked = new Uri[]{data.getData()};
            }
            fileCallback.onReceiveValue(picked);
            fileCallback = null;
            return;
        }
        super.onActivityResult(req, result, data);
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        boolean ok = res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED;
        if (req == REQ_NOTIF) {
            // Android stops asking after two refusals; then only the phone's settings can allow it.
            if (!ok && res.length > 0 && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) openNotifSettings();
            else notifAnswer();
        } else if (req == REQ_MIC_WEB && pendingPermission != null) {
            if (ok) pendingPermission.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            else pendingPermission.deny();
            pendingPermission = null;
        } else if (req == REQ_MIC_DICT) {
            if (ok && pendingDictLang != null) startDictation(pendingDictLang);
            else dictEvent("error", "not-allowed");
            pendingDictLang = null;
        }
    }

    /* ---- speak-to-type ---- */

    void dictEvent(String type, String value) {
        js("window.agDict&&window.agDict(" + JSONObject.quote(type) + "," + JSONObject.quote(value == null ? "" : value) + ")");
    }

    void startDictation(String lang) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingDictLang = lang;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC_DICT);
            return;
        }
        if (recognizer != null) recognizer.destroy();
        recognizer = SpeechRecognizer.createSpeechRecognizer(this);
        recognizer.setRecognitionListener(new RecognitionListener() {
            boolean ended;
            void end() { if (!ended) { ended = true; dictEvent("end", ""); } }
            String first(Bundle b) {
                ArrayList<String> r = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                return r == null || r.isEmpty() ? null : r.get(0);
            }
            @Override public void onPartialResults(Bundle b) { String t = first(b); if (t != null && !t.isEmpty()) dictEvent("partial", t); }
            @Override public void onResults(Bundle b) { String t = first(b); if (t != null) dictEvent("final", t); end(); }
            @Override public void onError(int e) {
                String code = e == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ? "not-allowed"
                        : (e == SpeechRecognizer.ERROR_NETWORK || e == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) ? "network"
                        : (e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) ? "no-speech" : "other";
                dictEvent("error", code);
                end();
            }
            @Override public void onReadyForSpeech(Bundle b) {}
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float v) {}
            @Override public void onBufferReceived(byte[] b) {}
            @Override public void onEndOfSpeech() {}
            @Override public void onEvent(int t, Bundle b) {}
        });
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        recognizer.startListening(i);
    }

    /* ---- saving and opening files ---- */

    static String safeName(String n) {
        n = n == null ? "" : n.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").trim();
        return n.isEmpty() ? "file" : n;
    }

    class Bridge {
        @JavascriptInterface
        public String version() { return BuildConfig.VERSION_NAME; }

        /** Hours by email: the Yahoo sign-in can be set or removed by the page, never read back. */
        @JavascriptInterface
        public boolean mailSave(String user, String password) {
            try { MailBox.save(MainActivity.this, user, password); return true; } catch (Exception e) { return false; }
        }

        @JavascriptInterface
        public String mailUser() { return MailBox.user(MainActivity.this); }

        @JavascriptInterface
        public void mailForget() { MailBox.forget(MainActivity.this); }

        /** Reads the inbox in the background; the answer goes to agMail() in the page. */
        @JavascriptInterface
        public void mailCheck(String subject, int days) {
            if (subject == null || subject.trim().length() < 3 || !mailBusy.compareAndSet(false, true)) return;
            new Thread(() -> {
                String answer;
                try { answer = MailBox.check(MainActivity.this, subject.trim(), days, BuildConfig.DEBUG ? getIntent().getStringExtra("imap") : null).toString(); }
                catch (Exception e) { answer = "{\"error\":\"other\"}"; }
                finally { mailBusy.set(false); }
                js("window.agMail&&window.agMail(" + JSONObject.quote(answer) + ")");
            }).start();
        }

        /** Times and texts of the daily notifications, from the page. */
        @JavascriptInterface
        public void notifSet(String json) { Reminders.save(MainActivity.this, json); }

        @JavascriptInterface
        public boolean notifAllowed() { return Reminders.allowed(MainActivity.this); }

        @JavascriptInterface
        public void notifAsk() {
            runOnUiThread(() -> {
                Reminders.channel(MainActivity.this);
                if (Reminders.allowed(MainActivity.this)) notifAnswer();
                else if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
                else openNotifSettings();
            });
        }

        /** Shows one right away, so it's easy to see that it works. */
        @JavascriptInterface
        public void notifTest() {
            Reminders.show(MainActivity.this, java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY) < 12 ? "m" : "a");
        }

        @JavascriptInterface
        public boolean dictAvailable() { return SpeechRecognizer.isRecognitionAvailable(MainActivity.this); }

        @JavascriptInterface
        public void dictStart(String lang) { runOnUiThread(() -> startDictation(lang == null || lang.isEmpty() ? "en-US" : lang)); }

        @JavascriptInterface
        public void dictStop() { runOnUiThread(() -> { if (recognizer != null) recognizer.stopListening(); }); }

        @JavascriptInterface
        public void print(String title) {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                String name = safeName(title == null || title.isEmpty() ? "Active Gymnastics" : title);
                pm.print(name, web.createPrintDocumentAdapter(name), new PrintAttributes.Builder().build());
            });
        }

        /** Saves into the phone's Downloads folder. */
        @JavascriptInterface
        public boolean saveFile(String name, String mime, String base64) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, safeName(name));
                v.put(MediaStore.Downloads.MIME_TYPE, mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                v.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("no place to save");
                try (OutputStream o = getContentResolver().openOutputStream(uri)) { o.write(bytes); }
                v.clear();
                v.put(MediaStore.Downloads.IS_PENDING, 0);
                getContentResolver().update(uri, v, null, null);
                toast("Saved in Downloads: " + safeName(name));
                return true;
            } catch (Exception e) {
                toast("Couldn't save the file: " + e.getMessage());
                return false;
            }
        }

        /** Opens a document in an app that can show it (for example a PDF or photo viewer). */
        @JavascriptInterface
        public boolean openFile(String name, String mime, String base64) {
            try {
                File dir = new File(getCacheDir(), "shared");
                dir.mkdirs();
                File f = new File(dir, safeName(name));
                try (FileOutputStream o = new FileOutputStream(f)) { o.write(Base64.decode(base64, Base64.DEFAULT)); }
                Uri uri = FileProvider.getUriForFile(MainActivity.this, "com.activegymnastics.app.files", f);
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> {
                    try { startActivity(Intent.createChooser(i, "Open with")); }
                    catch (ActivityNotFoundException e) { saveFile(name, mime, base64); }
                });
                return true;
            } catch (Exception e) {
                toast("Couldn't open the file: " + e.getMessage());
                return false;
            }
        }
    }
}
