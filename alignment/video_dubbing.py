"""Opt-in low priority job for the existing alignment container. No URL inputs."""
import hashlib, json, math, os, subprocess, sys, tempfile, time
from fractions import Fraction
from pathlib import Path
from karaoke_engine import RATE, ffmpeg, to_alignment_wav, separate_pcm

SAFE=['-protocol_whitelist','file,pipe','-format_whitelist','mov,matroska,webm']
def probe(path):
    doc=json.loads(subprocess.check_output(['ffprobe','-v','error',*SAFE,'-show_format','-show_streams','-of','json',str(path)],timeout=30))
    tracks=doc['streams']
    video=next((s for s in tracks if s['codec_type']=='video' and not s['disposition'].get('attached_pic')),None)
    audio=next((s for s in tracks if s['codec_type']=='audio'),None)
    if not video or video['codec_name'] not in ('h264','hevc','av1','vp8','vp9','mpeg4') or video['width']*video['height']>3840*2160:
        raise ValueError('재생 가능한 영상 형식을 확인해 주세요.')
    seconds=float(video.get('duration',doc['format'].get('duration','0')))
    if not math.isfinite(seconds) or seconds<=0: raise ValueError('영상 길이를 확인할 수 없습니다.')
    return video,audio,seconds

def captions(root):
    from faster_whisper import WhisperModel
    model=WhisperModel(os.getenv('WHISPER_MODEL','/models/small'),device='cpu',compute_type='int8',cpu_threads=2,local_files_only=True)
    segments,info=model.transcribe(str(root/'speech.wav'),vad_filter=True,word_timestamps=True,beam_size=3)
    result=[]
    for s in segments:
        if s.text.strip():
            result.append(dict(start=round(s.start*1000),end=round(s.end*1000),text=s.text.strip(),
                words=[dict(start=round(w.start*1000),end=round(w.end*1000),text=w.word) for w in s.words or []]))
    (root/'captions.json').write_text(json.dumps(result),encoding='utf8')

def encode_guide(root,source,data=None):
    ffmpeg(*source,'-vn','-ac','1','-c:a','aac','-b:a','128k','-movflags','+faststart',str(root/'guide.m4a'),data=data)

def video_stems(root,guide):
    source=['-f','f32le','-ar',str(RATE),'-ac','2','-i','pipe:0']
    for name,pcm in separate_pcm(root/'audio.wav'):
        if name=='mr':
            ffmpeg(*source,'-c:a','aac','-b:a','160k',str(root/'mr.m4a'),data=pcm)
        elif guide:
            encode_guide(root,source,pcm)

def process(root,opt,previous,progress):
    source=root/'input.bin'
    with source.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=opt['sha256']: raise ValueError('업로드한 파일이 달라졌습니다.')
    video,audio,duration=probe(source)
    length=opt['ms']/1000
    if not .3<=length<=300 or opt['from']/1000+length>duration+.08: raise ValueError('300초(5분) 이내의 유효한 구간을 선택해 주세요.')
    clip=[*SAFE,'-ss',str(opt['from']/1000),'-i',str(source)]
    trim=['-t',str(length),'-sn','-dn','-map_metadata','-1']
    progress('captions')
    lines=previous.get('captions')
    stt=previous.get('stt','manual')
    if audio:
        # Keep the temporary signal lossless through transcription and separation.
        ffmpeg(*clip,*trim,'-vn','-map','0:a:0','-ac','2','-ar',str(RATE),'-c:a','pcm_f32le',str(root/'audio.wav'))
        if opt['stt'] and lines is None:
            to_alignment_wav(root/'audio.wav',root/'speech.wav')
            try:
                subprocess.run([sys.executable,__file__,'stt',str(root)],check=True,timeout=480)
                lines=json.loads((root/'captions.json').read_text(encoding='utf8'))
                stt='faster-whisper-small' if lines else 'no-dialogue'
            except (subprocess.SubprocessError,OSError):
                stt='manual'
    progress('separate',captions=lines or [],stt=stt)
    mr=False
    if audio and opt['mr']:
        try:
            subprocess.run([sys.executable,__file__,'mr',str(root),'1' if opt['guide'] else '0'],check=True,timeout=720)
            mr=True
        except (subprocess.SubprocessError,OSError):
            pass  # Safe fallback never includes the input's mixed audio in a public asset.
    progress('encode')
    if audio and opt['guide'] and not mr:
        encode_guide(root,['-i',str(root/'audio.wav')])
    video_path=root/'movie.mp4'
    bg=['-i',str(root/'mr.m4a'),'-map','0:v:0','-map','1:a:0','-c:a','copy'] if mr else ['-map','0:v:0','-an']
    scale="scale=w='min(iw,if(gte(iw,ih),1280,720))':h='min(ih,if(gte(iw,ih),720,1280))':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1"
    ffmpeg(*clip,*bg,*trim,'-vf',scale,'-c:v','libx264','-threads','2','-preset','veryfast','-pix_fmt','yuv420p',
           '-b:v','1450k','-maxrate','1600k','-bufsize','2800k','-fpsmax','30','-movflags','+faststart',str(video_path))
    v,a,seconds=probe(video_path)
    fps=float(Fraction(v['avg_frame_rate']))
    if video_path.stat().st_size>80000000 or seconds>300.0001 or fps>30.001 or (a and not mr) or v['codec_name']!='h264':
        raise ValueError('압축 결과가 규격을 벗어났습니다.')
    ffmpeg('-ss',str(min(.2,seconds/3)),'-i',str(video_path),'-frames:v','1','-c:v','libwebp','-quality','80',str(root/'poster.webp'))
    return dict(ms=round(seconds*1000),width=v['width'],height=v['height'],video=v['codec_name'],audio=a['codec_name'] if a else 'silent',
                fps=fps,guide=bool(audio and opt['guide']),mr=mr,stt=stt,captions=lines or [])

def run_job(job,request):
    path='/internal/video/'+job['id']+'/'
    def progress(step,**details):
        request(path+'progress','POST',dict(step=step,**details),job).close()
    start=time.monotonic()
    try:
        with tempfile.TemporaryDirectory(prefix='aifect-video-') as tmp:
            root=Path(tmp)
            progress('verify')
            with request(path+'source',job=job) as r,(root/'input.bin').open('wb') as out:
                while chunk:=r.read(1048576):
                    if out.tell()+len(chunk)>96000000: raise ValueError('입력 용량 초과')
                    out.write(chunk)
            info=process(root,job['options'],job['info'],progress)
            progress('upload')
            for name,ext,mime in [('movie','mp4','video/mp4'),('poster','webp','image/webp'),('guide','m4a','audio/mp4')]:
                file=root/(name+'.'+ext)
                if file.exists():
                    with file.open('rb') as body: request(path+name,'PUT',body,job,mime).close()
            info['processingMs']=round((time.monotonic()-start)*1000)
            request(path+'finish','POST',info,job).close()
    except Exception as e:
        msg=str(e) if isinstance(e,ValueError) else '영상 처리에 실패했습니다. 원본 형식을 확인하고 다시 시도해 주세요.'
        request(path+'fail','POST',dict(reason=msg[:130]),job).close()
        raise

if __name__=='__main__':
    if sys.argv[1]=='stt': captions(Path(sys.argv[2]))
    elif sys.argv[1]=='mr':
        video_stems(Path(sys.argv[2]),sys.argv[3]=='1')
    elif sys.argv[1]=='once':
        from worker import request
        with request('/internal/video/claim','POST',{}) as r: job=json.load(r)['job']
        if job: run_job(job,request)
