// Application-wide context: theme, hash router, core datasets, lazy datasets
// (predictions / attribution / benchmark / unassessed / phase grids) and the global pin-to-compare set.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

const AppCtx = createContext(null)
export const useApp = () => useContext(AppCtx)

// ---------------- hash router ----------------
// Routes:  #/            search (home)      #/search?q=Al-La
//          #/table  #/map  #/ashby  #/descriptors  #/benchmark  #/upload
//          #/pair/Ag-Al   #/compare/Ag-Al,Al-Ti   #/space?e=Co,Cr   #/design?f=CoCrFeNi (designer preloaded)   #/design?s=Ti (solubility map of a base metal)
//          #/machine?el=shaft&m=<material id>   (Machine elements)
//          #/thread?step=window (design thread, six steps)   #/report (printable report of the brief)   #/alloys?c=Ti90Al6V4,Ti86Al10V4 (alloy compare)
//          #/table?a=Ti&b=Al&m=classify   #/map?x=D2&y=D7&c=class&hl=Ti   #/maps?s=Co-Cr-Ni   #/maps?v=rel
export function parseHash(h) {
  const s = (h || '').replace(/^#\/?/, '')
  const [pathPart, query = ''] = s.split('?')
  const seg = pathPart.split('/').filter(Boolean)
  const params = Object.fromEntries(new URLSearchParams(query))
  if (!seg.length) return { tab: 'search', params }
  if (seg[0] === 'pair' && seg[1]) return { tab: 'pair', pair: decodeURIComponent(seg[1]), params }
  if (seg[0] === 'compare') return { tab: 'compare', list: (seg[1] || '').split(',').filter(Boolean).map(decodeURIComponent), params }
  return { tab: seg[0], params }
}
// Design brief: the part, its load case, the required properties and the chosen material, carried through the address
// as one parameter (b = base64url JSON) along the alloy pages, so that a copied link restores it. No brief, no parameter.
export function encodeBrief(o) {
  try { return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') } catch { return '' }
}
export function decodeBrief(t) {
  if (!t) return null
  try { const o = JSON.parse(decodeURIComponent(escape(atob(t.replace(/-/g, '+').replace(/_/g, '/'))))); return o && typeof o === 'object' && !Array.isArray(o) ? o : null } catch { return null }
}
// the last brief seen in this browser (a convenience copy: a page opened without b= never applies it by itself)
export const lastBrief = () => { try { return decodeBrief(localStorage.getItem('brief:last')) } catch { return null } }
// the brief of the address as it is now (not of the last render)
export const briefNow = () => decodeBrief(parseHash(window.location.hash).params.b)
const withBrief = (h, b) => (b ? `${h}${h.includes('?') ? '&' : '?'}b=${b}` : h)
// `b`: encoded brief to append (the caller passes the active one, so every route keeps it)
export function toHash(tab, extra, b) {
  // a system page; { pair, base } opens its window card on that base (#/pair/Al-Ti?base=Ti)
  if (tab === 'pair') return withBrief(typeof extra === 'object' ? `#/pair/${encodeURIComponent(extra.pair)}${extra.base ? `?base=${encodeURIComponent(extra.base)}` : ''}` : `#/pair/${encodeURIComponent(extra)}`, b)
  if (tab === 'compare') return withBrief(`#/compare/${extra.map(encodeURIComponent).join(',')}`, b)
  if (tab === 'search') return extra ? withBrief(`#/search?q=${encodeURIComponent(extra)}`, b) : b ? `#/search?b=${b}` : '#/'
  if (tab === 'design' && typeof extra === 'string' && extra) return withBrief(`#/design?f=${encodeURIComponent(extra)}`, b)
  // any other page: a plain object becomes the query string (#/table?a=Ti&b=Al, #/map?x=D2&y=D7, #/maps?s=Co-Cr-Ni)
  if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
    const q = Object.entries(extra).filter(([k, v]) => k !== 'b' && v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
    return withBrief(q ? `#/${tab}?${q}` : `#/${tab}`, b)
  }
  return withBrief(`#/${tab}`, b)
}

export function AppProvider({ children }) {
  // theme
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('theme') || 'dark' } catch { return 'dark' } })
  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light')
    try { localStorage.setItem('theme', theme) } catch {}
  }, [theme])

  // route
  const [route, setRoute] = useState(() => parseHash(window.location.hash))
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on)
  }, [])
  // the active brief travels with every navigation; pass `brief` (an object to start or replace it, null to drop it) to change it
  const navigate = useCallback((tab, extra, replace = false, brief) => {
    const b = brief === undefined ? parseHash(window.location.hash).params.b : brief ? encodeBrief(brief) : ''
    const h = toHash(tab, extra, b)
    if (window.location.hash === h) return
    if (replace) { history.replaceState(null, '', h); setRoute(parseHash(h)); return }
    window.location.hash = h
  }, [])
  const openPair = useCallback(key => navigate('pair', key), [navigate])
  const brief = useMemo(() => decodeBrief(route.params.b), [route.params.b])
  useEffect(() => { if (brief && route.params.b) { try { localStorage.setItem('brief:last', route.params.b) } catch {} } }, [brief, route.params.b])
  // rewrite the brief of the current view in place (no history entry): an object replaces it, null removes it
  const setBrief = useCallback(o => {
    const cur = window.location.hash, [path, query = ''] = cur.replace(/^#/, '').split('?')
    const p = new URLSearchParams(query); p.delete('b')
    const rest = [...p.entries()].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
    let h = `#${path || '/'}${rest ? `?${rest}` : ''}`
    if (o) h = withBrief(h, encodeBrief(o))
    if (h === cur) return
    history.replaceState(null, '', h); setRoute(parseHash(h))
  }, [])
  const back = useCallback(() => { if (history.length > 1) history.back(); else navigate('search') }, [navigate])

  // core data
  const [core, setCore] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    Promise.all([
      fetch('./data/elements.json').then(r => r.json()),
      fetch('./data/property_groups.json').then(r => r.json()),
      fetch('./data/prop_labels.json').then(r => r.json()),
      fetch('./data/pairs.json').then(r => r.json()),
      fetch('./data/property_axes.json').then(r => r.json()),
      fetch('./data/dft_by_system.json').then(r => r.json()).catch(() => ({})),
      fetch('./data/meta.json').then(r => r.json()).catch(() => ({})),
    ]).then(([elements, groups, labels, pairs, axes, dft, meta]) => setCore({ elements, groups, labels, pairs, axes, dft: dft || {}, meta: meta || {} }))
      .catch(e => { console.error('data load failed', e); setErr(String(e)) })
  }, [])
  const pairIndex = useMemo(() => {
    const m = {}
    core?.pairs.forEach(p => { m[p.pair] = p; m[`${p.B}-${p.A}`] = p })
    return m
  }, [core])

  // lazy datasets
  const [lazy, setLazy] = useState({})
  const load = useCallback(name => {
    setLazy(prev => {
      if (prev[name]) return prev
      fetch(`./data/${name}.json`).then(r => r.json()).then(j => setLazy(p => ({ ...p, [name]: j })))
        .catch(e => console.error(name, e))
      return { ...prev, [name]: 'loading' }
    })
  }, [])
  const useLazy = name => { useEffect(() => { load(name) }, [name]); const v = lazy[name]; return v === 'loading' ? null : v || null }
  // same, but the file is fetched only once `when` is true (quick jump: ternary / multi-element indexes)
  const useLazyIf = (name, when) => { useEffect(() => { if (when) load(name) }, [name, when]); const v = lazy[name]; return v === 'loading' ? null : v || null }

  // pins (global, persisted)
  const [pinned, setPinned] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('pins') || '[]')) } catch { return new Set() } })
  useEffect(() => { try { localStorage.setItem('pins', JSON.stringify([...pinned])) } catch {} }, [pinned])
  const togglePin = useCallback(key => setPinned(prev => {
    const n = new Set(prev); if (n.has(key)) n.delete(key); else if (n.size < 6) n.add(key); return n
  }), [])
  const unpin = useCallback(key => setPinned(prev => { const n = new Set(prev); n.delete(key); return n }), [])
  const clearPins = useCallback(() => setPinned(new Set()), [])

  const value = useMemo(() => ({
    theme, setTheme, toggleTheme: () => setTheme(t => t === 'light' ? 'dark' : 'light'),
    route, navigate, openPair, back, brief, setBrief,
    ...(core || {}), ready: !!core, error: err, pairIndex,
    useLazy, useLazyIf, pinned, togglePin, unpin, clearPins,
  }), [theme, route, navigate, openPair, back, brief, setBrief, core, err, pairIndex, lazy, pinned, togglePin, unpin, clearPins])
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}

// ---------------- chart theme (Chart.js colours that follow light / dark) ----------------
export function useChartTheme() {
  const { theme } = useApp()
  return useMemo(() => theme === 'light'
    ? { ink: '#16203a', dim: '#51607c', grid: '#dfe6f5', panel: '#ffffff', faint: '#94a3b8', accent: '#0ea5e9', accent2: '#7c3aed', font: 'Inter, system-ui, sans-serif' }
    : { ink: '#e6e9f0', dim: '#9aa3bd', grid: '#26304e', panel: '#141b30', faint: '#5b6785', accent: '#38bdf8', accent2: '#a78bfa', font: 'Inter, system-ui, sans-serif' },
  [theme])
}

// convenience hooks for the lazily loaded files
export const usePredictions = () => useApp().useLazy('predictions')
export const useAttribution = () => useApp().useLazy('attribution')
export const useUnassessed = () => useApp().useLazy('unassessed')

// per-system phase grid (public/phasegrid/<pair>.json), cached across views
const gridCache = new Map()
export function usePhaseGrid(pair) {
  const [g, setG] = useState(() => gridCache.get(pair) || null)
  useEffect(() => {
    if (!pair) return
    if (gridCache.has(pair)) { setG(gridCache.get(pair)); return }
    let live = true; setG(null)
    fetch(`./phasegrid/${pair}.json`).then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(j => { gridCache.set(pair, j); if (live) setG(j) })
      .catch(() => { gridCache.set(pair, false); if (live) setG(false) })
    return () => { live = false }
  }, [pair])
  return g
}
export const useBenchmark = () => useApp().useLazy('benchmark')

// absolute, shareable URL of the current view (or of a given hash)
export const shareUrl = hash => `${window.location.origin}${window.location.pathname}${hash ?? window.location.hash}`
