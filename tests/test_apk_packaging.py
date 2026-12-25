import importlib.util
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('verify_apk', ROOT / 'scripts' / 'verify-apk.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ApkPackagingTests(unittest.TestCase):
    def fake_apk(self, filename, compression, aligned):
        with zipfile.ZipFile(filename, 'w') as archive:
            for name in ['AndroidManifest.xml', 'classes.dex', 'assets/web/index.html']:
                archive.writestr(name, b'test')
            offset = archive.fp.tell() + 30 + len('resources.arsc')
            padding = (-offset) % 4
            if not aligned:
                padding = (padding + 1) % 4
            info = zipfile.ZipInfo('resources.arsc')
            # A valid unknown extra field; its header is itself four bytes.
            if padding:
                info.extra = b'\xfe\xca' + padding.to_bytes(2, 'little') + b'\0' * padding
            info.compress_type = compression
            archive.writestr(info, b'resource table fixture')

    def test_compressed_resource_table_is_rejected(self):
        with tempfile.TemporaryDirectory(prefix='henrytech-apk-test-') as tmp:
            apk = Path(tmp) / 'compressed.apk'
            self.fake_apk(apk, zipfile.ZIP_DEFLATED, True)
            with self.assertRaisesRegex(AssertionError, '-124'):
                module.verify_apk(apk)

    def test_unaligned_resource_table_is_rejected(self):
        with tempfile.TemporaryDirectory(prefix='henrytech-apk-test-') as tmp:
            apk = Path(tmp) / 'unaligned.apk'
            self.fake_apk(apk, zipfile.ZIP_STORED, False)
            with self.assertRaisesRegex(AssertionError, '4-byte aligned'):
                module.verify_apk(apk)

    def test_aligned_uncompressed_resource_table_is_accepted(self):
        with tempfile.TemporaryDirectory(prefix='henrytech-apk-test-') as tmp:
            apk = Path(tmp) / 'valid.apk'
            self.fake_apk(apk, zipfile.ZIP_STORED, True)
            self.assertTrue(module.verify_apk(apk)['resources_aligned4'])


if __name__ == '__main__':
    unittest.main()
