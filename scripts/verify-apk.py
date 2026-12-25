"""Check the actual signed APK, including Android's resources.arsc install rule."""
import json
import struct
import sys
import zipfile
from pathlib import Path


def verify_apk(filename):
    filename = Path(filename)
    with zipfile.ZipFile(filename) as archive:
        names = archive.namelist()
        assert len(names) == len(set(names)), 'Duplicate ZIP entries'
        assert archive.testzip() is None, 'Corrupt ZIP entry'
        for required in ['AndroidManifest.xml', 'resources.arsc', 'classes.dex', 'assets/web/index.html']:
            assert required in names, f'Missing required entry: {required}'
        info = archive.getinfo('resources.arsc')
        assert info.compress_type == zipfile.ZIP_STORED, 'INSTALL_PARSE_FAILED_RESOURCES_ARSC_COMPRESSED (-124): resources.arsc must be uncompressed'
        with filename.open('rb') as stream:
            stream.seek(info.header_offset)
            header = struct.unpack('<4s5H3I2H', stream.read(30))
        assert header[0] == b'PK\x03\x04', 'Invalid ZIP local header'
        assert header[3] == zipfile.ZIP_STORED, 'Local header compression mismatch'
        data_offset = info.header_offset + 30 + header[-2] + header[-1]
        assert data_offset % 4 == 0, 'INSTALL_PARSE_FAILED_RESOURCES_ARSC_COMPRESSED (-124): resources.arsc must be 4-byte aligned'
        return {'apk': filename.name, 'resources_uncompressed': True, 'resources_offset': data_offset, 'resources_aligned4': True, 'zip_crc': 'ok', 'bytes': filename.stat().st_size}


if __name__ == '__main__':
    print(json.dumps(verify_apk(sys.argv[1]), ensure_ascii=False))
