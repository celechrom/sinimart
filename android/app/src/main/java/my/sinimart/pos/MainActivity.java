package my.sinimart.pos;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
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

/**
 * Sini Mart app for Android POS devices (Sunmi, iMin, ...).
 * - Runs the Sini Mart POS / Back Office web app full screen.
 * - Puts the customer display on the second screen automatically (e.g. iMin Swan 2 Pro).
 * - Prints receipts and opens the cash drawer through the built-in printer.
 * - Lets the web app use the camera for invoice scanning.
 */
public class MainActivity extends Activity {
    static final String BASE = "https://celechrom.github.io/sinimart/";
    static final int REQ_FILE = 11, REQ_BT = 12;
    static final String OFFLINE_PAGE = "<html><head><meta name=viewport content='width=device-width'><style>body{font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:90vh;color:#333;text-align:center}"
        + "button{background:#ff7518;color:#fff;border:0;border-radius:10px;padding:14px 26px;font-size:17px;margin:8px}button.s{background:#eee;color:#333}</style></head><body>"
        + "<h2>Can't open Sini Mart</h2><p>Connect this device to the internet once — after that it also opens offline.</p>"
        + "<button onclick='location.href=SiniMartNative.homeUrl()'>Try again</button><button class=s onclick='SiniMartNative.openSettings()'>App settings</button></body></html>";

    WebView web;
    SharedPreferences prefs;
    DisplayManager displays;
    CustomerDisplay cds;
    Printer printer;
    ValueCallback<Uri[]> fileCallback;
    Uri cameraUri;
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
        s.setUserAgentString(s.getUserAgentString() + " SiniMartApp/" + version());
        web.addJavascriptInterface(new Bridge(), "SiniMartNative");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                String host = Uri.parse(appUrl()).getHost();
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
                return chooseFile(cb, p);
            }
        });
        web.setOnLongClickListener(view -> false);
        web.loadUrl(appUrl());

        displays = (DisplayManager) getSystemService(DISPLAY_SERVICE);
        displays.registerDisplayListener(displayListener, ui);
        ui.postDelayed(this::showCustomerDisplay, 800);

        if (Build.VERSION.SDK_INT >= 31 && checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT}, REQ_BT);
        }
    }

    String appUrl() { return prefs.getString("url", BASE + "pos.html"); }
    String cdsUrl() {
        String u = appUrl();
        int i = u.lastIndexOf('/');
        return (i >= 0 ? u.substring(0, i + 1) : BASE) + "cds.html";
    }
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
        if (!prefs.getBoolean("cds", true) || isFinishing()) return;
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

    // ---------- camera / file picker for <input type=file> (invoice scanning, photos) ----------
    boolean chooseFile(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p) {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = cb;
        cameraUri = null;
        Intent camera = null;
        boolean images = false;
        for (String t : p.getAcceptTypes()) if (t == null || t.isEmpty() || t.startsWith("image")) images = true;
        if (images) {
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
            if (data != null && (data.getData() != null || data.getClipData() != null)) out = WebChromeClient.FileChooserParams.parseResult(res, data);
            else if (cameraUri != null) out = new Uri[]{cameraUri};
        }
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
        url.setText(appUrl());
        url.setSingleLine(true);
        box.addView(url);
        new AlertDialog.Builder(this)
            .setTitle("Sini Mart app settings")
            .setView(box)
            .setItems(new String[]{"Open POS", "Open Back Office", "Choose printer (" + printer.name() + ")", "Test print", (prefs.getBoolean("cds", true) ? "Turn OFF" : "Turn ON") + " customer display"}, (d, which) -> {
                if (which == 0) setUrl(BASE + "pos.html");
                else if (which == 1) setUrl(BASE + "backoffice.html");
                else if (which == 2) choosePrinter();
                else if (which == 3) new Thread(() -> { boolean ok = printer.print(Printer.testPage()); ui.post(() -> Toast.makeText(this, ok ? "Printed" : "Printer not found — pair it in Bluetooth settings", Toast.LENGTH_LONG).show()); }).start();
                else { boolean on = !prefs.getBoolean("cds", true); prefs.edit().putBoolean("cds", on).apply(); if (on) showCustomerDisplay(); else if (cds != null) { cds.dismiss(); cds = null; } }
            })
            .setPositiveButton("Save address", (d, w) -> setUrl(url.getText().toString().trim()))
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
    class Bridge {
        @JavascriptInterface public boolean isNative() { return true; }
        @JavascriptInterface public String version() { return MainActivity.this.version(); }
        @JavascriptInterface public String homeUrl() { return appUrl(); }
        // WhatsApp, email, maps: open in their own apps
        @JavascriptInterface public void openUrl(String url) {
            ui.post(() -> { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception e) { Toast.makeText(MainActivity.this, "No app can open this", Toast.LENGTH_LONG).show(); } });
        }
        @JavascriptInterface public boolean hasSecondScreen() { return secondScreen() != null; }
        @JavascriptInterface public void sendToDisplay(String json) { ui.post(() -> { if (cds != null && cds.isShowing()) cds.send(json); }); }
        @JavascriptInterface public boolean print(String base64) {
            try { return printer.print(Base64.decode(base64, Base64.DEFAULT)); } catch (Exception e) { return false; }
        }
        @JavascriptInterface public void openDrawer() { new Thread(() -> printer.print(Printer.drawer())).start(); }
        @JavascriptInterface public void openSettings() { ui.post(MainActivity.this::openSettings); }
        @JavascriptInterface public String printerName() { return printer.name(); }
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
