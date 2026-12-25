package my.sinimart.pos;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Sini Mart app for Android POS devices (Sunmi, iMin, ...).
 * - Runs the Sini Mart POS / Back Office web app full screen.
 * - Puts the customer display on the second screen automatically (e.g. iMin Swan 2 Pro).
 * - Prints receipts and opens the cash drawer through the built-in printer.
 * - Lets the web app use the camera: live barcode scanning, and photos for items and invoices.
 */
public class MainActivity extends Activity {
    // The web app lives at a private address (https://<user>.github.io/sinimart/<private folder>/).
    // It is not built into the app: each till is linked once — paste/scan the link, or tap
    // "Open in Sini Mart app" on the link's start page (sinimart://open?url=...).
    static final int REQ_FILE = 11, REQ_BT = 12, REQ_CAM = 13, REQ_CAM_FILE = 14;
    static final String OFFLINE_PAGE = "<html><head><meta name=viewport content='width=device-width'><style>body{font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:90vh;color:#333;text-align:center}"
        + "button{background:#ff7518;color:#fff;border:0;border-radius:10px;padding:14px 26px;font-size:17px;margin:8px}button.s{background:#eee;color:#333}</style></head><body>"
        + "<h2>Can't open Sini Mart</h2><p>Connect this device to the internet once — after that it also opens offline.</p>"
        + "<button onclick='SiniMartNative.goHome()'>Try again</button><button class=s onclick='SiniMartNative.openSettings()'>App settings</button></body></html>";

    static final String SETUP_PAGE = "<html><head><meta name=viewport content='width=device-width'><style>body{font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:90vh;color:#333;text-align:center;padding:0 18px}"
        + "h2{color:#c45208}input{width:100%;max-width:560px;font-size:16px;padding:14px;border:2px solid #ffb27a;border-radius:10px;box-sizing:border-box}"
        + "button{background:#ff7518;color:#fff;border:0;border-radius:10px;padding:14px 26px;font-size:17px;margin:12px 8px}button.s{background:#eee;color:#333}.e{color:#c00;min-height:1.4em}ol{text-align:left;max-width:560px;color:#555}</style></head><body>"
        + "<h2>Link this till to your shop</h2>"
        + "<ol><li>On the owner's phone or PC open <b>Back Office &rarr; Devices</b>.</li><li>Scan the QR code into the box below with this till's scanner, or paste the link.</li></ol>"
        + "<input id=u type=url placeholder='https://...' autofocus onkeydown=\"if(event.key==='Enter')go()\"><div class=e id=e></div>"
        + "<div><button onclick='go()'>Save &amp; open</button><button class=s onclick='SiniMartNative.openSettings()'>App settings</button></div>"
        + "<script>function go(){var r=SiniMartNative.setShopLink(document.getElementById('u').value);document.getElementById('e').textContent=r||''}</script></body></html>";

    WebView web;
    SharedPreferences prefs;
    DisplayManager displays;
    CustomerDisplay cds;
    Printer printer;
    ValueCallback<Uri[]> fileCallback;
    Uri cameraUri;
    // a camera request from the page (barcode scanner) waiting for Android's camera permission
    PermissionRequest pendingCam;
    // a photo picker waiting for Android's camera permission
    ValueCallback<Uri[]> pendingFileCb;
    WebChromeClient.FileChooserParams pendingFileParams;
    final Handler ui = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("sinimart", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        immersive();
        printer = new Printer(this, prefs);

        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setTextZoom(100);
        // the page always fits the screen width: no pinch zoom, no sideways panning
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUserAgentString(s.getUserAgentString() + " SiniMartApp/" + version());
        web.addJavascriptInterface(new Bridge(), "SiniMartNative");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                String home = appUrl();
                String host = home == null ? null : Uri.parse(home).getHost();
                if (host != null && host.equals(u.getHost())) return false;
                // WhatsApp, maps, mail... open in their own apps
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) ui.post(() -> v.loadDataWithBaseURL(null, OFFLINE_PAGE, "text/html", "UTF-8", null));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                // the camera app can only be offered when Android allows this app to use the camera
                if (!camAllowed()) {
                    if (pendingFileCb != null) pendingFileCb.onReceiveValue(null);
                    pendingFileCb = cb; pendingFileParams = p;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAM_FILE);
                    return true;
                }
                return chooseFile(cb, p);
            }
            // the web page asks for the camera (live barcode scanning): only the shop's own page gets it
            @Override
            public void onPermissionRequest(final PermissionRequest r) {
                ui.post(() -> {
                    boolean video = false;
                    for (String res : r.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) video = true;
                    String home = appUrl();
                    String host = home == null ? null : Uri.parse(home).getHost();
                    if (!video || host == null || !host.equals(r.getOrigin().getHost())) { r.deny(); return; }
                    if (camAllowed()) { r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); return; }
                    if (pendingCam != null) pendingCam.deny();
                    pendingCam = r;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAM);
                });
            }
            @Override
            public void onPermissionRequestCanceled(PermissionRequest r) {
                if (pendingCam == r) pendingCam = null;
            }
        });
        web.setOnLongClickListener(view -> false);
        web.setHorizontalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        if (!handleLink(getIntent())) goHome();

        displays = (DisplayManager) getSystemService(DISPLAY_SERVICE);
        displays.registerDisplayListener(displayListener, ui);
        ui.postDelayed(this::showCustomerDisplay, 800);

        if (Build.VERSION.SDK_INT >= 31 && checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN}, REQ_BT);
        }
    }

    String appUrl() {
        String u = prefs.getString("url", null);
        // older versions opened the public start page; that address no longer has the app
        if (u != null && (u.equals("https://celechrom.github.io/sinimart/pos.html") || u.equals("https://celechrom.github.io/sinimart/backoffice.html"))) return null;
        return u;
    }
    String folder() { String u = appUrl(); if (u == null) return null; int i = u.lastIndexOf('/'); return i >= 0 ? u.substring(0, i + 1) : null; }
    String cdsUrl() { String f = folder(); return f == null ? null : f + "cds.html"; }
    void goHome() {
        String u = appUrl();
        if (u == null) web.loadDataWithBaseURL(null, SETUP_PAGE, "text/html", "UTF-8", null);
        else web.loadUrl(u);
    }

    // Shop link: https only; a bare folder opens the POS
    static String cleanLink(String raw) {
        if (raw == null) return null;
        String u = raw.trim();
        if (!u.startsWith("https://")) return null;
        Uri p = Uri.parse(u);
        if (p.getHost() == null || p.getHost().isEmpty()) return null;
        u = u.split("[?#]")[0];
        if (u.endsWith("/")) u += "pos.html";
        else if (!u.endsWith(".html")) u += "/pos.html";
        else if (u.endsWith("/index.html")) u = u.substring(0, u.length() - "index.html".length()) + "pos.html";
        return u;
    }
    // sinimart://open?url=https://...  (button on the link's start page)
    boolean handleLink(Intent it) {
        Uri d = it == null ? null : it.getData();
        if (d == null || !"sinimart".equals(d.getScheme())) return false;
        String u = cleanLink(d.getQueryParameter("url"));
        if (u == null) { Toast.makeText(this, "That link can't be used", Toast.LENGTH_LONG).show(); return false; }
        if (u.equals(appUrl())) { web.loadUrl(u); return true; }
        new AlertDialog.Builder(this)
            .setTitle("Link this till to the shop?")
            .setMessage("The app will open:\n" + u + "\n\nOnly continue if this link came from your shop's Back Office.")
            .setPositiveButton("Link", (dl, w) -> setUrl(u))
            .setNegativeButton("Cancel", (dl, w) -> { if (web.getUrl() == null) goHome(); })
            .setCancelable(false)
            .show();
        if (web.getUrl() == null && appUrl() != null) web.loadUrl(appUrl());
        return true;
    }
    @Override protected void onNewIntent(Intent it) { super.onNewIntent(it); setIntent(it); handleLink(it); }
    String version() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "1"; }
    }

    void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }
    @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (f) immersive(); }

    // ---------- customer display on the second screen ----------
    final DisplayManager.DisplayListener displayListener = new DisplayManager.DisplayListener() {
        @Override public void onDisplayAdded(int id) { showCustomerDisplay(); }
        @Override public void onDisplayRemoved(int id) { if (cds != null && cds.getDisplay().getDisplayId() == id) { cds.dismiss(); cds = null; } }
        @Override public void onDisplayChanged(int id) { }
    };
    Display secondScreen() {
        Display[] ds = displays.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION);
        if (ds.length > 0) return ds[0];
        // some POS models don't tag their customer screen as a "presentation" display
        for (Display d : displays.getDisplays()) if (d.getDisplayId() != Display.DEFAULT_DISPLAY) return d;
        return null;
    }
    void showCustomerDisplay() {
        if (!prefs.getBoolean("cds", true) || isFinishing() || cdsUrl() == null) return;
        Display d = secondScreen();
        if (d == null || (cds != null && cds.isShowing())) return;
        try { cds = new CustomerDisplay(this, d, cdsUrl()); cds.show(); }
        catch (WindowManager.InvalidDisplayException e) { cds = null; }
    }
    @Override protected void onResume() { super.onResume(); immersive(); showCustomerDisplay(); }
    @Override protected void onDestroy() {
        displays.unregisterDisplayListener(displayListener);
        if (cds != null) cds.dismiss();
        printer.close();
        super.onDestroy();
    }

    boolean camAllowed() { return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED; }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        super.onRequestPermissionsResult(req, perms, results);
        boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (req == REQ_CAM && pendingCam != null) {
            if (ok) pendingCam.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else pendingCam.deny();
            pendingCam = null;
            if (!ok) Toast.makeText(this, "Camera not allowed. Turn it on: Android Settings > Apps > Sini Mart > Permissions > Camera", Toast.LENGTH_LONG).show();
        }
        if (req == REQ_CAM_FILE && pendingFileCb != null) {
            // without the permission the picker still opens, only without the camera app
            ValueCallback<Uri[]> cb = pendingFileCb; WebChromeClient.FileChooserParams p = pendingFileParams;
            pendingFileCb = null; pendingFileParams = null;
            if (!chooseFile(cb, p)) cb.onReceiveValue(null);
        }
    }

    // ---------- camera / file picker for <input type=file> (invoice scanning, photos) ----------
    boolean chooseFile(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p) {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = cb;
        cameraUri = null;
        Intent camera = null;
        boolean images = false;
        for (String t : p.getAcceptTypes()) if (t == null || t.isEmpty() || t.startsWith("image")) images = true;
        if (images && camAllowed()) {
            try {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Images.Media.DISPLAY_NAME, "sinimart_" + System.currentTimeMillis() + ".jpg");
                cv.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                cameraUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                camera.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
            } catch (Exception e) { camera = null; cameraUri = null; }
        }
        Intent intent;
        if (p.isCaptureEnabled() && camera != null) intent = camera;
        else {
            intent = Intent.createChooser(p.createIntent(), "Choose photo");
            if (camera != null) intent.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
        }
        try { startActivityForResult(intent, REQ_FILE); return true; }
        catch (Exception e) { fileCallback = null; return false; }
    }
    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != REQ_FILE || fileCallback == null) return;
        Uri[] out = null;
        if (res == RESULT_OK) {
            // Android's own parseResult reads only getData(): photos picked where several are allowed come as a clip
            // (even a single one) and were lost
            ClipData clip = data == null ? null : data.getClipData();
            if (clip != null && clip.getItemCount() > 0) {
                ArrayList<Uri> l = new ArrayList<>();
                for (int i = 0; i < clip.getItemCount(); i++) if (clip.getItemAt(i).getUri() != null) l.add(clip.getItemAt(i).getUri());
                if (!l.isEmpty()) out = l.toArray(new Uri[0]);
            }
            if (out == null && data != null && data.getData() != null) out = new Uri[]{data.getData()};
            if (out == null && cameraUri != null) out = new Uri[]{cameraUri};
        }
        // the empty place kept for a camera photo is not left in the gallery when no photo was taken
        boolean used = false;
        if (out != null) for (Uri u : out) if (u.equals(cameraUri)) used = true;
        if (cameraUri != null && !used) try { getContentResolver().delete(cameraUri, null, null); } catch (Exception ignored) { }
        cameraUri = null;
        fileCallback.onReceiveValue(out);
        fileCallback = null;
    }

    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); }

    // ---------- settings: which page to open, which printer, customer display ----------
    void openSettings() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad / 2, pad, 0);
        EditText url = new EditText(this);
        url.setText(appUrl() == null ? "" : appUrl());
        url.setHint("Shop link from Back Office → Devices");
        url.setSingleLine(true);
        box.addView(url);
        new AlertDialog.Builder(this)
            .setTitle("Sini Mart app settings")
            .setView(box)
            .setItems(new String[]{"Open POS", "Open Back Office", "Choose printer (" + printer.name() + ")", "Test print", (prefs.getBoolean("cds", true) ? "Turn OFF" : "Turn ON") + " customer display"}, (d, which) -> {
                if (which <= 1 && folder() == null) Toast.makeText(this, "Paste the shop link first, then Save address", Toast.LENGTH_LONG).show();
                else if (which == 0) setUrl(folder() + "pos.html");
                else if (which == 1) setUrl(folder() + "backoffice.html");
                else if (which == 2) choosePrinter();
                else if (which == 3) new Thread(() -> { boolean ok = printer.print(Printer.testPage()); ui.post(() -> Toast.makeText(this, ok ? "Printed" : "Printer not found — pair it in Bluetooth settings", Toast.LENGTH_LONG).show()); }).start();
                else { boolean on = !prefs.getBoolean("cds", true); prefs.edit().putBoolean("cds", on).apply(); if (on) showCustomerDisplay(); else if (cds != null) { cds.dismiss(); cds = null; } }
            })
            .setPositiveButton("Save address", (d, w) -> {
                String u = cleanLink(url.getText().toString());
                if (u == null) Toast.makeText(this, "The link must start with https://", Toast.LENGTH_LONG).show(); else setUrl(u);
            })
            .setNegativeButton("Close", null)
            .show();
    }
    void setUrl(String u) {
        if (u.isEmpty()) return;
        prefs.edit().putString("url", u).apply();
        web.loadUrl(u);
        if (cds != null) { cds.dismiss(); cds = null; }
        ui.postDelayed(this::showCustomerDisplay, 800);
    }
    void choosePrinter() {
        try {
            BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
            if (a == null) { Toast.makeText(this, "No Bluetooth on this device", Toast.LENGTH_LONG).show(); return; }
            Set<BluetoothDevice> bonded = a.getBondedDevices();
            ArrayList<BluetoothDevice> list = new ArrayList<>(bonded);
            String[] names = new String[list.size() + 1];
            names[0] = "Automatic (built-in printer)";
            for (int i = 0; i < list.size(); i++) names[i + 1] = list.get(i).getName() + "  " + list.get(i).getAddress();
            new AlertDialog.Builder(this).setTitle("Printer").setItems(names, (d, w) -> {
                prefs.edit().putString("printer", w == 0 ? null : list.get(w - 1).getAddress()).apply();
                printer.close();
            }).show();
        } catch (SecurityException e) {
            if (Build.VERSION.SDK_INT >= 31) requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT}, REQ_BT);
        }
    }

    // ---------- bridge used by the web app (window.SiniMartNative) ----------
    // slow work for the page (printing, Bluetooth, files) runs here, one job at a time so two never share the printer
    final ExecutorService work = Executors.newSingleThreadExecutor();

    class Bridge {
        // the page asks, the answer comes back later as window.__smReply(id, ok, text): the till never freezes
        @JavascriptInterface public void call(String id, String method, String argsJson) {
            work.execute(() -> {
                boolean ok = true;
                String out;
                try { out = run(method, new JSONArray(argsJson == null ? "[]" : argsJson)); }
                catch (Exception e) { ok = false; out = e.getMessage() == null ? e.toString() : e.getMessage(); }
                String js = "window.__smReply&&window.__smReply(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(out) + ")";
                ui.post(() -> web.evaluateJavascript(js, null));
            });
        }
        String run(String m, JSONArray a) throws Exception {
            switch (m) {
                case "print": return String.valueOf(print(a.getString(0)));
                case "printTo": return String.valueOf(printTo(a.getString(0), a.getString(1)));
                case "openDrawer": return String.valueOf(printer.print(Printer.drawer()));
                case "bleScan": return printer.bleScanJson();
                case "btDevices": return printer.pairedJson();
                case "labelLog": return printer.labelLog();
                case "labelProbe": return printer.probe(a.getString(0));
                case "saveFile": return String.valueOf(saveFile(a.getString(0), a.getString(1), a.optString(2, "")));
                default: throw new IllegalArgumentException("Update the Sini Mart Android app to use this (" + m + ")");
            }
        }
        // the calls below answer directly; pages from before Dec 2026 (and a rolled-back version) still use them
        @JavascriptInterface public void goHome() { ui.post(MainActivity.this::goHome); }
        // setup page: returns an error message, or "" when the link was saved
        @JavascriptInterface public String setShopLink(String raw) {
            String u = cleanLink(raw);
            if (u == null) return "That doesn't look like the shop link — it starts with https://";
            ui.post(() -> setUrl(u));
            return "";
        }
        // WhatsApp, email, maps: open in their own apps
        @JavascriptInterface public void openUrl(String url) {
            ui.post(() -> { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception e) { Toast.makeText(MainActivity.this, "No app can open this", Toast.LENGTH_LONG).show(); } });
        }
        // this app hands over several photos picked at once (apps without this lose them)
        @JavascriptInterface public boolean manyPhotos() { return true; }
        @JavascriptInterface public boolean hasSecondScreen() { return secondScreen() != null; }
        @JavascriptInterface public void sendToDisplay(String json) { ui.post(() -> { if (cds != null && cds.isShowing()) cds.send(json); }); }
        @JavascriptInterface public boolean print(String base64) {
            try { return printer.print(Base64.decode(base64, Base64.DEFAULT)); } catch (Exception e) { return false; }
        }
        @JavascriptInterface public String btDevices() { return printer.pairedJson(); }
        @JavascriptInterface public String bleScan() { return printer.bleScanJson(); }
        @JavascriptInterface public String labelLog() { return printer.labelLog(); }
        @JavascriptInterface public String labelProbe(String address) { return printer.probe(address); }
        @JavascriptInterface public boolean printTo(String address, String base64) {
            try { return printer.sendTo(address, Base64.decode(base64, Base64.DEFAULT)); } catch (Exception e) { return false; }
        }
        @JavascriptInterface public void openDrawer() { new Thread(() -> printer.print(Printer.drawer())).start(); }
        @JavascriptInterface public void openSettings() { ui.post(MainActivity.this::openSettings); }
        @JavascriptInterface public boolean saveFile(String name, String text, String mime) {
            boolean ok = false;
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                    cv.put(MediaStore.Downloads.MIME_TYPE, mime == null || mime.isEmpty() ? "text/plain" : mime);
                    Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (u != null) {
                        try (java.io.OutputStream o = getContentResolver().openOutputStream(u)) { o.write(text.getBytes("UTF-8")); }
                        ok = true;
                    }
                } else {
                    java.io.File f = new java.io.File(getExternalFilesDir(null), name);
                    try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write(text.getBytes("UTF-8")); }
                    ok = true;
                }
            } catch (Exception ignored) { }
            final boolean saved = ok;
            ui.post(() -> Toast.makeText(MainActivity.this, saved ? "Saved to Downloads: " + name : "Could not save " + name, Toast.LENGTH_LONG).show());
            return ok;
        }
    }
}
