package kr.co.aifect.app.karaoke;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Future;
import org.json.JSONArray;
import org.json.JSONObject;

/** Shared scene photo rows for both the Compose and View-based editing screens. */
public final class ScenePhotoEditor extends LinearLayout {
    public static final int LIMIT = 10;
    public interface Listener {
        void pick(int replaceIndex);
        void change(JSONArray photos, int selectedIndex);
        void preview(int index);
        void cropping(boolean busy);
    }

    private final TextView count;
    private final Button add;
    private final LinearLayout rows;
    private final ScrollView scroll;
    private final Map<String, Bitmap> thumbs = new HashMap<>();
    private final Map<String, Future<?>> requests = new HashMap<>();
    private JSONArray photos = new JSONArray();
    private String snapshot = "";
    private int selected = -1;
    private boolean editable;
    private Listener events;
    private android.app.AlertDialog dialog;

    public void confirmSelection(ScenePhotoFiles.Selection result, int replace){
        if(result.selectedIndex<0 || !isAttachedToWindow())return;
        int first=replace>=0?replace:photos.length();
        int total=replace>=0?1:result.photos.length()-first;
        events.cropping(true);
        openCrop(result.photos,first,1,total,true);
    }

    private void openCrop(JSONArray source,int index,int ordinal,int total,boolean fresh){
        if(!isAttachedToWindow())return;
        try {
            JSONObject photo=new JSONObject(source.getJSONObject(index).toString());
            if(fresh)photo.remove("crop");
            Runnable finish=()->{dialog=null;events.cropping(false);};
            dialog=SceneCropDialog.open(getContext(),photo,ordinal,total,crop->{
                try {
                    photo.put("crop",crop==null?JSONObject.NULL:crop);
                    JSONArray next=new JSONArray(photos.toString());next.put(index,photo);
                    photos=next;events.change(next,index);
                    if(ordinal<total)post(()->openCrop(source,index+1,ordinal+1,total,true));
                    else finish.run();
                } catch(org.json.JSONException e){finish.run();}
            },finish,message->{
                android.widget.Toast.makeText(getContext(),message,android.widget.Toast.LENGTH_LONG).show();
                if(ordinal<total){
                    JSONArray remaining=new JSONArray();
                    for(int i=0;i<index;i++)remaining.put(source.opt(i));
                    for(int i=index+1;i<source.length();i++)remaining.put(source.opt(i));
                    post(()->openCrop(remaining,index,ordinal+1,total,true));
                } else finish.run();
            });
        }catch(org.json.JSONException error){events.cropping(false);}
    }

    public ScenePhotoEditor(Context context) {
        super(context);
        setOrientation(VERTICAL);
        LinearLayout header = new LinearLayout(context);
        header.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = label("장면 사진", 14);
        title.setTypeface(null, Typeface.BOLD);
        header.addView(title);
        count = label("0/10", 12);
        count.setTextColor(0xffaab8c9);
        count.setPadding(dp(8), 0, 0, 0);
        header.addView(count, new LayoutParams(0, -2, 1));
        add = button("+ 사진 추가", "장면 사진 추가", () -> events.pick(-1));
        header.addView(add, new LayoutParams(-2, dp(44)));
        addView(header);
        scroll = new ScrollView(context);
        scroll.setFillViewport(false);
        scroll.setNestedScrollingEnabled(true);
        rows = new LinearLayout(context);
        rows.setOrientation(VERTICAL);
        scroll.addView(rows);
        addView(scroll, new LayoutParams(-1, 0));
    }

    public void show(JSONArray value, int selectedIndex, boolean enabled, Listener listener) {
        events = listener;
        if (value == null) value = new JSONArray();
        String next = value.toString();
        if (next.equals(snapshot) && selected == selectedIndex && editable == enabled) return;
        snapshot = next;
        photos = new JSONArray();
        for (int i = 0; i < Math.min(LIMIT, value.length()); i++) {
            JSONObject photo = value.optJSONObject(i);
            if (photo != null) photos.put(photo);
        }
        selected = selectedIndex;
        editable = enabled;
        render();
    }

    private void render() {
        int size = photos.length();
        count.setText(size + "/" + LIMIT);
        count.setContentDescription("장면 사진 " + size + "장, 최대 " + LIMIT + "장");
        add.setEnabled(editable && size < LIMIT);
        rows.removeAllViews();
        scroll.setLayoutParams(new LayoutParams(-1, dp(48) * Math.min(4, size)));
        for (int i = 0; i < size; i++) {
            final int at = i;
            JSONObject photo = photos.optJSONObject(i);
            String name = photo.optString("name", "사진");
            boolean chosen = selected == i;
            LinearLayout row = new LinearLayout(getContext());
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setBackground(surface(chosen ? 0xff203034 : 0xff131a24, chosen ? 0xff8eddd2 : 0xff2b3545));
            LinearLayout preview = new LinearLayout(getContext());
            preview.setGravity(Gravity.CENTER_VERTICAL);
            preview.setPadding(dp(6), 0, 0, 0);
            preview.setContentDescription((i + 1) + "번째 장면 " + name + " 미리보기");
            preview.setFocusable(true);
            preview.setSelected(chosen);
            preview.setEnabled(editable);
            preview.setOnClickListener(v -> events.preview(at));
            SceneCropDialog.Picture thumb = new SceneCropDialog.Picture(getContext(),photo.optJSONObject("crop"),false);
            thumb.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            preview.addView(thumb, new LayoutParams(dp(32), dp(32)));
            String source = ScenePhotoImages.source(getContext(), photo);
            thumb.setTag(source);
            thumb.setImage(thumbs.get(source));
            if (isAttachedToWindow()) requestThumb(source);
            TextView text = label((i + 1) + ". " + name, 12);
            text.setSingleLine();
            text.setEllipsize(TextUtils.TruncateAt.END);
            text.setPadding(dp(6), 0, 0, 0);
            preview.addView(text);
            row.addView(preview, new LayoutParams(0, -1, 1));
            ImageButton crop = new ImageButton(getContext(),null,android.R.attr.borderlessButtonStyle);
            crop.setImageResource(android.R.drawable.ic_menu_crop);crop.setContentDescription(name+" 크롭");
            crop.setEnabled(editable);crop.setOnClickListener(v->{events.cropping(true);openCrop(photos,at,1,1,false);});
            row.addView(crop,new LayoutParams(dp(44),dp(44)));
            action(row, "교체", name + " 교체", editable, () -> events.pick(at));
            action(row, "↑", name + " 위로 이동", editable && i > 0, () -> move(at, at - 1));
            action(row, "↓", name + " 아래로 이동", editable && i + 1 < size, () -> move(at, at + 1));
            action(row, "×", name + " 삭제", editable, () -> remove(at));
            rows.addView(row, new LayoutParams(-1, dp(48)));
        }
        thumbs.keySet().removeIf(key -> rows.findViewWithTag(key) == null);
    }

    private void requestThumb(String source) {
        if (source.isEmpty() || thumbs.containsKey(source) || requests.containsKey(source)) return;
        requests.put(source, ScenePhotoImages.load(getContext(), source, dp(40), image -> {
            requests.remove(source);
            if (!isAttachedToWindow() || rows.findViewWithTag(source) == null) return;
            thumbs.put(source, image);
            for (int i = 0; i < rows.getChildCount(); i++) {
                SceneCropDialog.Picture target = rows.getChildAt(i).findViewWithTag(source);
                if (target != null) target.setImage(image);
            }
        }));
    }

    private void move(int from, int to) {
        JSONArray result = new JSONArray();
        for (int i = 0; i < photos.length(); i++) result.put(photos.opt(i == from ? to : i == to ? from : i));
        events.change(result, selected == from ? to : selected == to ? from : selected);
    }

    private void remove(int index) {
        JSONArray result = new JSONArray();
        for (int i = 0; i < photos.length(); i++) if (i != index) result.put(photos.opt(i));
        int next = selected > index ? selected - 1 : Math.min(selected, result.length() - 1);
        events.change(result, next);
    }

    private void action(LinearLayout row, String title, String description, boolean enabled, Runnable tap) {
        Button button = button(title, description, tap);
        button.setEnabled(enabled);
        row.addView(button, new LayoutParams(dp(44), dp(44)));
    }

    private Button button(String text, String description, Runnable tap) {
        Button button = new Button(getContext(), null, android.R.attr.borderlessButtonStyle);
        button.setText(text);
        button.setTextSize(13);
        button.setAllCaps(false);
        button.setMinimumWidth(0);
        button.setMinWidth(0);
        button.setPadding(dp(4), 0, dp(4), 0);
        button.setContentDescription(description);
        button.setOnClickListener(v -> { if (events != null) tap.run(); });
        button.setTextColor(new android.content.res.ColorStateList(new int[][]{{-android.R.attr.state_enabled}, {}}, new int[]{0xff667180, 0xffdce7ed}));
        return button;
    }

    private TextView label(String title, int sp) {
        TextView text = new TextView(getContext());
        text.setText(title);
        text.setTextSize(sp);
        text.setTextColor(Color.WHITE);
        return text;
    }

    private GradientDrawable surface(int color, int stroke) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(6));
        bg.setStroke(dp(1), stroke);
        return bg;
    }

    private int dp(int units) { return Math.round(getResources().getDisplayMetrics().density * units); }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (events != null) render();
    }

    @Override protected void onDetachedFromWindow() {
        if(dialog!=null){dialog.cancel();dialog=null;}
        for (Future<?> request : requests.values()) request.cancel(true);
        requests.clear();
        thumbs.clear();
        super.onDetachedFromWindow();
    }
}
