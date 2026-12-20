"""Render an immutable cast on the video's clock. The movie already contains the MR."""
import struct
import tempfile
from pathlib import Path
from karaoke_engine import ffmpeg


def read_exact(stream, size):
    buf = bytearray()
    while len(buf) < size:
        block = stream.read(size - len(buf))
        if not block:
            raise ValueError('Incomplete take')
        buf.extend(block)
    return buf


def place(audio, stream, part):
    import numpy as np
    # Only our fixed 48 kHz mono PCM uploads are allowed. RIFF lengths frame
    # each take, including takes whose sample counts are not whole milliseconds.
    header = read_exact(stream, 44)
    n = struct.unpack_from('<I', header, 40)[0]
    if not (9600 <= n <= 4608000 and n % 2 == 0 and abs(n / 96 - part['ms']) <= 0.51
            and header[:4] == b'RIFF' and header[8:16] == b'WAVEfmt ' and header[36:40] == b'data'
            and struct.unpack_from('<I', header, 4)[0] == n + 36
            and struct.unpack_from('<IHHIIHH', header, 16) == (16, 1, 1, 48000, 96000, 2, 16)):
        raise ValueError('Invalid take')
    samples = np.frombuffer(read_exact(stream, n), dtype='<i2')
    start = part['at'] * 48
    first = max(0, part['skip'] * 48, -start)
    end = min(len(samples), len(audio) - start)
    if first < end:
        audio[start + first:start + end] += samples[first:end].astype(np.float32) * (part['volume'] / 32768)


def render_mix(job, request):
    path = '/internal/video/mix/' + job['id'] + '/'
    try:
        import numpy as np
        parts, batch, ms = job['parts'], job['batchSize'], job['ms']
        if not (300 <= ms <= 300000 and 1 <= len(parts) <= 200 and 1 <= batch <= 32):
            raise ValueError('Invalid cast')
        # Keep only one timeline plus the current take in memory.
        audio = np.zeros(ms * 48, dtype='<f4')
        for i in range(0, len(parts), batch):
            with request(path + 'parts/' + str(i // batch), job=job) as stream:
                for part in parts[i:i + batch]:
                    place(audio, stream, part)
                if stream.read(1):
                    raise ValueError('Unexpected take')
        # Limit only hot mixes. Keep overlapping actors in float until after
        # the look-ahead limiter, with no makeup gain or shift on the film clock.
        limiter = []
        if audio.max() > .89 or audio.min() < -.89:
            limiter = ['-af', 'alimiter=limit=0.89:attack=5:release=80:level=0:latency=1']
        with tempfile.TemporaryDirectory(prefix='aifect-mix-') as folder:
            output = Path(folder) / 'voices.m4a'
            ffmpeg('-f', 'f32le', '-ar', '48000', '-ac', '1', '-i', 'pipe:0',
                   *limiter, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', str(output),
                   data=memoryview(audio).cast('B'), timeout=120)
            with output.open('rb') as data:
                request(path + 'audio', 'PUT', data, job, 'audio/mp4').close()
    except Exception:
        request(path + 'fail', 'POST', {}, job).close()
        raise
