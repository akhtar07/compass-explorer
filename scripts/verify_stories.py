#!/usr/bin/env python
"""Static check of the story scripts (src/stories/*.json). No browser, no data file is written.

  - a story sentence, title, summary or label holds no digit: every number is a {placeholder} that the panel reads
    from the page ("macro-F1" is the one name with a digit that is let through);
  - every placeholder has a value spec with a selector, and no value spec is unused;
  - every step has a route, a target and exactly two sentences; no em dash anywhere;
  - a story brief holds choices only (strings and lists of strings, apart from the schema version v).
The walk over the built site is scripts/story_walk.py.

  python scripts/verify_stories.py            # PASS / FAIL
  python scripts/verify_stories.py --mutate   # also shows that a typed number and a missing value spec are caught
"""
import json, re, sys, glob, os, copy
HERE = os.path.dirname(os.path.abspath(__file__)); APP = os.path.dirname(HERE)
ALLOW = ['macro-F1']

def text_fields(story):
    yield 'title', story.get('title', ''); yield 'summary', story.get('summary', '')
    for i, s in enumerate(story.get('steps', [])):
        yield f'step {i + 1} label', s.get('label', '')
        for j, t in enumerate(s.get('text', [])): yield f'step {i + 1} sentence {j + 1}', t

def lint(story):
    bad = []
    for where, t in text_fields(story):
        bare = re.sub(r'\{\w+\}', '', t)
        for a in ALLOW: bare = bare.replace(a, '')
        if re.search(r'\d', bare): bad.append(f'{where}: a digit is typed into the text: {t!r}')
        if '—' in t: bad.append(f'{where}: em dash')
        if not t.strip(): bad.append(f'{where}: empty')
    if not re.fullmatch(r'[a-z]+', story.get('id', '')): bad.append('id missing')
    for k, v in (story.get('brief') or {}).items():
        if k == 'v': continue
        if not (isinstance(v, str) or (isinstance(v, list) and all(isinstance(x, str) for x in v))) or re.search(r'\d', json.dumps(v)): bad.append(f'brief.{k}: a brief holds choices only')
    if not story.get('steps'): bad.append('no steps')
    for i, s in enumerate(story.get('steps', [])):
        w = f'step {i + 1}'
        if not (isinstance(s.get('nav'), list) and s['nav'] and isinstance(s['nav'][0], str)): bad.append(f'{w}: no route')
        if not s.get('target'): bad.append(f'{w}: no target')
        if len(s.get('text', [])) != 2: bad.append(f'{w}: a step says two sentences')
        used = set(re.findall(r'\{(\w+)\}', ' '.join(s.get('text', [])))); vals = s.get('values') or {}
        for u in sorted(used - set(vals)): bad.append(f'{w}: placeholder {{{u}}} has no value spec')
        for u in sorted(set(vals) - used): bad.append(f'{w}: value {u} is not used')
        for k, spec in vals.items():
            if not spec.get('sel'): bad.append(f'{w}: value {k} has no selector')
        for spec in list(vals.values()) + list(s.get('expect') or []):
            if spec.get('re'):
                try: re.compile(spec['re'])
                except re.error as e: bad.append(f'{w}: bad pattern {spec["re"]!r}: {e}')
        if s.get('brief') and not story.get('brief'): bad.append(f'{w}: asks for a brief the story does not have')
        if s.get('ref') and '—' in s['ref']: bad.append(f'{w}: em dash in ref')
    return bad

def load():
    return [json.load(open(p, encoding='utf8')) for p in sorted(glob.glob(os.path.join(APP, 'src', 'stories', '*.json')))]

if __name__ == '__main__':
    stories = load(); fails = 0
    for s in stories:
        bad = lint(s); fails += len(bad)
        print(('ok   ' if not bad else 'FAIL ') + f"{s.get('id')}: {len(s.get('steps', []))} steps, {sum(len(x.get('values') or {}) for x in s.get('steps', []))} live values")
        for b in bad: print('     ', b)
    if len(stories) != 5: print('FAIL five stories expected, found', len(stories)); fails += 1
    if '--mutate' in sys.argv:
        m = copy.deepcopy(stories[0]); m['steps'][0]['text'][0] += ' About 200 MPa.'
        ok1 = any('digit' in b for b in lint(m)); print(('ok   ' if ok1 else 'FAIL ') + 'mutation: a typed number is caught')
        m = copy.deepcopy(stories[0]); m['steps'][0]['values'].pop(next(iter(m['steps'][0]['values'])))
        ok2 = any('no value spec' in b for b in lint(m)); print(('ok   ' if ok2 else 'FAIL ') + 'mutation: a placeholder without a value spec is caught')
        fails += (not ok1) + (not ok2)
    print('verify_stories', 'PASS' if not fails else f'FAIL ({fails})'); sys.exit(1 if fails else 0)
