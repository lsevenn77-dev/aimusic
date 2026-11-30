package kr.co.aifect.app.karaoke;

import android.animation.ValueAnimator;
import android.app.ActivityManager;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.SystemClock;
import android.view.View;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Future;
import kr.co.aifect.app.R;
import org.json.JSONArray;

/** Photo-only surface. The containing work page owns the audio clock, captions and controls. */
public final class ScenePhotoStage extends View {
    public static final String TEMPLATE = "scene-v1";
    private static final class Photo {
        final Bitmap image, background;
        Photo(Bitmap source) {
            image = source;
            background = Bitmap.createBitmap(14, 14, Bitmap.Config.ARGB_8888);
            int w = source.getWidth(), h = source.getHeight(), side = Math.min(w, h);
            int left = (w - side) / 2, top = (h - side) / 2;
            new Canvas(background).drawBitmap(source, new Rect(left, top, left + side, top + side), new Rect(0, 0, 14, 14), new Paint(Paint.FILTER_BITMAP_FLAG));
        }
    }
    private static final class Load { Future<?> task; }

    private final SceneTimeline timeline = new SceneTimeline();
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Rect visible = new Rect();
    private final RectF target = new RectF();
    private final List<String> sources = new ArrayList<>();
    private final List<org.json.JSONObject> crops = new ArrayList<>();
    private final List<Integer> usable = new ArrayList<>();
    private final Map<String, Photo> loaded = new HashMap<>();
    private final Map<String, Load> loading = new HashMap<>();
    private final Set<String> failed = new HashSet<>();
    private final Photo fallback;
    private final int resolution;
    private Photo cover;
    private String snapshot = "", currentSource, nextSource, priorSource;
    private int selection = -1, pinned = -1;
    private long position, sampledAt;
    private boolean advancing;

    public ScenePhotoStage(Context context) {
        super(context);
        fallback = new Photo(BitmapFactory.decodeResource(getResources(), R.drawable.listening_cover));
        ActivityManager memory = context.getSystemService(ActivityManager.class);
        resolution = memory != null && memory.isLowRamDevice() ? 720 : 1280;
        cover = fallback;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    public void show(JSONArray photos, Bitmap representativeCover, int selectedIndex) {
        String next = photos == null ? "[]" : photos.toString();
        boolean changed = !next.equals(snapshot);
        if (changed) {
            snapshot = next;
            sources.clear();crops.clear();
            for (int i = 0; photos != null && i < Math.min(photos.length(), 10); i++) {
                sources.add(ScenePhotoImages.source(getContext(), photos.optJSONObject(i)));
                crops.add(photos.optJSONObject(i)==null?null:photos.optJSONObject(i).optJSONObject("crop"));
            }
            failed.clear();
            refreshUsable();
        }
        if (cover.image != representativeCover && !(representativeCover == null && cover == fallback)) {
            cover = representativeCover == null ? fallback : new Photo(representativeCover);
            invalidate();
        }
        if (changed || selectedIndex != selection) preview(selectedIndex);
    }

    public void preview(int index) {
        selection = index;
        pinned = index >= 0 && index < sources.size() ? index : -1;
        invalidate();
    }

    public void playback(long positionMs, boolean playing) {
        long next = Math.max(0, positionMs), now = SystemClock.uptimeMillis();
        if (next == position && playing == advancing) return;
        if (pinned >= 0) {
            timeline.seek(position);
            long lastStep = timeline.step;
            timeline.seek(next);
            if (playing && !advancing || next < position || (!advancing && next != position)
                    || lastStep != timeline.step || next - position > now - sampledAt + 300) pinned = -1;
        }
        position = next;
        sampledAt = now;
        advancing = playing;
        invalidate();
    }

    private void refreshUsable() {
        usable.clear();
        for (int i=0;i<sources.size();i++) if (!sources.get(i).isEmpty() && !failed.contains(sources.get(i))) usable.add(i);
        currentSource = nextSource = priorSource = null;
        invalidate();
    }

    private void load(String source) {
        if (source == null || loaded.containsKey(source) || loading.containsKey(source)) return;
        Load request = new Load();
        loading.put(source, request);
        request.task = ScenePhotoImages.load(getContext(), source, Math.max(360, Math.min(getWidth(), resolution)), image -> {
            if (loading.get(source) != request) return;
            loading.remove(source);
            if (image == null) {
                failed.add(source);
                refreshUsable();
            } else {
                loaded.put(source, new Photo(image));
                invalidate();
            }
        });
    }

    private void prepare(String current, String next, String previous) {
        if (Objects.equals(current, currentSource) && Objects.equals(next, nextSource) && Objects.equals(previous, priorSource)) return;
        currentSource = current; nextSource = next; priorSource = previous;
        loaded.keySet().removeIf(key -> !key.equals(current) && !key.equals(next) && !key.equals(previous));
        loading.entrySet().removeIf(entry -> {
            String key = entry.getKey();
            if (key.equals(current) || key.equals(next) || key.equals(previous)) return false;
            entry.getValue().task.cancel(true);
            return true;
        });
        load(current); load(previous); load(next);
    }

    @Override protected void onDraw(Canvas canvas) {
        float side = Math.min(getWidth(), getHeight());
        if (side <= 0 || getWindowVisibility() != VISIBLE || !getGlobalVisibleRect(visible)) return;
        canvas.save();
        canvas.translate((getWidth() - side) / 2, (getHeight() - side) / 2);
        canvas.clipRect(0, 0, side, side);
        int count = usable.size();
        if (count == 0) {
            clearLoads();
            drawPhoto(canvas, cover, null, side);
        } else {
            long age = Math.max(0, SystemClock.uptimeMillis() - sampledAt);
            timeline.seek(position);
            int frame = (int) (timeline.step % count);
            int manualFrame = usable.indexOf(pinned);
            if (manualFrame >= 0) frame = manualFrame;
            boolean transition = manualFrame < 0 && count > 1 && timeline.step > 0
                    && timeline.offset < SceneTimeline.DURATION_MS && ValueAnimator.areAnimatorsEnabled();
            int row=usable.get(frame), prior=usable.get((frame+count-1)%count);
            String current = sources.get(row), next = sources.get(usable.get((frame + 1) % count));
            String previous = transition ? sources.get(prior) : null;
            prepare(current, next, previous);
            Photo incoming = loaded.get(current), outgoing = loaded.get(previous);
            if (transition && outgoing != null && incoming != null) {
                float progress = Math.min(1f, (timeline.offset + (advancing ? Math.min(age, 250L) : 0L)) / (float) SceneTimeline.DURATION_MS);
                drawPhoto(canvas, outgoing,crops.get(prior), side);
                drawIncoming(canvas, incoming,crops.get(row), side, progress * progress * (3 - 2 * progress));
                if (advancing && age < 250 && progress < 1) postInvalidateOnAnimation();
            } else drawPhoto(canvas, incoming != null ? incoming : outgoing != null ? outgoing : cover,
                    incoming != null ? crops.get(row) : outgoing != null ? crops.get(prior) : null, side);
        }
        canvas.restore();
    }

    private void drawIncoming(Canvas canvas, Photo frame, org.json.JSONObject crop,float side, float progress) {
        float left = 1 - progress;
        canvas.save();
        if (timeline.effect == SceneTimeline.WIPE) canvas.clipRect(0, 0, side * progress, side);
        else {
            if (timeline.effect == SceneTimeline.LEFT) canvas.translate(side * .12f * left, 0);
            if (timeline.effect == SceneTimeline.RIGHT) canvas.translate(-side * .12f * left, 0);
            if (timeline.effect == SceneTimeline.UP) canvas.translate(0, side * .12f * left);
            if (timeline.effect == SceneTimeline.ZOOM_IN || timeline.effect == SceneTimeline.ZOOM_OUT) {
                float scale = 1 + (timeline.effect == SceneTimeline.ZOOM_OUT ? .04f : -.04f) * left;
                canvas.scale(scale, scale, side / 2, side / 2);
            }
            canvas.saveLayerAlpha(0, 0, side, side, Math.round(255 * progress));
        }
        drawPhoto(canvas, frame,crop, side);
        if (timeline.effect != SceneTimeline.WIPE) canvas.restore();
        canvas.restore();
    }

    private void drawPhoto(Canvas canvas, Photo frame, org.json.JSONObject crop,float side) {
        target.set(0, 0, side, side);
        paint.setColor(Color.WHITE);
        if(crop!=null){
            SceneCropDialog.bounds(target,frame.image,side,crop.optDouble("x",.5),crop.optDouble("y",.5),crop.optDouble("zoom",1));
            canvas.drawBitmap(frame.image,null,target,paint);return;
        }
        canvas.drawBitmap(frame.background, null, target, paint);
        paint.setColor(0x30000000);
        canvas.drawRect(target, paint);
        int w = frame.image.getWidth(), h = frame.image.getHeight();
        float scale = side / Math.max(w, h), left = (side - w * scale) / 2, top = (side - h * scale) / 2;
        target.set(left, top, side - left, side - top);
        paint.setColor(Color.WHITE);
        canvas.drawBitmap(frame.image, null, target, paint);
    }

    private void clearLoads() {
        for (Load load : loading.values()) load.task.cancel(true);
        loading.clear();
        loaded.clear();
        currentSource = nextSource = priorSource = null;
    }

    @Override protected void onDetachedFromWindow() {
        clearLoads();
        failed.clear();
        refreshUsable();
        super.onDetachedFromWindow();
    }
}
