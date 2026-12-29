package com.twishiv.editstudio;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.provider.MediaStore;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.WindowManager;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Gallery saving, sharing, encrypted secrets and incoming shared files. */
@CapacitorPlugin(name = "Studio")
public class StudioPlugin extends Plugin {
    private static final String KEY_ALIAS = "studio_secrets";
    private static final String CIPHER = "AES/GCM/NoPadding";

    private static class Pending {
        final Uri uri;
        final OutputStream out;
        Pending(Uri uri, OutputStream out) { this.uri = uri; this.out = out; }
    }

    private final Map<String, Pending> pending = new ConcurrentHashMap<>();

    private ContentResolver resolver() { return getContext().getContentResolver(); }

    @PluginMethod
    public void begin(PluginCall call) {
        String name = call.getString("name"), mime = call.getString("mime");
        if (name == null || mime == null) { call.reject("Missing file name or type"); return; }
        boolean video = mime.startsWith("video/"), image = mime.startsWith("image/");
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? "Movies" : image ? "Pictures" : "Download") + "/Edit Studio");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = null;
        try {
            uri = resolver().insert(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : image ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            OutputStream out = uri == null ? null : resolver().openOutputStream(uri);
            if (out == null) throw new IllegalStateException("no stream");
            String id = UUID.randomUUID().toString();
            pending.put(id, new Pending(uri, out));
            call.resolve(new JSObject().put("id", id));
        } catch (Exception e) {
            if (uri != null) resolver().delete(uri, null, null);
            call.reject("The gallery did not accept the file. Check free storage space.", e);
        }
    }

    @PluginMethod
    public void chunk(PluginCall call) {
        Pending p = pending.get(String.valueOf(call.getString("id")));
        String data = call.getString("data");
        if (p == null || data == null) { call.reject("This save is no longer active"); return; }
        try { p.out.write(Base64.decode(data, Base64.NO_WRAP)); call.resolve(); }
        catch (Exception e) { call.reject("Saving stopped. The phone may be out of storage space.", e); }
    }

    @PluginMethod
    public void finish(PluginCall call) {
        Pending p = pending.remove(String.valueOf(call.getString("id")));
        if (p == null) { call.reject("This save is no longer active"); return; }
        try {
            p.out.close();
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver().update(p.uri, v, null, null);
            call.resolve(new JSObject().put("uri", p.uri.toString()));
        } catch (Exception e) {
            resolver().delete(p.uri, null, null);
            call.reject("Saving stopped. The phone may be out of storage space.", e);
        }
    }

    @PluginMethod
    public void abort(PluginCall call) {
        Pending p = pending.remove(String.valueOf(call.getString("id")));
        if (p != null) {
            try { p.out.close(); } catch (Exception ignored) { }
            resolver().delete(p.uri, null, null);
        }
        call.resolve();
    }

    /** Removes a file this app saved. Android itself refuses files that belong to other apps. */
    @PluginMethod
    public void remove(PluginCall call) {
        Uri uri = Uri.parse(call.getString("uri", ""));
        if (!"content".equals(uri.getScheme()) || !MediaStore.AUTHORITY.equals(uri.getAuthority())) { call.reject("Not a gallery file"); return; }
        try { resolver().delete(uri, null, null); call.resolve(); }
        catch (Exception e) { call.reject("The file could not be removed.", e); }
    }

    /** How many places other apps offer for this, counting only those that may be opened from here. */
    private int places(Intent i) {
        int n = 0;
        for (ResolveInfo r : getContext().getPackageManager().queryIntentActivities(i, 0)) if (r.activityInfo.exported) n++;
        return n;
    }

    /** Which of the named apps are on this phone and take this kind of file, with their own name and icon. */
    @PluginMethod
    public void apps(PluginCall call) {
        Intent i = new Intent(Boolean.TRUE.equals(call.getBoolean("many", false)) ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND).setType(call.getString("mime", "*/*"));
        PackageManager pm = getContext().getPackageManager();
        JSArray found = new JSArray();
        List<Object> ids;
        try { ids = call.getArray("ids", new JSArray()).toList(); }
        catch (Exception e) { call.reject("The list of apps could not be read.", e); return; }
        for (Object o : ids) {
            String id = String.valueOf(o);
            // One app that cannot be read must not hide the others.
            try {
                if (places(i.setPackage(id)) == 0) continue;
                ApplicationInfo a = pm.getApplicationInfo(id, 0);
                Bitmap b = Bitmap.createBitmap(144, 144, Bitmap.Config.ARGB_8888);
                Drawable d = pm.getApplicationIcon(a);
                d.setBounds(0, 0, 144, 144);
                d.draw(new Canvas(b));
                ByteArrayOutputStream png = new ByteArrayOutputStream();
                b.compress(Bitmap.CompressFormat.PNG, 100, png);
                found.put(new JSObject().put("id", id).put("name", String.valueOf(pm.getApplicationLabel(a))).put("icon", Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP)));
            } catch (Exception e) { Logger.warn("Studio", "Left out " + id + ": " + e); }
        }
        call.resolve(new JSObject().put("apps", found));
    }

    /** Hands saved files to one app, or to the phone's own list of apps when none is named. The text is copied as well, because several apps leave it out. */
    @PluginMethod
    public void share(PluginCall call) {
        ArrayList<Uri> uris = new ArrayList<>();
        try { for (Object o : call.getArray("uris", new JSArray()).toList()) uris.add(Uri.parse(String.valueOf(o))); }
        catch (Exception e) { call.reject("Nothing to share", e); return; }
        if (uris.isEmpty()) { call.reject("Nothing to share"); return; }
        String mime = call.getString("mime", "*/*"), text = call.getString("text", ""), app = call.getString("app", "");
        Intent i = new Intent(uris.size() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND).setType(mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (uris.size() > 1) i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris); else i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
        ClipData clip = new ClipData("Edit Studio", new String[] { mime }, new ClipData.Item(uris.get(0)));
        for (int k = 1; k < uris.size(); k++) clip.addItem(new ClipData.Item(uris.get(k)));
        i.setClipData(clip);
        try {
            for (Uri u : uris) try (Cursor c = resolver().query(u, new String[] { MediaStore.MediaColumns._ID }, null, null, null)) {
                if (c != null && c.getCount() == 0) { call.reject("This is no longer in your gallery. Save it again to share it."); return; }
            }
            int ways = 2;
            if (!text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
            if (!app.isEmpty()) {
                ways = places(i.setPackage(app));
                if (ways == 0) { call.reject(uris.size() > 1 ? "That app does not take several files at once. Share them one by one." : "That app does not take this kind of file."); return; }
            }
            if (!text.isEmpty()) ((ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Edit Studio", text));
            // One app can offer several places, such as a story, a reel or a chat. The phone then asks which. This app is left out of the list.
            getActivity().startActivity(ways == 1 ? i : Intent.createChooser(i, null).putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[] { new ComponentName(getContext(), MainActivity.class) }));
            call.resolve();
        } catch (Exception e) { call.reject("The app could not be opened.", e); }
    }

    @PluginMethod
    public void restarted(PluginCall call) {
        call.resolve(new JSObject().put("yes", MainActivity.restarted));
        MainActivity.restarted = false;
    }

    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    /** Copies a photo or video shared from another app into the cache and hands its path to the editor, once. */
    @PluginMethod
    public void incoming(PluginCall call) {
        Intent i = getActivity().getIntent();
        Uri uri = i != null && Intent.ACTION_SEND.equals(i.getAction()) ? IntentCompat.getParcelableExtra(i, Intent.EXTRA_STREAM, Uri.class) : null;
        // Only content:// is accepted: a file:// path from another app could point at this app's own private files.
        if (uri == null || !"content".equals(uri.getScheme())) { call.resolve(new JSObject()); return; }
        i.removeExtra(Intent.EXTRA_STREAM);
        String mime = resolver().getType(uri);
        if (mime == null || !(mime.startsWith("image/") || mime.startsWith("video/"))) { call.reject("Only photos and videos can be opened."); return; }
        File dir = new File(getContext().getCacheDir(), "incoming");
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete();
        dir.mkdirs();
        File file = new File(dir, UUID.randomUUID().toString());
        try (InputStream in = resolver().openInputStream(uri); OutputStream out = new FileOutputStream(file)) {
            byte[] b = new byte[1 << 16];
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            call.resolve(new JSObject().put("path", file.getAbsolutePath()).put("mime", mime));
        } catch (Exception e) {
            file.delete();
            call.reject("The shared file could not be read.", e);
        }
    }

    private SharedPreferences prefs() { return getContext().getSharedPreferences("secrets", Context.MODE_PRIVATE); }

    private SecretKey secretKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.getKey(KEY_ALIAS, null) instanceof SecretKey k) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }

    @PluginMethod
    public void setSecret(PluginCall call) {
        String name = call.getString("name"), value = call.getString("value", "");
        if (name == null) { call.reject("Missing name"); return; }
        if (value.isEmpty()) { prefs().edit().remove(name).apply(); call.resolve(); return; }
        try {
            Cipher c = Cipher.getInstance(CIPHER);
            c.init(Cipher.ENCRYPT_MODE, secretKey());
            byte[] body = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
            String stored = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(body, Base64.NO_WRAP);
            if (!prefs().edit().putString(name, stored).commit()) throw new IllegalStateException("not written");
            call.resolve();
        } catch (Exception e) { call.reject("The key could not be stored securely.", e); }
    }

    /** What was copied last, for the Paste button. */
    @PluginMethod
    public void pasted(PluginCall call) {
        ClipboardManager m = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData d = m == null ? null : m.getPrimaryClip();
        CharSequence t = d == null || d.getItemCount() == 0 ? null : d.getItemAt(0).coerceToText(getContext());
        call.resolve(new JSObject().put("text", t == null ? "" : t.toString()));
    }

    @PluginMethod
    public void getSecret(PluginCall call) {
        String stored = prefs().getString(String.valueOf(call.getString("name")), null);
        if (stored == null) { call.resolve(new JSObject().put("value", "")); return; }
        try {
            String[] s = stored.split(":");
            Cipher c = Cipher.getInstance(CIPHER);
            c.init(Cipher.DECRYPT_MODE, secretKey(), new GCMParameterSpec(128, Base64.decode(s[0], Base64.NO_WRAP)));
            call.resolve(new JSObject().put("value", new String(c.doFinal(Base64.decode(s[1], Base64.NO_WRAP)), StandardCharsets.UTF_8)));
        } catch (Exception e) { call.reject("The saved key could not be read.", e); }
    }

    @Override
    protected void handleOnDestroy() {
        for (Pending p : pending.values()) {
            try { p.out.close(); } catch (Exception ignored) { }
            resolver().delete(p.uri, null, null);
        }
        pending.clear();
    }
}
