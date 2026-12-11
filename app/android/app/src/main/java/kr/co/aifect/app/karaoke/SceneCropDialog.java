package kr.co.aifect.app.karaoke;

import android.app.AlertDialog;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;
import android.widget.*;
import java.util.concurrent.Future;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

/** Coordinates are fractions of the overflow on each axis after filling the square. */
final class SceneCropDialog {
    static Bitmap background(Bitmap image) {
        Bitmap small=Bitmap.createBitmap(14,14,Bitmap.Config.ARGB_8888);
        int w=image.getWidth(),h=image.getHeight(),side=Math.min(w,h),left=(w-side)/2,top=(h-side)/2;
        new Canvas(small).drawBitmap(image,new android.graphics.Rect(left,top,left+side,top+side),
                new android.graphics.Rect(0,0,14,14),new Paint(Paint.FILTER_BITMAP_FLAG));
        return small;
    }
    static void bounds(RectF rect, Bitmap image, float side, double x, double y, double zoom) {
        double scale = side / Math.min(image.getWidth(), (double)image.getHeight()) * zoom;
        double w = image.getWidth()*scale, h = image.getHeight()*scale;
        float left = (float)((side-w)*x), top = (float)((side-h)*y);
        rect.set(left,top,(float)(left+w),(float)(top+h));
    }

    static final class Picture extends View {
        private final boolean grid;
        private final RectF rect = new RectF();
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        Bitmap image,backdrop;
        double x=.5, y=.5, zoom=1;
        boolean framed;
        Picture(Context context, JSONObject crop, boolean grid) {
            super(context); this.grid=grid; framed=grid || crop!=null;
            if(crop!=null){x=crop.optDouble("x",.5);y=crop.optDouble("y",.5);zoom=crop.optDouble("zoom",1);}
        }
        @Override protected void onMeasure(int widthSpec,int heightSpec){
            int side=MeasureSpec.getSize(widthSpec);
            if(grid)side=Math.min(side,Math.round(getResources().getDisplayMetrics().heightPixels*.49f));
            setMeasuredDimension(side,side);
        }
        void setImage(Bitmap value){
            image=value;backdrop=!framed && value!=null?background(value):null;invalidate();
        }
        @Override protected void onDraw(Canvas canvas){
            if(image==null)return;
            int side=getWidth();paint.setColor(0xffffffff);
            if(framed)bounds(rect,image,side,x,y,zoom);
            else {
                rect.set(0,0,side,side);canvas.drawBitmap(backdrop,null,rect,paint);
                float fit=side/(float)Math.max(image.getWidth(),image.getHeight());
                float w=image.getWidth()*fit,h=image.getHeight()*fit;
                rect.set((side-w)/2,(side-h)/2,(side+w)/2,(side+h)/2);
            }
            canvas.drawBitmap(image,null,rect,paint);
            if(grid){
                paint.setColor(0x66ffffff);paint.setStrokeWidth(getResources().getDisplayMetrics().density);
                for(int i=1;i<=2;i++){float p=side*i/3f;canvas.drawLine(p,0,p,side,paint);canvas.drawLine(0,p,side,p,paint);}
            }
        }
        void enableGestures(SeekBar slider){
            ScaleGestureDetector scale=new ScaleGestureDetector(getContext(),new ScaleGestureDetector.SimpleOnScaleGestureListener(){
                @Override public boolean onScale(ScaleGestureDetector detector){
                    slider.setProgress((int)Math.round((Math.max(1,Math.min(4,zoom*detector.getScaleFactor()))-1)*1000));return true;
                }
            });
            setOnTouchListener(new OnTouchListener(){
                float lastX,lastY;
                public boolean onTouch(View view,MotionEvent e){
                    getParent().requestDisallowInterceptTouchEvent(true);
                    scale.onTouchEvent(e);
                    int action=e.getActionMasked(),i=action==MotionEvent.ACTION_POINTER_UP && e.getActionIndex()==0 && e.getPointerCount()>1?1:0;
                    float px=e.getX(i),py=e.getY(i);
                    if(action==MotionEvent.ACTION_MOVE && e.getPointerCount()==1 && image!=null){
                        bounds(rect,image,getWidth(),x,y,zoom);
                        if(rect.width()>getWidth())x=Math.max(0,Math.min(1,x-(px-lastX)/(rect.width()-getWidth())));
                        if(rect.height()>getHeight())y=Math.max(0,Math.min(1,y-(py-lastY)/(rect.height()-getHeight())));
                        invalidate();
                    }
                    lastX=px;lastY=py;
                    if(action==MotionEvent.ACTION_UP){performClick();getParent().requestDisallowInterceptTouchEvent(false);}
                    return true;
                }
            });
        }
        @Override public boolean performClick(){super.performClick();return true;}
    }

    static AlertDialog open(Context context, JSONObject photo,int ordinal,int total,Consumer<JSONObject> apply,Runnable cancel,Consumer<String> failed){
        LinearLayout panel=new LinearLayout(context);panel.setOrientation(LinearLayout.VERTICAL);panel.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad=Math.round(12*context.getResources().getDisplayMetrics().density);panel.setPadding(pad,pad,pad,0);
        TextView name=new TextView(context);name.setText(photo.optString("name"));panel.addView(name);
        Picture preview=new Picture(context,photo.optJSONObject("crop"),true);preview.setContentDescription("정사각형 구도 미리보기");panel.addView(preview,new LinearLayout.LayoutParams(-1,-2));
        SeekBar slider=new SeekBar(context);slider.setContentDescription("확대");slider.setMax(3000);slider.setProgress((int)Math.round((preview.zoom-1)*1000));
        TextView zoomLabel=new TextView(context);panel.addView(zoomLabel);panel.addView(slider,new LinearLayout.LayoutParams(-1,pad*4));
        Runnable showZoom=()->zoomLabel.setText(String.format(java.util.Locale.ROOT,"%.1f×",preview.zoom));showZoom.run();
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onStartTrackingTouch(SeekBar b){} public void onStopTrackingTouch(SeekBar b){}
            public void onProgressChanged(SeekBar b,int value,boolean user){preview.zoom=1+value/1000.0;showZoom.run();preview.invalidate();}
        });preview.enableGestures(slider);
        Button reset=new Button(context);reset.setText("초기화");reset.setOnClickListener(v->{preview.x=preview.y=.5;slider.setProgress(0);preview.invalidate();});panel.addView(reset);
        ScrollView scroll=new ScrollView(context);scroll.addView(panel);
        AlertDialog dialog=new AlertDialog.Builder(context).setTitle("장면 사진 크롭  "+ordinal+" / "+total).setView(scroll)
                .setNegativeButton("취소",(d,w)->cancel.run()).setNeutralButton("원본 사용",(d,w)->apply.accept(null))
                .setPositiveButton(ordinal<total?"적용 후 다음":"적용",(d,w)->{
                    JSONObject crop=new JSONObject();
                    try{crop.put("x",preview.x).put("y",preview.y).put("zoom",preview.zoom);}
                    catch(JSONException error){failed.accept("크롭 범위를 확인해 주세요.");return;}
                    apply.accept(crop);
                }).create();
        dialog.setOnCancelListener(d->cancel.run());dialog.show();
        dialog.getButton(-1).setEnabled(false);dialog.getButton(-3).setEnabled(false);
        Future<?> request=ScenePhotoImages.load(context,ScenePhotoImages.source(context,photo),1500,image->{
            if(!dialog.isShowing())return;
            if(image==null){dialog.dismiss();failed.accept(photo.optString("name")+" · 사진을 다시 선택해 주세요.");return;}
            preview.image=image;preview.invalidate();dialog.getButton(-1).setEnabled(true);dialog.getButton(-3).setEnabled(true);
        });
        dialog.setOnDismissListener(d->request.cancel(true));return dialog;
    }
}
