package kr.co.aifect.app.karaoke;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.Consumer;
import java.util.regex.Pattern;
import kr.co.aifect.app.Endpoint;
import kr.co.aifect.app.NativeSession;
import org.json.JSONObject;

final class ScenePhotoImages {
    private static final Pattern ROUTE = Pattern.compile("/api/(?:tracks|dubbing/projects)/[\\w-]+/scene-photos/[a-f0-9]{64}");
    private static final ExecutorService IO = Executors.newFixedThreadPool(3);
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    static String source(Context context, JSONObject photo) {
        if (photo == null) return "";
        String local = photo.optString("local", "");
        if (!local.isEmpty()) {
            try {
                File file = new File(local).getCanonicalFile();
                if (file.getName().matches("scene-[\\w.-]+\\.webp") && file.isFile()
                        && (file.toPath().startsWith(context.getFilesDir().getCanonicalFile().toPath())
                        || file.toPath().startsWith(context.getCacheDir().getCanonicalFile().toPath()))) {
                    return file.getPath();
                }
            } catch (IOException ignored) { /* The work can still have a published URL. */ }
        }
        String url = photo.optString("url", "");
        String origin = Endpoint.INSTANCE.getOrigin();
        if (url.startsWith(origin + "/")) url = url.substring(origin.length());
        return ROUTE.matcher(url).matches() ? url : "";
    }

    static Future<?> load(Context context, String source, int maxEdge, Consumer<Bitmap> callback) {
        Context app = context.getApplicationContext();
        return IO.submit(() -> {
            Bitmap image = null;
            try {
                boolean remote = ROUTE.matcher(source).matches();
                byte[] data = remote ? new KaraokeApi(Endpoint.INSTANCE.getOrigin(), NativeSession.cookie(app)).coverBytes(source) : null;
                if (Thread.currentThread().isInterrupted()) return;
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inJustDecodeBounds = true;
                decode(source, data, opts);
                if (opts.outWidth > 0 && opts.outHeight > 0 && (long) opts.outWidth * opts.outHeight <= 64_000_000) {
                    opts.inJustDecodeBounds = false;
                    opts.inSampleSize = Math.max(1, Integer.highestOneBit(Math.max(opts.outWidth, opts.outHeight) / Math.max(1, maxEdge)));
                    image = decode(source, data, opts);
                    if (image != null && Math.max(image.getWidth(), image.getHeight()) > maxEdge) {
                        float scale = maxEdge / (float) Math.max(image.getWidth(), image.getHeight());
                        Bitmap smaller = Bitmap.createScaledBitmap(image, Math.max(1, Math.round(image.getWidth() * scale)), Math.max(1, Math.round(image.getHeight() * scale)), true);
                        if (smaller != image) image.recycle();
                        image = smaller;
                    }
                }
            } catch (Exception ignored) { /* The caller skips this image or keeps the representative cover. */ }
            if (Thread.currentThread().isInterrupted()) return;
            Bitmap result = image;
            MAIN.post(() -> callback.accept(result));
        });
    }

    private static Bitmap decode(String path, byte[] data, BitmapFactory.Options options) {
        return data == null ? BitmapFactory.decodeFile(path, options) : BitmapFactory.decodeByteArray(data, 0, data.length, options);
    }
}
