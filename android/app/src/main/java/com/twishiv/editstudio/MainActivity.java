package com.twishiv.editstudio;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;

public class MainActivity extends BridgeActivity {
    /** Set when the page had to be started again; the app tells the person once. */
    static boolean restarted = false;
    private static long lastGone = 0;

    /** Starting again is worth it unless it happened a moment ago, which would go round in circles. */
    static boolean mayRestart(long last, long now) { return last == 0 || now - last > 20000; }

    /** The sign-in part needs Firebase to exist, or the app would not start. A build without google-services.json gets an empty stand-in that is never used. */
    static void prepareFirebase(Context c) {
        if (FirebaseApp.getApps(c).isEmpty()) FirebaseApp.initializeApp(c, new FirebaseOptions.Builder().setApplicationId("1:1:android:0").setApiKey("none").setProjectId("none").build());
    }

    @Override
    public void onCreate(Bundle state) {
        prepareFirebase(this);
        registerPlugin(StudioPlugin.class);
        // A recreated activity still carries its first intent; do not import the same shared file twice.
        if (state != null) getIntent().removeExtra(Intent.EXTRA_STREAM);
        super.onCreate(state);
        // Without this, Android closes the whole app when its page stops, for example when memory runs out during a save.
        if (bridge != null) bridge.addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                long now = SystemClock.elapsedRealtime();
                boolean again = mayRestart(lastGone, now);
                lastGone = now;
                if (!again) return false;
                restarted = true;
                recreate();
                return true;
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }
}
