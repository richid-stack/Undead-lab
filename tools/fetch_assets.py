#!/usr/bin/env python3
"""
fetch_assets.py - download the assets listed in godot/assets.json from the asset library's releases into godot/assets/ (git-ignored).

  python3 tools/fetch_assets.py                 fetch everything listed (skips files already there)
  python3 tools/fetch_assets.py ambientcg-materials Asphalt031     fetch one item

godot/assets.json:  { "<pack>": ["<item>", ...], ... }      item names are the keys of the pack's manifest (see docs/library/CATALOG.md)
Only the files of the wanted items are read from the big zips (byte ranges), and files the game never uses are skipped (SKIP).
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import library

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP = re.compile(r'(\.blend1?$|\.usdc?$|\.mtlx$|NormalDX|_PREVIEW|\.url$|\.txt$|4K|8K|16K)', re.I)   # only what Godot needs; 2K maps are the working size

def fetch(pack, item, dest_root):
    only = None
    if '::' in item: item, names = item.split('::', 1); only = tuple(names.split(','))    # "folder::name1,name2": only files whose name starts with one of these
    m = library.manifest(pack); key = next((k for k in m['items'] if k == item or k.endswith('/' + item)), None)
    if not key: print(f'  !! {pack}/{item} is not in the manifest'); return 0
    part = m['items'][key]['part']; z = library.open_zip(library.PACK_RELEASE[pack], part); n = 0
    marker = f'{pack}/{key}/'
    for i in z.infolist():
        if i.is_dir() or marker not in i.filename or (SKIP.search(i.filename) and 'KEEP' not in os.environ): continue
        if only and not os.path.basename(i.filename).startswith(only): continue
        rel = i.filename.split(marker, 1)[1]; dst = os.path.join(dest_root, pack, item, rel)
        if os.path.exists(dst) and os.path.getsize(dst) == i.file_size: continue
        os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, 'wb').write(z.read(i)); n += 1
    print(f'  {pack}/{item}: {n} files from {part}'); return n

if __name__ == '__main__':
    dest = os.path.join(ROOT, 'godot', 'assets'); urls = []
    if len(sys.argv) == 3: fetch(sys.argv[1], sys.argv[2], dest)
    else:
        want = json.load(open(os.path.join(ROOT, 'godot', 'assets.json')))
        urls = want.pop('_urls', [])      # single files from other CC0 mirrors (zuujis-cc0 on GitHub): [url, path under godot/assets]
        raw = want.pop('_raw', [])        # scans far too heavy for the game as they are: Godot must not import them; Blender decimates them into godot/world/props
        for pack, items in want.items():
            for item in items: fetch(pack, item, dest)
        for r in raw:
            d = os.path.join(dest, r)
            if os.path.isdir(d): open(os.path.join(d, '.gdignore'), 'w').write('')

    import urllib.request
    for url, rel in urls:
        dst = os.path.join(dest, rel)
        if os.path.exists(dst) and os.path.getsize(dst) > 1000: continue
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with urllib.request.urlopen(url, timeout=120) as r, open(dst, 'wb') as f: f.write(r.read())
        print('  mirror', rel, os.path.getsize(dst) // 1024, 'KB')
