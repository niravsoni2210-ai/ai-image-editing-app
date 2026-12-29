package com.twishiv.editstudio;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.net.Uri;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowPackageManager;

/** Runs the sharing code on Android's own classes, with made-up apps on the phone. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 30, 34, 36 }, application = Application.class)
public class ShareTest {
    private AppCompatActivity screen;
    private StudioPlugin plugin;

    private static class Call extends PluginCall {
        JSObject ok;
        String bad;
        Call(JSObject data) { super(null, "Studio", "1", "test", data); }
        @Override public void resolve() { ok = new JSObject(); }
        @Override public void resolve(JSObject o) { ok = o; }
        @Override public void reject(String m) { bad = m; }
        @Override public void reject(String m, Exception e) { bad = m + " " + e; }
    }

    /** Puts an app on the phone. Each place is one screen of it that takes files of this type. */
    private void install(String id, String name, boolean open, boolean many, String type, String... places) throws Exception {
        ShadowPackageManager pm = shadowOf(screen.getPackageManager());
        PackageInfo p = new PackageInfo();
        p.packageName = id;
        p.applicationInfo = new ApplicationInfo();
        p.applicationInfo.packageName = id;
        p.applicationInfo.nonLocalizedLabel = name;
        pm.installPackage(p);
        for (String place : places) {
            ComponentName c = new ComponentName(id, id + place);
            ActivityInfo a = pm.addActivityIfNotPresent(c);
            a.exported = open;
            pm.addOrUpdateActivity(a);
            IntentFilter f = new IntentFilter(Intent.ACTION_SEND);
            if (many) f.addAction(Intent.ACTION_SEND_MULTIPLE);
            f.addCategory(Intent.CATEGORY_DEFAULT);
            f.addDataType(type);
            pm.addIntentFilterForActivity(c, f);
        }
    }

    private Call share(String app, String text, String mime, String... uris) {
        Call c = new Call(new JSObject().put("uris", new JSArray(List.of(uris))).put("mime", mime).put("text", text).put("app", app));
        plugin.share(c);
        return c;
    }

    private Intent opened() { return shadowOf(screen).getNextStartedActivity(); }
    private static Intent inside(Intent chooser) { return IntentCompat.getParcelableExtra(chooser, Intent.EXTRA_INTENT, Intent.class); }
    private CharSequence copied() { ClipboardManager m = (ClipboardManager) screen.getSystemService(Context.CLIPBOARD_SERVICE); return m.hasPrimaryClip() ? m.getPrimaryClip().getItemAt(0).getText() : null; }

    private String one, two;

    /** Saves a small file with the app's own code and gives its address in the gallery. */
    private String saved(String name) throws Exception {
        Call b = new Call(new JSObject().put("name", name).put("mime", "image/jpeg"));
        plugin.begin(b);
        assertNull(b.bad);
        Call c = new Call(new JSObject().put("id", b.ok.getString("id")).put("data", "AQID"));
        plugin.chunk(c);
        assertNull(c.bad);
        Call f = new Call(new JSObject().put("id", b.ok.getString("id")));
        plugin.finish(f);
        assertNull(f.bad);
        return f.ok.getString("uri");
    }

    @Before
    public void phone() throws Exception {
        screen = Robolectric.buildActivity(AppCompatActivity.class).get();
        plugin = new StudioPlugin() {
            @Override public Context getContext() { return screen; }
            @Override public AppCompatActivity getActivity() { return screen; }
        };
        one = saved("one.jpg");
        two = saved("two.jpg");
        install("com.instagram.android", "Instagram", true, true, "image/*", ".Feed", ".Story");
        install("com.whatsapp", "WhatsApp", true, true, "*/*", ".Pick");
        install("com.google.android.youtube", "YouTube", true, false, "video/*", ".Upload");
        install("com.linkedin.android", "LinkedIn", true, false, "image/*", ".Post");
        install("com.pinterest", "Pinterest", false, true, "image/*", ".Hidden");
    }

    private String names(String mime, boolean many) throws Exception {
        Call c = new Call(new JSObject().put("ids", new JSArray(List.of("com.whatsapp", "com.facebook.katana", "com.instagram.android", "com.google.android.youtube", "com.linkedin.android", "com.pinterest"))).put("mime", mime).put("many", many));
        plugin.apps(c);
        StringBuilder s = new StringBuilder();
        read(c, s);
        return s.toString().trim();
    }

    private static void read(Call c, StringBuilder s) throws Exception {
        assertNotNull(c.bad, c.ok);
        org.json.JSONArray a = c.ok.getJSONArray("apps");
        for (int k = 0; k < a.length(); k++) {
            assertTrue("has an icon", a.getJSONObject(k).getString("icon").length() > 20);
            s.append(a.getJSONObject(k).getString("name")).append(' ');
        }
    }

    @Test
    public void onlyAppsThatTakeTheFile() throws Exception {
        assertEquals("WhatsApp Instagram LinkedIn", names("image/jpeg", false));
        assertEquals("WhatsApp YouTube", names("video/mp4", false));
        assertEquals("WhatsApp Instagram", names("image/jpeg", true));
    }

    @Test
    public void onePlaceOpensStraightAway() {
        Call c = share("com.whatsapp", "Good morning", "image/jpeg", one);
        assertNull(c.bad);
        assertNotNull(c.ok);
        Intent i = opened();
        assertEquals(Intent.ACTION_SEND, i.getAction());
        assertEquals("com.whatsapp", i.getPackage());
        assertEquals("image/jpeg", i.getType());
        assertEquals(Uri.parse(one), IntentCompat.getParcelableExtra(i, Intent.EXTRA_STREAM, Uri.class));
        assertEquals("Good morning", i.getStringExtra(Intent.EXTRA_TEXT));
        assertTrue("may read the file", (i.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0);
        assertEquals("Good morning", copied().toString());
    }

    @Test
    public void severalPlacesAsk() {
        assertNull(share("com.instagram.android", "", "image/jpeg", one, two).bad);
        Intent c = opened(), i = inside(c);
        assertEquals(Intent.ACTION_CHOOSER, c.getAction());
        assertTrue("may read the files", (c.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0);
        assertEquals("both files", 2, c.getClipData().getItemCount());
        assertEquals("com.instagram.android", i.getPackage());
        assertEquals(Intent.ACTION_SEND_MULTIPLE, i.getAction());
        assertEquals(List.of(Uri.parse(one), Uri.parse(two)), IntentCompat.getParcelableArrayListExtra(i, Intent.EXTRA_STREAM, Uri.class));
        assertFalse("no empty text", i.hasExtra(Intent.EXTRA_TEXT));
        assertNull("nothing copied", copied());
    }

    @Test
    public void moreAppsLeavesThisOneOut() {
        assertNull(share("", "Hello", "video/mp4", one).bad);
        Intent c = opened();
        assertNull(inside(c).getPackage());
        assertEquals("com.twishiv.editstudio.MainActivity", ((ComponentName) c.getParcelableArrayExtra(Intent.EXTRA_EXCLUDE_COMPONENTS)[0]).getClassName());
    }

    @Test
    public void aDeletedPictureIsExplained() {
        plugin.remove(new Call(new JSObject().put("uri", two)));
        assertTrue(share("com.whatsapp", "Hi", "image/jpeg", one, two).bad.contains("no longer in your gallery"));
        assertNull(opened());
    }

    @Test
    public void refusalsAreClear() {
        assertTrue(share("com.linkedin.android", "Hi", "image/jpeg", one, two).bad.contains("one by one"));
        assertTrue(share("com.google.android.youtube", "Hi", "image/jpeg", one).bad.contains("this kind of file"));
        assertTrue("a closed screen is never opened", share("com.pinterest", "Hi", "image/jpeg", one).bad.contains("this kind of file"));
        assertTrue(share("com.whatsapp", "", "image/jpeg").bad.contains("Nothing to share"));
        assertNull("nothing was opened", opened());
        assertNull("nothing was copied", copied());
    }

    @Test public void pasteGivesWhatWasCopied() {
        ClipboardManager m = (ClipboardManager) screen.getSystemService(Context.CLIPBOARD_SERVICE);
        Call none = new Call(new JSObject());
        plugin.pasted(none);
        assertEquals("", none.ok.optString("text"));
        m.setPrimaryClip(android.content.ClipData.newPlainText("key", "copied words"));
        Call c = new Call(new JSObject());
        plugin.pasted(c);
        assertEquals("copied words", c.ok.optString("text"));
    }

    @Test
    public void aStoppedPageStartsAgainButNotInCircles() {
        org.junit.Assert.assertTrue(MainActivity.mayRestart(0, 5));
        org.junit.Assert.assertFalse(MainActivity.mayRestart(1000, 6000));
        org.junit.Assert.assertTrue(MainActivity.mayRestart(1000, 30000));
    }
}
