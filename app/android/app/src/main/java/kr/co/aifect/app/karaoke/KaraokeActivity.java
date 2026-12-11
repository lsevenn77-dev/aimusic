package kr.co.aifect.app.karaoke;

import android.Manifest;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.*;
import android.os.*;
import android.text.*;
import android.text.style.ForegroundColorSpan;
import android.view.*;
import kr.co.aifect.app.NativeSession;
import android.widget.*;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.widget.SwitchCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.*;
import kr.co.aifect.app.BuildConfig;
import kr.co.aifect.app.R;
import org.json.*;
import java.io.*;
import java.util.concurrent.*;

/** A native singing room, launched from the signed-in song page. No microphone samples cross JS. */
public class KaraokeActivity extends AppCompatActivity {
    private static final int PINK=0xffd6baff,BG=0xff0c121b,CARD=0xff131b26,MUTED=0xffa9b0c1;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final ExecutorService files=Executors.newSingleThreadExecutor();
    private enum State{LOADING,READY,COUNTDOWN,PREROLL,RECORDING,SEEKING,PAUSED,STOPPING,REVIEW,PLAYING,GUIDE,UPLOADING}
    private State state=State.LOADING;
    private volatile boolean destroyed;
    private boolean foreground,hasTake,updatingMonitor,uploadComplete,monitorOptOut;
    private int countdownId;
    private double cursor,guideStart;
    private boolean pauseRequested,guideThenRecord,keepDraft,exitAfterAudio;
    private boolean lyricScrubbing,resumeAfterScrub,resumePlaybackAfterScrub,resumeGuideAfterScrub,audioSettling,reviewPosition;
    private Double pendingSeek;
    private LyricsTimelineView lyricWheel;
    private File original,sessionFile;
    private File listeningCover;
    private Bitmap listeningPhoto;
    private String listeningTemplate=WorkListeningArtwork.BASIC;
    private JSONArray scenePhotos=new JSONArray();
    private int selectedScene=-1,replaceScene=-1;
    private ScenePhotoStage sceneStage;
    private ScenePhotoEditor sceneEditor;
    private ActivityResultLauncher<String[]> scenePicker;
    private String listeningPhotoIssue="";
    private boolean checkingListeningPhoto;
    private WorkListeningArtwork listeningArtwork;
    private ImageView listeningThumb,publicationThumb;
    private TextView recorderHeading,publicationTitle,publicationLength;
    private WorkListeningControls listeningControls;
    private ActivityResultLauncher<String[]> listeningPhotoPicker;
    private final java.util.List<Button> listeningChoices=new java.util.ArrayList<>();
    private Button pause,restart,guide,pickLine,soloMode,duetMode;
    private String lyricTextSize="normal";
    private final java.util.ArrayList<Button> lyricSizeButtons=new java.util.ArrayList<>();
    private SeekBar timeline,inputGain;
    private final java.util.concurrent.ExecutorService draftWrites=java.util.concurrent.Executors.newSingleThreadExecutor();
    private String lastWrittenSession;
    private SwitchCompat autoSync;
    private TextView syncResult;
    private String trackId,draftId,coverMode="solo",duetPart="",duetParent="",publicationKind="";
    private File directory,mr,dry,baseMr;
    private final ExecutorService keyFiles=Executors.newSingleThreadExecutor();
    private Future<?> keyTask;
    private int selectedKey,appliedKey,keyGeneration;
    private boolean keyWorking;
    private Button keyDown,keyUp,keyReset,keyListen;
    private TextView keyLabel;
    private Runnable keyDebounce;
    private KaraokeApi api;
    private KaraokeEngine engine;
    private JSONArray words=new JSONArray();
    private JSONObject duetGuide=DuetGuide.empty();private LinearLayout duetGuideBox;private Button editParts;private DuetPartEditor partEditor;
    private LinearLayout content;
    private ScrollView scroll;
    private TextView status,title,clock,routeLabel;
    private ProgressBar progress;
    private Button record,stop,preview,previewPause,upload,slower,faster,resetSync;
    private SwitchCompat monitor;
    private SeekBar echo,room,size,voice,backing,hear,offset,noise,effectStrength,toneControl;
    private Button customButton,customMore;private LinearLayout customDetails;private JSONObject customSettings;
    private String presetId="studio";private float toneAmount=.5f;private boolean updatingPreset;
    private final java.util.ArrayList<Button> presetButtons=new java.util.ArrayList<>(),noiseButtons=new java.util.ArrayList<>();
    private TextView presetDescription;
    private SharedPreferences effectPrefs;
    private EditText description;
    private CheckBox ownVoice,rights;
    private LinearLayout reviewFields,syncFields;
    private AudioManager audioManager;
    private ActivityResultLauncher<String> microphone,saveAudio;
    private final AudioDeviceCallback devices=new AudioDeviceCallback(){
        @Override public void onAudioDevicesAdded(AudioDeviceInfo[] d){updateRoute();}
        @Override public void onAudioDevicesRemoved(AudioDeviceInfo[] d){
            if(engine!=null&&engine.headphones()==null&&monitor.isChecked()){
                setMonitor(false);if(state==State.RECORDING||state==State.PREROLL)engine.interrupt("이어폰 연결이 끊겨 녹음을 멈췄어요. 녹음은 다시 들을 수 있어요.");
            }updateRoute();
        }
    };
    private final Runnable tick=new Runnable(){public void run(){
        if(destroyed)return;
        if(engine!=null&&(state==State.RECORDING||state==State.PREROLL||state==State.PLAYING||state==State.GUIDE)){
            double at=engine.position();drawLyrics(state==State.PREROLL?Math.max(at,engine.recordPosition()):at);
            if(state==State.PREROLL){if(!engine.preRolling()){setState(State.RECORDING);message("녹음 중 · 가사를 밀면 그 구간부터 다시 불러요.");}else{int left=Math.max(1,(int)Math.ceil(engine.recordPosition()-at));showCountdown(left);message("앞부분 반주 듣기 · "+left+"초 뒤 녹음 시작");}}
        }
        ui.postDelayed(this,50);
    }};

    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        String origin=getIntent().getStringExtra("origin");trackId=getIntent().getStringExtra("trackId");
        if(!KaraokeApi.trustedOrigin(origin,BuildConfig.DEBUG)||trackId==null||!trackId.matches("[\\w-]{1,80}")){finish();return;}
        coverMode="duet".equals(getIntent().getStringExtra("coverMode"))?"duet":"solo";
        duetPart=getIntent().getStringExtra("duetPart");if(!"male".equals(duetPart)&&!"female".equals(duetPart))duetPart=coverMode.equals("duet")?"male":"";
        duetParent=getIntent().getStringExtra("duetParentId");if(duetParent==null)duetParent="";if(!duetParent.isEmpty()&&!duetParent.matches("[\\w-]{1,80}")){finish();return;}
        microphone=registerForActivityResult(new ActivityResultContracts.RequestPermission(),granted->{
            if(!foreground||destroyed)return;
            if(granted)beginCountdown();else message("마이크 권한이 있어야 노래를 녹음할 수 있어요. 다시 누르거나 앱 설정에서 허용해주세요.");
        });
        saveAudio=registerForActivityResult(new ActivityResultContracts.CreateDocument("audio/mpeg"),uri->{if(uri==null||engine==null)return;VocalEffects.Settings chosen=engine.settings;setState(State.UPLOADING);message("부른 구간만 저장하고 있어요…");files.execute(()->{try{File encoded=finalCover("saved-cover",chosen,coverMode.equals("duet"),"mp3");try(InputStream in=new FileInputStream(encoded);OutputStream out=getContentResolver().openOutputStream(uri)){if(out==null)throw new IOException("저장할 파일을 열 수 없어요.");byte[] bytes=new byte[65536];int n;while((n=in.read(bytes))!=-1)out.write(bytes,0,n);}ui.post(()->{if(!destroyed){setState(State.REVIEW);message("MP3 256kbps 파일로 저장했어요.");}});}catch(Exception e){ui.post(()->{if(!destroyed){setState(State.REVIEW);message(friendly(e));}});}});});
        api=new KaraokeApi(origin,NativeSession.cookie(this));
        String account=getIntent().getStringExtra("ownerId");
        String owner=draftOwner(origin,account==null?NativeSession.cookie(this):"user:"+account);
        scenePicker=registerForActivityResult(new ActivityResultContracts.OpenMultipleDocuments(),uris->{
            if(uris.isEmpty()||checkingListeningPhoto||state==State.UPLOADING)return;
            int replace=replaceScene;checkingListeningPhoto=true;refreshListeningArtwork();
            files.execute(()->{try{
                ScenePhotoFiles.Selection result=ScenePhotoFiles.pick(this,directory,scenePhotos,uris,replace);
                ui.post(()->{if(destroyed)return;checkingListeningPhoto=false;sceneEditor.confirmSelection(result,replace);
                    refreshListeningArtwork();if(!result.errors.isEmpty())message(android.text.TextUtils.join("\n",result.errors));});
            }catch(Exception error){ui.post(()->{if(!destroyed){checkingListeningPhoto=false;message(friendly(error));}});}});
        });
        listeningPhotoPicker=registerForActivityResult(new ActivityResultContracts.OpenDocument(),uri->{
            if(uri==null||checkingListeningPhoto||state==State.UPLOADING)return;
            checkingListeningPhoto=true;message("커버사진을 확인하고 있습니다.");
            files.execute(()->{
                try(InputStream input=getContentResolver().openInputStream(uri)){
                    Bitmap bitmap=WorkListeningPhoto.store(input,listeningCover);
                    ui.post(()->{
                        if(destroyed)return;
                        checkingListeningPhoto=false;listeningPhoto=bitmap;listeningPhotoIssue="";
                        refreshListeningArtwork();saveSession();message("커버사진을 선택했습니다.");
                    });
                }catch(Exception error){ui.post(()->{if(!destroyed){checkingListeningPhoto=false;message(friendly(error));}});}
            });
        });
        directory=new File(getFilesDir(),"karaoke-"+trackId+(coverMode.equals("duet")?"-duet-"+duetPart+"-"+(duetParent.isEmpty()?"first":duetParent):"")+"-"+owner);
        boolean restoreDraft=getIntent().getBooleanExtra("resumeDraft",false)||saved!=null&&saved.containsKey("directory");
        String chosenFolder=saved!=null&&saved.containsKey("directory")?saved.getString("directory"):getIntent().getStringExtra("draftFolder");
        String expected=directory.getName();
        if(restoreDraft&&chosenFolder!=null&&!chosenFolder.isEmpty()){
            String base=expected.substring(0,expected.length()-owner.length()-1);
            if(chosenFolder.equals(expected)||chosenFolder.matches(java.util.regex.Pattern.quote(base)+"-take-[a-f0-9-]{36}-"+owner))directory=new File(getFilesDir(),chosenFolder);else{finish();return;}
        }else if(!restoreDraft)directory=new File(getFilesDir(),expected.substring(0,expected.length()-owner.length()-1)+"-take-"+java.util.UUID.randomUUID()+"-"+owner);
        if(!directory.exists()&&!directory.mkdirs()){finish();return;}
        mr=new File(directory,"mr.m4a");baseMr=mr;dry=new File(directory,"voice.pcm");original=new File(directory,"guide.m4a");sessionFile=new File(directory,"session.json");
        listeningCover=new File(directory,"listening-cover.webp");
        if(listeningCover.isFile())listeningPhoto=BitmapFactory.decodeFile(listeningCover.getAbsolutePath());
        lyricTextSize=validLyricTextSize(getSharedPreferences("karaoke_display",MODE_PRIVATE).getString("lyricTextSize","normal"));
        effectPrefs=getSharedPreferences(EffectMemory.FILE,MODE_PRIVATE);
        buildUI();restoreRememberedEffects();
        audioManager=(AudioManager)getSystemService(AUDIO_SERVICE);audioManager.registerAudioDeviceCallback(devices,ui);
        getOnBackPressedDispatcher().addCallback(this,new OnBackPressedCallback(true){public void handleOnBackPressed(){
            if((hasTake||state==State.RECORDING||state==State.PREROLL)&&!uploadComplete)new AlertDialog.Builder(KaraokeActivity.this).setMessage("이 녹음을 임시 저장하고 나갈까요? 초안 목록에서 이어서 편집할 수 있어요.").setNegativeButton("계속하기",null).setNeutralButton("녹음 버리기",(d,w)->{keepDraft=false;finish();}).setPositiveButton("임시 저장 후 닫기",(d,w)->{keepDraft=true;
                if(state==State.RECORDING||state==State.PREROLL||state==State.PLAYING||state==State.GUIDE||state==State.STOPPING){
                    exitAfterAudio=true;guideThenRecord=false;setState(State.STOPPING);engine.stopInBackground();
                }else saveSession(KaraokeActivity.this::finish);
            }).show();
            else finish();
        }});
        ui.post(tick);
        if(restoreDraft&&duetParent.isEmpty()&&dry.length()>PcmFiles.RATE/5&&mr.length()>0&&sessionFile.exists())try{
            restoreDefaultListeningCover();
            JSONObject cached=new JSONObject(new String(java.nio.file.Files.readAllBytes(sessionFile.toPath()),java.nio.charset.StandardCharsets.UTF_8));words=cached.optJSONArray("words");if(words==null)words=new JSONArray();setSongTitle(cached.optString("title","내 임시 녹음"));restoreBackingKey(cached);engine=new KaraokeEngine(this,mr,dry,this::audioFinished);engine.fullLengthMix=coverMode.equals("duet");restoreSession();applySettings();hasTake=true;setState(State.PAUSED);drawLyrics(cursor);message("임시 녹음을 복원했어요. 이어 부르거나 들어보고 편집하세요.");return;
        }catch(Exception ignored){}
        files.execute(()->{
            try{
                JSONObject data=api.json(duetParent.isEmpty()?"/api/karaoke/"+trackId:"/api/duets/"+duetParent,"GET",null);if(!data.getJSONObject("track").optString("id").equals(trackId))throw new IOException("듀엣 원곡을 확인해주세요.");JSONObject song=data.getJSONObject("track");
                JSONObject duet=data.optJSONObject("duet"),partner=duet==null?null:duet.optJSONObject("partner");
                final String sourceTemplate=partner!=null&&!partner.isNull("listening_template")?partner.optString("listening_template"):WorkListeningArtwork.BASIC;
                Bitmap sourcePicture=null;
                if(!listeningCover.isFile()){
                    try{sourcePicture=loadListeningCover(partner==null?song:partner,partner!=null);}
                    catch(Exception error){if(partner!=null)listeningPhotoIssue="참여할 작품의 커버사진을 확인하지 못했습니다. 커버사진을 선택해 주세요.";}
                }
                final Bitmap snapshot=sourcePicture;
                if(song.optDouble("duration")>PcmFiles.MAX_SECONDS)throw new IOException("10분 이하 곡만 부를 수 있어요.");
                if(directory.getUsableSpace()<200L*1024*1024)throw new IOException("녹음과 파일 저장을 위해 저장공간을 200MB 이상 비워주세요.");
                if(mr.length()==0)api.download(data.getString("mr"),mr,(done,total)->ui.post(()->{if(!destroyed)message(total>0?"반주 다운로드 "+(done*100/total)+"%":"반주 다운로드 · "+(done/1024)+"KB");}));
                try{BackingDecoder.frames(mr);}catch(IOException error){mr.delete();throw error;}
                mr.setLastModified(System.currentTimeMillis());new File(directory,"mr.pcm").delete();new File(directory,"guide.pcm").delete();trimBackingCache();
                if(restoreDraft&&sessionFile.exists()){
                    JSONObject cached=new JSONObject(new String(java.nio.file.Files.readAllBytes(sessionFile.toPath()),java.nio.charset.StandardCharsets.UTF_8));
                    int key=cached.optInt("keySemitones",0);
                    if(key!=0){mr=BackingKey.prepare(baseMr,directory,key);appliedKey=selectedKey=key;}
                }
                ui.post(()->{
                    if(destroyed)return;
                    words=data.optJSONArray("words");if(words==null)words=new JSONArray();if(!duetParent.isEmpty())duetGuide=duet==null?null:duet.optJSONObject("guide");
                    listeningTemplate=sourceTemplate;
                    scenePhotos=partner!=null&&partner.optJSONArray("scene_photos")!=null?partner.optJSONArray("scene_photos"):new JSONArray();
                    if(snapshot!=null)listeningPhoto=snapshot;
                    setSongTitle(song.optString("title")+"\n"+song.optString("artist"));loadArtwork(song);
                    engine=new KaraokeEngine(this,mr,dry,this::audioFinished);engine.fullLengthMix=coverMode.equals("duet");if(restoreDraft)restoreSession();else cursor=0;applySettings();updateRoute();hasTake=dry.length()>PcmFiles.RATE/5;setState(hasTake?State.PAUSED:State.READY);
                    message(hasTake?"임시 녹음을 복원했어요. 가사를 밀어 다시 부를 위치를 골라주세요.":"준비됐어요. 가사를 위아래로 밀어 부를 위치를 고르세요.");drawLyrics(cursor);
                });
            }catch(Exception e){ui.post(()->{if(!destroyed){message(friendly(e));record.setEnabled(false);}});}
        });
    }


    private void restoreBackingKey(JSONObject data)throws IOException{
        int key=data.optInt("keySemitones",0);if(key==0)return;
        File cached=new File(directory,"key-"+key+".pcm");
        if(key < -6||key > 6||cached.length()!=BackingDecoder.frames(baseMr)*4)throw new IOException("저장한 반주 키를 복원하지 못했어요.");
        mr=cached;appliedKey=selectedKey=key;
    }
    private void updateKeyControls(){
        if(keyLabel==null)return;
        boolean allowed=duetParent.isEmpty()&&!hasTake&&engine!=null&&(state==State.READY||keyWorking);
        keyDown.setEnabled(allowed&&selectedKey>-6);keyUp.setEnabled(allowed&&selectedKey<6);keyReset.setEnabled(allowed&&selectedKey!=0);
        keyListen.setEnabled(!keyWorking&&state==State.READY&&engine!=null);
        keyLabel.setText((selectedKey==0?"원곡 키":(selectedKey>0?"+":"")+selectedKey+" 반음")+(keyWorking?" · 준비 중":""));
    }
    private void changeBackingKey(int key){
        if(key < -6||key > 6||!duetParent.isEmpty()||hasTake||engine==null||!(state==State.READY||keyWorking))return;
        selectedKey=key;keyWorking=true;int generation=++keyGeneration;
        if(keyDebounce!=null)ui.removeCallbacks(keyDebounce);if(keyTask!=null)keyTask.cancel(true);
        setState(State.LOADING);
        keyDebounce=()->{keyTask=keyFiles.submit(()->{
            try{File prepared=BackingKey.prepare(baseMr,directory,key);ui.post(()->{
                if(destroyed||generation!=keyGeneration)return;
                engine.close();mr=prepared;appliedKey=key;keyWorking=false;
                // A take needs only its selected key; avoid keeping twelve full PCM copies.
                File[] oldKeys=directory.listFiles(f->f.getName().matches("key--?[1-6]\\.pcm"));
                if(oldKeys!=null)for(File old:oldKeys)if(!old.equals(mr))old.delete();
                engine=new KaraokeEngine(this,mr,dry,this::audioFinished);engine.fullLengthMix=coverMode.equals("duet");applySettings();updateRoute();setState(State.READY);drawLyrics(cursor);saveSession();message("선택한 반주 키를 적용했어요.");
            });}catch(Exception e){ui.post(()->{if(destroyed||generation!=keyGeneration)return;selectedKey=appliedKey;keyWorking=false;setState(State.READY);message(friendly(e));});}
        });};ui.postDelayed(keyDebounce,200);
    }

    private void buildUI(){
        getWindow().setStatusBarColor(BG);getWindow().setNavigationBarColor(BG);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackground(new StudioBackdrop(getResources().getDisplayMetrics().density));
        scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(Color.TRANSPARENT);
        content=new LinearLayout(this);content.setOrientation(LinearLayout.VERTICAL);content.setPadding(dp(22),dp(16),dp(22),dp(30));scroll.addView(content);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root,(v,insets)->{androidx.core.graphics.Insets b=insets.getInsets(WindowInsetsCompat.Type.systemBars());v.setPadding(b.left,b.top,b.right,b.bottom);return insets;});
        LinearLayout header=new LinearLayout(this);header.setGravity(Gravity.CENTER_VERTICAL);
        ImageView top=new ImageView(this);top.setImageResource(kr.co.aifect.app.R.drawable.aifect_wordmark_vector);top.setContentDescription("AIFECT");top.setScaleType(ImageView.ScaleType.FIT_START);header.addView(top,new LinearLayout.LayoutParams(0,dp(30),1));
        Button close=button("닫기",false);close.setOnClickListener(v->getOnBackPressedDispatcher().onBackPressed());header.addView(close);content.addView(header);
        LinearLayout monitoring=box();
        monitor=new SwitchCompat(this);monitor.setText("이어폰으로 내 목소리 듣기");monitor.setTextColor(Color.WHITE);monitor.setTextSize(15);monitor.setPadding(0,dp(14),0,dp(14));
        monitor.setOnCheckedChangeListener((b,enabled)->{
            if(updatingMonitor||engine==null)return;monitorOptOut=!enabled;
            AudioDeviceInfo route=engine.headphones();
            if(enabled&&route==null){setMonitor(false);message("청음은 이어폰을 연결한 뒤 켤 수 있어요.");return;}
            if(enabled&&KaraokeEngine.bluetooth(route)){
                setMonitor(false);
                new AlertDialog.Builder(this).setTitle("블루투스 청음 안내").setMessage("목소리가 늦게 들릴 수 있어요. 실시간 청음에는 유선·USB 이어폰을 권장해요.")
                    .setNegativeButton("끄기",null).setPositiveButton("그래도 켜기",(d,w)->{if(engine.headphones()!=null)setMonitor(true);}).show();
            }else engine.setMonitor(enabled);
        });monitoring.addView(monitor);
        routeLabel=text("이어폰 연결을 확인하고 있어요",13,MUTED);monitoring.addView(routeLabel);
        hear=slider(monitoring,"청음 음량",100,100,"%",0);add(monitoring,12);
        if(duetParent.isEmpty()){
            LinearLayout modes=new LinearLayout(this);soloMode=button("솔로",coverMode.equals("solo"));duetMode=button("듀엣",coverMode.equals("duet"));
            soloMode.setSelected(coverMode.equals("solo"));duetMode.setSelected(coverMode.equals("duet"));
            soloMode.setOnClickListener(v->changeMode("solo"));duetMode.setOnClickListener(v->changeMode("duet"));
            LinearLayout.LayoutParams left=new LinearLayout.LayoutParams(0,-2,1);left.rightMargin=dp(8);modes.addView(soloMode,left);modes.addView(duetMode,new LinearLayout.LayoutParams(0,-2,1));add(modes,18);
        }else add(text("듀엣",17,PINK),18);
        if(coverMode.equals("duet")){duetGuideBox=box();add(duetGuideBox,12);}
        if(coverMode.equals("duet"))add(text(duetParent.isEmpty()?"내 파트만 부르면 다른 사람이 이 녹음을 불러와 빈 파트를 더할 수 있어요.":"먼저 녹음한 목소리를 들으며 내 파트를 더하세요.",14,MUTED),8);
        LinearLayout keyBox=box();keyBox.setTag("recording-key-options");keyBox.addView(text("음높이 · 반주 키",16,Color.WHITE));
        LinearLayout keyRow=new LinearLayout(this);keyRow.setGravity(Gravity.CENTER_VERTICAL);
        keyDown=button("−",false);keyDown.setContentDescription("반주 키 낮추기");keyDown.setOnClickListener(v->changeBackingKey(selectedKey-1));
        keyUp=button("+",false);keyUp.setContentDescription("반주 키 높이기");keyUp.setOnClickListener(v->changeBackingKey(selectedKey+1));
        keyLabel=text("원곡 키",16,PINK);keyLabel.setGravity(Gravity.CENTER);
        keyRow.addView(keyDown,new LinearLayout.LayoutParams(dp(60),-2));keyRow.addView(keyLabel,new LinearLayout.LayoutParams(0,-2,1));keyRow.addView(keyUp,new LinearLayout.LayoutParams(dp(60),-2));keyBox.addView(keyRow);
        LinearLayout keyActions=new LinearLayout(this);keyReset=button("원곡 키로",false);keyReset.setOnClickListener(v->changeBackingKey(0));keyActions.addView(keyReset,new LinearLayout.LayoutParams(0,-2,1));
        keyListen=button("반주 듣기",false);keyListen.setOnClickListener(v->{if(engine==null||keyWorking||state!=State.READY)return;try{engine.guide(mr,cursor);setState(State.GUIDE);message("선택한 키의 반주를 듣고 있어요.");}catch(Exception e){message(friendly(e));}});keyActions.addView(keyListen,new LinearLayout.LayoutParams(0,-2,1));keyBox.addView(keyActions);
        keyBox.addView(text(duetParent.isEmpty()?"녹음 전에 −6~+6 반음 · 연속으로 누르면 마지막 키를 적용해요. 속도는 유지돼요.":"참여하는 듀엣은 먼저 녹음한 사람의 키를 유지해요.",12,MUTED));add(keyBox,12);
        title=text("노래를 준비하고 있어요",23,Color.WHITE);title.setTypeface(null,Typeface.BOLD);add(title,20);
        LinearLayout lyrics=box();LinearLayout topTransport=new LinearLayout(this);lyrics.addView(topTransport);
        lyrics.addView(text("가사를 위아래로 밀어 이동",16,Color.WHITE));
        lyrics.addView(text("녹음 중 이동하면 선택한 가사 3초 전 반주부터 이어 불러요. 선택 지점 뒤의 녹음은 교체돼요.",12,MUTED));
        lyricWheel=new LyricsTimelineView(this);lyricWheel.setTag("karaoke-lyrics");lyricWheel.setListener(new LyricsTimelineView.Listener(){public void begin(){beginScrub();}public void preview(double seconds){previewScrub(seconds);}public void selected(double seconds){endScrub(seconds);}public void cancelled(){cancelScrub();}});
        lyrics.addView(lyricWheel,new LinearLayout.LayoutParams(-1,dp(380)));add(lyrics,20);
        pickLine=button("가사 펼치기 · 시작 위치 선택",false);pickLine.setOnClickListener(v->chooseLine());add(pickLine,8);
        timeline=new SeekBar(this);timeline.setMax(1000);timeline.setContentDescription("노래 위치");timeline.setMinimumHeight(dp(44));
        timeline.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){public void onStartTrackingTouch(SeekBar b){beginScrub();}public void onStopTrackingTouch(SeekBar b){endScrub(cursor);}public void onProgressChanged(SeekBar b,int n,boolean user){if(user&&engine!=null)previewScrub(displayDuration()*n/1000);}});add(timeline,8);
        progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);progress.setMax(1000);progress.setProgressTintList(ColorStateList.valueOf(PINK));add(progress,14);
        clock=text("0:00",13,MUTED);add(clock,4);
        syncFields=box();syncFields.addView(text("들으면서 싱크 맞추기",18,Color.WHITE));
        syncFields.addView(text("들어보며 조절하세요. 목소리가 늦으면 빠르게, 먼저 들리면 느리게 맞춰주세요.",13,MUTED));
        offset=slider(syncFields,"목소리 싱크",400,200,"ms",-200);
        LinearLayout fineSync=new LinearLayout(this);
        slower=button("느리게",false);slower.setContentDescription("목소리를 5ms 느리게");slower.setOnClickListener(v->offset.setProgress(Math.max(0,offset.getProgress()-5)));
        resetSync=button("기본값",false);resetSync.setContentDescription("목소리 싱크 기본값 0ms");resetSync.setOnClickListener(v->offset.setProgress(-syncMinimum));
        faster=button("빠르게",false);faster.setContentDescription("목소리를 5ms 빠르게");faster.setOnClickListener(v->offset.setProgress(Math.min(offset.getMax(),offset.getProgress()+5)));
        for(Button b:new Button[]{slower,resetSync,faster})fineSync.addView(b,new LinearLayout.LayoutParams(0,-2,1));syncFields.addView(fineSync);add(syncFields,18);
        LinearLayout automatic=box();autoSync=new SwitchCompat(this);autoSync.setText("기기 지연 자동 보정");autoSync.setTextColor(Color.WHITE);autoSync.setChecked(true);autoSync.setOnCheckedChangeListener((b,on)->{if(engine!=null)engine.autoSync=on;});automatic.addView(autoSync);
        syncResult=text("녹음 중 마이크와 반주의 기기 시간을 비교해 보정해요. 노래를 부르는 박자 자체를 바꾸지는 않아요. 기기 측정이 불가능하면 기본 80ms를 적용하며 직접 조절할 수 있어요.",13,MUTED);automatic.addView(syncResult);add(automatic,14);
        LinearLayout fx=box();fx.addView(text("목소리 효과",18,Color.WHITE));
        for(int row=0;row<2;row++){LinearLayout choices=new LinearLayout(this);for(int col=0;col<2;col++){final int n=row*2+col;Button choice=new PresetTileButton(this,VocalPreset.NAMES[n],VocalPreset.IDS[n]);choice.setTag("vocal-preset-"+VocalPreset.IDS[n]);choice.setOnClickListener(v->selectPreset(VocalPreset.IDS[n],VocalPreset.DEFAULT_STRENGTH));presetButtons.add(choice);LinearLayout.LayoutParams bp=new LinearLayout.LayoutParams(0,-2,1);bp.setMargins(dp(3),dp(4),dp(3),dp(4));choices.addView(choice,bp);}fx.addView(choices);}
        customButton=new PresetTileButton(this,"사용자 설정","custom");customButton.setTag("vocal-preset-custom");customButton.setOnClickListener(v->selectPreset("custom",50));fx.addView(customButton);
        presetDescription=text(VocalPreset.DESCRIPTIONS[2],13,MUTED);fx.addView(presetDescription);
        effectStrength=slider(fx,"효과 강도",100,VocalPreset.DEFAULT_STRENGTH,"%",0);
        fx.addView(text("버튼 하나로 목소리와 울림을 함께 맞춰요. 원래 녹음은 보존돼요.",12,MUTED));
        fx.addView(text("잡음 정리",15,Color.WHITE));LinearLayout noiseChoices=new LinearLayout(this);int[] levels={0,2,4};String[] labels={"끔","기본","강하게"};
        for(int i=0;i<3;i++){final int n=levels[i];Button choice=button(labels[i],false);choice.setTag(n);choice.setOnClickListener(v->{noise.setProgress(n);refreshPresets();});noiseButtons.add(choice);LinearLayout.LayoutParams np=new LinearLayout.LayoutParams(0,-2,1);np.setMargins(dp(3),dp(4),dp(3),dp(4));noiseChoices.addView(choice,np);}fx.addView(noiseChoices);
        fx.addView(text("선 마찰로 생기는 저음 진동과 작은 배경 잡음을 줄여요. 직접 부딪치는 큰 소리는 남을 수 있어요.",12,MUTED));
        LinearLayout details=customDetails=new LinearLayout(this);details.setOrientation(LinearLayout.VERTICAL);details.setVisibility(View.GONE);
        Button more=customMore=button("사용자 설정 직접 편집",false);more.setOnClickListener(v->{boolean open=details.getVisibility()!=View.VISIBLE;details.setVisibility(open?View.VISIBLE:View.GONE);more.setText(open?"사용자 설정 접기":"사용자 설정 직접 편집");});fx.addView(more);fx.addView(details);
        echo=slider(details,"에코 크기",65,1,"%",0);room=slider(details,"리버브 강도",100,15,"%",0);size=slider(details,"룸 크기",100,15,"%",0);
        toneControl=slider(details,"음색 보정 · 묵직하게 ↔ 밝게 (0% 원음)",300,150,"%",-100);
        details.addView(text("직접 맞춘 값은 다른 효과를 듣고 사용자 설정으로 돌아와도 유지돼요.",12,MUTED));
        noise=slider(details,"잡음 제거",4,2,"단계",1);add(fx,18);
        LinearLayout volumes=box();volumes.addView(text("음량",18,Color.WHITE));voice=slider(volumes,"내 목소리",200,100,"%",0);backing=slider(volumes,duetParent.isEmpty()?"반주":"먼저 녹음한 목소리 + 반주",150,duetParent.isEmpty()?80:100,"%",0);add(volumes,14);refreshPresets();
        status=text("반주와 가사를 불러오고 있어요…",13,MUTED);status.setTag("karaoke-status");status.setMinHeight(dp(42));add(status,16);
        record=button("노래 시작",true);record.setOnClickListener(v->{
            if(state==State.GUIDE){guideThenRecord=true;setState(State.STOPPING);engine.stop();return;}
            if(state==State.RECORDING||state==State.PREROLL){pauseTake();return;}
            if(hasTake&&cursor<dry.length()/2.0/PcmFiles.RATE-.1)new AlertDialog.Builder(this).setMessage(time(cursor)+"부터 다시 부르면 그 뒤의 기존 녹음을 교체해요. 앞부분은 남아요.").setNegativeButton("취소",null).setPositiveButton("여기부터 부르기",(d,w)->requestRecord()).show();else requestRecord();
        });add(record,10);
        stop=button("그만 부르기",false);stop.setOnClickListener(v->{if(hasTake&&(state==State.PAUSED||state==State.REVIEW||state==State.READY)){returnToRecording=false;setState(State.REVIEW);return;}if(state==State.COUNTDOWN){countdownId++;setState(hasTake?State.REVIEW:State.READY);message("시작을 취소했어요.");}else if(engine!=null){returnToRecording=false;pauseRequested=false;pendingSeek=null;resumeAfterScrub=false;resumePlaybackAfterScrub=false;resumeGuideAfterScrub=false;reviewPosition=state==State.PLAYING;if(reviewPosition)cursor=engine.position();setState(State.STOPPING);engine.stop();}});add(stop,8);
        preview=button("녹음 들어보기",false);preview.setOnClickListener(v->playTake());topTransport.addView(preview,new LinearLayout.LayoutParams(0,-2,1));
        previewPause=button("일시정지",false);previewPause.setContentDescription("녹음 다시듣기 일시정지");previewPause.setOnClickListener(v->{cursor=engine.position();reviewPosition=true;pauseRequested=false;setState(State.STOPPING);engine.stop();});topTransport.addView(previewPause,new LinearLayout.LayoutParams(0,-2,1));
        pause=button("일시정지",false);pause.setOnClickListener(v->pauseTake());
        restart=new TransportButton(this,"재시작","restart",false);restart.setTag("recording-restart");restart.setContentDescription("처음부터 다시 녹음");restart.setOnClickListener(v->{
            if(engine==null)return;
            new AlertDialog.Builder(this).setTitle("처음부터 다시 부를까요?").setMessage("처음부터 다시 녹음해요. 새로 부르는 구간의 기존 녹음은 교체돼요.").setNegativeButton("취소",null).setPositiveButton("재시작",(dialog,which)->{if(!restart.isEnabled())return;boolean singing=state==State.RECORDING||state==State.PREROLL;returnToRecording=true;selectPosition(0);if(!singing)requestRecord();}).show();
        });
        guide=button("원곡 가이드 듣기",false);guide.setOnClickListener(v->{if(state==State.GUIDE){guideThenRecord=false;cursor=engine.position();setState(State.STOPPING);engine.stop();}else startGuide();});guide.setVisibility(View.GONE);
        reviewFields=box();reviewFields.addView(text("내 커버곡 공개하기",18,Color.WHITE));
        description=new EditText(this);description.setTextColor(Color.WHITE);description.setHintTextColor(MUTED);description.setHint("한마디 (선택)");description.setMaxLines(4);description.setFilters(new InputFilter[]{new InputFilter.LengthFilter(1000)});reviewFields.addView(description);
        ownVoice=check("제가 직접 부른 목소리이며 AI 음성 복제가 아닙니다.");rights=check("원곡자의 허용 범위 안에서 이 녹음을 공개할 권리가 있습니다.");reviewFields.addView(ownVoice);reviewFields.addView(rights);
        upload=button("커버곡으로 올리기",true);upload.setOnClickListener(v->upload());reviewFields.addView(upload);
        Button saveLocal=button("부른 구간 파일로 저장",false);saveLocal.setOnClickListener(v->{if(state==State.REVIEW||state==State.PAUSED)checkPremiumExport();});reviewFields.addView(saveLocal);
        reviewFields.addView(text("녹음과 효과는 현재 기기에 계정별로 임시저장돼요. 다른 기기로 동기화되지 않으며 앱 데이터를 지우면 사라져요. 공개할 때만 서버로 전송돼요.",12,MUTED));add(reviewFields,18);
        // Singing controls stay reachable while the lyrics/effect panel scrolls.
        LinearLayout controls=new LinearLayout(this);controls.setOrientation(LinearLayout.VERTICAL);controls.setPadding(dp(16),dp(8),dp(16),dp(12));
        content.removeView(status);content.removeView(record);content.removeView(stop);content.removeView(preview);controls.addView(status,new LinearLayout.LayoutParams(-1,-2));
        LinearLayout actions=new LinearLayout(this);for(Button b:new Button[]{record,pause,stop})actions.addView(b,new LinearLayout.LayoutParams(0,-2,1));controls.addView(actions);root.addView(controls);
        arrangeStudioUI(root,header,monitoring,lyrics,fx,volumes,automatic,controls);
        Button keySettings=compactButton("반주 키 조절",false);keySettings.setTag("recording-key-settings");keySettings.setOnClickListener(v->{
            if(engine==null)return;updateKeyControls();if(keyBox.getParent() instanceof ViewGroup)((ViewGroup)keyBox.getParent()).removeView(keyBox);
            AlertDialog keyDialog=new AlertDialog.Builder(this,android.app.AlertDialog.THEME_DEVICE_DEFAULT_DARK).setView(keyBox).setPositiveButton("닫기",null).create();keyDialog.show();keyDialog.getButton(AlertDialog.BUTTON_POSITIVE).setTextColor(PINK);
        });styleKeyPill(keySettings);
        setState(State.LOADING);
    }
    private LinearLayout recordingPanel,postPanel,bottomControls,soundSettings,reverbSettings,postSound,postReverb;
    private android.app.Dialog settingsDialog;private LinearLayout advancedAudio;
    private TransportButton monitorControl,settingsControl;
    private TakeWaveformView waveform;private long waveformStamp=-1;
    private boolean returnToRecording;private LinearLayout songCard,publicationFields;private int syncMinimum=-200;private TextView syncLeft,syncRight,syncValue;
    private android.widget.ImageView songArt;
    private TextView recordingNow,recordingEnd,countdownBadge;
    private void attach(View view,LinearLayout host){if(view.getParent()==host)return;if(view.getParent() instanceof android.view.ViewGroup)((android.view.ViewGroup)view.getParent()).removeView(view);host.addView(view,new LinearLayout.LayoutParams(-1,-2));}
    private void moveSlider(SeekBar bar,LinearLayout host){LinearLayout source=(LinearLayout)bar.getParent();View label=source.getChildAt(source.indexOfChild(bar)-1);source.removeView(label);source.removeView(bar);attach(label,host);attach(bar,host);}
    private void styleStep(LinearLayout box,String heading){box.setPadding(dp(10),dp(12),dp(10),dp(12));if(box.getChildCount()>0&&box.getChildAt(0) instanceof TextView){TextView label=(TextView)box.getChildAt(0);label.setText(heading);label.setTextSize(16);label.setTypeface(null,Typeface.BOLD);}GradientDrawable background=new GradientDrawable();background.setColor(CARD);background.setStroke(dp(1),Color.rgb(47,46,55));background.setCornerRadius(dp(12));box.setBackground(background);}
    private void arrangeStudioUI(LinearLayout root,LinearLayout header,LinearLayout monitoring,LinearLayout lyrics,LinearLayout fx,LinearLayout volumes,LinearLayout automatic,LinearLayout controls){
        LinearLayout transport=(LinearLayout)record.getParent();transport.setGravity(Gravity.CENTER_VERTICAL);transport.removeAllViews();record.setTag("recording-primary");pause.setTag("recording-pause");stop.setTag("recording-complete");monitorControl=new TransportButton(this,"모니터링","headphones",false);monitorControl.setTag("recording-monitor");monitorControl.setContentDescription("이어폰 모니터링 켜기 또는 끄기");monitorControl.setOnClickListener(v->monitor.setChecked(!monitor.isChecked()));
        settingsControl=new TransportButton(this,"설정","settings",false);settingsControl.setTag("recording-settings");settingsControl.setOnClickListener(v->openSettings());
        for(Button b:new Button[]{monitorControl,settingsControl,record,restart})transport.addView(b,new LinearLayout.LayoutParams(0,-2,1));
        bottomControls=controls;content.removeAllViews();content.setPadding(dp(16),dp(8),dp(16),dp(16));
        Button previousStop=stop;stop=button("완료",false);stop.setTag("recording-complete");stop.setOnClickListener(v->previousStop.performClick());
        View close=header.getChildAt(1);header.removeAllViews();header.setPadding(dp(8),0,dp(8),0);header.setMinimumHeight(dp(56));header.addView(close,new LinearLayout.LayoutParams(dp(60),-2));TextView pageTitle=text("녹음",18,Color.WHITE);recorderHeading=pageTitle;pageTitle.setGravity(Gravity.CENTER);pageTitle.setTypeface(null,Typeface.BOLD);header.addView(pageTitle,new LinearLayout.LayoutParams(0,-2,1));stop.setTextSize(14);stop.setMinWidth(0);stop.setMinimumWidth(0);stop.setPadding(dp(4),0,dp(4),0);header.addView(stop,new LinearLayout.LayoutParams(dp(72),-2));root.addView(header,0);
        songCard=box();LinearLayout songRow=new LinearLayout(this);songRow.setGravity(Gravity.CENTER_VERTICAL);songArt=new ImageView(this);songArt.setScaleType(ImageView.ScaleType.CENTER_CROP);GradientDrawable artBg=new GradientDrawable();artBg.setColor(Color.rgb(42,35,45));artBg.setCornerRadius(dp(8));songArt.setBackground(artBg);songArt.setClipToOutline(true);songArt.setImageResource(android.R.drawable.ic_media_play);songArt.setContentDescription("앨범 표지");songRow.addView(songArt,new LinearLayout.LayoutParams(dp(64),dp(64)));styleSongCard();
        title.setTextSize(16);title.setMaxLines(3);title.setEllipsize(android.text.TextUtils.TruncateAt.END);LinearLayout.LayoutParams titleParams=new LinearLayout.LayoutParams(0,-2,1);titleParams.setMargins(dp(14),0,0,0);songRow.addView(title,titleParams);songCard.addView(songRow);add(songCard,8);
        recordingPanel=new LinearLayout(this);recordingPanel.setOrientation(LinearLayout.VERTICAL);add(recordingPanel,12);
        if(soloMode!=null){attach((View)soloMode.getParent(),recordingPanel);styleModeSegment();}
        else if(coverMode.equals("duet"))attach(text("듀엣",17,PINK),recordingPanel);
        if(duetGuideBox!=null)attach(duetGuideBox,recordingPanel);
        if(!duetParent.isEmpty()){attach(guide,recordingPanel);guide.setVisibility(View.VISIBLE);}
        inputGain=slider(recordingPanel,"마이크 입력 음량",200,100,"%",0);
        if(coverMode.equals("duet")){LinearLayout legend=new LinearLayout(this);legend.setTag("duet-legend");legend.setPadding(dp(8),dp(12),0,dp(14));TextView mine=text("내 파트",13,0xfff5a0df),both=text("같이",13,0xff8eddd2),partner=text("상대 파트",13,MUTED);for(TextView item:new TextView[]{mine,both,partner}){item.setGravity(Gravity.CENTER);legend.addView(item,new LinearLayout.LayoutParams(0,-2,1));}attach(legend,recordingPanel);
            GradientDrawable background=new GradientDrawable();background.setColor(Color.rgb(75,80,82));background.setCornerRadius(dp(4));background.setSize(dp(200),dp(5));GradientDrawable fill=new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,new int[]{PINK,0xffaeebdf});fill.setCornerRadius(dp(4));fill.setSize(dp(200),dp(5));android.graphics.drawable.LayerDrawable bar=new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{background,new android.graphics.drawable.ClipDrawable(fill,Gravity.LEFT,android.graphics.drawable.ClipDrawable.HORIZONTAL)});bar.setId(0,android.R.id.background);bar.setId(1,android.R.id.progress);timeline.setProgressDrawable(bar);timeline.setProgressTintList(null);timeline.setThumbTintList(ColorStateList.valueOf(Color.WHITE));}

        monitor.setText("모니터링");monitor.setContentDescription("이어폰으로 내 목소리 듣기");monitoring.setPadding(dp(12),0,dp(12),dp(8));monitoring.removeView(routeLabel);View legend=recordingPanel.findViewWithTag("duet-legend");if(legend!=null){recordingPanel.removeView(legend);recordingPanel.addView(legend);}
        soundSettings=volumes;LinearLayout advanced=new LinearLayout(this);advanced.setOrientation(LinearLayout.VERTICAL);moveSlider(hear,advanced);attach(automatic,advanced);moveSlider(noise,soundSettings);
        LinearLayout ticks=new LinearLayout(this);for(String label:new String[]{"1 낮음","2 약","3 보통","4 강","5 최대"}){TextView tick=text(label,12,MUTED);tick.setGravity(Gravity.CENTER);ticks.addView(tick,new LinearLayout.LayoutParams(0,-2,1));}soundSettings.addView(ticks);styleStep(soundSettings,"소리 크기");
        Button moreAudio=button("청음·자동 보정 추가 설정",false);moreAudio.setTextSize(13);moreAudio.setOnClickListener(v->advanced.setVisibility(advanced.getVisibility()==View.VISIBLE?View.GONE:View.VISIBLE));advanced.setVisibility(View.GONE);advancedAudio=advanced;soundSettings.addView(moreAudio);soundSettings.addView(advanced);
        reverbSettings=fx;styleStep(fx,"목소리 효과");View strengthLabel=fx.getChildAt(fx.indexOfChild(effectStrength)-1);fx.removeAllViews();fx.addView(text("목소리 효과",16,Color.WHITE));
        LinearLayout presetGrid=new LinearLayout(this);presetGrid.setOrientation(LinearLayout.VERTICAL);presetGrid.setTag("vocal-preset-grid");
        for(int row=0;row<2;row++){LinearLayout choices=new LinearLayout(this);for(int col=0;col<3;col++){int index=row*3+col;LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(dp(3),dp(4),dp(3),dp(4));if(index<5){Button tile=index<4?presetButtons.get(index):customButton;attach(tile,choices);tile.setLayoutParams(p);}else choices.addView(new Space(this),p);}presetGrid.addView(choices);}fx.addView(presetGrid);
        attach(presetDescription,fx);attach(strengthLabel,fx);attach(effectStrength,fx);attach(customDetails,fx);customMore.setVisibility(View.GONE);
        for(int i=customDetails.getChildCount()-1;i>=0;i--){View child=customDetails.getChildAt(i);if(child instanceof TextView&&!(i+1<customDetails.getChildCount()&&customDetails.getChildAt(i+1) instanceof SeekBar))customDetails.removeViewAt(i);}
        moveSlider(size,customDetails);moveSlider(echo,customDetails);moveSlider(room,customDetails);moveSlider(toneControl,customDetails);
        while(lyrics.getChildCount()>0)lyrics.removeViewAt(0);lyrics.setPadding(dp(12),dp(14),dp(12),dp(14));LinearLayout sizeBlock=new LinearLayout(this);sizeBlock.setOrientation(LinearLayout.VERTICAL);sizeBlock.setPadding(dp(4),dp(14),dp(4),dp(2));sizeBlock.addView(text("가사 글자 크기",12,MUTED));LinearLayout sizeChoices=new LinearLayout(this);String[] sizes={"small","normal","large"},sizeNames={"작게","보통","크게"};
        for(int i=0;i<sizes.length;i++){final String choice=sizes[i];Button b=button(sizeNames[i],false);b.setTag("lyric-size-"+choice);b.setTextSize(13);b.setMinWidth(0);b.setMinimumWidth(0);b.setPadding(dp(4),0,dp(4),0);b.setMinHeight(dp(48));b.setOnClickListener(v->chooseLyricTextSize(choice,true));lyricSizeButtons.add(b);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(dp(2),0,dp(2),dp(8));sizeChoices.addView(b,p);}sizeBlock.addView(sizeChoices);lyricWheel.setTextSizeChoice(lyricTextSize);refreshLyricTextSizes();FrameLayout lyricStage=new FrameLayout(this);lyricStage.addView(lyricWheel,new FrameLayout.LayoutParams(-1,dp(280)));countdownBadge=countdownBadge();lyricStage.addView(countdownBadge,new FrameLayout.LayoutParams(dp(116),dp(116),Gravity.CENTER));lyrics.addView(lyricStage,new LinearLayout.LayoutParams(-1,-2));attach(sizeBlock,recordingPanel);styleLyricsCard(lyrics);attach(lyrics,recordingPanel);attach(pickLine,recordingPanel);pickLine.setVisibility(View.GONE);attach(timeline,recordingPanel);LinearLayout times=new LinearLayout(this);times.setPadding(dp(12),0,dp(12),dp(8));recordingNow=text("0:00",13,MUTED);recordingEnd=text("0:00",13,MUTED);recordingEnd.setGravity(Gravity.END);times.addView(recordingNow,new LinearLayout.LayoutParams(0,-2,1));times.addView(recordingEnd,new LinearLayout.LayoutParams(0,-2,1));attach(times,recordingPanel);routeLabel.setGravity(Gravity.CENTER);routeLabel.setPadding(dp(8),dp(2),dp(8),dp(10));routeLabel.setTag("recording-route");attach(routeLabel,recordingPanel);
        Button backToReview=button("후작업으로 돌아가기",false);backToReview.setOnClickListener(v->{if(hasTake){returnToRecording=false;setState(State.REVIEW);}});backToReview.setTag("back-to-review");attach(backToReview,recordingPanel);
        postPanel=box();postPanel.setTag("recording-post");postPanel.addView(text("녹음이 완료되었습니다!",21,Color.WHITE));postPanel.addView(text("후작업을 진행해 주세요.",12,MUTED));add(postPanel,14);
        LinearLayout player=box(),playRow=new LinearLayout(this);player.setPadding(dp(8),dp(8),dp(8),dp(8));playRow.setGravity(Gravity.CENTER_VERTICAL);attach(preview,playRow);((TransportButton)preview).setCompact(true);preview.setLayoutParams(new LinearLayout.LayoutParams(dp(54),dp(54)));preview.setContentDescription("녹음 들어보기");attach(previewPause,playRow);((TransportButton)previewPause).setCompact(true);previewPause.setLayoutParams(new LinearLayout.LayoutParams(dp(54),dp(54)));previewPause.setContentDescription("녹음 다시듣기 일시정지");
        LinearLayout waveColumn=new LinearLayout(this);waveColumn.setOrientation(LinearLayout.VERTICAL);waveform=new TakeWaveformView(this);waveform.listener(new TakeWaveformView.Listener(){public void begin(){beginScrub();}public void preview(double seconds){previewScrub(seconds);}public void end(double seconds){endScrub(seconds);}});waveColumn.addView(waveform,new LinearLayout.LayoutParams(-1,dp(52)));attach(clock,waveColumn);playRow.addView(waveColumn,new LinearLayout.LayoutParams(0,-2,1));player.addView(playRow);postPanel.addView(player);
        styleStep(syncFields,"1. 싱크 조절");syncFields.setBackgroundColor(Color.TRANSPARENT);syncFields.setPadding(0,dp(12),0,0);while(syncFields.getChildCount()>1)syncFields.removeViewAt(1);syncFields.addView(text("내 목소리와 반주의 싱크를 맞춰주세요.",12,MUTED));LinearLayout syncScale=new LinearLayout(this);syncLeft=text("-200ms",12,MUTED);syncRight=text("+200ms",12,MUTED);syncRight.setGravity(Gravity.END);syncScale.addView(syncLeft,new LinearLayout.LayoutParams(0,-2,1));syncValue=text("0ms",12,Color.WHITE);syncValue.setGravity(Gravity.CENTER);syncScale.addView(syncValue,new LinearLayout.LayoutParams(0,-2,1));syncScale.addView(syncRight,new LinearLayout.LayoutParams(0,-2,1));syncFields.addView(syncScale);syncFields.addView(offset,new LinearLayout.LayoutParams(-1,dp(32)));attach(syncFields,postPanel);postSound=new LinearLayout(this);postSound.setOrientation(LinearLayout.VERTICAL);postPanel.addView(text("2. 볼륨 밸런스 확인",17,Color.WHITE));postPanel.addView(postSound);postReverb=new LinearLayout(this);postReverb.setOrientation(LinearLayout.VERTICAL);postPanel.addView(text("3. 리버브 효과",17,Color.WHITE));postPanel.addView(postReverb);
        styleStep(reviewFields,"4. 저장 및 게시");reviewFields.setBackgroundColor(Color.TRANSPARENT);reviewFields.setPadding(0,dp(10),0,0);publicationFields=new LinearLayout(this);publicationFields.setOrientation(LinearLayout.VERTICAL);while(reviewFields.getChildCount()>1){View child=reviewFields.getChildAt(1);reviewFields.removeViewAt(1);publicationFields.addView(child);}reviewFields.addView(text("저장 후 내 노래방에서 확인할 수 있습니다.",12,MUTED));attach(reviewFields,postPanel);Button again=compactButton("다시 부르기",false);again.setTag("recording-again");again.setOnClickListener(v->{returnToRecording=true;reviewPosition=false;cursor=0;if(state==State.PLAYING){pauseRequested=true;setState(State.STOPPING);engine.stop();}else setState(State.PAUSED);drawLyrics(0);scroll.smoothScrollTo(0,0);});Button draft=compactButton("초안 저장",false);draft.setTag("recording-draft");draft.setOnClickListener(v->{keepDraft=true;saveSession(()->message("이 기기에 저장했어요. 초안 목록에서 이어 편집할 수 있어요."));});LinearLayout saveRow=new LinearLayout(this);
        for(Button b:new Button[]{again,draft}){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(dp(3),dp(8),dp(3),0);saveRow.addView(b,p);}reviewFields.addView(saveRow);
        compactStyle(upload);upload.setText("게시하기");upload.setTag("recording-publish");
        Button publication=compactButton("게시 설정",true);publication.setTag("recording-publication");
        publication.setOnClickListener(v->showPublication(true));reviewFields.addView(publication,new LinearLayout.LayoutParams(-1,-2));
        Button postSettings=compactButton("잡음 · 세부 설정  ›",false);postSettings.setTag("post-settings");
        postSettings.setOnClickListener(v->openSettings());reviewFields.addView(postSettings,new LinearLayout.LayoutParams(-1,-2));
        publicationFields.addView(listeningSettings(),0);
        LinearLayout consentHead=new LinearLayout(this);consentHead.setGravity(Gravity.CENTER_VERTICAL);
        consentHead.addView(text("게시 전 동의",16,Color.WHITE),new LinearLayout.LayoutParams(0,-2,1));
        CheckBox all=check("전체 동의");consentHead.addView(all);
        all.setOnClickListener(v->{
            boolean checked=all.isChecked();
            ownVoice.setChecked(checked);
            rights.setChecked(checked);
        });
        android.widget.CompoundButton.OnCheckedChangeListener agreement=(box,value)->all.setChecked(ownVoice.isChecked()&&rights.isChecked());
        ownVoice.setOnCheckedChangeListener(agreement);rights.setOnCheckedChangeListener(agreement);
        publicationFields.addView(consentHead,publicationFields.indexOfChild(ownVoice));
        LinearLayout footer=new LinearLayout(this);footer.setGravity(Gravity.CENTER_VERTICAL);
        Button edit=compactButton("녹음 편집",false);edit.setOnClickListener(v->showPublication(false));footer.addView(edit);
        footer.addView(new View(this),new LinearLayout.LayoutParams(0,1,1));
        Button saveDraft=compactButton("초안 저장",false);saveDraft.setOnClickListener(v->draft.performClick());footer.addView(saveDraft);
        ((ViewGroup)upload.getParent()).removeView(upload);footer.addView(upload);
        publicationFields.addView(footer);
        reviewFields.addView(publicationFields);publicationFields.setVisibility(View.GONE);
        upload.setOnClickListener(v->{if(!ownVoice.isChecked()||!rights.isChecked()){message("게시 정보를 확인하고 권리에 동의해 주세요.");return;}upload();});
        status.setMinHeight(0);status.setGravity(Gravity.CENTER);status.setMaxLines(2);if(status.getParent() instanceof ViewGroup)((ViewGroup)status.getParent()).removeView(status);root.addView(status,root.indexOfChild(bottomControls),new LinearLayout.LayoutParams(-1,-2));refreshPresets();
    }
    private void mountStudioSettings(boolean reviewing){
        if(settingsDialog!=null&&settingsDialog.isShowing())return;soundSettings.setBackgroundColor(Color.TRANSPARENT);reverbSettings.setBackgroundColor(Color.TRANSPARENT);soundSettings.setPadding(0,0,0,0);reverbSettings.setPadding(0,0,0,0);
        if(reviewing){attach(soundSettings,postSound);attach(reverbSettings,postReverb);for(int i=0;i<soundSettings.getChildCount();i++){View child=soundSettings.getChildAt(i);child.setVisibility(i==0||i>=5?View.GONE:View.VISIBLE);}reverbSettings.getChildAt(0).setVisibility(View.GONE);if(songCard!=null)songCard.setVisibility(View.GONE);}
        else{for(int i=0;i<soundSettings.getChildCount();i++){View child=soundSettings.getChildAt(i);if(child!=advancedAudio)child.setVisibility(View.VISIBLE);}reverbSettings.getChildAt(0).setVisibility(View.VISIBLE);if(songCard!=null)songCard.setVisibility(View.VISIBLE);if(soundSettings.getParent() instanceof ViewGroup)((ViewGroup)soundSettings.getParent()).removeView(soundSettings);if(reverbSettings.getParent() instanceof ViewGroup)((ViewGroup)reverbSettings.getParent()).removeView(reverbSettings);}
        presetDescription.setVisibility(View.VISIBLE);compactReviewSliders(reviewing);
    }
    private static String validLyricTextSize(String value){return "small".equals(value)||"large".equals(value)?value:"normal";}
    private void chooseLyricTextSize(String value,boolean save){
        lyricTextSize=validLyricTextSize(value);lyricWheel.setTextSizeChoice(lyricTextSize);refreshLyricTextSizes();
        if(state==State.RECORDING||state==State.PREROLL)setState(state);
        getSharedPreferences("karaoke_display",MODE_PRIVATE).edit().putString("lyricTextSize",lyricTextSize).apply();if(save)saveSession();
    }
    private void refreshLyricTextSizes(){
        String[] values={"small","normal","large"};for(int i=0;i<lyricSizeButtons.size();i++){Button b=lyricSizeButtons.get(i);boolean selected=lyricTextSize.equals(values[i]);b.setSelected(selected);b.setBackgroundTintList(ColorStateList.valueOf(selected?PINK:CARD));b.setTextColor(selected?BG:Color.WHITE);b.setContentDescription("가사 글자 크기 "+b.getText()+(selected?" 선택됨":""));}
    }
    private void compactReviewSliders(boolean reviewing){for(SeekBar bar:new SeekBar[]{voice,backing,size,echo,room,toneControl,effectStrength}){bar.setMinimumHeight(dp(reviewing?28:40));bar.setLayoutParams(new LinearLayout.LayoutParams(-1,dp(reviewing?28:40)));View label=((ViewGroup)bar.getParent()).getChildAt(((ViewGroup)bar.getParent()).indexOfChild(bar)-1);label.setPadding(0,dp(reviewing?5:12),0,0);if(bar==toneControl){label.setVisibility(reviewing?View.GONE:View.VISIBLE);bar.setVisibility(reviewing?View.GONE:View.VISIBLE);}}}
    private int[] settingsSnapshot(){return new int[]{echo.getProgress(),room.getProgress(),size.getProgress(),voice.getProgress(),backing.getProgress(),hear.getProgress(),noise.getProgress(),effectStrength.getProgress(),toneControl.getProgress()};}
    private void openSettings(){
        if(engine==null||state==State.LOADING||state==State.UPLOADING||state==State.STOPPING)return;if(settingsDialog!=null&&settingsDialog.isShowing())return;
        if(recordingPanel.getVisibility()==View.VISIBLE){openRecordingSettings();return;}
        int[] before=settingsSnapshot();String previousPreset=presetId;JSONObject previousCustom=customSettings;boolean previousAuto=autoSync.isChecked();boolean[] applied={false};
        android.app.Dialog dialog=new android.app.Dialog(this);settingsDialog=dialog;LinearLayout sheet=box();LinearLayout heading=new LinearLayout(this);TextView name=text("세부 설정",20,Color.WHITE);heading.addView(name,new LinearLayout.LayoutParams(0,-2,1));Button close=button("×",false);close.setContentDescription("세부 설정 닫기");close.setOnClickListener(v->dialog.dismiss());close.setBackground(null);close.setTextSize(24);close.setMinWidth(0);close.setMinimumWidth(0);close.setPadding(0,0,0,0);heading.setGravity(Gravity.CENTER_VERTICAL);heading.addView(close,new LinearLayout.LayoutParams(dp(48),dp(48)));sheet.addView(heading);
        LinearLayout tabs=new LinearLayout(this);Button sound=button("소리 조절",true),reverb=button("리버브",false);tabs.addView(sound,new LinearLayout.LayoutParams(0,-2,1));tabs.addView(reverb,new LinearLayout.LayoutParams(0,-2,1));styleSegment(tabs);reverb.setBackgroundTintList(ColorStateList.valueOf(CARD));sound.setBackgroundTintList(ColorStateList.valueOf(PINK));LinearLayout.LayoutParams tabParams=new LinearLayout.LayoutParams(-1,-2);tabParams.setMargins(0,dp(6),0,dp(10));sheet.addView(tabs,tabParams);ScrollView viewport=new ScrollView(this);LinearLayout body=new LinearLayout(this);body.setOrientation(LinearLayout.VERTICAL);viewport.addView(body);mountStudioSettings(false);attach(soundSettings,body);attach(reverbSettings,body);reverbSettings.setVisibility(View.GONE);soundSettings.setVisibility(View.VISIBLE);sheet.addView(viewport,new LinearLayout.LayoutParams(-1,Math.min(dp(470),(int)(getResources().getDisplayMetrics().heightPixels*.58))));
        View.OnClickListener switchTab=v->{boolean first=v==sound;soundSettings.setVisibility(first?View.VISIBLE:View.GONE);reverbSettings.setVisibility(first?View.GONE:View.VISIBLE);sound.setBackgroundTintList(ColorStateList.valueOf(first?PINK:CARD));sound.setTextColor(first?BG:Color.WHITE);reverb.setBackgroundTintList(ColorStateList.valueOf(first?CARD:PINK));reverb.setTextColor(first?Color.WHITE:BG);viewport.scrollTo(0,0);};sound.setOnClickListener(switchTab);reverb.setOnClickListener(switchTab);
        Button apply=button("적용하기",true);apply.setOnClickListener(v->{applied[0]=true;saveSession();dialog.dismiss();});sheet.addView(apply);dialog.setContentView(sheet);dialog.setOnDismissListener(d->{if(!applied[0]){updatingPreset=true;SeekBar[] bars={echo,room,size,voice,backing,hear,noise,effectStrength,toneControl};for(int i=0;i<bars.length;i++)bars[i].setProgress(before[i]);presetId=previousPreset;customSettings=previousCustom;autoSync.setChecked(previousAuto);updatingPreset=false;refreshPresets();applySettings();saveSession();}settingsDialog=null;soundSettings.setVisibility(View.VISIBLE);reverbSettings.setVisibility(View.VISIBLE);mountStudioSettings(postPanel.getVisibility()==View.VISIBLE);});dialog.show();Window window=dialog.getWindow();if(window!=null){window.setBackgroundDrawableResource(android.R.color.transparent);window.setLayout(getResources().getDisplayMetrics().widthPixels-dp(28),-2);window.setGravity(Gravity.BOTTOM);window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);window.setDimAmount(.65f);}
    }
    private void openRecordingSettings(){
        android.app.Dialog dialog=new android.app.Dialog(this);
        settingsDialog=dialog;
        LinearLayout sheet=box(), heading=new LinearLayout(this);
        heading.setGravity(Gravity.CENTER_VERTICAL);
        heading.addView(text("녹음 설정",20,Color.WHITE),new LinearLayout.LayoutParams(0,-2,1));
        Button close=button("×",false);
        close.setContentDescription("녹음 설정 닫기");
        close.setOnClickListener(v->dialog.dismiss());
        heading.addView(close,new LinearLayout.LayoutParams(dp(48),dp(48)));
        sheet.addView(heading);
        mountStudioSettings(false);

        LinearLayout audio=new LinearLayout(this), song=new LinearLayout(this);
        audio.setOrientation(LinearLayout.VERTICAL);
        song.setOrientation(LinearLayout.VERTICAL);
        attach(soundSettings,audio);
        View[] controls={monitor,routeLabel,findViewById(android.R.id.content).findViewWithTag("recording-key-options"),
            (View)((View)lyricSizeButtons.get(0).getParent()).getParent()};
        ViewGroup[] parents=new ViewGroup[controls.length];
        int[] positions=new int[controls.length];
        for(int i=0;i<controls.length;i++)if(controls[i]!=null){
            parents[i]=(ViewGroup)controls[i].getParent();
            positions[i]=parents[i]==null?0:parents[i].indexOfChild(controls[i]);
        }
        for(int i=0;i<controls.length;i++)if(controls[i]!=null)attach(controls[i],i<2?audio:song);
        LinearLayout body=new LinearLayout(this), tabs=new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        ScrollView viewport=new ScrollView(this);
        viewport.addView(body);
        View[] panels={audio,song,reverbSettings};
        String[] labels={"오디오","노래","공간 효과"};
        Button[] buttons=new Button[panels.length];
        for(int i=0;i<panels.length;i++){
            final int selected=i;
            attach(panels[i],body);
            panels[i].setVisibility(i==0?View.VISIBLE:View.GONE);
            buttons[i]=button(labels[i],i==0);
            buttons[i].setTextSize(13);
            tabs.addView(buttons[i],new LinearLayout.LayoutParams(0,-2,1));
            buttons[i].setOnClickListener(v->{
                for(int j=0;j<panels.length;j++){
                    boolean active=j==selected;
                    panels[j].setVisibility(active?View.VISIBLE:View.GONE);
                    buttons[j].setSelected(active);
                    buttons[j].setBackgroundTintList(ColorStateList.valueOf(active?PINK:CARD));
                    buttons[j].setTextColor(active?BG:Color.WHITE);
                }
                viewport.scrollTo(0,0);
            });
        }
        buttons[0].setSelected(true);
        sheet.addView(tabs);
        sheet.addView(viewport,new LinearLayout.LayoutParams(-1,Math.min(dp(470),(int)(getResources().getDisplayMetrics().heightPixels*.58))));
        dialog.setContentView(sheet);
        dialog.setOnDismissListener(d->{
            for(View child:controls)if(child!=null&&child.getParent() instanceof ViewGroup)((ViewGroup)child.getParent()).removeView(child);
            for(int i:new int[]{0,2,3,1})if(parents[i]!=null)parents[i].addView(controls[i],Math.min(positions[i],parents[i].getChildCount()));
            settingsDialog=null;
            soundSettings.setVisibility(View.VISIBLE);reverbSettings.setVisibility(View.VISIBLE);
            mountStudioSettings(postPanel.getVisibility()==View.VISIBLE);
            if(!destroyed){applySettings();saveSession();}
        });
        dialog.show();
        Window window=dialog.getWindow();
        if(window!=null){
            window.setBackgroundDrawableResource(android.R.color.transparent);
            window.setLayout(getResources().getDisplayMetrics().widthPixels-dp(28),-2);
            window.setGravity(Gravity.BOTTOM);window.setDimAmount(.65f);
        }
    }
    private void refreshWaveform(){long stamp=dry.lastModified()+dry.length();if(!hasTake||waveform==null||stamp==waveformStamp)return;waveformStamp=stamp;files.execute(()->{try{float[] peaks=TakeWaveformView.read(dry);ui.post(()->{if(!destroyed&&waveformStamp==stamp)waveform.peaks(peaks);});}catch(IOException ignored){}});}
    private void loadArtwork(JSONObject song){if(!song.optBoolean("has_cover"))return;String path="/media/"+trackId+"/cover?v="+song.optString("cover_version","original");files.execute(()->{try{File art=new File(directory,"cover-image");api.download(path,art);android.graphics.BitmapFactory.Options options=new android.graphics.BitmapFactory.Options();options.inSampleSize=2;android.graphics.Bitmap image=android.graphics.BitmapFactory.decodeFile(art.getAbsolutePath(),options);ui.post(()->{if(!destroyed&&image!=null)songArt.setImageBitmap(image);});}catch(Exception ignored){}});}
    private Bitmap loadListeningCover(JSONObject source,boolean snapshot)throws Exception{
        String art=source.isNull("artwork_id")?"":source.optString("artwork_id");
        if(!art.isEmpty()&&!art.matches("[\\w-]{1,80}"))throw new IOException("작품의 커버사진을 다시 확인해 주세요.");
        if(art.isEmpty()){
            if(!snapshot)return null;
            try(InputStream input=getResources().openRawResource(R.drawable.listening_cover)){return WorkListeningPhoto.store(input,listeningCover);}
        }
        byte[] bytes=api.coverBytes("/media/"+art+"/cover?v="+android.net.Uri.encode(source.optString("cover_version","original")));
        if(snapshot)return WorkListeningPhoto.store(new ByteArrayInputStream(bytes),listeningCover);
        // Cache the source separately so a restored solo draft can still inherit its artwork.
        return WorkListeningPhoto.store(new ByteArrayInputStream(bytes),new File(directory,"source-listening-cover.webp"));
    }

    private void restoreDefaultListeningCover(){
        if(listeningPhoto!=null)return;
        files.execute(()->{
            try{
                File cached=new File(directory,"source-listening-cover.webp");
                Bitmap photo=cached.isFile()?BitmapFactory.decodeFile(cached.getAbsolutePath()):null;
                if(photo==null){
                    File original=new File(directory,"cover-image");
                    if(original.isFile())photo=BitmapFactory.decodeFile(original.getAbsolutePath());
                    if(photo==null)photo=loadListeningCover(api.json("/api/karaoke/"+trackId,"GET",null).getJSONObject("track"),false);
                }
                final Bitmap restored=photo;
                ui.post(()->{
                    if(!destroyed&&restored!=null&&listeningPhoto==null&&!listeningCover.isFile()){
                        listeningPhoto=restored;refreshListeningArtwork();
                    }
                });
            }catch(Exception ignored){ /* Offline drafts can use the built-in cover until the original is available. */ }
        });
    }

    private void showPublication(boolean open){
        recorderHeading.setText(open?"게시 설정":"녹음 편집");
        for(int i=0;i<postPanel.getChildCount();i++){
            View child=postPanel.getChildAt(i);
            if(child!=reviewFields)child.setVisibility(open?View.GONE:View.VISIBLE);
        }
        for(int i=0;i<reviewFields.getChildCount();i++){
            View child=reviewFields.getChildAt(i);
            child.setVisibility((child==publicationFields)==open?View.VISIBLE:View.GONE);
        }
        refreshListeningArtwork();updateListeningTransport(cursor);
        scroll.post(()->scroll.smoothScrollTo(0,postPanel.getTop()));
    }
    private View listeningSettings(){
        LinearLayout section=new LinearLayout(this);section.setOrientation(LinearLayout.VERTICAL);
        LinearLayout heading=new LinearLayout(this);heading.setGravity(Gravity.CENTER_VERTICAL);
        heading.setPadding(0,0,0,dp(14));
        publicationThumb=new ImageView(this);publicationThumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
        heading.addView(publicationThumb,new LinearLayout.LayoutParams(dp(38),dp(38)));
        LinearLayout metadata=new LinearLayout(this);metadata.setGravity(Gravity.CENTER_VERTICAL);
        metadata.setPadding(dp(8),0,dp(6),0);
        publicationTitle=text("",17,Color.WHITE);publicationTitle.setMaxLines(2);
        publicationTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        publicationTitle.setTypeface(null,Typeface.BOLD);
        metadata.addView(publicationTitle,new LinearLayout.LayoutParams(-2,-2));
        TextView kind=text(coverMode.equals("duet")?"듀엣":"솔로 커버",11,0xffc8beec);
        kind.setSingleLine(true);kind.setPadding(dp(5),0,0,0);
        int badgeWidth=(int)Math.ceil(kind.getPaint().measureText(kind.getText().toString()))+kind.getPaddingLeft()+dp(2);
        metadata.addView(kind,new LinearLayout.LayoutParams(badgeWidth,-2));
        metadata.addOnLayoutChangeListener((view,l,t,r,b,ol,ot,or,ob)->{
            int available=r-l-metadata.getPaddingLeft()-metadata.getPaddingRight()-kind.getMeasuredWidth();
            if(available>0&&publicationTitle.getMaxWidth()!=available)publicationTitle.setMaxWidth(available);
        });
        heading.addView(metadata,new LinearLayout.LayoutParams(0,-2,1));
        LinearLayout recorded=new LinearLayout(this);recorded.setOrientation(LinearLayout.VERTICAL);recorded.setGravity(Gravity.END);
        recorded.addView(text("녹음 길이",10,MUTED));publicationLength=text("0:00",15,Color.WHITE);
        recorded.addView(publicationLength);heading.addView(recorded);section.addView(heading);
        int size=Math.min(dp(420),getResources().getDisplayMetrics().widthPixels-dp(42));
        FrameLayout stage=new FrameLayout(this);
        listeningArtwork=new WorkListeningArtwork(this);listeningArtwork.setTag("recording-listening-preview");
        stage.addView(listeningArtwork,new FrameLayout.LayoutParams(-1,-1));
        sceneStage=new ScenePhotoStage(this);stage.addView(sceneStage,new FrameLayout.LayoutParams(-1,-1));
        listeningControls=new WorkListeningControls(this);
        listeningControls.bind(()->{if(state==State.PLAYING)previewPause.performClick();else preview.performClick();},
                new WorkListeningControls.SeekListener(){
                    public void begin(){if(engine!=null)beginScrub();}
                    public void move(long millis){if(engine!=null)previewScrub(millis/1000.0);}
                    public void end(long millis){if(engine!=null)endScrub(millis/1000.0);}
                });
        stage.addView(listeningControls,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
        section.addView(text("미리보기",16,Color.WHITE));
        section.addView(stage,new LinearLayout.LayoutParams(-1,size));
        stage.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            if(r-l>0&&v.getLayoutParams().height!=r-l){v.getLayoutParams().height=r-l;v.requestLayout();}
        });
        section.addView(text("작품 커버사진",15,Color.WHITE));
        LinearLayout photoRow=new LinearLayout(this);photoRow.setGravity(Gravity.CENTER_VERTICAL);
        listeningThumb=new ImageView(this);listeningThumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
        photoRow.addView(listeningThumb,new LinearLayout.LayoutParams(dp(48),dp(48)));
        LinearLayout photoActions=new LinearLayout(this);photoActions.setOrientation(LinearLayout.VERTICAL);photoActions.setPadding(dp(9),0,0,0);
        Button pick=compactButton("커버사진 변경",false);
        pick.setOnClickListener(v->{if(state!=State.UPLOADING&&!checkingListeningPhoto)listeningPhotoPicker.launch(new String[]{"image/jpeg","image/png","image/webp"});});
        photoActions.addView(pick);photoActions.addView(text("JPG · PNG · WebP · 최대 5MB",12,MUTED));
        photoRow.addView(photoActions);section.addView(photoRow);section.addView(text("감상 화면 템플릿",15,Color.WHITE));
        HorizontalScrollView scroller=new HorizontalScrollView(this);scroller.setHorizontalScrollBarEnabled(false);
        LinearLayout choices=new LinearLayout(this);
        String[] keys={WorkListeningArtwork.BASIC,WorkListeningArtwork.TURNTABLE,WorkListeningArtwork.PROJECTOR,ScenePhotoStage.TEMPLATE};
        String[] labels={"기본","턴테이블","영사기","장면전환"};
        int[] thumbnails={R.drawable.listening_cover_thumb,R.drawable.listening_turntable_thumb,R.drawable.listening_projector_thumb,R.drawable.listening_scene_thumb};
        for(int i=0;i<keys.length;i++){
            final String key=keys[i];Button choice=compactButton(labels[i],false);choice.setTag(key);
            android.graphics.drawable.Drawable thumb=ContextCompat.getDrawable(this,thumbnails[i]);if(thumb!=null)thumb.setBounds(0,0,dp(66),dp(66));
            choice.setCompoundDrawables(null,thumb,null,null);choice.setPadding(dp(4),dp(4),dp(4),dp(4));choice.setTextSize(11);
            choice.setOnClickListener(v->{if(state!=State.UPLOADING){listeningTemplate=key;refreshListeningArtwork();saveSession();}});
            FrameLayout tile=new FrameLayout(this);tile.addView(choice,new FrameLayout.LayoutParams(-1,-1));
            TextView check=text("✓",12,Color.BLACK);check.setGravity(Gravity.CENTER);check.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            android.graphics.drawable.GradientDrawable badge=new android.graphics.drawable.GradientDrawable();
            badge.setShape(android.graphics.drawable.GradientDrawable.OVAL);badge.setColor(0xff8eddd2);check.setBackground(badge);
            FrameLayout.LayoutParams corner=new FrameLayout.LayoutParams(dp(16),dp(16),Gravity.TOP|Gravity.END);
            corner.setMargins(0,dp(6),dp(6),0);tile.addView(check,corner);
            LinearLayout.LayoutParams card=new LinearLayout.LayoutParams(dp(76),dp(96));card.setMargins(0,dp(5),dp(8),dp(5));choices.addView(tile,card);
            listeningChoices.add(choice);
        }
        scroller.addView(choices);section.addView(scroller);
        sceneEditor=new ScenePhotoEditor(this);section.addView(sceneEditor);
        refreshListeningArtwork();return section;
    }
    private void refreshListeningArtwork(){
        if(listeningArtwork==null)return;
        boolean scenes=ScenePhotoStage.TEMPLATE.equals(listeningTemplate);
        listeningArtwork.setVisibility(scenes?View.GONE:View.VISIBLE);sceneStage.setVisibility(scenes?View.VISIBLE:View.GONE);
        sceneEditor.setVisibility(scenes?View.VISIBLE:View.GONE);
        if(scenes){
            sceneStage.show(scenePhotos,listeningPhoto,selectedScene);
            sceneEditor.show(scenePhotos,selectedScene,state!=State.UPLOADING&&!checkingListeningPhoto,new ScenePhotoEditor.Listener(){
                public void pick(int index){replaceScene=index;scenePicker.launch(new String[]{"image/jpeg","image/png","image/webp"});}
                public void change(JSONArray photos,int index){scenePhotos=photos;selectedScene=index;refreshListeningArtwork();saveSession();}
                public void preview(int index){selectedScene=index;refreshListeningArtwork();}
                public void cropping(boolean busy){if(busy && state==State.PLAYING)previewPause.performClick();checkingListeningPhoto=busy;refreshListeningArtwork();}
            });
        }else listeningArtwork.show(listeningTemplate,listeningPhoto);
        if(listeningPhoto==null)listeningThumb.setImageResource(R.drawable.listening_cover);else listeningThumb.setImageBitmap(listeningPhoto);
        if(listeningPhoto==null)publicationThumb.setImageResource(R.drawable.listening_cover);else publicationThumb.setImageBitmap(listeningPhoto);
        String selected=WorkListeningArtwork.isTemplate(listeningTemplate)?listeningTemplate:WorkListeningArtwork.BASIC;
        for(Button button:listeningChoices){
            boolean on=selected.equals(button.getTag());button.setSelected(on);
            android.graphics.drawable.GradientDrawable surface=new android.graphics.drawable.GradientDrawable();
            surface.setColor(CARD);surface.setCornerRadius(dp(8));surface.setStroke(dp(1),on?0xff8eddd2:0xff354153);
            button.setBackgroundTintList(null);button.setBackground(surface);
            ((FrameLayout)button.getParent()).getChildAt(1).setVisibility(on?View.VISIBLE:View.GONE);
        }
    }
    private void updateListeningTransport(double seconds){
        if(listeningArtwork==null||engine==null||publicationFields.getVisibility()!=View.VISIBLE)return;
        double length=displayDuration();
        String lengthLabel=time(length);
        if(!lengthLabel.contentEquals(publicationLength.getText()))publicationLength.setText(lengthLabel);
        boolean playing=state==State.PLAYING;
        if(ScenePhotoStage.TEMPLATE.equals(listeningTemplate))sceneStage.playback((long)(seconds*1000),playing);
        else listeningArtwork.playback((long)(seconds*1000),playing);
        String caption="";
        if(words!=null&&engine!=null)for(int i=0;i<words.length();i++){
            JSONObject line=words.optJSONObject(i);
            if(line==null||seconds<line.optDouble("s"))break;
            JSONArray tokens=line.optJSONArray("w");
            JSONObject last=tokens==null?null:tokens.optJSONObject(tokens.length()-1);
            if(last!=null&&seconds<=last.optDouble("e",length)){
                java.util.ArrayList<String> text=new java.util.ArrayList<>();
                for(int j=0;j<tokens.length();j++){JSONObject word=tokens.optJSONObject(j);if(word!=null)text.add(word.optString("t"));}
                caption=String.join(" ",text);
            }else caption="";
        }
        listeningControls.show((long)(seconds*1000),(long)(length*1000),playing,caption,state!=State.UPLOADING);
    }

    private void requestRecord(){
        if(state!=State.READY&&state!=State.REVIEW&&state!=State.PAUSED)return;
        if(!validateDuetParts())return;
        if(ContextCompat.checkSelfPermission(this,Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)beginCountdown();else microphone.launch(Manifest.permission.RECORD_AUDIO);
    }
    private void beginCountdown(){if(!foreground||engine==null)return;if(cursor>=3){startRecording();return;}setState(State.COUNTDOWN);countdown(3,++countdownId);}
    private void countdown(int n,int id){
        if(state!=State.COUNTDOWN||!foreground||id!=countdownId)return;
        // Near the top of the song only the backing that exists before the line can play under the count.
        if(n>0&&cursor>0&&n<=Math.ceil(cursor)){startRecording();return;}
        if(n>0){showCountdown(n);message(n+" · 준비하세요");ui.postDelayed(()->countdown(n-1,id),1000);return;}
        startRecording();
    }
    private void startRecording(){
        try{reviewPosition=false;AudioDeviceInfo route=engine.headphones();if(route!=null&&!KaraokeEngine.bluetooth(route)&&!monitorOptOut)setMonitor(true);engine.setMonitor(monitor.isChecked());engine.punchIn(cursor);draftId=null;uploadComplete=false;setState(cursor>0?State.PREROLL:State.RECORDING);message(cursor>0?"반주를 먼저 듣고 선택한 가사부터 녹음을 시작해요.":"녹음 중 · 가사를 밀면 그 구간부터 다시 불러요.");}
        catch(Exception e){setState(hasTake?State.REVIEW:State.READY);message(friendly(e));}
    }
    private void playTake(){try{reviewPosition=true;engine.start(false,cursor<(engine.fullLengthMix?engine.duration():dry.length()/2.0/PcmFiles.RATE)?cursor:0);setState(State.PLAYING);message("녹음 들어보기 · 가사를 밀어도 재생이 이어져요.");}catch(Exception e){message(friendly(e));}}
    private void audioFinished(boolean recorded,String error){
        if(destroyed)return;
        hasTake=dry.length()>PcmFiles.RATE/5;
        if(audioSettling){audioSettling=false;if(error!=null){resumeAfterScrub=false;resumePlaybackAfterScrub=false;resumeGuideAfterScrub=false;message(error);}if(!lyricScrubbing&&pendingSeek!=null)finishScrub();return;}
        if(recorded){if(!pauseRequested)returnToRecording=false;refreshVocalGuide();cursor=dry.length()/2.0/PcmFiles.RATE;syncResult.setText(engine.autoSync?(engine.measuredDelay?"기기 측정 "+engine.lastDelayMs+"ms 보정 완료":"기기 시간을 측정할 수 없어 기본 80ms를 적용했어요. 들어보고 조절해주세요."):"자동 보정 꺼짐 · 들어보며 목소리 위치를 조절해주세요.");}
        if(exitAfterAudio){exitAfterAudio=false;saveSession(this::finish);return;}
        if(guideThenRecord){guideThenRecord=false;cursor=guideStart;setState(hasTake?State.REVIEW:State.READY);record.performClick();return;}
        setMonitor(false);setState(hasTake?(pauseRequested?State.PAUSED:State.REVIEW):State.READY);saveSession();
        message(error!=null?error:pauseRequested?"일시정지했어요. 이어 부르기를 누르면 같은 위치부터 시작해요.":hasTake?"녹음한 "+time(dry.length()/2.0/PcmFiles.RATE)+"까지만 저장돼요. 들어보고 싱크를 조절해주세요.":"가사를 골라 선택한 위치부터 불러보세요.");pauseRequested=false;drawLyrics(cursor);
    }
    private void setState(State nextState){
        state=nextState;updateKeyControls();if(countdownBadge!=null&&state!=State.COUNTDOWN&&state!=State.PREROLL)countdownBadge.setVisibility(View.GONE);boolean recording=state==State.RECORDING||state==State.PREROLL,playing=state==State.PLAYING,guiding=state==State.GUIDE;
        boolean busy=state==State.LOADING||state==State.UPLOADING||state==State.STOPPING||state==State.SEEKING,active=recording||playing||guiding||state==State.COUNTDOWN;
        if(soloMode!=null){soloMode.setEnabled(!busy&&!active);duetMode.setEnabled(!busy&&!active);}
        if(editParts!=null)editParts.setEnabled(!busy&&!active);
        record.setVisibility(View.VISIBLE);record.setEnabled(!busy&&(!active||recording||guiding));record.setText(recording?"일시정지":state==State.COUNTDOWN?"녹음 준비":state==State.PAUSED?"이어 부르기":hasTake?"여기부터 부르기":"녹음 시작");record.setContentDescription(record.getText());((TransportButton)record).setRecordingActive(recording);
        pause.setVisibility(View.VISIBLE);pause.setEnabled(recording&&!busy);pause.setContentDescription("녹음 일시정지");
        restart.setEnabled(!busy&&(recording||!active));
        stop.setVisibility(View.VISIBLE);stop.setEnabled((active||hasTake)&&!busy);stop.setText(playing?"멈춤":guiding?"멈춤":state==State.COUNTDOWN?"취소":"완료");stop.setContentDescription(playing?"녹음 다시 듣기 멈추기":guiding?"원곡 가이드 멈추기":state==State.COUNTDOWN?"녹음 시작 취소":"녹음 완료 후 효과 편집");
        preview.setVisibility(View.VISIBLE);preview.setEnabled(hasTake&&!busy&&!active);previewPause.setEnabled(playing);
        boolean reviewing=hasTake&&!returnToRecording&&(state==State.REVIEW||state==State.PAUSED||playing);
        stop.setVisibility(reviewing?View.INVISIBLE:View.VISIBLE);
        if(recordingPanel!=null){recordingPanel.setVisibility(reviewing?View.GONE:View.VISIBLE);postPanel.setVisibility(reviewing?View.VISIBLE:View.GONE);bottomControls.setVisibility(reviewing?View.GONE:View.VISIBLE);mountStudioSettings(reviewing);View back=recordingPanel.findViewWithTag("back-to-review");if(back!=null)back.setVisibility(hasTake&&!active?View.VISIBLE:View.GONE);preview.setVisibility(playing?View.GONE:View.VISIBLE);previewPause.setVisibility(playing?View.VISIBLE:View.GONE);if(reviewing&&!busy)refreshWaveform();}
        syncFields.setVisibility(reviewing?View.VISIBLE:View.GONE);offset.setEnabled(reviewing);
        for(Button b:new Button[]{slower,resetSync,faster})b.setEnabled(reviewing);
        reviewFields.setVisibility(reviewing?View.VISIBLE:View.GONE);
        upload.setEnabled(state==State.REVIEW||state==State.PAUSED);description.setEnabled(!busy);ownVoice.setEnabled(!busy);rights.setEnabled(!busy);
        for(SeekBar bar:new SeekBar[]{echo,room,size,voice,backing,hear,noise,effectStrength,toneControl})bar.setEnabled(!busy);
        customButton.setEnabled(!busy);customMore.setEnabled(!busy);for(Button b:presetButtons)b.setEnabled(!busy);for(Button b:noiseButtons)b.setEnabled(!busy);effectStrength.setEnabled(!busy&&!presetId.equals("original")&&!presetId.equals("custom"));
        boolean canSeek=state!=State.LOADING&&state!=State.UPLOADING&&state!=State.STOPPING;
        pickLine.setEnabled(canSeek);timeline.setEnabled(canSeek);lyricWheel.allowSeek(canSeek);
        guide.setEnabled(!busy&&!recording&&!playing&&state!=State.COUNTDOWN);guide.setText(guiding?"미리듣기 멈춤":duetParent.isEmpty()?"원곡 가이드 듣기":"상대 파트 미리듣기");autoSync.setEnabled(!busy&&!active);
        monitor.setEnabled(!busy&&!playing&&!guiding);if(recording||playing||guiding)getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if(monitorControl!=null){monitorControl.setEnabled(monitor.isEnabled());monitorControl.setSelected(monitor.isChecked());settingsControl.setEnabled(!busy);}
        if(songCard!=null&&(recording||state==State.PREROLL))songCard.setVisibility(View.GONE);
        status.setMaxLines(recording?1:2);
        status.setEllipsize(recording?android.text.TextUtils.TruncateAt.END:null);
        if(recording)scroll.post(()->{
            // Large wrapped duet lyrics need more room, bounded by the actual screen above the controls.
            int desired=dp(lyricTextSize.equals("large")?500:410);
            int height=Math.min(desired,Math.max(dp(240),scroll.getHeight()-dp(24)));
            ViewGroup.LayoutParams params=lyricWheel.getLayoutParams();
            if(params.height!=height){params.height=height;lyricWheel.setLayoutParams(params);}
            scroll.postOnAnimation(this::scrollRecordingLyricsIntoView);
        });
    }
    private void scrollRecordingLyricsIntoView(){
        if(state==State.RECORDING||state==State.PREROLL){
            int top=lyricWheel.getTop();ViewParent parent=lyricWheel.getParent();
            while(parent instanceof View && parent!=content){top+=((View)parent).getTop();parent=parent.getParent();}
            scroll.smoothScrollTo(0,Math.max(0,top-dp(12)));
        }
    }
    private void pauseTake(){if(engine==null)return;returnToRecording=true;pauseRequested=true;setState(State.STOPPING);engine.stop();}
    private void selectPosition(double seconds){
        beginScrub();endScrub(seconds);
    }
    private void beginScrub(){
        if(engine==null||state==State.LOADING||state==State.UPLOADING||state==State.STOPPING)return;
        if(state==State.SEEKING){lyricScrubbing=true;pendingSeek=null;return;}
        lyricScrubbing=true;pendingSeek=null;resumeAfterScrub=state==State.RECORDING||state==State.PREROLL;resumePlaybackAfterScrub=state==State.PLAYING;resumeGuideAfterScrub=state==State.GUIDE;reviewPosition=resumePlaybackAfterScrub;guideThenRecord=false;countdownId++;
        boolean active=resumeAfterScrub||resumePlaybackAfterScrub||resumeGuideAfterScrub;setState(State.SEEKING);
        if(active){audioSettling=true;engine.stop();}
    }
    private void previewScrub(double seconds){if(engine==null)return;cursor=Math.max(0,Math.min((resumePlaybackAfterScrub&&!engine.fullLengthMix?Math.min(engine.duration(),dry.length()/2.0/PcmFiles.RATE):engine.duration())-.1,seconds));clock.setText(time(cursor)+" / "+time(displayDuration()));message(time(cursor)+" · 손을 놓으면 이 위치로 이동해요.");}
    private void endScrub(double seconds){if(engine==null)return;previewScrub(seconds);lyricScrubbing=false;pendingSeek=cursor;if(!audioSettling)finishScrub();}
    private void cancelScrub(){resumeAfterScrub=false;resumePlaybackAfterScrub=false;resumeGuideAfterScrub=false;endScrub(cursor);}
    private void finishScrub(){
        pendingSeek=null;setState(hasTake?State.REVIEW:State.READY);drawLyrics(cursor);saveSession();
        boolean recordAgain=resumeAfterScrub,playAgain=resumePlaybackAfterScrub,guideAgain=resumeGuideAfterScrub;resumeAfterScrub=false;resumePlaybackAfterScrub=false;resumeGuideAfterScrub=false;
        if(foreground){if(recordAgain){startRecording();return;}if(playAgain){playTake();return;}if(guideAgain){startGuide();return;}}
        message(time(cursor)+"부터 부를 수 있어요. 앞부분은 보존하고 이 위치 뒤를 다시 녹음해요.");
    }
    private double displayDuration(){if(engine==null)return 0;return hasTake&&(reviewPosition||state==State.REVIEW||state==State.PAUSED||state==State.PLAYING)?(engine.fullLengthMix?engine.duration():Math.min(engine.duration(),dry.length()/2.0/PcmFiles.RATE)):engine.duration();}
    private void chooseLine(){
        if(words.length()==0){message("싱크 가사가 없어요. 노래 위치 막대로 시작할 곳을 골라주세요.");return;}
        String[] labels=new String[words.length()];for(int i=0;i<labels.length;i++)labels[i]=time(words.optJSONObject(i).optDouble("s"))+"  "+lineText(i);
        new AlertDialog.Builder(this).setTitle("위아래로 넘겨 부를 가사를 골라주세요").setItems(labels,(d,index)->selectPosition(words.optJSONObject(index).optDouble("s"))).setNegativeButton("닫기",null).show();
    }
    private void startGuide(){
        if(engine==null)return;reviewPosition=false;guideStart=cursor;
        if(!duetParent.isEmpty()){
            // The duet API's mr is the published first singer's mix, cached in this invitation's directory.
            try{engine.guide(baseMr,guideStart);setState(State.GUIDE);message("상대 파트 미리듣기 중");}
            catch(IOException e){setState(hasTake?State.PAUSED:State.READY);message(friendly(e));}
            return;
        }
        setState(State.LOADING);message("원곡 가이드를 준비하고 있어요…");
        files.execute(()->{try{if(original.length()==0){api.download("/media/"+trackId+"/stream",original);BackingDecoder.frames(original);}
            ui.post(()->{if(destroyed)return;try{if(!foreground){setState(hasTake?State.REVIEW:State.READY);return;}engine.guide(original,guideStart);setState(State.GUIDE);message("원곡을 듣고 ‘이 구간 부르기’를 누르면 선택한 위치부터 녹음해요.");}catch(Exception e){setState(hasTake?State.REVIEW:State.READY);message(friendly(e));}});
        }catch(Exception e){original.delete();ui.post(()->{if(!destroyed){setState(hasTake?State.REVIEW:State.READY);message(friendly(e));}});}});
    }
    private void checkPremiumExport(){
        message("Premium 이용권을 확인하고 있어요…");files.execute(()->{try{JSONObject me=api.json("/api/me","GET",null);boolean premium=me.optJSONObject("membership")!=null&&"premium".equals(me.getJSONObject("membership").optString("plan"));ui.post(()->{if(destroyed)return;if(premium&&(state==State.REVIEW||state==State.PAUSED))saveAudio.launch("AIFECT-cover-"+System.currentTimeMillis()+".mp3");else message("커버 파일 저장은 Premium 이용권이 필요해요. 임시저장과 공개는 무료로 이용할 수 있어요.");});}catch(Exception e){ui.post(()->{if(!destroyed)message(friendly(e));});}});
    }
    private void changeMode(String mode){
        if(!duetParent.isEmpty()||mode.equals(coverMode)||state==State.LOADING||state==State.UPLOADING||state==State.RECORDING||state==State.PREROLL||state==State.STOPPING||state==State.COUNTDOWN||state==State.PLAYING||state==State.GUIDE||state==State.SEEKING)return;
        saveSession();keepDraft=true;
        startActivity(new Intent(getIntent()).putExtra("coverMode",mode).putExtra("duetPart",mode.equals("duet")?"male":"").putExtra("duetParentId",""));finish();
    }
    private void saveSession(){saveSession(null);}
    private void saveSession(Runnable onSaved){
        persistEffects();
        if(sessionFile==null||engine==null)return;if(presetId.equals("custom"))rememberCustom();
        try{JSONObject data=new JSONObject().put("trackId",trackId).put("coverMode",coverMode).put("duetPart",duetPart).put("duetParent",duetParent).put("cursor",cursor).put("offset",offset.getProgress()+syncMinimum+300).put("echo",echo.getProgress()).put("room",room.getProgress()).put("roomScaleVersion",2).put("customSettings",customSettings).put("preset",presetId).put("strength",effectStrength.getProgress()).put("tone",toneAmount).put("size",size.getProgress()).put("voice",voice.getProgress()).put("backing",backing.getProgress()).put("automatic",autoSync.isChecked()).put("noise",noise.getProgress()).put("description",description.getText().toString()).put("listeningTemplate",listeningTemplate).put("scenePhotos",scenePhotos).put("title",title.getText().toString()).put("words",words).put("duetGuide",duetGuide);
            data.put("inputGain",inputGain==null?100:inputGain.getProgress()).put("keySemitones",appliedKey).put("hear",hear.getProgress()).put("lyricTextSize",lyricTextSize).put("submissionId",draftId==null?JSONObject.NULL:draftId).put("publicationKind",publicationKind);
            String snapshot=data.toString();
            draftWrites.execute(()->{
                try{
                    if(!snapshot.equals(lastWrittenSession)){
                        android.util.AtomicFile file=new android.util.AtomicFile(sessionFile);
                        FileOutputStream out=file.startWrite();
                        try{out.write(snapshot.getBytes(java.nio.charset.StandardCharsets.UTF_8));file.finishWrite(out);}
                        catch(Exception e){file.failWrite(out);throw e;}
                        lastWrittenSession=snapshot;
                    }
                    if(onSaved!=null)ui.post(()->{if(!destroyed)onSaved.run();});
                }catch(Exception e){ui.post(()->{if(!destroyed)message("기기에 초안을 저장하지 못했어요. 저장 공간을 확인하고 다시 시도해주세요.");});}
            });
        }catch(Exception e){message("초안 정보를 저장하지 못했어요. 다시 시도해주세요.");}
    }
    private void restoreSession(){
        updatingPreset=true;try{JSONObject data=new JSONObject(new String(java.nio.file.Files.readAllBytes(sessionFile.toPath()),java.nio.charset.StandardCharsets.UTF_8));String submission=data.optString("submissionId","");draftId=submission.matches("[\\w-]{1,80}")?submission:null;publicationKind=data.optString("publicationKind","");chooseLyricTextSize(data.optString("lyricTextSize",lyricTextSize),false);if(duetParent.isEmpty()&&data.optJSONObject("duetGuide")!=null)duetGuide=data.optJSONObject("duetGuide");presetId=VocalPreset.index(data.optString("preset"))>=0?data.optString("preset"):"custom";if(customSettings==null)customSettings=data.optJSONObject("customSettings");toneAmount=(float)data.optDouble("tone",0);toneControl.setProgress(Math.round(toneAmount*100)+100);effectStrength.setProgress(data.optInt("strength",50));cursor=Math.min(engine.duration(),data.optDouble("cursor",dry.length()/2.0/PcmFiles.RATE));if(inputGain!=null)inputGain.setProgress(data.optInt("inputGain",100));int savedSync=data.optInt("offset",300)-300;syncMinimum=Math.min(-200,savedSync);offset.setMax(Math.max(200,savedSync)-syncMinimum);offset.setProgress(savedSync-syncMinimum);if(syncLeft!=null){syncLeft.setText(syncMinimum+"ms");syncRight.setText("+"+(offset.getMax()+syncMinimum)+"ms");}echo.setProgress(data.optInt("echo",18));room.setProgress(RoomReverb.restorePercent(data.optInt("room",16),data.optInt("roomScaleVersion",1)));size.setProgress(data.optInt("size",50));hear.setProgress(data.optInt("hear",100));voice.setProgress(data.optInt("voice",100));backing.setProgress(data.optInt("backing",80));autoSync.setChecked(data.optBoolean("automatic",true));noise.setProgress(data.optInt("noise",0));description.setText(data.optString("description"));listeningTemplate=data.optString("listeningTemplate",listeningTemplate);if(data.has("scenePhotos"))scenePhotos=data.getJSONArray("scenePhotos");refreshListeningArtwork();}catch(Exception ignored){cursor=dry.length()/2.0/PcmFiles.RATE;}finally{updatingPreset=false;refreshPresets();applySettings();}
    }
    private void selectPreset(String id,int amount){
        if(presetId.equals("custom"))rememberCustom();
        if(id.equals("custom")){if(customSettings==null)rememberCustom();updatingPreset=true;presetId="custom";echo.setProgress(customSettings.optInt("echo",echo.getProgress()));room.setProgress(customSettings.optInt("room",room.getProgress()));size.setProgress(customSettings.optInt("size",size.getProgress()));toneControl.setProgress(customSettings.has("tone")?customSettings.optInt("tone")+(customSettings.optInt("toneScaleVersion",1)<2?100:0):toneControl.getProgress());noise.setProgress(customSettings.optInt("noise",noise.getProgress()));updatingPreset=false;refreshPresets();applySettings();persistEffects();return;}
        updatingPreset=true;presetId=id;effectStrength.setProgress(amount);float[] values=VocalPreset.values(id,amount/100f);echo.setProgress(Math.round(values[0]*100));room.setProgress(Math.round(values[1]*100));size.setProgress(Math.round(values[2]*100));toneAmount=values[3];toneControl.setProgress(Math.round(toneAmount*100)+100);updatingPreset=false;refreshPresets();applySettings();persistEffects();
    }
    private void rememberCustom(){try{customSettings=new JSONObject().put("echo",echo.getProgress()).put("room",room.getProgress()).put("size",size.getProgress()).put("tone",toneControl.getProgress()).put("toneScaleVersion",2).put("noise",noise.getProgress());}catch(Exception ignored){}}
    private void refreshPresets(){
        if(effectStrength==null||noise==null)return;int selected=VocalPreset.index(presetId);
        for(int i=0;i<presetButtons.size();i++){Button b=presetButtons.get(i);boolean on=i==selected;b.setSelected(on);b.setBackgroundTintList(ColorStateList.valueOf(on?PINK:CARD));b.setTextColor(on?BG:Color.WHITE);b.setContentDescription(VocalPreset.NAMES[i]+(on?" 선택됨":""));}
        for(Button b:noiseButtons){boolean on=(int)b.getTag()==noise.getProgress();b.setSelected(on);b.setBackgroundTintList(ColorStateList.valueOf(on?PINK:CARD));b.setTextColor(on?BG:Color.WHITE);}
        boolean custom=presetId.equals("custom");effectStrength.setVisibility(custom?View.GONE:View.VISIBLE);LinearLayout strengthParent=(LinearLayout)effectStrength.getParent();strengthParent.getChildAt(strengthParent.indexOfChild(effectStrength)-1).setVisibility(custom?View.GONE:View.VISIBLE);customButton.setSelected(custom);customButton.setBackgroundTintList(ColorStateList.valueOf(custom?PINK:CARD));customButton.setTextColor(custom?BG:Color.WHITE);customButton.setContentDescription(custom?"사용자 설정 선택됨":"사용자 설정");customDetails.setVisibility(custom?View.VISIBLE:View.GONE);customMore.setText(custom?"사용자 설정 접기":"사용자 설정 직접 편집");
        presetDescription.setText(selected<0?"사용자 설정 · 직접 조절한 효과를 사용하고 있어요.":VocalPreset.DESCRIPTIONS[selected]);effectStrength.setEnabled(selected>0);
    }
    private void applySettings(){
        if(updatingPreset||engine==null||offset==null||noise==null||backing==null)return;
        float e=echo.getProgress()/100f,r=room.getProgress()/100f,z=size.getProgress()/100f;if(presetId.equals("custom"))toneAmount=(toneControl.getProgress()-100)/100f;
        if(VocalPreset.index(presetId)>=0){float[] values=VocalPreset.values(presetId,effectStrength.getProgress()/100f);e=values[0];r=values[1];z=values[2];toneAmount=values[3];}
        if(inputGain!=null)engine.inputGain=inputGain.getProgress()/100f;
        if(syncValue!=null)syncValue.setText((offset.getProgress()+syncMinimum)+"ms");engine.settings=new VocalEffects.Settings(e,r,z,voice.getProgress()/100f,backing.getProgress()/100f,hear.getProgress()/100f,offset.getProgress()+syncMinimum,noise.getProgress(),toneAmount);
    }
    private static JSONArray activityJson(double[][] ranges)throws JSONException{JSONArray result=new JSONArray();for(double[] r:ranges)result.put(new JSONObject().put("s",r[0]).put("e",r[1]));return result;}
    private void refreshVocalGuide(){
        if(!coverMode.equals("duet")||!duetParent.isEmpty()||duetGuide==null||!duetGuide.optString("mode").equals("free")||!hasTake)return;JSONObject chosen=duetGuide;int shift=engine.settings.offsetMs;double duration=engine.duration();files.execute(()->{try{JSONArray ranges=activityJson(VocalActivity.detect(dry,shift,duration));ui.post(()->{if(!destroyed&&duetGuide==chosen){try{duetGuide.put("activity",ranges);saveSession();renderDuetGuide();drawLyrics(cursor);}catch(Exception ignored){}}});}catch(Exception ignored){}});
    }
    private void renderDuetGuide(){
        if(duetGuideBox==null||engine==null)return;duetGuideBox.removeAllViews();boolean second=!duetParent.isEmpty();
        duetGuideBox.addView(text(second?"파트너와 함께 부르기":"듀엣 파트",16,Color.WHITE));
        String summary=duetGuide==null?"파트너의 목소리를 듣고 원하는 구간을 불러주세요.":duetGuide.optString("mode").equals("lyrics")?"가사별 지정 · "+DuetGuide.assigned(duetGuide,words.length())+" / "+words.length()+"줄":"자유롭게 부르기 · 녹음 후 빈 구간을 추정해요.";
        duetGuideBox.addView(text(summary,13,MUTED));editParts=button(second?"파트 보기":"파트 나누기",false);editParts.setTag("duet-open-editor");editParts.setTextSize(14);editParts.setOnClickListener(v->editPartLines());duetGuideBox.addView(editParts);setState(state);
    }
    private boolean validateDuetParts(){
        if(!coverMode.equals("duet")||!duetParent.isEmpty())return true;
        String problem=DuetGuide.manualProblem(duetGuide,words.length());if(problem.isEmpty())return true;
        message(problem);editPartLines();return false;
    }
    private void editPartLines(){
        if(engine==null||!(state==State.READY||state==State.PAUSED||state==State.REVIEW))return;
        if(partEditor!=null&&partEditor.isShowing())return;
        partEditor=new DuetPartEditor(this,words,duetGuide,!duetParent.isEmpty(),engine.duration(),new DuetPartEditor.Listener(){
            public void changed(){saveSession();renderDuetGuide();drawLyrics(cursor);}
            public void seek(double seconds){selectPosition(seconds);}
        });
        partEditor.setOnDismissListener(dialog->{partEditor=null;if(!destroyed){saveSession();renderDuetGuide();drawLyrics(cursor);refreshVocalGuide();}});partEditor.show();
    }
    private void setMonitor(boolean enabled){updatingMonitor=true;monitor.setChecked(enabled);updatingMonitor=false;if(engine!=null)engine.setMonitor(enabled);if(monitorControl!=null){monitorControl.setSelected(enabled);monitorControl.invalidate();}}
    private void updateRoute(){
        if(destroyed||routeLabel==null)return;AudioDeviceInfo d=engine==null?null:engine.headphones();
        if(d!=null&&!KaraokeEngine.bluetooth(d)&&!monitorOptOut&&!updatingMonitor)setMonitor(true);
        routeLabel.setText("ⓘ  "+(d==null?"이어폰을 연결한 뒤 모니터링을 켤 수 있어요.":KaraokeEngine.bluetooth(d)?"블루투스 이어폰 · 모니터링 소리가 늦을 수 있어요.":"유선 / USB 이어폰 · 내 목소리를 실시간으로 들어요."));
    }
    private void drawLyrics(double seconds){
        if(engine==null)return;updateListeningTransport(seconds);double duration=displayDuration();progress.setProgress((int)(seconds/Math.max(1,duration)*1000));timeline.setProgress(progress.getProgress());clock.setText(time(seconds)+"  /  "+time(duration));if(recordingNow!=null){recordingNow.setText(time(seconds));recordingEnd.setText(time(duration));}if(waveform!=null)waveform.position(seconds,duration);
        lyricWheel.setLyrics(words);String[] labels=new String[words.length()];for(int i=0;i<labels.length;i++)labels[i]=coverMode.equals("duet")?DuetGuide.label(duetGuide,words,i,!duetParent.isEmpty(),engine.duration()):"";String[] roles=new String[words.length()];for(int i=0;i<roles.length;i++)roles[i]=coverMode.equals("duet")?DuetGuide.role(DuetGuide.part(duetGuide,words,i,engine.duration()),!duetParent.isEmpty()):"";lyricWheel.setPartRoles(coverMode.equals("duet")?roles:new String[0]);lyricWheel.setPartLabels(labels);lyricWheel.showPosition(seconds);if(duetGuideBox!=null&&duetGuideBox.getChildCount()==0)renderDuetGuide();
    }
    private String lineText(int index){JSONObject l=words.optJSONObject(index);if(l==null)return "";JSONArray parts=l.optJSONArray("w");StringBuilder b=new StringBuilder();if(parts!=null)for(int i=0;i<parts.length();i++){if(i>0)b.append(' ');b.append(parts.optJSONObject(i).optString("t"));}return b.toString();}
    private void upload(){
        if(draftId!=null){String kind=publicationKind.isEmpty()?CoverPublication.legacy(coverMode,duetParent):publicationKind;CoverPublication previous=new CoverPublication(kind,duetParent);new AlertDialog.Builder(this).setTitle(previous.label()+" 업로드 이어하기").setMessage("이전 요청의 공개 종류를 유지해서 이어 올려요. 서버에 저장된 종류도 다시 확인해요.").setNegativeButton("취소",null).setPositiveButton("이어 올리기",(d,w)->uploadConfirmed(kind)).show();return;}
        if(!duetParent.isEmpty()){uploadConfirmed("duet_complete");return;}
        if(!coverMode.equals("duet")){new AlertDialog.Builder(this).setTitle("솔로 커버로 공개할까요?").setMessage("내가 부른 완성 커버로 공개해요.").setNegativeButton("취소",null).setPositiveButton("공개하기",(d,w)->uploadConfirmed("solo")).show();return;}
        new AlertDialog.Builder(this).setTitle("어떤 작품으로 공개할까요?").setItems(new String[]{"솔로 커버 · 내 녹음으로 완성","듀엣 참여 모집 · 다른 사람이 이어 부르기"},(dialog,which)->{
            if(which==0){uploadConfirmed("solo");return;}
            if(coverMode.equals("duet")&&!validateDuetParts())return;
            CheckBox partConsent=new CheckBox(this);partConsent.setText("내 파트만 녹음했고, 상대가 부를 파트를 비워 두었어요.");partConsent.setPadding(dp(20),dp(8),dp(20),dp(8));
            AlertDialog confirm=new AlertDialog.Builder(this).setTitle("빈 파트에 함께 부를 사람 모집").setMessage("한 사람이 먼저 자신의 파트를 부르고, 다른 사람이 남은 파트를 부르면 듀엣이 완성돼요.").setView(partConsent).setNegativeButton("취소",null).setPositiveButton("듀엣 모집",(d,w)->uploadConfirmed("duet_invitation")).create();
            confirm.setOnShowListener(d->{confirm.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);partConsent.setOnCheckedChangeListener((b,checked)->confirm.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(checked));});confirm.show();
        }).setNegativeButton("취소",null).show();
    }
    private void uploadConfirmed(String kind){
        android.net.ConnectivityManager connectivity=(android.net.ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
        if(connectivity!=null&&connectivity.isActiveNetworkMetered()){new AlertDialog.Builder(this).setTitle("데이터로 업로드할까요?").setMessage("커버 음원을 올리면 모바일 데이터가 사용될 수 있어요. 녹음은 초안으로 보관할 수 있어요.").setNegativeButton("나중에",null).setPositiveButton("업로드",(d,w)->submitOverNetwork(kind)).show();return;}submitOverNetwork(kind);
    }
    private void submitOverNetwork(String kind){
        if(state!=State.REVIEW&&state!=State.PAUSED)return;
        if(checkingListeningPhoto||!listeningPhotoIssue.isEmpty()){message(checkingListeningPhoto?"커버사진을 확인하고 있습니다.":listeningPhotoIssue);return;}
        if(!ownVoice.isChecked()||!rights.isChecked()){message("직접 부른 목소리와 공개 권한에 동의해주세요.");return;}
        final CoverPublication publication=new CoverPublication(kind,duetParent);try{publication.requireRecordingMode(coverMode);}catch(IllegalArgumentException e){message(e.getMessage());return;}publicationKind=kind;
        VocalEffects.Settings settings=engine.settings;String note=description.getText().toString(),sceneTemplate=listeningTemplate;JSONObject guideSnapshot=null;try{if(duetGuide!=null)guideSnapshot=new JSONObject(duetGuide.toString());}catch(Exception ignored){}final JSONObject chosenGuide=guideSnapshot;setState(State.UPLOADING);message("선택한 효과를 반영해 커버곡을 만들고 있어요…");
        files.execute(()->{
            try{
                boolean retry=draftId!=null;JSONObject previous=retry?api.json("/api/studio/tracks/"+draftId,"GET",null).getJSONObject("profile"):null;if(previous!=null)verifyPublication(publication,previous);String extension=previous==null?"mp3":previous.optString("original_ext","wav");if(!extension.equals("mp3")&&!extension.equals("wav"))throw new IOException("이전 업로드 파일 형식을 확인해주세요.");
                File encoded=finalCover("cover",settings,publication.mode.equals("duet"),extension);JSONObject publishGuide=publication.invitation()?(coverMode.equals("duet")&&chosenGuide!=null?chosenGuide:DuetGuide.empty()):null;if(publishGuide!=null&&publishGuide.optString("mode").equals("free"))publishGuide.put("activity",activityJson(VocalActivity.detect(dry,settings.offsetMs,engine.duration())));
                if(draftId==null){JSONObject body=new JSONObject().put("original_id",trackId).put("publish_as",publication.kind).put("cover_mode",publication.mode).put("duet_slot",publication.slot).put("duet_parent_id",publication.parent.isEmpty()?JSONObject.NULL:publication.parent).put("duet_consent",publication.invitation()).put("duet_guide",publishGuide==null?JSONObject.NULL:publishGuide).put("description",note).put("own_voice",true).put("rights",true).put("extension",extension).put("bytes",encoded.length());body.put("scene_photos",ScenePhotoFiles.prepare(this,scenePhotos,api));if(WorkListeningArtwork.isTemplate(sceneTemplate))body.put("listening_template",sceneTemplate);draftId=api.json("/api/covers","POST",body).getString("id");ui.post(()->{if(!destroyed)saveSession();});}
                final String submittedId=draftId;
                JSONObject savedProfile=api.json("/api/studio/tracks/"+submittedId,"GET",null).getJSONObject("profile");verifyPublication(publication,savedProfile);
                ui.post(()->{if(!destroyed)message("커버곡을 업로드하고 있어요…");});
                boolean showAd=CoverSubmission.submit(new CoverSubmission.Transport(){
                    public String status()throws Exception{JSONObject profile=api.json("/api/studio/tracks/"+submittedId,"GET",null).getJSONObject("profile");verifyPublication(publication,profile);return profile.getString("status");}
                    public void upload()throws Exception{
                        if(retry){
                            JSONObject change=new JSONObject().put("description",note).put("scene_photos",ScenePhotoFiles.prepare(KaraokeActivity.this,scenePhotos,api));
                            if(WorkListeningArtwork.isTemplate(sceneTemplate))change.put("listening_template",sceneTemplate);
                            api.json("/api/studio/tracks/"+submittedId,"PUT",change);
                        }
                        api.upload(submittedId,encoded);
                        if(listeningCover.isFile())api.uploadCover(submittedId,listeningCover);
                    }
                    public boolean complete()throws Exception{return api.json("/api/uploads/"+submittedId+"/complete","POST",new JSONObject()).optBoolean("show_upload_ad",false);}
                    public boolean recoveredUploadAd()throws Exception{JSONObject membership=api.json("/api/me","GET",null).optJSONObject("membership");return membership!=null&&!"premium".equals(membership.optString("plan"));}
                },retry);
                ui.post(()->{if(!destroyed){uploadComplete=true;setResult(RESULT_OK,new Intent().putExtra("uploadedId",submittedId).putExtra("showUploadAd",showAd));finish();}});
            }catch(Exception e){ui.post(()->{if(!destroyed){setState(State.REVIEW);message(friendly(e)+" 녹음은 남아 있어요.");status.post(()->status.requestRectangleOnScreen(new android.graphics.Rect(0,0,status.getWidth(),status.getHeight()),false));}});}
        });
    }
    private File finalCover(String name,VocalEffects.Settings settings,boolean fullLength,String extension)throws IOException {
        File wav=new File(directory,name+".wav");
        if(extension.equals("wav")){BackingDecoder.export(mr,dry,wav,settings,fullLength);return wav;}
        File encoded=new File(directory,name+".mp3");
        try{BackingDecoder.export(mr,dry,wav,settings,fullLength);CoverMp3.export(wav,encoded);return encoded;}finally{wav.delete();}
    }
    private void verifyPublication(CoverPublication publication,JSONObject profile){publication.verify(profile.optString("cover_mode"),profile.isNull("duet_parent_id")?"":profile.optString("duet_parent_id"),profile.optString("original_id"),trackId);}
    @Override protected void onResume(){super.onResume();foreground=true;updateRoute();}
    @Override protected void onStop(){
        foreground=false;lyricScrubbing=false;resumeAfterScrub=false;resumePlaybackAfterScrub=false;resumeGuideAfterScrub=false;pendingSeek=null;audioSettling=false;
        if(engine!=null&&(state==State.RECORDING||state==State.PREROLL||state==State.SEEKING||state==State.PLAYING||state==State.GUIDE||state==State.STOPPING)){
            boolean singing=state==State.RECORDING||state==State.PREROLL||pauseRequested;pauseRequested=singing;guideThenRecord=false;setState(State.STOPPING);engine.stopInBackground();
            hasTake=dry.length()>PcmFiles.RATE/5;cursor=singing?dry.length()/2.0/PcmFiles.RATE:engine.position();setMonitor(false);
            message("녹음을 보관하고 일시정지했어요. 돌아와서 이어 부를 수 있어요.");
        }
        if(state==State.COUNTDOWN){countdownId++;setState(hasTake?State.PAUSED:State.READY);}saveSession();super.onStop();
    }
    @Override protected void onSaveInstanceState(Bundle out){out.putString("directory",directory==null?"":directory.getName());saveSession();super.onSaveInstanceState(out);}
    @Override protected void onDestroy(){
        keyGeneration++;if(keyDebounce!=null)ui.removeCallbacks(keyDebounce);if(keyTask!=null)keyTask.cancel(true);keyFiles.shutdownNow();
        destroyed=true;if(partEditor!=null)partEditor.dismiss();if(settingsDialog!=null)settingsDialog.dismiss();ui.removeCallbacksAndMessages(null);if(audioManager!=null)audioManager.unregisterAudioDeviceCallback(devices);if(api!=null)api.cancel();files.shutdownNow();draftWrites.shutdown();
        boolean discard=isFinishing()&&(uploadComplete||!keepDraft);
        new Thread(()->{if(engine!=null)engine.close();try{draftWrites.awaitTermination(50,TimeUnit.SECONDS);files.awaitTermination(50,TimeUnit.SECONDS);keyFiles.awaitTermination(50,TimeUnit.SECONDS);}catch(InterruptedException ignored){}if(discard&&directory!=null){File[] children=directory.listFiles();if(children!=null)for(File f:children)if(f.isFile()&&!f.getName().equals("mr.m4a")&&!f.getName().equals("guide.m4a"))f.delete();directory.delete();}},"KaraokeCleanup").start();
        super.onDestroy();
    }
    /** Evict only backing caches without a saved take; never delete a user's draft to save space. */
    private void trimBackingCache(){
        File[] folders=getFilesDir().listFiles(f->f.isDirectory()&&f.getName().startsWith("karaoke-"));if(folders==null)return;
        java.util.ArrayList<File> cached=new java.util.ArrayList<>();long bytes=0;
        for(File folder:folders)for(String name:new String[]{"mr.m4a","guide.m4a"}){File file=new File(folder,name);if(file.exists()){bytes+=file.length();if(!folder.equals(directory)&&new File(folder,"voice.pcm").length()==0)cached.add(file);}}
        cached.sort(java.util.Comparator.comparingLong(File::lastModified));for(File file:cached){if(bytes<=64L*1024*1024)break;long size=file.length();if(file.delete())bytes-=size;}
    }
    static String draftOwner(String origin,String session){
        try{byte[] digest=java.security.MessageDigest.getInstance("SHA-256").digest((origin+"\n"+session).getBytes(java.nio.charset.StandardCharsets.UTF_8));StringBuilder id=new StringBuilder();for(byte value:digest)id.append(String.format(java.util.Locale.ROOT,"%02x",value&255));return id.toString();}catch(java.security.NoSuchAlgorithmException e){throw new IllegalStateException(e);}
    }
    /** A new take opens with the effect chosen last time; 사용자 설정 keeps the singer's own values. */
    private void restoreRememberedEffects(){
        int[] saved=EffectMemory.custom(effectPrefs);
        if(saved!=null)try{customSettings=new JSONObject().put("echo",saved[0]).put("room",saved[1]).put("size",saved[2]).put("tone",saved[3]).put("toneScaleVersion",2).put("noise",noise.getProgress());}catch(JSONException ignored){}
        String preset=EffectMemory.preset(effectPrefs);
        if(preset.equals("custom")&&customSettings==null)preset=EffectMemory.DEFAULT_PRESET;
        selectPreset(preset,EffectMemory.strength(effectPrefs));
    }
    private void persistEffects(){
        if(effectPrefs==null||effectStrength==null||updatingPreset)return;if(presetId.equals("custom"))rememberCustom();
        int[] custom=customSettings==null?null:new int[]{customSettings.optInt("echo"),customSettings.optInt("room"),customSettings.optInt("size"),customSettings.optInt("tone",100)+(customSettings.optInt("toneScaleVersion",1)<2?100:0)};
        EffectMemory.save(effectPrefs,presetId,effectStrength.getProgress(),custom);
    }
    /** Title in bold over a muted artist line, as in the approved recording design. */
    private void setSongTitle(String value){
        String text=value==null?"":value;int split=text.indexOf(10);SpannableString styled=new SpannableString(text);
        if(publicationTitle!=null)publicationTitle.setText(split<0?text:text.substring(0,split));
        styled.setSpan(new android.text.style.StyleSpan(Typeface.BOLD),0,split<0?text.length():split,Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if(split>=0){styled.setSpan(new ForegroundColorSpan(MUTED),split+1,text.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);styled.setSpan(new android.text.style.RelativeSizeSpan(.88f),split+1,text.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);}
        title.setText(styled);
    }
    private void styleSongCard(){GradientDrawable bg=new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff221d3d,0xff151a2b});bg.setCornerRadius(dp(18));bg.setStroke(dp(1),0x663f3a6b);songCard.setBackground(bg);songCard.setPadding(dp(14),dp(14),dp(14),dp(14));}
    /** 반주 키 조절 sits beside the song as a pill, after a thin divider. */
    private void styleKeyPill(Button b){
        LinearLayout row=(LinearLayout)songCard.getChildAt(0);
        View divider=new View(this);divider.setBackgroundColor(0x553f3a6b);LinearLayout.LayoutParams line=new LinearLayout.LayoutParams(dp(1),dp(36));line.setMargins(dp(10),0,dp(10),0);row.addView(divider,line);
        b.setText("반주 키 조절  ›");b.setTextSize(13);b.setMinWidth(0);b.setMinimumWidth(0);b.setMinHeight(dp(44));b.setMinimumHeight(dp(44));b.setPadding(dp(12),0,dp(12),0);b.setMaxLines(1);
        b.setCompoundDrawables(new StudioControlIcon("tune",dp(18)),null,null,null);b.setCompoundDrawablePadding(dp(8));
        GradientDrawable bg=new GradientDrawable();bg.setColor(0x14ffffff);bg.setStroke(dp(1),0xff4a4760);bg.setCornerRadius(dp(22));b.setBackgroundTintList(null);b.setBackground(new android.graphics.drawable.RippleDrawable(ColorStateList.valueOf(0x339999aa),bg,null));
        row.addView(b,new LinearLayout.LayoutParams(-2,-2));
    }
    private void styleSegment(LinearLayout group){GradientDrawable bg=new GradientDrawable();bg.setColor(CARD);bg.setStroke(dp(1),0xff2f3346);bg.setCornerRadius(dp(16));group.setBackground(bg);group.setPadding(dp(4),dp(4),dp(4),dp(4));}
    /** 솔로 / 듀엣 as one segmented control; the chosen side carries the brand gradient. */
    private void styleModeSegment(){
        styleSegment((LinearLayout)soloMode.getParent());
        for(Button b:new Button[]{soloMode,duetMode}){
            b.setLayoutParams(new LinearLayout.LayoutParams(0,dp(52),1));b.setTextSize(16);b.setTypeface(null,Typeface.BOLD);b.setBackgroundTintList(null);
            if(b.isSelected()){GradientDrawable bg=new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,new int[]{PINK,0xffb7b6ff,0xffaeebdf});bg.setCornerRadius(dp(12));b.setBackground(bg);}else b.setBackground(null);
        }
    }
    private void styleLyricsCard(LinearLayout card){GradientDrawable bg=new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff3a2468,0xff1b1d3c,0xff2a1c50});bg.setCornerRadius(dp(22));bg.setStroke(dp(1),0x664c3a8a);card.setBackground(bg);}
    /** Large 3 · 2 · 1 over the lyrics before every take. */
    private TextView countdownBadge(){TextView badge=new TextView(this);badge.setTextSize(56);badge.setTextColor(Color.WHITE);badge.setTypeface(null,Typeface.BOLD);badge.setGravity(Gravity.CENTER);badge.setIncludeFontPadding(false);GradientDrawable bg=new GradientDrawable();bg.setShape(GradientDrawable.OVAL);bg.setColor(0xd92a1c50);bg.setStroke(dp(2),PINK);badge.setBackground(bg);badge.setTag("recording-countdown");badge.setVisibility(View.GONE);badge.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);return badge;}
    private void showCountdown(int n){if(countdownBadge==null)return;String value=String.valueOf(n);if(!value.contentEquals(countdownBadge.getText())){countdownBadge.setText(value);countdownBadge.setScaleX(1.25f);countdownBadge.setScaleY(1.25f);countdownBadge.animate().scaleX(1).scaleY(1).setDuration(220).start();}countdownBadge.setVisibility(View.VISIBLE);}
    private void message(String message){status.setText(message);}
    private static String friendly(Exception e){String m=e.getMessage();return m==null||m.isBlank()?"완료하지 못했어요. 다시 시도해주세요.":m;}
    private static String partTime(double seconds){int n=(int)Math.round(Math.max(0,seconds)*10);return String.format(java.util.Locale.ROOT,"%d:%02d.%d",n/600,n%600/10,n%10);}
    private static String time(double s){int n=(int)Math.max(0,s);return String.format(java.util.Locale.ROOT,"%d:%02d",n/60,n%60);}
    private int dp(int x){return Math.round(x*getResources().getDisplayMetrics().density);}
    private TextView text(String value,int sp,int color){TextView v=new TextView(this);v.setText(value);v.setTextSize(Math.max(13,sp+1));v.setTextColor(color);v.setLineSpacing(dp(4),1);return v;}
    private void add(View v,int top){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(top);content.addView(v,p);}
    private LinearLayout box(){LinearLayout v=new LinearLayout(this);v.setOrientation(LinearLayout.VERTICAL);v.setPadding(dp(18),dp(18),dp(18),dp(18));GradientDrawable bg=new GradientDrawable();bg.setColor(CARD);bg.setCornerRadius(dp(18));v.setBackground(bg);return v;}
    private Button button(String label,boolean primary){Button b=(label.equals("노래 시작")||label.equals("일시정지")||label.equals("그만 부르기")||label.equals("녹음 들어보기"))?new TransportButton(this,label,label.equals("노래 시작")?"mic":label.equals("일시정지")?"pause":label.equals("그만 부르기")?"check":"play",primary):new Button(this);b.setText(label);b.setAllCaps(false);b.setTextColor(primary?BG:Color.WHITE);b.setTextSize(17);b.setMinHeight(dp(52));if(!(b instanceof TransportButton)){GradientDrawable bg=primary?new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,new int[]{PINK,0xffb7b6ff,0xffaeebdf}):new GradientDrawable();if(!primary){bg.setColor(CARD);bg.setStroke(dp(1),0xff3a3a48);}bg.setCornerRadius(dp(12));b.setBackgroundTintList(null);b.setBackground(new android.graphics.drawable.RippleDrawable(ColorStateList.valueOf(0x339999aa),bg,null));}return b;}
    private Button compactButton(String label,boolean primary){Button b=button(label,primary);compactStyle(b);return b;}
    private void compactStyle(Button b){b.setTextSize(13);b.setMinWidth(0);b.setMinimumWidth(0);b.setMinHeight(dp(46));b.setMinimumHeight(dp(46));b.setPadding(dp(10),dp(8),dp(10),dp(8));b.setMaxLines(2);b.setIncludeFontPadding(false);}
    private CheckBox check(String label){CheckBox c=new CheckBox(this);c.setText(label);c.setTextColor(MUTED);c.setTextSize(14);c.setButtonTintList(ColorStateList.valueOf(PINK));return c;}
    private SeekBar slider(LinearLayout parent,String name,int max,int initial,String unit,int displayOffset){
        LinearLayout label=new LinearLayout(this);label.setGravity(Gravity.CENTER_VERTICAL);label.setPadding(0,dp(12),0,0);TextView titleLabel=text(name.equals("리버브 강도")?"효과 강도":name,13,Color.WHITE),valueLabel=text((initial+displayOffset)+unit,13,MUTED);String glyph=name.equals("내 목소리")?"voice":name.contains("반주")?"music":name.equals("룸 크기")?"size":name.equals("에코 크기")?"echo":name.equals("리버브 강도")?"effects":null;if(glyph!=null){titleLabel.setCompoundDrawables(new StudioControlIcon(glyph,dp(20)),null,null,null);titleLabel.setCompoundDrawablePadding(dp(12));}label.addView(titleLabel,new LinearLayout.LayoutParams(0,-2,1));label.addView(valueLabel);parent.addView(label);
        SeekBar bar=new SeekBar(this);bar.setMax(max);bar.setProgress(initial);bar.setContentDescription(name);bar.setProgressTintList(ColorStateList.valueOf(PINK));bar.setThumbTintList(ColorStateList.valueOf(Color.WHITE));bar.setMinimumHeight(dp(44));parent.addView(bar,new LinearLayout.LayoutParams(-1,dp(44)));
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){public void onStartTrackingTouch(SeekBar b){}public void onStopTrackingTouch(SeekBar b){}public void onProgressChanged(SeekBar b,int value,boolean user){valueLabel.setText((value+(b==offset?syncMinimum:displayOffset))+unit);if(!updatingPreset){if(b==effectStrength&&VocalPreset.index(presetId)>0){selectPreset(presetId,value);return;}if(user&&(b==echo||b==room||b==size||b==toneControl)){presetId="custom";refreshPresets();}if(b==noise)refreshPresets();applySettings();}}});return bar;
    }
}
