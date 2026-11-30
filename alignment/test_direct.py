"""Run with the candidate module and the FFmpeg / FFprobe binaries in PATH."""
import json, math, os, pathlib, shutil, subprocess, sys, tempfile
import unittest, wave, struct
from unittest.mock import patch
from pathlib import Path
HERE=Path(__file__).resolve().parent
os.environ['PATH']=str(HERE)+os.pathsep+os.environ['PATH']
import karaoke_engine as engine

class ValidateDirectMR(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
    def tone(self,seconds=6.0,silent=False):
        target=self.root/'mr-source.wav'
        with wave.open(str(target),'wb') as output:
            output.setparams((2,2,44100,0,'NONE','not compressed'))
            channel=bytearray()
            for i in range(round(seconds*44100)):
                value=0 if silent else int(5000*math.sin(2*math.pi*220*i/44100))
                channel.extend(struct.pack('<hh',value,-value))
            output.writeframes(channel)
        return target
    def check(self,expected=6,code=0):
        if code:
            with self.assertRaises(SystemExit) as failure:
                engine.convert(self.root,{'duration':expected})
            self.assertEqual(failure.exception.code,code)
        else:
            engine.convert(self.root,{'duration':expected})
            p=subprocess.run(['ffprobe','-v','error','-select_streams','a:0','-show_entries','stream=codec_name,channels,sample_rate,start_time,duration','-of','json',str(self.root/'mr.m4a')],capture_output=True,check=True)
            track=json.loads(p.stdout)['streams'][0]
            self.assertEqual((track['codec_name'],track['channels'],track['sample_rate']),('aac',2,'44100'))
            self.assertAlmostEqual(float(track['start_time']),0,places=2)
            self.assertLess(abs(float(track['duration'])-expected),.05)
    def transcode(self,path,ext):
        out=self.root/('mr-source.'+ext)
        subprocess.run(['ffmpeg','-hide_banner','-v','error','-y','-i',str(path),str(out)],capture_output=True,check=True)
        path.unlink()
        return out
    def test_wav_phase_opposed_channels(self):
        self.tone()
        self.check()
    def test_mp3_encoder_padding(self):
        self.transcode(self.tone(5.127),'mp3')
        self.check(expected=5.127)
    def test_flac(self):
        self.transcode(self.tone(),'flac')
        self.check()
    def test_true_silence(self):
        self.tone(silent=True)
        self.check(code=5)
    def test_wrong_format(self):
        self.tone().rename(self.root/'mr-source.flac')
        self.check(code=4)
    def test_corrupt(self):
        (self.root/'mr-source.mp3').write_bytes(bytes(4096))
        self.check(code=4)
    def test_truncated_wav(self):
        path=self.tone()
        with path.open('r+b') as stream:
            stream.truncate(path.stat().st_size-131)
        self.check(code=4)
    def test_duration_mismatch(self):
        self.tone(10)
        self.check(code=3)
    def test_existing_manual_upload_tolerance(self):
        self.tone(6.8)
        engine.convert(self.root,{'duration':6})
        self.assertTrue((self.root/'mr.m4a').is_file())
    def test_encoded_timeline_differs_from_input(self):
        self.tone()
        run=subprocess.run
        def mismatched_header(args,**kwargs):
            out=run(args,**kwargs)
            if args[0]=='ffprobe' and str(args[-1]).endswith('mr.m4a'):
                out.stdout=b'{"streams":[{"start_time":"0","duration":"6.7"}]}'
            return out
        with patch.object(subprocess,'run',side_effect=mismatched_header):
            self.check(code=4)
    def test_legitimate_intro_silence(self):
        p=self.tone()
        with p.open('r+b') as f:
            f.seek(44)
            f.write(bytes(44100*4))
        self.check()
if __name__=='__main__': unittest.main(verbosity=2)

