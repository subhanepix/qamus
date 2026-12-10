"""Build offline Lisān al-ʿArab (Ibn Manẓūr) dictionary shards from OpenITI mARkdown.

Usage:
    python3 build/build_lisan.py <lisan.mARkdown> <data_dir>

Outputs:
    <data_dir>/lisan/<hex1>_<hex2>.json   (2-letter root prefix shards: {normRoot: [html, ...]})
    <data_dir>/lisan/roots.json           (sorted array of indexed normRoot keys)
"""
import html as H
import json
import os
import re
import sys
from collections import defaultdict

if len(sys.argv) < 3:
    print("Usage: python3 build/build_lisan.py <lisan.mARkdown> <data_dir>", file=sys.stderr)
    sys.exit(1)

SRC, OUT = sys.argv[1], sys.argv[2]

DIAC = re.compile('[ؐ-ًؚ-ٰٟۖ-ۭـ]')
HAMZA = str.maketrans({'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ء': 'ا', 'ؤ': 'ا', 'ئ': 'ا',
                       'ى': 'ي', 'ة': 'ه', 'ک': 'ك', 'ی': 'ي'})
ORDER = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'


def norm(s):
    """Must stay identical to norm() in engine.js and build_arabic.py."""
    return DIAC.sub('', s or '').translate(HAMZA).strip()


def esc(s):
    return H.escape(s, quote=False)


# ---- Align keys with Hans Wehr root spellings when present ----
hw = json.load(open(os.path.join(OUT, 'hw.json'), encoding='utf-8'))
by_id = {e[0]: e for e in hw['entries']}
hw_roots = {norm(e[1]) for e in hw['entries'] if e[3] and e[0] == e[4]}
hw_word_root = {}
for e in hw['entries']:
    hw_word_root.setdefault(norm(e[1]), norm(by_id[e[4]][1]))


def variants(n):
    out = [n]
    if len(n) == 3 and n[1] == n[2]:
        out.append(n[:2])
    if len(n) == 2:
        out.append(n + n[1])
    alt = {'ا': 'وي', 'و': 'يا', 'ي': 'وا'}
    for i, c in enumerate(n):
        for a in alt.get(c, ''):
            out.append(n[:i] + a + n[i + 1:])
    return out


def root_key(head):
    n = norm(head).replace(' ', '')
    for v in variants(n):
        if v in hw_roots:
            return v
    if n in hw_word_root:
        return hw_word_root[n]
    if len(n) > 3 and n.endswith('ا') and n[:-1] in hw_roots:
        return n[:-1]
    return n


PAGE_RE = re.compile(r'\bPageV\d+P\d+[a-zA-Z]?\b')
MS_RE = re.compile(r'\bms\d+\b')
FN_RE = re.compile(r'\s*«[\d٠-٩]+»')
HEAD_RE = re.compile(r'^###\s+\$\s*(.+?)\s*:\s*(.*)$')
# OpenITI Shamela files put punctuation like `؛` or `،` at start of `#` after quotes
PUNCT_LEAD_RE = re.compile(r'^[،؛.!:؟\)\]]')


def clean_chunk(s):
    s = PAGE_RE.sub('', s)
    s = MS_RE.sub('', s)
    s = FN_RE.sub('', s)
    s = s.replace('*', '')
    s = re.sub(r'[ \t\xa0]+', ' ', s).strip()
    return s


def format_paragraphs(raw_lines):
    paras = []
    for raw in raw_lines:
        s = raw.strip()
        if not s:
            continue
        if s.startswith('~~'):
            c = clean_chunk(s[2:])
            if c:
                if paras:
                    paras[-1] = (paras[-1] + ' ' + c).strip()
                else:
                    paras.append(c)
            continue
        if s.startswith('#'):
            s = s.lstrip('#').strip()
        c = clean_chunk(s)
        if not c:
            continue
        if paras and PUNCT_LEAD_RE.match(c):
            # Attach leading punctuation back onto the previous paragraph cleanly,
            # starting a new paragraph only if substantial text follows it.
            paras[-1] = re.sub(r'\s+([،؛.!:؟])', r'\1', paras[-1] + c)
        else:
            paras.append(c)
    return '<br>'.join(esc(p) for p in paras if p)


raw_text = open(SRC, encoding='utf-8').read()
lines = raw_text.splitlines()
start = next((i + 1 for i, l in enumerate(lines) if l.strip() == '#META#Header#End#'), 0)

entries = []
cur_head = None
cur_lines = []


def flush():
    global cur_head, cur_lines
    if not cur_head:
        return
    body_html = format_paragraphs(cur_lines)
    if body_html:
        entries.append((cur_head, f'<b>{esc(cur_head)}</b>: {body_html}'))
    cur_head = None
    cur_lines = []


for line in lines[start:]:
    m = HEAD_RE.match(line)
    if m:
        flush()
        cur_head = clean_chunk(m.group(1))
        rest = clean_chunk(m.group(2))
        cur_lines = [rest] if rest else []
        continue
    if line.startswith('### |'):
        flush()
        continue
    if cur_head is not None:
        cur_lines.append(line)

flush()

# Shard by 2-letter hex prefix (falling back to 1-letter hex for 1-char keys)
shards = defaultdict(lambda: defaultdict(list))
for head, entry_html in entries:
    k = root_key(head)
    if not k:
        continue
    prefix = k[:2] if len(k) >= 2 else k[:1]
    shard_id = '_'.join('%04x' % ord(ch) for ch in prefix)
    shards[shard_id][k].append(entry_html)

out_dir = os.path.join(OUT, 'lisan')
os.makedirs(out_dir, exist_ok=True)
for old in os.listdir(out_dir):
    if old.endswith('.json'):
        os.remove(os.path.join(out_dir, old))

total_bytes = 0
max_bytes = 0
max_file = ''
for shard_id, roots_map in shards.items():
    fp = os.path.join(out_dir, f'{shard_id}.json')
    with open(fp, 'w', encoding='utf-8') as f:
        json.dump(roots_map, f, ensure_ascii=False, separators=(',', ':'))
    sz = os.path.getsize(fp)
    total_bytes += sz
    if sz > max_bytes:
        max_bytes = sz
        max_file = fp

all_roots = sorted({rk for m in shards.values() for rk in m})
with open(os.path.join(out_dir, 'roots.json'), 'w', encoding='utf-8') as f:
    json.dump(all_roots, f, ensure_ascii=False, separators=(',', ':'))

filed = sum(1 for r in all_roots if r in hw_roots)
print(f'lisan entries: {len(entries)} | unique roots: {len(all_roots)} | under HW roots: {filed}')
print(f'shards: {len(shards)} | total: {total_bytes / (1024 * 1024):.2f} MB | max shard: {max_bytes / 1024:.1f} KB ({os.path.basename(max_file)})')
