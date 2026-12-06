#!/usr/bin/env python3
"""Re-roots the misfiled word families in the Mac app's copy of data/morph.json.

morph.json files some families under a neighbouring heading (استئناف and أنف under انا "I", بكر under بكا, جبر under
جار, حرب under حر). The Desk's dictionary panel (engine.js) then shows the wrong root and the wrong Hans Wehr entry.
build-app.sh runs this on the bundled copy only; the website's data/ is not touched.

The list of corrections is read from BuckwalterAnalyzer.misfiledRoots (the AI harness uses the same list), and a stem
is re-rooted under the same rule: the filed root leaves a radical unexplained and the corrected root accounts for every
letter but pattern letters.

usage: patch-morph-roots.py <BuckwalterAnalyzer.swift> <bundle web root>
"""
import json, os, re, sys

swift_path, web_root = sys.argv[1], sys.argv[2]
src = open(swift_path, encoding='utf-8').read()
block = re.search(r'static let misfiledRoots: \[String: \[String\]\] = \[(.*?)\n    \]', src, re.S)
if not block:
    sys.exit('patch-morph-roots: misfiledRoots not found in ' + swift_path)
fixes = {m.group(1): re.findall(r'"([^"]+)"', m.group(2))
         for m in re.finditer(r'"([^"]+)":\s*\[([^\]]*)\]', block.group(1))}

DIA = re.compile('[ؐ-ًؚ-ٰٟۖ-ۭـ]')
def skeleton(s):
    s = DIA.sub('', s).replace(' ', '')
    for a in 'أإآٱءؤئ':
        s = s.replace(a, 'ا')
    return s.replace('ى', 'ي')
def root_letters(raw):
    halves = raw.split('/', 1)
    first = ''.join(c for c in halves[0] if 'ء' <= c <= 'ي')
    if len(halves) == 2 and len(first) < 3:
        tail = ''.join(c for c in halves[1] if 'ء' <= c <= 'ي')
        if len(tail) >= 2:
            first += tail[1:]
    if len(first) == 2:
        first += first[-1]
    return skeleton(first)
PATTERN = set('استمنةيو')
def explains(word, radicals):
    i = 0
    for c in word:
        if i < len(radicals) and c == radicals[i]:
            i += 1
        elif c not in PATTERN | {'ا'}:
            return False
    return i == len(radicals)

morph_path = os.path.join(web_root, 'data', 'morph.json')
hw_path = os.path.join(web_root, 'data', 'hw.json')
m = json.load(open(morph_path, encoding='utf-8'))
hw = json.load(open(hw_path, encoding='utf-8'))
# Hans Wehr root entries: [id, letters, text, isRoot, rootId, ...]
hw_roots = {}
for e in hw['entries']:
    if len(e) > 4 and e[3]:
        hw_roots.setdefault(skeleton(e[1]), []).append(e[4])

roots = m['roots']
by_raw = {r[0]: i for i, r in enumerate(roots)}
new_index = {}
def index_for(option):
    if option not in new_index:
        ids = sorted(set(hw_roots.get(skeleton(option), [])))
        roots.append([option, ids])
        new_index[option] = len(roots) - 1
    return new_index[option]

changed = 0
targets = {by_raw[raw]: opts for raw, opts in fixes.items() if raw in by_raw}
for rows in m['stems'].values():
    for row in rows:
        if len(row) < 5 or row[3] not in targets:
            continue
        filed = set(root_letters(roots[row[3]][0]))
        word = skeleton(row[4] or row[0])
        if not any(c not in filed and c not in PATTERN | {'ا'} for c in word):
            continue
        for option in targets[row[3]]:
            if explains(word, skeleton(option)):
                idx = index_for(option)
                row[3] = idx
                if len(row) > 5:
                    row[5] = roots[idx][1]
                changed += 1
                break

with open(morph_path, 'w', encoding='utf-8') as f:
    json.dump(m, f, ensure_ascii=False, separators=(',', ':'))
missing = [o for o, i in new_index.items() if not roots[i][1]]
print(f'patch-morph-roots: re-rooted {changed} stems into {len(new_index)} roots'
      + (f' (no Hans Wehr root entry for {", ".join(missing)})' if missing else ''))
