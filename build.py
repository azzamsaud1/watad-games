"""يبني الموقع من ملفات src/ وملف الهوية.

  python3 build.py                     # وتد: يكتب index.html و offline.html و sw.js و manifest.json هنا
  python3 build.py BRAND_DIR OUT_DIR   # هوية ثانية في مجلد خارجي

مجلد الهوية فيه:
  brand.json   الاسم والألوان والإعدادات (packMode: toggle يخلي الباقة الخاصة تنقفل وتنفتح،
               merge يدمج من الباقة keepPack فقط ويشيل الباقي)
  logo.webp    الشعار
  head.html    وسوم الوصف والمشاركة للصفحة الأونلاين (اختياري)
  questions.json  أسئلة إضافية أو تعديلات خاصة بالهوية (اختياري): {"q":[...],"override":{id:{...}},"exclude":[ids]}
  icons/       أي ملفات تنسخ مثل ما هي لمجلد الإخراج (اختياري)
"""
import base64
import hashlib
import json
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'src')
BRAND = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'brands', 'watad')
OUT = sys.argv[2] if len(sys.argv) > 2 else HERE

AR_RANGE = ('U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,'
            'U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC,U+102E0-102FB,U+10E60-10E7E,U+10EC2-10EC4,U+10EFC-10EFF,U+1EE00-1EEFF')
LAT_RANGE = ('U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,'
             'U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD')
FONTS = [('Readex Pro', 400, 'readex-pro-arabic-400-normal', AR_RANGE), ('Readex Pro', 600, 'readex-pro-arabic-600-normal', AR_RANGE),
         ('Readex Pro', 700, 'readex-pro-arabic-700-normal', AR_RANGE), ('Readex Pro', 400, 'readex-pro-latin-400-normal', LAT_RANGE),
         ('Readex Pro', 700, 'readex-pro-latin-700-normal', LAT_RANGE), ('Lalezar', 400, 'lalezar-arabic-400-normal', AR_RANGE),
         ('Lalezar', 400, 'lalezar-latin-400-normal', LAT_RANGE)]


def rd(p, mode='r'):
    with open(p, mode, **({} if 'b' in mode else {'encoding': 'utf-8'})) as f:
        return f.read()


def b64(p):
    return base64.b64encode(rd(p, 'rb')).decode()


def js(v):
    """JSON آمن داخل <script>"""
    return json.dumps(v, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')


def questions(br):
    data = json.loads(rd(os.path.join(SRC, 'questions.json')))
    cats, rows = data['cats'], data['q']
    extra = os.path.join(BRAND, 'questions.json')
    ov, ex = {}, set()
    if os.path.exists(extra):
        e = json.loads(rd(extra))
        cats.update(e.get('cats', {}))
        ov, ex = e.get('override', {}), set(e.get('exclude', []))
        rows = rows + e.get('q', [])
    ids = [r['id'] for r in rows]
    assert len(ids) == len(set(ids)), 'معرّف سؤال مكرر'
    mode = br.get('packMode', 'toggle')
    keep = set(br.get('keepPack', []))
    bank, wrong = [], {}
    for r in rows:
        if r['id'] in ex:
            continue
        r = dict(r, **ov.get(r['id'], {}))
        p = r.get('p')
        if mode == 'merge':
            if p == 'w' and r['id'] not in keep:
                continue
            p = None
        assert r['c'] in cats and r['l'] in (1, 2, 3) and r['q'] and r['a'], r
        assert len(r.get('w', [])) >= 3, ('يحتاج ٣ خيارات خاطئة', r['id'])
        bank.append([r['c'], r['q'], r['a'], r.get('x'), 'w' if p == 'w' else None, r['l'] * 200, 'd' if p == 'd' else None])
        wrong[r['q'] + '‖' + str(r['a']).strip()] = r['w']
    return cats, bank, wrong


def build():
    br = json.loads(rd(os.path.join(BRAND, 'brand.json')))
    cats, bank, wrong = questions(br)
    BR = {k: v for k, v in br.items() if k not in ('css', 'manifest', 'keepPack', 'packMode', 'cache')}
    BR['logo'] = 'data:image/webp;base64,' + b64(os.path.join(BRAND, 'logo.webp'))
    fonts = '\n'.join('@font-face{font-family:"%s";font-style:normal;font-display:swap;font-weight:%d;src:url(data:font/woff2;base64,%s) format("woff2");unicode-range:%s}'
                      % (fam, w, b64(os.path.join(SRC, 'fonts', f + '.woff2')), rng) for fam, w, f, rng in FONTS)
    css = '\n'.join([fonts, rd(os.path.join(SRC, 'style.css')), rd(os.path.join(SRC, 'theme.css')), br.get('css', '')])
    app = rd(os.path.join(SRC, 'app.js'))
    data = 'var CATN=%s;\nvar BANK=%s;\nvar WRONG=%s;\n' % (js(cats), js(bank), js(wrong))
    app = app.replace('/*@@DATA@@*/', data, 1)
    head_extra = os.path.join(BRAND, 'head.html')
    pages = {}
    for name, online in (('index.html', True), ('offline.html', False)):
        body = 'var BR=%s;\n' % js(BR) + ('' if online else 'window.QURAN_INLINE=%s;\n' % rd(os.path.join(SRC, 'quran.json')).replace('</', '<\\/')) + app.replace('/*@@ONLINE@@*/', rd(os.path.join(SRC, 'online.js' if online else 'offline-stub.js')), 1)
        meta = ''
        if online:
            meta = (rd(head_extra) if os.path.exists(head_extra) else '') + \
                '<link rel="manifest" href="manifest.json">\n<meta name="theme-color" content="#070a0d">\n<link rel="apple-touch-icon" href="icon-192.png">\n'
        pages[name] = ('<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n<meta charset="utf-8">\n'
                       '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
                       '<title>%s</title>\n'
                       '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
                       '<link href="https://fonts.googleapis.com/css2?family=Amiri+Quran&display=swap" rel="stylesheet">\n%s'
                       '<style>%s</style>\n</head>\n<body>\n<div class="wrap" id="app"></div>\n<script>\n%s</script>\n</body>\n</html>\n'
                       ) % (br['title'], meta, css, body)
    os.makedirs(OUT, exist_ok=True)
    for name, html in pages.items():
        with open(os.path.join(OUT, name), 'w', encoding='utf-8') as f:
            f.write(html)
    ver = hashlib.sha1(pages['index.html'].encode()).hexdigest()[:10]
    with open(os.path.join(OUT, 'sw.js'), 'w', encoding='utf-8') as f:
        f.write(rd(os.path.join(SRC, 'sw.js')).replace('__CACHE__', '%s-%s' % (br.get('cache', br['id']), ver)))
    man = dict(br.get('manifest', {}), start_url='./', scope='./', display='standalone', dir='rtl', lang='ar',
               background_color='#070a0d', theme_color='#070a0d',
               icons=[{'src': 'icon-192.png', 'sizes': '192x192', 'type': 'image/png'}, {'src': 'icon-512.png', 'sizes': '512x512', 'type': 'image/png'}])
    with open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(man, f, ensure_ascii=False)
    shutil.copy(os.path.join(SRC, 'quran.json'), os.path.join(OUT, 'quran.json'))
    icons = os.path.join(BRAND, 'icons')
    if os.path.isdir(icons):
        for fn in os.listdir(icons):
            shutil.copy(os.path.join(icons, fn), os.path.join(OUT, fn))
    print('%s: %d سؤال، %s' % (br['name'], len(bank), OUT))


if __name__ == '__main__':
    build()
