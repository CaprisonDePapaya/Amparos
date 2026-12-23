package com.caprisondepapaya.amparo;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * In-app updates from the GitHub Releases of a public repository.
 * No token and no GitHub account needed. Android itself refuses any update
 * that is not signed with the same key as the installed app.
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {

    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    private static class Problem extends Exception {
        Problem(String m) { super(m); }
    }

    private static class Release {
        String version = "";
        String notes = "";
        String url;
        String sha256;
        long size;
    }

    // ---------- called from the app ----------

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        r.put("version", BuildConfig.VERSION_NAME);
        call.resolve(r);
    }

    @PluginMethod
    public void check(PluginCall call) {
        worker.execute(() -> {
            try {
                Release rel = latest();
                JSObject r = new JSObject();
                r.put("version", rel.version);
                r.put("notes", rel.notes);
                r.put("available", rel.url != null && isNewer(rel.version, BuildConfig.VERSION_NAME));
                call.resolve(r);
            } catch (Problem e) {
                call.reject(e.getMessage());
            } catch (Exception e) {
                call.reject("Could not reach GitHub. Check the internet connection.");
            }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())));
            call.reject("Allow Amparo to install updates, then come back and tap Download again.");
            return;
        }
        worker.execute(() -> {
            File apk = new File(getContext().getCacheDir(), "amparo-update.apk");
            try {
                Release rel = latest();
                if (rel.url == null || !isNewer(rel.version, BuildConfig.VERSION_NAME)) throw new Problem("You have the newest version.");
                download(rel, apk);
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
                call.resolve();
            } catch (Problem e) {
                call.reject(e.getMessage());
            } catch (Exception e) {
                call.reject("The download did not finish. Try again.");
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }

    // ---------- GitHub ----------

    private HttpURLConnection open(String url, String accept) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("User-Agent", "Amparo-App-Updater");
        c.setRequestProperty("Accept", accept);
        return c;
    }

    private Release latest() throws Exception {
        HttpURLConnection c = open("https://api.github.com/repos/" + BuildConfig.UPDATE_REPO + "/releases/latest", "application/vnd.github+json");
        try {
            int s = c.getResponseCode();
            if (s == 403 || s == 429) throw new Problem("GitHub refused the request. Try again later.");
            if (s == 404) throw new Problem("No release has been published yet.");
            if (s != 200) throw new Problem("GitHub answered " + s + ".");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] b = new byte[8192];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            }
            JSONObject j = new JSONObject(out.toString("UTF-8"));
            Release r = new Release();
            r.version = j.optString("tag_name").replaceFirst("^v", "");
            r.notes = j.isNull("body") ? "" : j.optString("body");
            JSONArray assets = j.optJSONArray("assets");
            for (int i = 0; assets != null && i < assets.length(); i++) {
                JSONObject a = assets.getJSONObject(i);
                if (!a.optString("name").toLowerCase().endsWith(".apk")) continue;
                r.url = a.getString("url");
                r.size = a.optLong("size");
                String d = a.isNull("digest") ? "" : a.optString("digest");
                if (d.startsWith("sha256:")) r.sha256 = d.substring(7);
                break;
            }
            return r;
        } finally {
            c.disconnect();
        }
    }

    private void download(Release rel, File to) throws Exception {
        HttpURLConnection c = open(rel.url, "application/octet-stream");
        // GitHub answers with a link on another host. Follow it, https only.
        for (int hops = 0; hops < 5 && c.getResponseCode() / 100 == 3; hops++) {
            String next = c.getHeaderField("Location");
            c.disconnect();
            if (next == null || !next.startsWith("https://")) throw new Problem("GitHub sent a broken download link.");
            c = open(next, "application/octet-stream");
        }
        try {
            if (c.getResponseCode() != 200) throw new Problem("The download was refused (" + c.getResponseCode() + ").");
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            long got = 0, told = 0;
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(to)) {
                byte[] b = new byte[65536];
                for (int n; (n = in.read(b)) > 0; ) {
                    out.write(b, 0, n);
                    sha.update(b, 0, n);
                    got += n;
                    if (rel.size > 0 && got - told > rel.size / 50) {
                        told = got;
                        JSObject p = new JSObject();
                        p.put("value", (double) got / rel.size);
                        notifyListeners("progress", p);
                    }
                }
            }
            StringBuilder hex = new StringBuilder();
            for (byte x : sha.digest()) hex.append(String.format("%02x", x));
            if ((rel.size > 0 && got != rel.size) || (rel.sha256 != null && !rel.sha256.equalsIgnoreCase(hex.toString()))) {
                to.delete();
                throw new Problem("The download was damaged. Try again.");
            }
        } finally {
            c.disconnect();
        }
    }

    static boolean isNewer(String candidate, String current) {
        String[] a = candidate.split("[.+-]"), b = current.split("[.+-]");
        for (int i = 0; i < 3; i++) {
            int x = num(a, i), y = num(b, i);
            if (x != y) return x > y;
        }
        return false;
    }

    private static int num(String[] p, int i) {
        try {
            return i < p.length ? Integer.parseInt(p[i]) : 0;
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
