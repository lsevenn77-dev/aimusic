import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

with patch.dict(os.environ, {'AIFECT_ORIGIN': 'https://aifect.test', 'TRANSCODER_TOKEN': 'fixture'}):
    import worker


class KaraokeCancellationTest(unittest.TestCase):
    def test_revoked_claim_never_downloads_runs_or_uploads(self):
        with patch.object(worker, 'karaoke_lease', side_effect=worker.KaraokeCancelled), \
             patch.object(worker, 'download') as download, patch.object(worker, 'karaoke_step') as step, \
             patch.object(worker, 'upload') as upload:
            with self.assertRaises(worker.KaraokeCancelled):
                worker.karaoke({'id': 'old'})
        download.assert_not_called()
        step.assert_not_called()
        upload.assert_not_called()

    @unittest.skipUnless(os.name == 'posix', 'The production worker uses POSIX process groups')
    def test_lease_revocation_kills_running_separation_and_its_child(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'karaoke_engine.py').write_text(
                'import subprocess, sys, time\n'
                'from pathlib import Path\n'
                'child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])\n'
                'Path(sys.argv[2], "child.pid").write_text(str(child.pid))\n'
                'time.sleep(60)\n', encoding='utf-8')
            with patch.object(worker, 'HERE', root), \
                 patch.object(worker, 'karaoke_lease', side_effect=[None, worker.KaraokeCancelled]) as lease, \
                 patch.object(worker.subprocess, 'Popen', wraps=subprocess.Popen) as popen:
                with self.assertRaises(worker.KaraokeCancelled):
                    worker.karaoke_step('separate', folder, 15, {'id': 'separating'})
            self.assertEqual(lease.call_count, 2)
            self.assertTrue((root / 'child.pid').is_file())
            popen.assert_called_once()


if __name__ == '__main__':
    unittest.main()
