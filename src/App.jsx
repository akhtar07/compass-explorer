import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlaskConical, Boxes, Triangle, Database, Grid3x3, BookOpen, ScatterChart, UploadCloud, Compass, Sun, Moon, Search, LineChart, BarChart3, Github, ArrowLeft, ChevronLeft, ChevronRight, ArrowUp, Pin, Wrench, PencilRuler, Lightbulb, GitCompare, X, Link2, Check, Shuffle, Keyboard, Cog, ClipboardList, Droplets, ListChecks, FileText } from 'lucide-react'
import { AppProvider, useApp, shareUrl } from './lib/app'
import Selector from './components/Selector'
import CommandPalette from './components/CommandPalette'
import StoryPanel from './components/Story'
import { STORIES, startStory } from './lib/story'
import { STEPS } from './lib/thread'
import { ARXIV, ARXIV_ID } from './lib/util'
// the landing page (Search) ships in the first chunk; every other page is fetched when first opened
const PeriodicTable = lazy(() => import('./components/PeriodicTable'))
const Descriptors = lazy(() => import('./components/Descriptors'))
const ClassMap = lazy(() => import('./components/ClassMap'))
const Upload = lazy(() => import('./components/Upload'))
const AshbyChart = lazy(() => import('./components/AshbyChart'))
const Benchmark = lazy(() => import('./components/Benchmark'))
const PairDetail = lazy(() => import('./components/PairDetail'))
const CompareView = lazy(() => import('./components/CompareView'))
const AlloyDesign = lazy(() => import('./components/AlloyDesign'))
const AlloySpace = lazy(() => import('./components/AlloySpace'))
const PhaseMaps = lazy(() => import('./components/PhaseMaps'))
const DataPage = lazy(() => import('./components/DataPage'))
const MachineElements = lazy(() => import('./components/MachineElements'))
const ComponentDesigner = lazy(() => import('./components/DesignPages').then(m => ({ default: m.ComponentDesigner })))
const CaseStudies = lazy(() => import('./components/DesignPages').then(m => ({ default: m.CaseStudies })))
const Thread = lazy(() => import('./components/Thread'))
const Report = lazy(() => import('./components/Thread').then(m => ({ default: m.Report })))
const AlloyCompare = lazy(() => import('./components/Thread').then(m => ({ default: m.AlloyCompare })))
// pages reached from the design thread, not from a tab: they light up the Design group and keep its sub-tabs
const THREAD_PAGES = { thread: 'Design thread', report: 'Design report', alloys: 'Alloy compare' }

// top-level navigation: five groups (`hue` is the accent stripe of the group); each page keeps its own route id, so every old #/<tab> link still works
export const GROUPS = [
  { id: 'binary', label: 'Binary systems', icon: Search, hue: '#38bdf8', also: ['pair', 'compare'], tabs: [
    { id: 'search', key: 's', label: 'Search', icon: Search }, { id: 'table', key: 'e', label: 'Elements', icon: Grid3x3 }, { id: 'map', key: 'm', label: 'Map', icon: ScatterChart },
    { id: 'upload', key: 'u', label: 'Upload', icon: UploadCloud }] },
  { id: 'multi', label: 'Multicomponent', icon: FlaskConical, hue: '#a78bfa', tabs: [
    { id: 'design', key: 'd', label: 'Alloy Design', icon: FlaskConical }, { id: 'space', key: 'x', label: 'Alloy Space', icon: Boxes }, { id: 'maps', key: 'p', label: 'Phase Maps', icon: Triangle }] },
  // Design: engineering-materials selection. `ashby` keeps its old route id, so #/ashby still opens the Materials chart
  { id: 'engineer', label: 'Design', icon: PencilRuler, hue: '#f59e0b', also: Object.keys(THREAD_PAGES), tabs: [
    { id: 'ashby', key: 'a', label: 'Materials chart', icon: LineChart }, { id: 'designer', key: 'o', label: 'Component designer', icon: Wrench }, { id: 'machine', key: 'n', label: 'Machine elements', icon: Cog }, { id: 'cases', key: 'i', label: 'Case studies', icon: Lightbulb }] },
  { id: 'model', label: 'Model', icon: BarChart3, hue: '#34d399', tabs: [
    { id: 'descriptors', key: 'c', label: 'Descriptors', icon: BookOpen }, { id: 'benchmark', key: 'b', label: 'Benchmark', icon: BarChart3 }] },
  { id: 'data', label: 'Data', icon: Database, hue: '#f472b6', tabs: [{ id: 'data', key: 't', label: 'Data', icon: Database }] },
]
// one list: sub-tab bar and quick-jump palette use the same names; `key` is the second key of the `g` shortcut
export const TABS = GROUPS.flatMap(g => g.tabs.map(t => ({ ...t, group: g.tabs.length > 1 ? g.label : undefined })))
const groupOf = tab => GROUPS.find(g => g.tabs.some(t => t.id === tab) || g.also?.includes(tab))
const REPO = 'https://github.com/akhtar07/compass-explorer'

export default function App() {
  return <AppProvider><Shell /></AppProvider>
}

function Shell() {
  const app = useApp()
  const { ready, error, route, navigate, theme, toggleTheme, elements, groups, labels, pairs, axes, dft, pairIndex, back, meta } = app
  const [palette, setPalette] = useState(false)
  const [help, setHelp] = useState(false)
  const [toast, setToast] = useState('')
  const say = useCallback(msg => { setToast(msg); clearTimeout(say.t); say.t = setTimeout(() => setToast(''), 1600) }, [])

  const randomPair = useCallback(() => { if (pairs?.length) navigate('pair', pairs[Math.floor(Math.random() * pairs.length)].pair) }, [pairs, navigate])
  const copyLink = useCallback(() => { navigator.clipboard?.writeText(shareUrl()).then(() => say('Link to this view copied'), () => say('Copy failed: use the address bar')) }, [say])
  // neighbours of the open system in the alphabetical list (j / k, and the arrows on the system page)
  const stepPair = useCallback(d => {
    if (route.tab !== 'pair' || !pairs?.length) return
    const i = pairs.findIndex(p => p.pair === pairIndex[route.pair]?.pair); if (i < 0) return
    navigate('pair', pairs[(i + d + pairs.length) % pairs.length].pair)
  }, [route, pairs, pairIndex, navigate])
  const actions = useMemo(() => [
    { id: 'random', label: 'Random system', hint: 'r', icon: Shuffle, run: randomPair },
    { id: 'theme', label: 'Toggle light / dark', hint: 't', icon: theme === 'light' ? Moon : Sun, run: toggleTheme },
    { id: 'link', label: 'Copy link to this view', hint: 'y', icon: Link2, run: copyLink },
    { id: 'help', label: 'Keyboard shortcuts', hint: '?', icon: Keyboard, run: () => setHelp(true) },
    { id: 'thread', label: 'Design thread: from a part to an alloy', icon: ListChecks, run: () => navigate('thread') },
    { id: 'alloys', label: 'Alloy compare', icon: GitCompare, run: () => navigate('alloys') },
    ...STORIES.map(s => ({ id: `story-${s.id}`, label: `Guided tour: ${s.title}`, icon: BookOpen, run: () => startStory(s.id) })),
  ], [randomPair, toggleTheme, copyLink, theme, navigate])

  // keyboard: Ctrl/⌘-K or / quick jump · ? help · g then a letter = go to a page · [ ] sub-tabs · j k systems · r t y
  const chord = useRef(0)
  useEffect(() => {
    const onKey = e => {
      const el = document.activeElement
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName) || el?.isContentEditable
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setHelp(false); setPalette(v => !v); return }
      if (typing || e.ctrlKey || e.metaKey || e.altKey || palette) return
      if (help) { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); setHelp(false) } return }
      const k = e.key
      if (performance.now() - chord.current < 1200) {
        chord.current = 0
        const t = TABS.find(x => x.key === k.toLowerCase())
        if (t) { e.preventDefault(); navigate(t.id) }
        return
      }
      if (k === '/') { e.preventDefault(); setPalette(true) }
      else if (k === '?') { e.preventDefault(); setHelp(true) }
      else if (k === 'g') chord.current = performance.now()
      else if (k === 't') toggleTheme()
      else if (k === 'r') randomPair()
      else if (k === 'y') copyLink()
      else if (k === 'j') stepPair(1)
      else if (k === 'k') stepPair(-1)
      else if (k === '[' || k === ']') {
        const g = groupOf(route.tab); if (!g || g.tabs.length < 2) return
        const i = Math.max(0, g.tabs.findIndex(x => x.id === route.tab))
        navigate(g.tabs[(i + (k === ']' ? 1 : -1) + g.tabs.length) % g.tabs.length].id)
      }
    }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [palette, help, route, navigate, toggleTheme, randomPair, copyLink, stepPair])
  useEffect(() => { window.scrollTo({ top: 0 }) }, [route.tab, route.pair])
  // the browser tab and history entries name the view
  useEffect(() => {
    const t = route.tab === 'pair' ? route.pair?.replace('-', '–') : route.tab === 'compare' ? 'Compare' : THREAD_PAGES[route.tab] || TABS.find(x => x.id === route.tab)?.label
    document.title = t && !(route.tab === 'search' && !route.params.q) ? `${route.tab === 'search' ? `“${route.params.q}”` : t} · COMPASS Explorer` : 'COMPASS Explorer · alloy phase behaviour for design'
  }, [route])

  const nStable = dft ? Object.values(dft).reduce((s, v) => s + (v.n_stable || 0), 0) : 0
  const nPairs = pairs?.length || 0
  const activeTab = ['pair', 'compare'].includes(route.tab) || THREAD_PAGES[route.tab] ? null : route.tab
  const group = groupOf(route.tab)
  const pairObj = route.tab === 'pair' ? pairIndex[route.pair] : null

  return (
    <div className="min-h-full flex flex-col">
      <a href="#main" className="skip-link" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to content</a>
      <header className="glass border-b border-[var(--border)] sticky top-0 z-20 no-print">
        <div className="max-w-[1400px] mx-auto px-4 md:px-5 py-2.5 flex items-center gap-3">
          <a href="#/" aria-label="COMPASS Explorer home" className="flex items-center gap-2.5 shrink-0" onClick={e => { e.preventDefault(); navigate('search') }}>
            <span className="w-9 h-9 rounded-xl chip-grad grad-border flex items-center justify-center"><Compass className="text-[var(--accent)]" size={22} /></span>
            <span>
              <span className="hidden min-[420px]:block font-extrabold text-lg leading-tight grad-text tracking-tight">COMPASS</span>
              <span className="hidden sm:block text-[10.5px] text-[var(--dim)] leading-tight">Alloy phase behaviour for design · {nPairs || '…'} assessed binaries</span>
            </span>
          </a>
          <nav aria-label="Sections" className="ml-auto flex items-center gap-0.5 overflow-x-auto">
            {GROUPS.map(g => {
              const Icon = g.icon
              return (
                <button key={g.id} title={g.label} aria-label={g.label} aria-current={group?.id === g.id ? 'page' : undefined} onClick={() => navigate(g.tabs[0].id)} className={`tab ${group?.id === g.id ? 'on' : ''}`} style={{ '--tab-hue': g.hue }}>
                  <Icon size={15} /> <span className="hidden lg:inline">{g.label}</span>
                </button>
              )
            })}
          </nav>
          <button onClick={() => setPalette(true)} title="Quick jump (Ctrl K)"
            className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] text-[var(--dim)] text-xs hover:border-[var(--border-strong)]">
            <Search size={13} /> <span className="whitespace-nowrap">Jump to anything…</span> <span className="kbd whitespace-nowrap">Ctrl K</span>
          </button>
          <button onClick={() => setPalette(true)} title="Quick jump" aria-label="Quick jump" className="tab lg:hidden"><Search size={16} /></button>
          <a href={REPO} target="_blank" rel="noreferrer" title="Source on GitHub" aria-label="Source on GitHub" className="tab !hidden sm:!inline-flex"><Github size={16} /></a>
          <button onClick={toggleTheme} title="Toggle light / dark mode (t)" aria-label="Toggle light / dark mode" className="tab">{theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}</button>
        </div>
        <div className="group-stripe" aria-hidden="true" style={{ '--tab-hue': group?.hue || 'var(--accent)' }} />
      </header>

      {ready && <BriefBar />}

      <main id="main" tabIndex={-1} className="max-w-[1400px] w-full mx-auto px-4 md:px-5 py-5 flex-1 outline-none">
        {error ? (
          <div role="alert" className="card p-8 text-center text-sm text-[var(--dim)]">Data failed to load: {error}. <button className="link" onClick={() => window.location.reload()}>Reload</button></div>
        ) : !ready ? (
          <Skeleton />
        ) : (
          <>
            {group && group.tabs.length > 1 && (
              <div className="subnav mb-4 no-print" role="tablist" aria-label={group.label} style={{ '--tab-hue': group.hue }}>
                {group.tabs.map(t => { const I = t.icon; return <button key={t.id} role="tab" title={`${t.label} (g then ${t.key})`} aria-selected={activeTab === t.id} className={activeTab === t.id ? 'on' : ''} onClick={() => navigate(t.id)}><I size={14} />{t.label}</button> })}
              </div>
            )}
            <div key={route.tab} className="route-in">
            <Suspense fallback={<Skeleton />}>
            {route.tab === 'search' && <Selector pairs={pairs} elements={elements} axes={axes} dft={dft} initialQuery={route.params.q || ''} />}
            {route.tab === 'table' && <PeriodicTable elements={elements} pairs={pairs} groups={groups} labels={labels} dft={dft} />}
            {route.tab === 'descriptors' && <Descriptors pairs={pairs} />}
            {route.tab === 'benchmark' && <Benchmark />}
            {route.tab === 'map' && <ClassMap pairs={pairs} dft={dft} />}
            {route.tab === 'ashby' && <AshbyChart elements={elements} pairs={pairs} dft={dft} />}
            {route.tab === 'designer' && <ComponentDesigner />}
            {route.tab === 'machine' && <MachineElements />}
            {route.tab === 'cases' && <CaseStudies />}
            {route.tab === 'design' && <AlloyDesign />}
            {route.tab === 'space' && <AlloySpace />}
            {route.tab === 'maps' && <PhaseMaps />}
            {route.tab === 'data' && <DataPage />}
            {route.tab === 'upload' && <Upload />}
            {route.tab === 'thread' && <Thread />}
            {route.tab === 'report' && <Report />}
            {route.tab === 'alloys' && <AlloyCompare />}
            {route.tab === 'pair' && (
              pairObj ? <PairPage pair={pairObj} step={stepPair} /> :
              <div className="card p-8 text-center text-sm text-[var(--dim)]">No system “{route.pair}” in the {nPairs}-pair set. <button className="link" onClick={() => navigate('search', route.pair)}>Search for it</button></div>
            )}
            {route.tab === 'compare' && <ComparePage />}
            {!['search', 'table', 'descriptors', 'benchmark', 'map', 'ashby', 'designer', 'machine', 'cases', 'upload', 'pair', 'compare', 'design', 'space', 'maps', 'data', 'thread', 'report', 'alloys'].includes(route.tab) && (
              <div className="card p-8 text-center text-sm text-[var(--dim)]">Unknown page “{route.tab}”. <button className="link" onClick={() => navigate('search')}>Go home</button> or <button className="link" onClick={() => setPalette(true)}>jump to something</button>.</div>
            )}
            </Suspense>
            </div>
          </>
        )}
      </main>

      {ready && <span className="no-print"><PinTray /></span>}
      {ready && <StoryPanel />}
      <CommandPalette tabs={TABS} actions={actions} open={palette} onClose={() => setPalette(false)} />
      {help && <Shortcuts onClose={() => setHelp(false)} />}
      <ToTop />
      <div aria-live="polite" className="sr-only">{toast}</div>
      {toast && <div className="toast pop">{toast}</div>}

      <footer className="no-print max-w-[1400px] w-full mx-auto px-5 py-6 text-[11px] text-[var(--dim)] border-t border-[var(--border)] mt-8 leading-relaxed">
        <span className="grad-text font-semibold">COMPASS</span> · {nPairs} binary systems labelled algorithmically from pycalphad
        equilibrium calculations of CALPHAD assessments ({meta?.labels || 'v2.1'}) · {meta?.n_learning} learned, Am systems shown but not learned ·
        descriptors {meta?.descriptors || 'COMPASS-9'} · {nStable.toLocaleString()} DFT-stable compounds from Materials Project, OQMD &amp; JARVIS ·
        every prediction is out-of-fold (leave-one-element-out) · {meta?.n_unassessed} unassessed binaries predicted ·
        all numbers generated from the result files of the paper (<a className="link" href={ARXIV} target="_blank" rel="noreferrer">arXiv:{ARXIV_ID}</a>){meta?.paper_commit ? ` (paper ${meta.paper_commit}, built ${meta.built})` : ''} ·
        <a className="link ml-1" href={REPO} target="_blank" rel="noreferrer">source</a> · press <span className="kbd">/</span> to jump anywhere, <button className="kbd" onClick={() => setHelp(true)} aria-label="Keyboard shortcuts">?</button> for shortcuts.
      </footer>
    </div>
  )
}

// Design brief (only while the address carries one): what the part needs, the base and the elements, carried along
// every page, with the six steps of the design thread. A page opened without a brief shows no bar.
function BriefBar() {
  const { brief, setBrief, navigate, route } = useApp()
  if (!brief) return null
  const items = [brief.part && `${brief.part}${brief.ml ? ` · ${brief.ml}` : ''}`, ...(brief.load || []), ...(brief.req || []), brief.fs != null && `FoS ≥ ${brief.fs}`, brief.mn && `material ${brief.mn}`,
    brief.ts != null && `${brief.ts} °C`, brief.env, brief.proc,
    brief.base && `base ${brief.base}${brief.sol?.length ? ` + ${brief.sol.join(', ')}` : ''}`].filter(Boolean)
  const cur = route.tab === 'thread' ? Math.max(0, STEPS.findIndex(s => s.id === route.params.step)) : -1
  return (
    <div className="brief-bar no-print" role="region" aria-label="Design brief" data-testid="brief-bar">
      <div className="max-w-[1400px] mx-auto px-4 md:px-5 py-1.5 flex items-center gap-2 text-[11.5px]">
        <ClipboardList size={13} className="text-[var(--accent)] shrink-0" />
        <span className="font-semibold shrink-0">Brief</span>
        <span className="brief-items min-w-0" data-testid="brief-text" tabIndex={0} title={items.join(' · ')}>{items.length ? items.map((t, i) => <span key={i} className="brief-item">{t}</span>) : <span className="text-[var(--dim)]">nothing chosen yet</span>}</span>
        {route.tab !== 'machine' && brief.el && <button className="pill shrink-0 hover:border-[var(--border-strong)]" data-testid="brief-back" title="Back to the part in Machine elements, with the same loads, material and base"
          onClick={() => navigate('machine', { el: brief.el, mode: brief.mode, m: brief.m, base: brief.base })}><ArrowLeft size={11} /><span className="hidden min-[420px]:inline">Back to the </span>part</button>}
        {route.tab !== 'designer' && !brief.el && brief.cd && <button className="pill shrink-0 hover:border-[var(--border-strong)]" data-testid="brief-back" title="Back to the component in the Component designer"
          onClick={() => navigate('designer', { c: brief.cd[0], k: brief.cd[1], o: brief.cd[2], m: brief.m })}><ArrowLeft size={11} /><span className="hidden min-[420px]:inline">Back to the </span>component</button>}
        {route.tab !== 'report' && <button className="pill shrink-0 hover:border-[var(--border-strong)]" data-testid="brief-report" title="Printable report of this brief" onClick={() => navigate('report')}><FileText size={11} /><span className="hidden sm:inline">Report</span></button>}
        <button className="tab !p-1 shrink-0" onClick={() => setBrief(null)} title="Drop the brief (the pages then behave as without one)" aria-label="Drop the design brief"><X size={13} /></button>
      </div>
      <div className="max-w-[1400px] mx-auto px-4 md:px-5 pb-1.5 flex items-center gap-2 text-[11px]" data-testid="brief-steps">
        <ol className="stepper compact" aria-label="Steps of the design thread">
          {STEPS.map((s, i) => <li key={s.id}><button className={cur === i ? 'on' : ''} aria-current={cur === i ? 'step' : undefined} title={`Design thread, step ${i + 1} of ${STEPS.length}: ${s.label}. ${s.q}`} onClick={() => navigate('thread', { step: s.id })} data-step={s.id}><span className="num">{i + 1}</span><span className="lab">{s.label}</span></button></li>)}
        </ol>
        {cur >= 0 && <span className="text-[var(--dim)] whitespace-nowrap hidden min-[420px]:inline">step {cur + 1} of {STEPS.length}</span>}
      </div>
    </div>
  )
}

function PairPage({ pair, step }) {
  const { pairs, dft, back, pinned, togglePin, navigate, brief } = useApp()
  const [copied, setCopied] = useState(false)
  const share = () => {
    navigator.clipboard?.writeText(shareUrl()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })
  }
  const pos = pairs.indexOf(pair)
  const isPinned = pinned.has(pair.pair)
  return (
    <div className="flex flex-col gap-3 fade-up">
      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={back} className="flex items-center gap-2 text-sm text-[var(--dim)] hover:text-[var(--text)]"><ArrowLeft size={16} /> back</button>
        <h1 className="text-2xl font-extrabold tracking-tight ml-2">{pair.A}–{pair.B}</h1>
        <span className="inline-flex items-center gap-0.5 text-[11px] text-[var(--dim)]">
          <button onClick={() => step(-1)} className="tab !p-1.5" title="Previous system (k)" aria-label="Previous system"><ChevronLeft size={15} /></button>
          <span className="mono whitespace-nowrap">{pos + 1} / {pairs.length}</span>
          <button onClick={() => step(1)} className="tab !p-1.5" title="Next system (j)" aria-label="Next system"><ChevronRight size={15} /></button>
        </span>
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          <button onClick={() => document.getElementById('window-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="pill hover:border-[var(--border-strong)]" title="Single-phase range, solution-treatment window and second phase at a composition and temperature"><Droplets size={12} /> Window</button>
          {[pair.A, pair.B].map(e => <button key={`d${e}`} onClick={() => navigate('design', { s: e, v: 'finder' })} className="pill hover:border-[var(--border-strong)]" title={`Alloy Design: every element in ${e}, ranked, with composition windows`}><FlaskConical size={12} /> alloy {e}</button>)}
          <button onClick={() => navigate('machine', brief?.el ? { el: brief.el, mode: brief.mode, m: brief.m, base: brief.base } : undefined)} className="pill hover:border-[var(--border-strong)]" title={brief?.el ? 'Back to the part of the design brief' : 'Machine elements: size a part and see which materials carry it'}><Cog size={12} /> {brief?.el ? 'the part' : 'Machine elements'}</button>
          {[pair.A, pair.B].map(e => <button key={e} onClick={() => navigate('table', { a: e })} className="pill hover:border-[var(--border-strong)]" title={`Colour the periodic table by ${e}'s behaviour with every partner`}>all {e}–X</button>)}
          <button onClick={() => togglePin(pair.pair)} aria-pressed={isPinned} className="pill hover:border-[var(--border-strong)]"
            style={isPinned ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : {}}>
            {isPinned ? <Check size={13} /> : <Pin size={13} />} {isPinned ? 'Pinned' : 'Pin to compare'}
          </button>
          <button onClick={share} className="pill hover:border-[var(--border-strong)]">{copied ? <Check size={13} /> : <Link2 size={13} />} {copied ? 'Link copied' : 'Copy link'}</button>
        </div>
      </div>
      <SystemNotes pair={pair.pair} />
      <PairDetail pair={pair} allPairs={pairs} dft={dft} />
    </div>
  )
}

// per-system caveats generated from the audit outputs (build_notes.py)
function SystemNotes({ pair }) {
  const N = useApp().useLazy('notes')
  const list = N?.notes?.[pair]
  if (!list) return null
  const col = { corrected: '#10b981', artefact: '#ef4444', check: '#f59e0b', compilation: '#0ea5e9' }
  const head = { corrected: 'Database reading corrected', artefact: 'Known computation artefact', check: 'Label to check', compilation: 'Literature cross-check' }
  return (
    <div className="flex flex-col gap-2">{list.map((n, i) => (
      <div key={i} className="card px-4 py-2.5 text-[12.5px] leading-relaxed" style={{ borderLeft: `3px solid ${col[n.kind]}` }}>
        <b style={{ color: col[n.kind] }}>{head[n.kind]}.</b> {n.text}
      </div>))}
    </div>
  )
}

function ComparePage() {
  const { route, pairIndex, dft, navigate, unpin, openPair, pinned } = useApp()
  const keys = route.list?.length ? route.list : [...pinned]
  const systems = keys.map(k => pairIndex[k]).filter(Boolean)
  if (!systems.length) return <div className="card p-8 text-center text-sm text-[var(--dim)]">Nothing to compare yet. Pin systems from any result card or system page. <button className="link" onClick={() => navigate('search')}>Go to search</button></div>
  return <CompareView systems={systems} dft={dft} onBack={() => navigate('search')} onOpen={p => openPair(p.pair)}
           onRemove={key => { unpin(key); const rest = keys.filter(k => k !== key); rest.length ? navigate('compare', rest, true) : navigate('search') }} />
}

function PinTray() {
  const { pinned, pairIndex, unpin, clearPins, navigate, route } = useApp()
  const list = [...pinned].map(k => pairIndex[k]).filter(Boolean)
  if (!list.length || route.tab === 'compare') return null
  return (
    <div className="pin-tray fixed bottom-4 left-1/2 -translate-x-1/2 z-30 card glow glass px-3 py-2 flex items-center gap-2 fade-up max-w-[94vw]">
      <Pin size={14} className="text-[var(--accent)] shrink-0" />
      <div className="flex flex-wrap gap-1 max-w-[52vw]">
        {list.map(p => (
          <span key={p.pair} className="badge" style={{ background: 'var(--panel2)', color: 'var(--text)' }}>
            {p.pair}<button onClick={() => unpin(p.pair)} className="text-[var(--dim)] hover:text-[var(--text)]"><X size={11} /></button>
          </span>
        ))}
      </div>
      <button onClick={() => navigate('compare', list.map(p => p.pair))} disabled={list.length < 2}
        className="ml-1 px-3 py-1.5 rounded-lg text-sm font-medium chip-grad disabled:opacity-40 flex items-center gap-1.5 whitespace-nowrap">
        <GitCompare size={14} /> Compare {list.length}
      </button>
      <button onClick={clearPins} title="Clear all" className="text-[var(--dim)] hover:text-[var(--text)]"><X size={15} /></button>
    </div>
  )
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Loading">
      <div className="skeleton h-40" />
      <div className="skeleton h-12" />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-32" />)}</div>
    </div>
  )
}

// keyboard shortcut sheet (?): generated from the same tab list as the navigation
function Shortcuts({ onClose }) {
  const ref = useRef(null)
  useEffect(() => { const prev = document.activeElement; ref.current?.focus(); return () => prev?.focus?.() }, [])
  const K = ({ children }) => <span className="kbd mono">{children}</span>
  const rows = [
    [<><K>/</K> or <K>Ctrl</K> <K>K</K></>, 'Quick jump: page, element, system, ternary, alloy'],
    [<K>?</K>, 'This sheet'],
    [<><K>[</K> <K>]</K></>, 'Previous / next sub-tab'],
    [<><K>j</K> <K>k</K></>, 'Next / previous system (on a system page)'],
    [<K>r</K>, 'Random system'],
    [<K>y</K>, 'Copy a link to the current view'],
    [<K>t</K>, 'Light / dark'],
  ]
  return (
    <div className="palette-bg" onMouseDown={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" className="palette pop p-4 sm:p-5 outline-none" onMouseDown={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
        <div className="flex items-center gap-2 mb-3"><Keyboard size={16} className="text-[var(--accent)]" /><b>Keyboard shortcuts</b>
          <button className="kbd ml-auto" onClick={onClose} aria-label="Close">esc</button></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-[12.5px]">
          <div className="flex flex-col gap-1.5">
            {rows.map(([k, l], i) => <div key={i} className="flex items-center gap-3"><span className="w-[92px] shrink-0 whitespace-nowrap">{k}</span><span className="text-[var(--dim)]">{l}</span></div>)}
          </div>
          <div>
            <div className="text-[var(--dim)] mb-1.5">Go to a page: <K>g</K> then</div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              {TABS.map(t => <div key={t.id} className="flex items-center gap-2"><K>{t.key}</K><span className="text-[var(--dim)] whitespace-nowrap">{t.label}</span></div>)}
            </div>
          </div>
        </div>
        <div className="text-[11px] text-[var(--faint)] mt-3">Shortcuts are off while you type in a field. Every view has its own address, so the browser's back button and copied links work everywhere.</div>
      </div>
    </div>
  )
}

function ToTop() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const on = () => setShow(window.scrollY > 900)
    window.addEventListener('scroll', on, { passive: true }); return () => window.removeEventListener('scroll', on)
  }, [])
  if (!show) return null
  return <button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} title="Back to top" aria-label="Back to top" className="to-top card glow glass fade-up"><ArrowUp size={16} /></button>
}
