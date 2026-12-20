"""Offline video tests. Run python -m unittest test_video_audio with FFmpeg in PATH."""
import hashlib
import io
import json
import subprocess
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import numpy as np
from karaoke_engine import ffmpeg
import video_dubbing
import video_mix


def wave_bytes(pcm):
    stream = io.BytesIO()
    with wave.open(stream, 'wb') as wav:
        wav.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
        wav.writeframes((pcm * 32767).astype('<i2').tobytes())
    return stream.getvalue()


def render(parts, ms):
    job = dict(id='test', lease_token='offline', ms=ms, batchSize=8, parts=[
        dict(ms=len(pcm)//48, volume=gain, at=start, skip=0) for pcm, gain, start in parts
    ])
    saved = []
    def request(path, method='GET', body=None, job=None, mime=None):
        if method == 'GET':
            return io.BytesIO(b''.join(wave_bytes(pcm) for pcm, _, _ in parts))
        if method == 'PUT':
            saved.append(body.read())
        return io.BytesIO()
    video_mix.render_mix(job, request)
    return saved[0]


class VideoAudio(unittest.TestCase):
    def test_overlap_limited_before_encoding_keeps_sync_and_quiet_level(self):
        t = np.arange(48000)/48000
        voice = .75*np.sin(2*np.pi*500*t)
        small = voice*.15
        data = render([(voice, 1.2, 300), (voice, 1.2, 300), (small, 1, 1700)], 2700)
        pcm = np.frombuffer(ffmpeg('-i', 'pipe:0', '-f', 'f32le', '-ac', '1', '-ar', '48000', 'pipe:1', data=data), '<f4')
        self.assertLess(abs(len(pcm)-2700*48), 1025)
        self.assertLess(abs(np.argmax(np.abs(pcm)>.2)-300*48), 80)
        hot = pcm[500*48:1100*48]
        self.assertTrue(.79 < np.max(np.abs(hot)) < .99)
        power = np.abs(np.fft.rfft(hot))**2
        self.assertLess(power[900]/power[300], .001)  # third harmonic from hard clipping
        self.assertLess(np.max(np.abs(pcm[1500*48:1600*48])), .001)
        self.assertGreater(np.corrcoef(pcm[1800*48:2500*48], small[100*48:800*48])[0,1], .998)
        self.assertAlmostEqual(np.std(pcm[1800*48:2500*48]), np.std(small), delta=.004)

    def test_pcm_to_separate_aac_assets_no_second_mr_encode(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root/'input.bin'
            ffmpeg('-f','lavfi','-i','color=s=160x90:r=25:d=3','-f','lavfi','-i','sine=frequency=500:duration=3',
                   '-c:v','libx264','-c:a','aac','-f','mp4',str(src))
            opt = dict(sha256=hashlib.sha256(src.read_bytes()).hexdigest(), ms=2000, guide=True, mr=True, stt=False)
            opt['from'] = 400
            original = subprocess.run
            def run(args, **kw):
                if args[1:3] != [video_dubbing.__file__,'mr']:
                    return original(args, **kw)
                tracks = []
                for label, freq in [('mr', 220), ('vocals', 1500)]:
                    tone = .2*np.sin(2*np.pi*freq*np.arange(88200)/44100)
                    tracks.append((label,np.repeat(tone,2).astype('<f4').tobytes()))
                with patch.object(video_dubbing,'separate_pcm',return_value=tracks):
                    video_dubbing.video_stems(root,args[4]=='1')
            with patch('subprocess.run',side_effect=run):
                info = video_dubbing.process(root,opt,{},lambda *args, **kw:None)
            self.assertTrue(info['mr'] and info['guide'])
            self.assertEqual(info['ms'], 2000)
            def stream(name):
                return json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','a',
                    '-show_streams','-of','json',str(root/name)]))['streams'][0]
            self.assertEqual(stream('audio.wav')['codec_name'],'pcm_f32le')
            self.assertEqual(stream('guide.m4a')['channels'],1)
            self.assertEqual(stream('movie.mp4')['channels'],2)
            def packets(name):
                return ffmpeg('-i',str(root/name),'-map','0:a:0','-c:a','copy','-f','adts','pipe:1')
            self.assertEqual(packets('mr.m4a'),packets('movie.mp4'))
            for name, expected in [('guide.m4a',1500), ('movie.mp4',220)]:
                pcm = np.frombuffer(ffmpeg('-i',str(root/name),'-vn','-ac','1','-ar','44100','-f','f32le','pipe:1'),'<f4')
                self.assertEqual(np.argmax(abs(np.fft.rfft(pcm[500:44600]))),expected)

if __name__=='__main__':
    unittest.main()
