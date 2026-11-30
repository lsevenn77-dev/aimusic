package kr.co.aifect.app.karaoke;

import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Converts selected files on a worker thread. The base list and its existing files remain intact on failure. */
public final class ScenePhotoFiles {
    public static final class Selection {
        public final JSONArray photos = new JSONArray();
        public final List<Uri> failed = new ArrayList<>();
        public final List<String> errors = new ArrayList<>();
        public int selectedIndex = -1;
    }

    public static Selection pick(Context context, File folder, JSONArray existing, List<Uri> chosen, int replaceIndex) throws IOException {
        File dir = folder.getCanonicalFile();
        if (!dir.toPath().startsWith(context.getFilesDir().getCanonicalFile().toPath())
                && !dir.toPath().startsWith(context.getCacheDir().getCanonicalFile().toPath())) throw new IOException("장면 사진 저장 위치를 확인해 주세요.");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("장면 사진을 저장할 수 없습니다.");
        Selection result = new Selection();
        for (int i = 0; existing != null && i < Math.min(existing.length(), ScenePhotoEditor.LIMIT); i++) result.photos.put(existing.opt(i));
        if (chosen == null || chosen.isEmpty()) return result;
        if (replaceIndex >= result.photos.length()) throw new IOException("교체할 사진을 다시 선택해 주세요.");
        for (Uri uri : chosen) {
            if (replaceIndex < 0 && result.photos.length() >= ScenePhotoEditor.LIMIT) {
                result.errors.add("장면 사진은 최대 10장까지 등록할 수 있습니다.");
                break;
            }
            String name = displayName(context, uri);
            try {
                JSONObject entry = importPhoto(context, dir, uri, name, result.photos);
                int target = replaceIndex >= 0 ? replaceIndex : result.photos.length();
                result.photos.put(target, entry);
                if (result.selectedIndex < 0) result.selectedIndex = target;
            } catch (Exception error) {
                result.failed.add(uri);
                result.errors.add(name + " · " + (error.getMessage() == null ? "사진을 다시 선택해 주세요." : error.getMessage()));
            }
            if (replaceIndex >= 0) break;
        }
        return result;
    }

    private static JSONObject importPhoto(Context context, File folder, Uri uri, String name, JSONArray existing) throws Exception {
        File temporary = File.createTempFile("scene-", ".webp", folder);
        Bitmap image = null;
        try {
            try (InputStream input = context.getContentResolver().openInputStream(uri)) {
                image = WorkListeningPhoto.store(input, temporary);
            }
            correctOrientation(context, uri, image, temporary);
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(temporary.toPath()));
            StringBuilder hash = new StringBuilder(64);
            for (byte value : digest) hash.append(Character.forDigit((value & 255) >> 4, 16)).append(Character.forDigit(value & 15, 16));
            for (int i = 0; i < existing.length(); i++) {
                JSONObject saved = existing.optJSONObject(i);
                if (saved != null && hash.toString().equals(saved.optString("id")) && !ScenePhotoImages.source(context, saved).isEmpty()) {
                    return new JSONObject(saved.toString()).put("name", name);
                }
            }
            File file = new File(folder, "scene-" + hash + ".webp");
            if (!file.isFile() && !temporary.renameTo(file) && !file.isFile()) throw new IOException("장면 사진을 저장하지 못했습니다.");
            return new JSONObject().put("id", hash.toString()).put("name", name).put("local", file.getAbsolutePath());
        } finally {
            if (image != null) image.recycle();
            temporary.delete();
        }
    }

    private static void correctOrientation(Context context, Uri uri, Bitmap image, File file) throws IOException {
        int orientation;
        try (InputStream input = context.getContentResolver().openInputStream(uri)) {
            if (input == null) return;
            orientation = new ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
        } catch (IOException ignored) { return; }
        if (orientation < 2 || orientation > 8) return;
        Matrix transform = new Matrix();
        switch (orientation) {
            case 2: transform.setScale(-1, 1); break;
            case 3: transform.setRotate(180); break;
            case 4: transform.setScale(1, -1); break;
            case 5: transform.setRotate(90); transform.postScale(-1, 1); break;
            case 6: transform.setRotate(90); break;
            case 7: transform.setRotate(-90); transform.postScale(-1, 1); break;
            case 8: transform.setRotate(-90); break;
        }
        Bitmap upright = Bitmap.createBitmap(image, 0, 0, image.getWidth(), image.getHeight(), transform, true);
        try (FileOutputStream out = new FileOutputStream(file)) {
            Bitmap.CompressFormat format = Build.VERSION.SDK_INT >= 30 ? Bitmap.CompressFormat.WEBP_LOSSY : Bitmap.CompressFormat.WEBP;
            if (!upright.compress(format, 86, out)) throw new IOException("장면 사진을 변환하지 못했습니다.");
        } finally { if (upright != image) upright.recycle(); }
        if (file.length() > WorkListeningPhoto.MAX_BYTES) throw new IOException("이미지는 5MB 이하로 선택해 주세요.");
    }

    private static String displayName(Context context, Uri uri) {
        try (Cursor cursor = context.getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null && !name.trim().isEmpty()) return name.substring(0, Math.min(name.length(), 180));
            }
        } catch (RuntimeException ignored) { /* Some content providers omit display names. */ }
        return "장면 사진";
    }

    public static JSONArray prepare(Context context, JSONArray photos) throws Exception {
        return prepare(context, photos, new KaraokeApi(kr.co.aifect.app.Endpoint.INSTANCE.getOrigin(), kr.co.aifect.app.NativeSession.cookie(context)));
    }

    static JSONArray prepare(Context context, JSONArray photos, KaraokeApi api) throws Exception {
        JSONArray result = metadata(photos);
        java.util.Set<String> sent = new java.util.HashSet<>();
        java.util.List<String> errors = new java.util.ArrayList<>();
        for (int i=0; i<photos.length(); i++) {
            JSONObject photo = photos.getJSONObject(i);
            String path = photo.optString("local"), digest = photo.getString("id");
            if (path.isEmpty() || photo.optLong("stagedAt") > System.currentTimeMillis()-20*3600000L || sent.contains(digest)) continue;
            try {
                File file = new File(path).getCanonicalFile();
                if (!digest.matches("[a-f0-9]{64}") || !file.getName().equals("scene-"+digest+".webp") ||
                        !(file.toPath().startsWith(context.getFilesDir().getCanonicalFile().toPath()) ||
                          file.toPath().startsWith(context.getCacheDir().getCanonicalFile().toPath())))
                    throw new IOException("장면 사진을 다시 선택해 주세요.");
                if (!api.stagePhoto(file).getString("id").equals(digest)) throw new IOException("등록된 사진을 확인할 수 없습니다.");
                sent.add(digest); photo.put("stagedAt", System.currentTimeMillis());
            } catch (Exception error) { errors.add(photo.optString("name")+" · "+error.getMessage()); }
        }
        if (!errors.isEmpty()) throw new IOException(android.text.TextUtils.join("\n", errors));
        return result;
    }

    public static JSONArray metadata(JSONArray photos) throws JSONException {
        JSONArray result = new JSONArray();
        if (photos != null && photos.length() > ScenePhotoEditor.LIMIT) throw new JSONException("장면 사진은 최대 10장까지 등록할 수 있습니다.");
        for (int i = 0; photos != null && i < photos.length(); i++) {
            JSONObject photo = photos.getJSONObject(i);
            result.put(new JSONObject().put("id", photo.getString("id")).put("name", photo.getString("name"))
                    .put("crop", photo.isNull("crop") ? JSONObject.NULL : photo.getJSONObject("crop")));
        }
        return result;
    }
}
