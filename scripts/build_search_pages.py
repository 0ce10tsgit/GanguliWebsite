"""Refresh crawlable HTML and sitemap after editing blog posts or the public board."""
import json
import re
from html import escape, unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BLOG = ROOT / 'blog'
SITE = 'https://ganguli.dev'
urls = ['/', '/blog/', '/kanban/', '/tools/text-editor/', '/pitch/pitch.html', '/pitch/resume.pdf',
        '/compiler/', '/playground/', '/llms.txt']
nav = (BLOG / 'index.html').read_text(encoding='utf-8').split('id="sr-nav"', 1)[1].split('</nav>', 1)[0]
for slug, label in re.findall(r'<a href="([a-z0-9-]+)/">(.*?)</a>', nav):
    title = unescape(label.replace('<br>', ' '))
    text = (BLOG / 'posts' / (slug + '.txt')).read_text(encoding='utf-8').strip()
    blocks = re.split(r'\n\s*\n', text)
    if blocks[0] == title:
        blocks.pop(0)
    body = []
    for block in blocks:
        img = re.fullmatch(r'<img ([\w-]+\.jpg)>', block.strip())
        vid = re.fullmatch(r'<video\s+(\S+?)(?:\s+"([^"]*)")?\s*>', block.strip(), re.I)
        if img:
            body.append(f'<img src="../posts/{img[1]}" alt="">')
        elif vid:
            src = vid[1]
            caption = f'<p>{escape(vid[2])}</p>' if vid[2] else ''
            if re.search(r'\.(mp4|webm|m4v|mov)(\?|#|$)', src, re.I):
                if not re.match(r'https?:', src, re.I):
                    src = f'../posts/{src}'
                body.append(f'<video src="{escape(src)}#t=0.001" controls playsinline preload="metadata" style="display:block;max-width:100%;max-height:80vh;margin:auto"></video>{caption}')
                continue
            drive = re.search(r'drive\.google\.com/file/d/([\w-]+)', src)
            yt = re.search(r'(?:youtube\.com/watch\?v=|youtu\.be/)([\w-]+)', src)
            if drive:
                src = f'https://drive.google.com/file/d/{drive[1]}/preview'
            elif yt:
                src = f'https://www.youtube.com/embed/{yt[1]}'
            body.append(f'<iframe src="{escape(src)}" title="Video" allow="autoplay; fullscreen" allowfullscreen style="width:100%;aspect-ratio:16/9;border:0"></iframe>{caption}')
        else:
            body.append(f'<p>{escape(block.strip())}</p>')
    url = f'/blog/{slug}/'
    urls.append(url)
    directory = BLOG / slug
    directory.mkdir(exist_ok=True)
    (directory / 'index.html').write_text(f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(title)} | Oyon Ganguli</title><link rel="canonical" href="{SITE}{url}">
<style>body{{max-width:68ch;margin:3rem auto;padding:0 1rem;font:1.1rem/1.65 system-ui}}img{{max-width:100%;height:auto}}</style></head>
<body><nav><a href="../">Blog</a> · <a href="../#{slug}">Canvas version</a></nav><main><article><h1>{escape(title)}</h1>
{chr(10).join(body)}
</article></main></body></html>
''', encoding='utf-8')

board = ROOT / 'kanban'
data = json.loads((board / 'kanban.json').read_text(encoding='utf-8'))
lines = ['<h1>Some Projects</h1>']
for column in data['columns']:
    lines.extend([f'<h2>{escape(column["title"])}</h2>', '<ul>'])
    for card in column['cards']:
        desc = f'<p>{escape(card["description"])}</p>' if card.get('description') else ''
        lines.append(f'<li>{escape(card["title"])}{desc}</li>')
    lines.append('</ul>')
page = board / 'index.html'
start, end = b'<!-- generated projects:start -->', b'<!-- generated projects:end -->'
before, rest = page.read_bytes().split(start)
_, after = rest.split(end)
page.write_bytes(before + start + ('\r\n' + '\r\n'.join(lines) + '\r\n').encode() + end + after)
(ROOT / 'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(f'  <url><loc>{SITE}{u}</loc></url>\n' for u in urls) + '</urlset>\n', encoding='utf-8')
