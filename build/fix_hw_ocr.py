"""Correct OCR errors in Hans Wehr (data/hw.json) in place. Safe to run more than once.

Run after build.py and before split_hw.py:
    python3 -I build/fix_hw_ocr.py data/
    python3 -I build/split_hw.py data/

What it fixes:
  T  transliteration letters the scan lost or confused: ṯ ḏ ḵ ḡ (printed with a line under them) came out as
     t d k g, and ṭ ṯ, ḳ ḵ, ḍ ḏ were mixed up. Each Latin word is matched letter by letter against the Arabic it
     spells (the word just before it, or the entry's root for a verbal noun in parentheses); only those letters
     change, and only when the whole word lines up.
  P  printed page numbers that ended up inside definitions ("defy death 58").
  H  vowelled verbs: a hamza read as a bare alif (تَاَثَّمَ -> تَأَثَّمَ), and a stray vowel on a long ā or a final ى.
  J  invisible characters, "to he" for "to be", "u I a" for the vowel classes "u i a".
  E  English misspellings, from the reviewed list build/hw_fixes.tsv.
"""
import json, os, re, sys

OUT = sys.argv[1] if len(sys.argv) > 1 else 'data'
HERE = os.path.dirname(os.path.abspath(__file__))
path = os.path.join(OUT, 'hw.json')
hw = json.load(open(path, encoding='utf-8'))
E, F = hw['entries'], hw['forms']
by_id = {e[0]: e for e in E}

# ---------- T ----------
V = '[aiueoāīūēō]*'
LET = {  # Arabic letter -> (what the scan may show, the letter Hans Wehr prints; None = nothing to fix)
    'ب': ('b', None), 'ت': ('t', None), 'ث': ('[tṯṭ]', 'ṯ'), 'ج': ('j', None), 'ح': ('[ḥh]', 'ḥ'),
    'خ': ('[kḵḳ]', 'ḵ'), 'د': ('d', None), 'ذ': ('[dḏḍ]', 'ḏ'), 'ر': ('r', None), 'ز': ('z', None),
    'س': ('s', None), 'ش': ('š', None), 'ص': ('[ṣs]', 'ṣ'), 'ض': ('[ḍd]', 'ḍ'), 'ط': ('[ṭṯt]', 'ṭ'),
    'ظ': ('[ẓz]', 'ẓ'), 'ع': ('[‘’\']', '‘'), 'غ': ('[gḡġ]', 'ḡ'), 'ف': ('f', None), 'ق': ('[qḳ]', 'q'),
    'ك': ('k', None), 'ل': ('l', None), 'م': ('m', None), 'ن': ('n', None), 'ه': ('h', None),
}
GLIDE = {'و': '(?:w|ū|u|ō|aw)', 'ي': '(?:y|ī|i|ē|ai|ay)', 'ى': '(?:ā|a|ā’|an)?', 'ا': '(?:ā|a|’)?',
         'ة': '(?:a|at|ah)?', 'ء': '’?', 'أ': '’?', 'إ': '’?', 'آ': '’?ā', 'ؤ': '’', 'ئ': '’', 'ٱ': ''}
DIAC = re.compile('[ً-ْٰ]')
_pat_cache = {}

def word_pattern(ar):
    if ar in _pat_cache:
        return _pat_cache[ar]
    a, pre, res = DIAC.sub('', ar), '', (None, None)
    if a.startswith('ال') and len(a) > 3:
        a, pre = a[2:], r"(?:al-|a[lnrtdszṭḍṣẓṯḏšḵ]-|l-|[a-z]{1,2}-)?"
    pat, slots = '^' + pre + V, []
    for ch in a:
        if ch in LET:
            rx, canon = LET[ch]
            if canon:
                pat += '(' + rx + '(?:' + rx + ')?)'      # the optional second copy is a doubled (shadda) letter
                slots.append(canon)
            else:
                pat += rx + '{1,2}'
        elif ch in GLIDE:
            pat += GLIDE[ch]
        else:
            break
        pat += V
    else:
        if slots:
            res = (re.compile(pat + '[-’]?' + V + '$'), slots)
    _pat_cache[ar] = res
    return res

def fix_translit(ar, lat):
    pat, slots = word_pattern(ar)
    m = pat and pat.match(lat)
    if not m:
        return lat
    out, last = [], 0
    for g, canon in enumerate(slots, 1):
        out += [lat[last:m.start(g)], canon * (m.end(g) - m.start(g))]
        last = m.end(g)
    return ''.join(out) + lat[last:]

AR_WORD = r'[ء-يٰٱً-ْ]+'
PAIR = re.compile('(' + AR_WORD + r')(\s+)([a-zA-Zāīūēōḥṣḍṭẓṯḏḵḳšḡ‘’\'\-]+)')
VNOUN = re.compile(r"([(,] ?)([a-zāīūḥṣḍṭẓṯḏḵḳšḡ‘’-]{3,})(?=[,)])")
# English words a verbal-noun slot could be mistaken for (checked against every match this rule makes)
NOT_TRANSLIT = set('''act add bad bed bet big bit cut dad did dig dog get god got gut hat hit hot hut kid kit tab
tag tea ten tip top tub tug wit gift tact text'''.split())

def fix_t(text, root):
    text = PAIR.sub(lambda m: m.group(1) + m.group(2) + fix_translit(m.group(1), m.group(3)), text)
    if root:
        text = VNOUN.sub(lambda m: m.group(0) if m.group(2) in NOT_TRANSLIT
                         else m.group(1) + fix_translit(root, m.group(2)), text)
    return text

# ---------- H ----------
def root_hamzated(rid):
    r = by_id.get(rid)
    if not r:
        return True
    tr, head = r[6] or '', r[2].split(' ')[0]
    return '’' in tr or bool(re.match('[aiuāīū]', tr)) or bool(re.search('[أإآءؤئ]', head)) or head.startswith('ا')

def fix_verb(v, hamzated):
    v = re.sub('^اَا', 'آ', v)                     # اَاتَى -> آتَى
    v = re.sub('^ا(?=[َُ])', 'أ', v)               # اَبَّدَ -> أَبَّدَ (اِ is hamzat al-wasl and stays)
    if hamzated:
        v = re.sub('(?<=َ)ا(?=[َْ])', 'أ', v)      # تَاَبَّطَ -> تَأَبَّطَ, اِسْتَاْنَفَ -> اِسْتَأْنَفَ
        v = re.sub('(?<=ِ)ا(?=[َْ])', 'ئ', v)
    else:
        v = re.sub('(?<=َ)ا[َْ]', 'ا', v)          # hollow verb: اِرْتَاَحَ -> اِرْتَاحَ
    v = v.replace('أَا', 'آ')                      # تَأَاخَوَ -> تَآخَوَ
    return re.sub('ىَ$', 'ى', v)                   # a final alif maqsura carries no fatha

def fix_h(text, rid):
    return re.sub(r'(</b>\s*\()([^)<]+)(\))',
                  lambda m: m.group(1) + fix_verb(m.group(2), root_hamzated(rid)) + m.group(3), text)

# ---------- J ----------
JUNK = [(re.compile('[-­]'), ''),
        (re.compile(r'(?<=\b[aiu]) I (?=[aiu]\b)'), ' i '),
        (re.compile(r'(?<=\bto) he (?=[a-z])'), ' be '),
        (re.compile(r'•\.th\.'), 's.th.'), (re.compile(r'•\.o\.'), 's.o.')]

def fix_j(text):
    for rx, r in JUNK:
        text = rx.sub(r, text)
    return text

# ---------- P ----------
PAGE = re.compile(r'(?<=[\w,;.)\]’]) (\d{2,4})(?=\s[a-z(]|$)')
PSTOP = set('''in of the about pl no nr to and or at than from page with for by century vol chapter sura verse
approx some over under after before'''.split())

def fix_p(text):
    def rep(m):
        before = text[:m.start()].split()
        if (before and before[-1].lower().strip('.,') in PSTOP) or not 10 <= int(m.group(1)) <= 1310:
            return m.group(0)
        return ''
    return PAGE.sub(rep, text)

# ---------- E ----------
efix = {}
for line in open(os.path.join(HERE, 'hw_fixes.tsv'), encoding='utf-8'):
    if line.startswith('#') or not line.strip():
        continue
    wrong, right, rid = line.rstrip('\n').split('\t')
    efix.setdefault(int(rid), []).append(
        (re.compile(r'(?<![\w&])' + re.escape(wrong) + (r'(?![\w&])' if wrong[-1].isalnum() else '')), right))

def fix_e(text, rid):
    for rx, right in efix.get(rid, ()):
        text = rx.sub(right, text)
    return text

# ---------- apply ----------
def fix_text(text, rid):
    root = by_id[rid][1] if rid in by_id else ''
    text = fix_j(text)          # junk and page numbers first: either can sit between an Arabic word and its
    text = fix_p(text)          # transliteration and stop the two lining up
    text = fix_t(text, root)
    text = fix_e(text, rid)
    return fix_h(text, rid)

changed = 0
for e in E:
    new = fix_text(e[2], e[4])
    tr = fix_translit(e[1], e[6]) if e[6] else e[6]
    changed += (new != e[2]) + (tr != e[6])
    e[2], e[6] = new, tr
for f in F:
    new, verb = fix_text(f[3], f[0]), fix_verb(f[2], root_hamzated(f[0]))
    changed += (new != f[3]) + (verb != f[2])
    f[2], f[3] = verb, new

json.dump(hw, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('fix_hw_ocr:', changed, 'fields corrected')
