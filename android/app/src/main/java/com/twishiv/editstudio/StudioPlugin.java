package com.twishiv.editstudio;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.MediaStore;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.WindowManager;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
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

    @PluginMethod
    public void share(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null) { call.reject("Nothing to share"); return; }
        Intent i = new Intent(Intent.ACTION_SEND).setType(call.getString("mime", "*/*"))
            .putExtra(Intent.EXTRA_STREAM, Uri.parse(uri)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().startActivity(Intent.createChooser(i, null));
        call.resolve();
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
