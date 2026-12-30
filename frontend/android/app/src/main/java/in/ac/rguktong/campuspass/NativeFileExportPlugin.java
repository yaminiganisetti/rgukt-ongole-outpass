package in.ac.rguktong.campuspass;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "NativeFileExport")
public class NativeFileExportPlugin extends Plugin {

    private String sanitizeFilename(String raw) {
        String name = raw == null ? "" : raw.trim();
        name = name.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (name.isEmpty()) {
            name = "campuspass-report.csv";
        }
        if (!name.toLowerCase().endsWith(".csv")) {
            name = name + ".csv";
        }
        return name;
    }

    @PluginMethod
    public void saveCsv(PluginCall call) {
        String filename = sanitizeFilename(call.getString("filename"));
        String content = call.getString("content");
        String mimeType = call.getString("mimeType", "text/csv");
        if (content == null) {
            call.reject("CSV content is missing.", "MISSING_CONTENT");
            return;
        }

        // Ensure UTF-8 BOM so Excel/Sheets mobile viewers parse UTF-8 cleanly
        String withBom = content.startsWith("\uFEFF") ? content : "\uFEFF" + content;
        byte[] bytes = withBom.getBytes(StandardCharsets.UTF_8);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                values.put(MediaStore.Downloads.MIME_TYPE, "text/csv");
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    call.reject("Could not create file in Downloads.", "CREATE_FAILED");
                    return;
                }

                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) {
                        resolver.delete(uri, null, null);
                        call.reject("Could not open Downloads output stream.", "STREAM_FAILED");
                        return;
                    }
                    out.write(bytes);
                    out.flush();
                }

                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(uri, values, null, null);

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("filename", filename);
                ret.put("location", "Downloads");
                ret.put("uri", uri.toString());
                call.resolve(ret);
                return;
            }

            // Android 7-9 fallback: write to cache dir and share/open via FileProvider
            File cacheDir = new File(getContext().getCacheDir(), "exports");
            if (!cacheDir.exists()) {
                cacheDir.mkdirs();
            }
            File outFile = new File(cacheDir, filename);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }
            Uri contentUri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                outFile
            );
            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mimeType != null ? mimeType : "text/csv");
            shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(shareIntent, "Save or share CSV report"));

            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("filename", filename);
            ret.put("location", "Share menu");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to save CSV: " + e.getMessage(), "SAVE_FAILED", e);
        }
    }
}
