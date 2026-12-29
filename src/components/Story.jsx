import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, X, ArrowRight, Route } from 'lucide-react'
import { useApp, briefNow, decodeBrief } from '../lib/app'
import { STORIES, STORY, useStory, storyNow, startStory, stepStory, endStory, restoreLast, readValue, parts, sameChoices } from '../lib/story'
import '../story.css'

// Story mode. The panel drives the real pages: each step opens a route, marks one element and says two sentences
// about it. Every number in a sentence is read from the page (lib/story.js readValue) and re-read while the step is
// open, so it follows a slider. A step whose element, value or assumption is not on the page shows a neutral
// sentence instead; the walk test (scripts/story_walk.py) fails on any such step.
const POLL = 350, GIVE_UP = 9000
const NEUTRAL = 'This step points at something the page does not show with the data as built. Read the page as it is and go on: the tour does not guess a number.'

// does the address show the page of this step?
function onPage(route, nav) {
  const [tab, extra] = nav
  if (route.tab !== tab) return false
  if (tab === 'pair') { const k = typeof extra === 'object' ? extra.pair : extra; return route.pair === k || route.pair === k.split('-').reverse().join('-') }
  if (tab === 'thread') return (route.params.step || 'need') === (extra?.step || 'need')
  if (tab === 'design') return typeof extra === 'string' ? !!route.params.f : (route.params.v || '') === (extra?.v || '')
  if (tab === 'table') return route.params.a === extra?.a
  return true
}

export default function StoryPanel() {
  const st = useStory()
  const { navigate, route, ready, setBrief } = useApp()
  const story = st ? STORY[st.id] : null
  const step = story?.steps[st.i]
  const [seen, setLive] = useState({ key: '', status: 'waiting', vals: {} })
  // what was read belongs to one step: on the render that changes the step, the last step's values are not shown
  const key = st ? `${st.id}:${st.i}` : ''
  const live = seen.key === key ? seen : { key, status: 'waiting', vals: {} }
  const [fold, setFold] = useState(false)
  const box = useRef(null)
  const resumed = useRef(storyNow())   // a story restored after a reload does not move the page by itself

  // a link can start a story: #/cases?story=<id>
  useEffect(() => { if (route.tab === 'cases' && STORY[route.params.story] && storyNow()?.id !== route.params.story) startStory(route.params.story) }, [route.tab, route.params.story])

  const go = useCallback(() => {
    const s = storyNow(); if (!s) return
    const sp = STORY[s.id].steps[s.i], seed = STORY[s.id].brief
    // a step with `brief` keeps the story's brief of the address (the pages have written their numbers into it) or
    // seeds it with the story's choices; every other step is shown without a brief
    const brief = sp.brief && seed ? (sameChoices(briefNow(), seed) ? undefined : { ...seed }) : null
    navigate(sp.nav[0], sp.nav[1], false, brief)
  }, [navigate])
  useEffect(() => {
    if (!st) return
    if (resumed.current && resumed.current.id === st.id && resumed.current.i === st.i) { resumed.current = null; return }
    resumed.current = null; go()
  }, [st?.id, st?.i])   // eslint-disable-line

  const away = !!step && !onPage(route, step.nav)
  // find the element of the step, mark it, read the values; repeated while the step is open
  useEffect(() => {
    if (!step || away || !ready) { setLive({ key, status: away ? 'away' : 'waiting', vals: {} }); return }
    const t0 = performance.now(); let marked = null, follow = true, calm = 0
    // the mark is kept under the header while the page still grows above it; the first touch of the reader ends that
    const hands = () => { follow = false }
    const EV = ['wheel', 'touchstart', 'pointerdown', 'keydown']
    EV.forEach(e => window.addEventListener(e, hands, { passive: true }))
    setLive({ key, status: 'waiting', vals: {} })
    const tick = () => {
      let el = null
      try { el = document.querySelector(step.target) } catch {}
      const vals = {}; let ok = !!el
      Object.entries(step.values || {}).forEach(([k, spec]) => { vals[k] = readValue(spec); if (vals[k] == null) ok = false })
      ;(step.expect || []).forEach(x => { if (readValue(x) == null) ok = false })
      if (el !== marked) { marked?.removeAttribute('data-story-hl'); el?.setAttribute('data-story-hl', '1'); marked = el }
      else if (el && !el.hasAttribute('data-story-hl')) el.setAttribute('data-story-hl', '1')
      if (el && follow) {
        const top = (document.querySelector('header')?.getBoundingClientRect().height || 56) + 14
        const want = Math.max(0, Math.min(el.getBoundingClientRect().top + window.scrollY - top, document.documentElement.scrollHeight - window.innerHeight))
        if (Math.abs(want - window.scrollY) > 4) { window.scrollTo({ top: want }); calm = 0 }
        else if (ok && ++calm > 8) follow = false   // settled for about three seconds
      }
      const status = ok ? 'ok' : performance.now() - t0 > GIVE_UP ? 'missing' : 'waiting'
      setLive(p => (p.key === key && p.status === status && JSON.stringify(p.vals) === JSON.stringify(vals) ? p : { key, status, vals }))
    }
    const id = setInterval(tick, POLL); tick()
    return () => { clearInterval(id); EV.forEach(e => window.removeEventListener(e, hands)); marked?.removeAttribute('data-story-hl') }
  }, [st?.id, st?.i, away, ready])   // eslint-disable-line

  // the page makes room for the panel (right rail) or the sheet (its measured height)
  useEffect(() => {
    document.documentElement.classList.toggle('story-on', !!st)
    if (!st || !box.current) return
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--story-h', `${Math.ceil(box.current?.getBoundingClientRect().height || 0)}px`))
    ro.observe(box.current)
    return () => { ro.disconnect(); document.documentElement.classList.remove('story-on'); document.documentElement.style.removeProperty('--story-h') }
  }, [!!st])   // eslint-disable-line

  if (!st || !story) return null
  const n = story.steps.length, last = st.i === n - 1
  // leaving: the reader's own brief comes back (address and local copy)
  const exit = () => { const saved = endStory(); setBrief(decodeBrief(saved.b) || null); restoreLast(saved) }
  const ownPart = () => { const saved = endStory(); restoreLast(saved); navigate('thread', { step: 'need' }, false, null) }
  const sentence = (s, i) => <p key={i}>{parts(s).map((p, j) => (typeof p === 'string' ? p : <b key={j} className="val" data-story-val={p.name} data-kind={step.values?.[p.name]?.kind || 'number'}>{live.vals[p.name]}</b>))}</p>
  return (
    <aside ref={box} className="story-panel no-print" role="complementary" aria-label="Guided tour" data-testid="story-panel" data-story={story.id} data-step={st.i} data-steps={n} data-status={live.status}>
      <div className="flex items-start gap-2">
        <Route size={15} className="text-[var(--accent)] shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]">Guided tour</div>
          <div className="text-[13px] font-semibold leading-snug" data-testid="story-title">{story.title}</div>
        </div>
        <button className="tab !p-1 shrink-0 fold" onClick={() => setFold(v => !v)} aria-expanded={!fold} aria-label={fold ? 'Show the text of the step' : 'Hide the text of the step'}>{fold ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>
        <button className="tab !p-1 shrink-0" onClick={exit} data-testid="story-exit" title="Leave the tour and stay on this page" aria-label="Leave the tour"><X size={15} /></button>
      </div>
      <div className="flex items-center gap-2 text-[11px] text-[var(--dim)]">
        <span className="whitespace-nowrap" data-testid="story-progress">Step {st.i + 1} of {n}</span>
        <span className="font-medium text-[var(--text)] truncate">{step.label}</span>
        <div className="bar flex-1 min-w-[40px]" role="progressbar" aria-valuemin={1} aria-valuemax={n} aria-valuenow={st.i + 1} aria-label="Progress of the tour"><i style={{ width: `${(100 * (st.i + 1)) / n}%` }} /></div>
      </div>
      {!fold && <div className="txt" aria-live="polite" data-testid="story-text">
        {live.status === 'ok' ? step.text.map(sentence)
          : live.status === 'away' ? <p className="text-[var(--dim)]">You have left the page of this step. <button className="link" data-testid="story-return" onClick={go}>Back to the step</button></p>
            : live.status === 'missing' ? <p className="text-[var(--dim)]" data-testid="story-fallback">{NEUTRAL}</p>
              : <><div className="skeleton h-4 mb-2" /><div className="skeleton h-4 w-4/5" /><span className="sr-only">Looking for this step on the page</span></>}
        {live.status === 'ok' && step.ref && <p className="text-[10.5px] text-[var(--dim)]" data-testid="story-ref">{step.ref}</p>}
        {live.status === 'ok' && last && <p className="text-[11px] text-[var(--dim)]">A tour shows how to read the site. It is not a validated design.</p>}
      </div>}
      <div className="flex items-center gap-2 flex-wrap">
        <button className="go" data-testid="story-back" disabled={st.i === 0} onClick={() => stepStory(-1)}><ChevronLeft size={14} /> Back</button>
        {!last ? <button className="go primary ml-auto" data-testid="story-next" onClick={() => stepStory(1)}>Next <ChevronRight size={14} /></button>
          : <button className="go primary ml-auto" data-testid="story-own" onClick={ownPart} title="Leaves the tour and opens the first step of the design thread without a brief">Do it with your own part <ArrowRight size={14} /></button>}
      </div>
    </aside>
  )
}

// the five tours as buttons (Case studies page, landing page)
export function StoryList({ compact = false }) {
  return (
    <div className={`grid gap-2 ${compact ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'}`} data-testid="story-list">
      {STORIES.map(s => (
        <button key={s.id} className="tour" data-story-start={s.id} onClick={() => startStory(s.id)}>
          <span className="flex items-start gap-2 text-[13px] font-semibold leading-snug"><BookOpen size={14} className="text-[var(--accent)] shrink-0 mt-0.5" /><span>{s.title}</span></span>
          {!compact && <span className="text-[11.5px] text-[var(--dim)] leading-snug">{s.summary}</span>}
          <span className="text-[10.5px] text-[var(--dim)]">{s.steps.length} steps on the real pages</span>
        </button>))}
    </div>
  )
}
