#!/usr/bin/env python
"""Walk test of Story mode over a built site (vite preview). Needs Python playwright.

Every step of all five stories is run by clicking through the panel, at each width given. A step fails when
  - the panel does not reach data-status="ok" (target, a live value or an assumption of the sentence is not on the page),
  - the marked element is not the script's target, or lies under the sticky header, the bottom sheet or the side panel,
  - a live value is empty, or holds no digit although it is a number,
  - the page is wider than the window, or the browser console shows an error.
Also checked: the three entry points (landing page, Case studies, quick jump) and the link #/cases?story=<id>,
"back", leaving a tour (the reader's own brief comes back), and "do it with your own part".

  python scripts/story_walk.py [--base http://127.0.0.1:4391/] [--widths 1280,375] [--shots DIR] [--themes light,dark] [--only id,id]
  python scripts/story_walk.py --mutate     # hides one hook on the page: the walk must then report that step, else exit 1
"""
import sys, os, re, json, base64, argparse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_stories as VS
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument('--base', default='http://127.0.0.1:4391/'); ap.add_argument('--widths', default='1280,375'); ap.add_argument('--shots', default='')
ap.add_argument('--themes', default='light'); ap.add_argument('--only', default=''); ap.add_argument('--mutate', action='store_true'); ap.add_argument('--say', action='store_true', help='print the sentences of every step as rendered')
A = ap.parse_args()
B = A.base; STORIES = [s for s in VS.load() if not A.only or s['id'] in A.only.split(',')]
ORDER = json.loads(json.dumps([s['id'] for s in STORIES]))
fails = []
def ck(name, ok, info=''):
    if not ok or os.environ.get('WALK_VERBOSE'): print(('ok   ' if ok else 'FAIL ') + name, info if not ok else '')
    if not ok: fails.append(name)
    return ok
enc = lambda o: base64.urlsafe_b64encode(json.dumps(o, ensure_ascii=False, separators=(',', ':')).encode()).decode().rstrip('=')
PANEL = '[data-testid="story-panel"]'
STATE = """(sel) => { const p = document.querySelector('[data-testid="story-panel"]'); if (!p) return null
  const hl = document.querySelector('[data-story-hl]'); let tg = null; try { tg = document.querySelector(sel) } catch (e) {}
  const r = hl ? hl.getBoundingClientRect() : null, pr = p.getBoundingClientRect(), hd = document.querySelector('header').getBoundingClientRect()
  return { story: p.dataset.story, step: +p.dataset.step, steps: +p.dataset.steps, status: p.dataset.status, same: !!hl && hl === tg, nhl: document.querySelectorAll('[data-story-hl]').length,
    box: r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height }, panel: { top: pr.top, left: pr.left, bottom: pr.bottom, h: pr.height }, header: hd.bottom,
    vh: innerHeight, vw: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth,
    vals: [...p.querySelectorAll('[data-story-val]')].map(e => [e.dataset.storyVal, e.dataset.kind, e.textContent]),
    text: (p.querySelector('[data-testid="story-text"]') || {}).innerText || '', fallback: !!p.querySelector('[data-testid="story-fallback"]') } }"""

def wait_step(p, i, timeout=45000):
    p.wait_for_function("""(i) => { const p = document.querySelector('[data-testid="story-panel"]'); return p && +p.dataset.step === i && ['ok', 'missing'].includes(p.dataset.status) }""", arg=i, timeout=timeout)

def check_step(p, story, i, tag, wide, shots=None):
    st = story['steps'][i]; name = f"{tag} {story['id']} step {i + 1}/{len(story['steps'])} ({st['label']})"
    try: wait_step(p, i)
    except Exception as e:
        s = p.evaluate(STATE, st['target']); ck(name + ': reaches a result', False, (s or {}).get('status')); return False
    try:    # the panel keeps the mark under the header while the page settles
        p.wait_for_function("""() => { const e = document.querySelector('[data-story-hl]'), h = document.querySelector('header'); if (!e || !h) return false
          const t = e.getBoundingClientRect().top, hb = h.getBoundingClientRect().bottom; return t >= hb - 1 && t <= hb + 40 || scrollY + innerHeight >= document.documentElement.scrollHeight - 2 }""", timeout=8000)
    except Exception: pass
    p.wait_for_timeout(400)
    s = p.evaluate(STATE, st['target'])
    if not ck(name + ': target and every live value found', s['status'] == 'ok' and not s['fallback'], s['status']): return False
    ck(name + ': the marked element is the target, and the only one', s['same'] and s['nhl'] == 1, (s['same'], s['nhl']))
    want = re.findall(r'\{(\w+)\}', ' '.join(st['text']))
    ck(name + ': one live value per placeholder', [v[0] for v in s['vals']] == want, ([v[0] for v in s['vals']], want))
    for k, kind, txt in s['vals']:
        ck(f'{name}: value {k} is not empty', bool(txt and txt.strip()) and txt.strip() not in ('undefined', 'null', 'NaN', '–', '-'), repr(txt))
        if kind != 'word': ck(f'{name}: value {k} holds a number', bool(re.search(r'\d', txt or '')), repr(txt))
        ck(f'{name}: value {k} carries no stray punctuation', not re.search(r'[.,;:]$', (txt or '').strip()), repr(txt))
    ck(name + ': text is clean', not re.search(r'undefined|NaN|null|—|\{|\}', s['text']), s['text'][:200])
    b = s['box']
    if ck(name + ': the target has a box', bool(b) and b['w'] > 0 and b['h'] > 0, b):
        limit = s['panel']['top'] if not wide else s['vh']
        ck(name + ': the target starts below the header and above the sheet', b['top'] >= s['header'] - 1 and b['top'] <= limit - 24, (b['top'], s['header'], limit))
        if wide: ck(name + ': the target starts left of the side panel', b['left'] < s['panel']['left'] - 40, (b['left'], b['right'], s['panel']['left']))
    ck(name + ': the page is not wider than the window', s['sw'] <= s['vw'], (s['sw'], s['vw']))
    if shots: p.screenshot(path=shots.format(i=i + 1))
    if A.say: print(f"SAY  {tag} {story['id']} {i + 1}. {st['label']} | {st['nav']} | " + ' '.join(s['text'].split()))
    return True

def start_from_landing(p, sid):
    p.goto(B); p.wait_for_selector('[data-testid="tour-open"]'); p.click('[data-testid="tour-open"]'); p.click(f'[data-story-start="{sid}"]'); p.wait_for_selector(PANEL)

with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    lint = sum(len(VS.lint(s)) for s in STORIES); ck('story scripts pass the static check (scripts/verify_stories.py)', lint == 0, lint)
    if A.mutate:
        # the hook of the last step of the first story is taken off the page: that step must be reported, with the neutral sentence
        story = STORIES[0]; last = len(story['steps']) - 1; spec = next(iter(story['steps'][last]['values'].values()))
        tid = re.search(r'data-testid="([^"]+)"', spec['sel']).group(1)
        ctx = br.new_context(viewport=dict(width=1280, height=900)); ctx.add_init_script("try{localStorage.setItem('theme','light')}catch(e){}")
        ctx.add_init_script("setInterval(() => document.querySelectorAll('[data-testid=\"%s\"]').forEach(e => e.removeAttribute('data-testid')), 50)" % tid)
        p = ctx.new_page(); start_from_landing(p, story['id'])
        for i in range(last): wait_step(p, i); p.click('[data-testid="story-next"]')
        wait_step(p, last, 60000); s = p.evaluate(STATE, story['steps'][last]['target'])
        caught = s['status'] == 'missing' and s['fallback'] and not s['vals']
        print(('ok   ' if caught else 'FAIL ') + f'mutation: with the hook "{tid}" gone, step {last + 1} of {story["id"]} is reported as missing and shows the neutral sentence', '' if caught else s)
        fails_before = len(fails); check_step(p, story, last, 'mutated', True)
        detected = len(fails) > fails_before; print(('ok   ' if detected else 'FAIL ') + 'mutation: the walk check fails on that step')
        ctx.close(); br.close(); ok = caught and detected and lint == 0
        print('STORY WALK MUTATION', 'PASS' if ok else 'FAIL'); sys.exit(0 if ok else 1)

    for theme in A.themes.split(','):
        for W in [int(w) for w in A.widths.split(',')]:
            wide = W >= 1280; tag = f'[{W} {theme}]'
            ctx = br.new_context(viewport=dict(width=W, height=900 if wide else 812), device_scale_factor=1)
            ctx.add_init_script("try{localStorage.setItem('theme','%s')}catch(e){}" % theme)
            p = ctx.new_page(); errs = []
            p.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None); p.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
            p.goto(B); p.wait_for_selector('[data-testid="tour-open"]')
            ck(f'{tag} no panel and no room kept for it before a tour starts', p.query_selector(PANEL) is None and not p.evaluate("document.documentElement.classList.contains('story-on')"))
            box = p.query_selector('[data-testid="door-part"]').bounding_box(); ck(f'{tag} the first door is still visible without scrolling', box['y'] + box['height'] <= (900 if wide else 812), box)
            p.click('[data-testid="tour-open"]')
            ids = [e.get_attribute('data-story-start') for e in p.query_selector_all('[data-testid="story-list"] [data-story-start]')]
            ck(f'{tag} all five tours are offered on the landing page', sorted(ids) == sorted(s['id'] for s in VS.load()), ids)
            for story in STORIES:
                sid = story['id']; n = len(story['steps'])
                start_from_landing(p, sid)
                shots = (lambda: os.path.join(A.shots, f'story_{sid}_{{i}}_{W}_{theme}.png'))() if A.shots else None
                for i in range(n):
                    okstep = check_step(p, story, i, tag, wide, shots)
                    if i == 1 and okstep:    # back and forth once
                        p.click('[data-testid="story-back"]'); check_step(p, story, 0, tag + ' back:', wide); p.click('[data-testid="story-next"]'); check_step(p, story, 1, tag + ' again:', wide)
                    st = story['steps'][i]
                    if not st.get('brief'): ck(f'{tag} {sid} step {i + 1}: shown without a brief', 'b=' not in p.url.split('#')[-1].replace('&b2', ''), p.url[-80:])
                    if i < n - 1: p.click('[data-testid="story-next"]')
                ck(f'{tag} {sid}: the last step offers "do it with your own part"', p.query_selector('[data-testid="story-own"]') is not None and p.query_selector('[data-testid="story-next"]') is None)
                p.click('[data-testid="story-own"]'); p.wait_for_selector('[data-testid="thread"][data-step="need"]')
                ck(f'{tag} {sid}: it opens step 1 of the thread without a brief, and the tour is closed', 'b=' not in p.url and p.query_selector('[data-testid="need-none"]') is not None and p.query_selector(PANEL) is None and not p.evaluate("document.documentElement.classList.contains('story-on')"), p.url[-60:])
                ck(f'{tag} {sid}: no mark is left on the page', p.query_selector('[data-story-hl]') is None)
            ck(f'{tag} no console errors', not errs, errs[:3]); ctx.close()

    # ---- entry points, leaving, a reader's own brief (once, at 1280)
    ctx = br.new_context(viewport=dict(width=1280, height=900)); ctx.add_init_script("try{if(!localStorage.getItem('theme'))localStorage.setItem('theme','light')}catch(e){}")
    p = ctx.new_page(); errs = []
    p.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None); p.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
    mine = dict(v=1, part='Plate', base='Ni', sol=['Cr']); mb = enc(mine)
    p.goto(B + '#/cases?b=' + mb); p.wait_for_selector('[data-testid="cases-tours"] [data-story-start]')
    ck('Case studies lists the five tours', len(p.query_selector_all('[data-testid="cases-tours"] [data-story-start]')) == 5)
    first = VS.load()[0]; withb = next(s for s in VS.load() if s.get('brief') and s['steps'][0].get('brief'))
    p.click(f'[data-testid="cases-tours"] [data-story-start="{withb["id"]}"]'); wait_step(p, 0)
    ck('a tour with a brief of its own replaces the reader\'s brief while it runs', 'b=' in p.url and mb not in p.url, p.url[-60:])
    p.click('[data-testid="story-next"]'); wait_step(p, 1)
    p.click('[data-testid="story-exit"]'); p.wait_for_function("() => !document.querySelector('[data-testid=\"story-panel\"]')"); p.wait_for_timeout(400)
    ck('leaving a tour gives the reader\'s own brief back (address and local copy)', ('b=' + mb) in p.url and p.evaluate("localStorage.getItem('brief:last')") == mb, (p.url[-70:], p.evaluate("localStorage.getItem('brief:last')")))
    ck('leaving a tour keeps the page and removes the mark', p.query_selector('[data-story-hl]') is None and '#/thread' in p.url)
    nob = next(s for s in VS.load() if not s['steps'][0].get('brief'))
    p.goto(B + '#/pair/Al-Ti?b=' + mb); p.wait_for_selector('[data-testid="brief-bar"]')
    p.keyboard.press('Control+k'); p.wait_for_selector('.palette input'); p.fill('.palette input', 'guided tour')
    rows = p.query_selector_all('.palette .row'); ck('quick jump lists the five tours', sum('Guided tour' in r.inner_text() for r in rows) == 5, len(rows))
    p.fill('.palette input', nob['title'][:14]); p.wait_for_timeout(200); p.keyboard.press('Enter'); wait_step(p, 0)
    ck('quick jump starts a tour; a tour without a brief hides the reader\'s brief', p.get_attribute(PANEL, 'data-story') == nob['id'] and 'b=' not in p.url and p.query_selector('[data-testid="brief-bar"]') is None, p.url[-60:])
    p.click('[data-testid="story-exit"]'); p.wait_for_timeout(400)
    ck('and leaving it brings the brief back', ('b=' + mb) in p.url and p.query_selector('[data-testid="brief-bar"]') is not None, p.url[-70:])
    other = VS.load()[-1]
    p.goto(B + f'#/cases?story={other["id"]}'); wait_step(p, 0)
    ck('a link #/cases?story=<id> starts that tour', p.get_attribute(PANEL, 'data-story') == other['id'])
    p.click('.subnav button:has-text("Case studies"), nav button[aria-label="Design"]'); p.wait_for_function("() => document.querySelector('[data-testid=\"story-panel\"]').dataset.status === 'away'")
    ck('leaving the page of a step is said, with a way back', p.query_selector('[data-testid="story-return"]') is not None)
    p.click('[data-testid="story-return"]'); wait_step(p, 0); ck('"back to the step" returns', p.get_attribute(PANEL, 'data-status') == 'ok')
    p.reload(); p.wait_for_selector(PANEL); wait_step(p, 0); ck('a reload resumes the tour on the same step', p.get_attribute(PANEL, 'data-story') == other['id'])
    p.click('[data-testid="story-exit"]')
    ck('no console errors at the entry points', not errs, errs[:3]); ctx.close(); br.close()
print('STORY WALK', 'PASS' if not fails else f'FAIL ({len(fails)}): {fails[:12]}')
sys.exit(1 if fails else 0)
