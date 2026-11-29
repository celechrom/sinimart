package my.sinimart.pos;

import android.app.Presentation;
import android.content.Context;
import android.os.Bundle;
import android.view.Display;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

/** The customer-facing screen, shown on the device's second display. */
class CustomerDisplay extends Presentation {
    final String url;
    WebView web;
    String lastJson;

    CustomerDisplay(Context outer, Display display, String url) {
        super(outer, display);
        this.url = url;
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(getContext());
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String u) { if (lastJson != null) send(lastJson); }
        });
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        setContentView(web);
        web.loadUrl(url);
    }

    void send(String json) {
        lastJson = json;
        if (web != null) web.evaluateJavascript("window.__cds && window.__cds(" + JSONObject.quote(json) + ")", null);
    }
}
