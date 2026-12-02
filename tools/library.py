#!/usr/bin/env python3
"""
library.py - take single files out of the big zips in the asset library's releases (richid-stack/Game-assets-new) WITHOUT downloading the whole zip.

  python3 tools/library.py list   <release> <part.zip> [substring]        list files in a zip (central directory only)
  python3 tools/library.py get    <release> <part.zip> <substring> <outdir>   extract every file whose path contains the substring
  python3 tools/library.py find   <pack> <name-substring>                  say which zip part holds an item (reads the pack's manifest)

Works because GitHub's release CDN answers explicit byte ranges (bytes=a-b); it refuses "bytes=-n", so the zip's end is read by position.
Everything in the library is CC0, public domain or MIT (see docs/library/CREDITS.md).
"""
import io, json, os, sys, urllib.request, zipfile

REPO = os.environ.get('LIB', 'richid-stack/Game-assets-new')
BASE = f'https://github.com/{REPO}/releases/download'
PACK_RELEASE = {  # pack -> release tag (from docs/library/RELEASES.md)
    'ambientcg-materials': 'assets-materials', 'polyhaven-textures': 'assets-materials', 'polyhaven-hdris': 'assets-environments', 'polyhaven-models': 'assets-environments',
    'kenney-nature': 'assets-environments', 'fps-kit-vegetation': 'assets-environments', 'fps-kit-buildings': 'assets-buildings', 'kenney-city': 'assets-buildings',
    'kenney-vehicles': 'assets-vehicles', 'rocketbox-avatars': 'assets-characters', 'makehuman-characters': 'assets-characters', 'rocketbox-animations': 'assets-animation',
    'quaternius-ual': 'assets-animation', 'freemotionpack1': 'assets-animation', 'makehuman-equipment': 'assets-weapons', 'kenney-blasters': 'assets-weapons',
    'kenney-audio': 'assets-audio', 'kenney-effects': 'assets-effects',
}

def _open(url, start, end):
    req = urllib.request.Request(url, headers={'Range': f'bytes={start}-{end}', 'User-Agent': 'undead-lab-library'})
    with urllib.request.urlopen(req, timeout=120) as r:
        total = int(r.headers.get('Content-Range', '/0').rsplit('/', 1)[-1] or 0)
        return r.read(), total

class RangeFile(io.RawIOBase):
    """a read-only file whose bytes come from HTTP range requests"""
    def __init__(self, url):
        self.url, self.pos = url, 0
        _, self.size = _open(url, 0, 0)
        self.cache = {}
    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos
    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos
    def read(self, n=-1):
        if n < 0 or self.pos + n > self.size: n = self.size - self.pos
        if n <= 0: return b''
        out, start, end = [], self.pos, self.pos + n
        while start < end:                                   # fetch in 4 MB blocks so zipfile's many small reads stay cheap
            blk = start // 4194304
            if blk not in self.cache:
                a = blk * 4194304; data, _ = _open(self.url, a, min(self.size, a + 4194304) - 1); self.cache = {blk: data} if len(self.cache) > 6 else {**self.cache, blk: data}
            data = self.cache[blk]; o = start - blk * 4194304; take = min(end - start, len(data) - o); out.append(data[o:o + take]); start += take
        self.pos = end
        return b''.join(out)
    def readinto(self, b):
        d = self.read(len(b)); b[:len(d)] = d; return len(d)

def open_zip(release, part): return zipfile.ZipFile(RangeFile(f'{BASE}/{release}/{part}'))

def manifest(pack):
    with urllib.request.urlopen(f'{BASE}/{PACK_RELEASE[pack]}/{pack}.manifest.json', timeout=60) as r: return json.load(r)

if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) >= 3 and a[0] == 'list':
        z = open_zip(a[1], a[2]); [print(f'{i.file_size:>11}  {i.filename}') for i in z.infolist() if len(a) < 4 or a[3] in i.filename]
    elif len(a) == 5 and a[0] == 'get':
        z = open_zip(a[1], a[2]); n = 0
        for i in z.infolist():
            if a[3] in i.filename and not i.is_dir():
                dst = os.path.join(a[4], os.path.basename(i.filename)) if '--flat' in os.environ.get('LIBOPT', '') else os.path.join(a[4], i.filename)
                os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, 'wb').write(z.read(i)); n += 1; print('got', dst, i.file_size)
        print(n, 'files')
    elif len(a) == 3 and a[0] == 'find':
        m = manifest(a[1]); [print(k, v['part'], v['bytes']) for k, v in m['items'].items() if a[2].lower() in k.lower()]
    else: print(__doc__)
