import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Search, FlaskConical, Atom, LayoutGrid, CornerDownLeft, Triangle, Boxes, Grid3x3, History, HelpCircle } from 'lucide-react'
import { useApp } from '../lib/app'
import { CLASS_COLOR, CLASS_LABEL } from '../lib/util'

// Global quick jump (Ctrl/⌘-K or "/"). One box reaches every kind of object on the site:
//   a page ("benchmark"), an element ("Ti", "titanium"), a labelled binary ("Al-La"), a binary without an
//   assessment (model prediction), a ternary ("Co-Cr-Ni" or "CoCrNi": Phase Maps section, Alloy Space, Alloy
//   Design) and a 4-6 element alloy ("CoCrFeMnNi"). The ternary and multi-element indexes are fetched only when
//   a query of that size is typed. Enter opens; Esc closes; the last few targets are remembered locally.

const SECTIONS = [['recent', 'Recent'], ['el', 'Elements'], ['pair', 'Systems'], ['un', 'Unassessed binary'], ['multi', 'Multicomponent'], ['tab', 'Go to'], ['act', 'Actions'], ['search', 'Search']]
// the keyboard index follows the order on screen (sections), not the order of construction
const bySection = list => SECTIONS.flatMap(([k]) => list.filter(i => i.kind === k))
const RECENT_KEY = 'recent-jumps'
const loadRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') } catch { return [] } }

// element symbols named by a query: "co cr ni", "Co-Cr-Ni", "CoCrNi", "Co20Cr20Ni60"
function symbolsOf(text, elements) {
  const raw = text.trim()
  if (!raw) return []
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()
  const toks = raw.split(/[^A-Za-z]+/).filter(Boolean)
  if (toks.length > 1 && toks.every(t => elements[cap(t)])) return [...new Set(toks.map(cap))]
  if (toks.length === 1 && elements[cap(toks[0])]) return [cap(toks[0])]
  const letters = raw.replace(/[^A-Za-z]/g, '')
  if (/[A-Z]/.test(letters.slice(1))) {          // a formula needs its own capitals to be split safely
    const m = letters.match(/[A-Z][a-z]?/g) || []
    if (m.join('') === letters && m.every(x => elements[x])) return [...new Set(m)]
  }
  return []
}

// mounted only while open, so every opening starts from a clean query and selection
export default function CommandPalette(props) { return props.open ? <Palette {...props} /> : null }

function Palette({ tabs, onClose, actions = [] }) {
  const open = true
  const { pairs, elements, navigate, openPair, pairIndex, useLazyIf } = useApp()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [recent] = useState(loadRecent)
  const inp = useRef(null)
  const listRef = useRef(null)
  // focus moves in before the next keystroke can land elsewhere, and returns to where it was on close
  useLayoutEffect(() => {
    const prev = document.activeElement
    inp.current?.focus()
    return () => prev?.focus?.({ preventScroll: true })
  }, [])

  const syms = useMemo(() => (elements ? symbolsOf(q, elements) : []), [q, elements])
  const TI = useLazyIf('ternindex', open && syms.length === 3)
  const ME = useLazyIf('multieq', open && syms.length >= 4 && syms.length <= 6)
  const UN = useLazyIf('unassessed', open && syms.length === 2 && !pairIndex[syms.join('-')])

  const items = useMemo(() => {
    const t = q.trim().toLowerCase()
    const out = []
    const tabItem = x => ({ kind: 'tab', id: x.id, label: x.label, icon: x.icon, sub: x.group })
    if (!t) {
      recent.forEach(r => out.push({ ...r, kind: 'recent', orig: r.kind }))
      tabs.forEach(x => out.push(tabItem(x)))
      actions.forEach(a => out.push({ kind: 'act', id: a.id, label: a.label, icon: a.icon, sub: a.hint, run: a.run }))
      return bySection(out)
    }
    tabs.filter(x => x.label.toLowerCase().includes(t) || (x.group || '').toLowerCase().includes(t)).forEach(x => out.push(tabItem(x)))
    actions.filter(a => a.label.toLowerCase().includes(t)).forEach(a => out.push({ kind: 'act', id: a.id, label: a.label, icon: a.icon, sub: a.hint, run: a.run }))

    const els = Object.values(elements || {}).filter(e => e.has_data && (e.symbol.toLowerCase() === t || (t.length >= 2 && (e.name || '').toLowerCase().startsWith(t)))).slice(0, 3)
    els.forEach(e => {
      out.push({ kind: 'el', id: e.symbol, label: `${e.symbol} · ${e.name || ''}`, sub: 'behaviour with every partner (periodic table)', to: ['table', { a: e.symbol }] })
      out.push({ kind: 'el', id: e.symbol + ':list', label: `${e.symbol} systems`, sub: 'list the labelled binaries', to: ['search', e.symbol], icon: Search })
    })

    const norm = t.replace(/[\s_–—]+/g, '-')
    const hits = (pairs || []).filter(p => {
      if (syms.length === 2) return (p.A === syms[0] && p.B === syms[1]) || (p.A === syms[1] && p.B === syms[0])
      if (syms.length > 2) return false
      return p.pair.toLowerCase().includes(norm)
    }).slice(0, 8)
    hits.forEach(p => out.push({ kind: 'pair', id: p.pair, label: p.pair, pair: p }))

    if (syms.length === 2 && !hits.length) {
      const [a, b] = syms
      const u = UN?.pairs?.[`${a}-${b}`] || UN?.pairs?.[`${b}-${a}`]
      if (u) out.push({ kind: 'un', id: `${a}-${b}`, label: `${a}-${b}`, sub: 'no CALPHAD assessment · open the model prediction (unchecked)', to: ['table', { a, p: b }] })
      else if (UN) out.push({ kind: 'un', id: `${a}-${b}`, label: `${a}-${b}`, sub: 'no assessment and no prediction for this pair', disabled: true })
    }
    if (syms.length >= 3) {
      const key = [...syms].sort().join('-')
      if (syms.length === 3) {
        const r = TI?.sys?.[key]
        if (r?.ok) out.push({ kind: 'multi', id: 'tern:' + key, label: key, icon: Triangle, sub: `Phase Maps · isothermal section, binary-only extrapolation · tier ${r.tier}`, to: ['maps', { s: key }] })
        else if (TI) out.push({ kind: 'multi', id: 'tern:' + key, label: key, icon: Triangle, sub: r ? 'Phase Maps · this ternary fails the edge-consistency check, no section shown' : 'Phase Maps · no section: not all three binaries are assessed', disabled: true })
        else out.push({ kind: 'multi', id: 'tern:' + key, label: key, icon: Triangle, sub: 'Phase Maps · looking up…', disabled: true })
      } else if (syms.length <= 6) {
        const r = ME?.sys?.[key]
        if (r?.ok) out.push({ kind: 'multi', id: 'eq:' + key, label: key, icon: Triangle, sub: `Phase Maps · equiatomic temperature scan, binary-only extrapolation · tier ${r.tier}`, to: ['maps', { v: 'multi', s: key }] })
        else if (ME && r) out.push({ kind: 'multi', id: 'eq:' + key, label: key, icon: Triangle, sub: 'Phase Maps · this system fails the edge-consistency check, no scan shown', disabled: true })
      }
      out.push({ kind: 'multi', id: 'space:' + key, label: key, icon: Boxes, sub: 'Alloy Space · measured alloys, glasses and compounds with these elements', to: ['space', { e: syms.join(',') }] })
      if (syms.length <= 10) out.push({ kind: 'multi', id: 'design:' + key, label: syms.join(''), icon: FlaskConical, sub: 'Alloy Design · equiatomic in the multicomponent designer', to: ['design', syms.join('')] })
    }
    out.push({ kind: 'search', id: q.trim(), label: `Search “${q.trim()}”`, sub: 'element · pair · behaviour · property · formula', to: ['search', q.trim()] })
    return bySection(out)
  }, [q, pairs, elements, tabs, actions, syms, TI, ME, UN, recent])

  useEffect(() => { setSel(0) }, [q])
  useEffect(() => { listRef.current?.querySelector('.row.on')?.scrollIntoView({ block: 'nearest' }) }, [sel])
  const go = it => {
    if (!it || it.disabled) return
    onClose()
    if (it.kind === 'act') { it.run(); return }
    const kind = it.orig || it.kind
    const to = it.to || (kind === 'tab' ? [it.id] : kind === 'pair' ? ['pair', it.id] : null)
    if (!to) return
    if (kind !== 'tab' && kind !== 'search') {
      const rec = { kind, id: it.id, label: it.label, sub: it.sub, to }
      const next = [rec, ...loadRecent().filter(r => !(r.kind === kind && r.id === it.id))].slice(0, 5)
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)) } catch {}
    }
    if (to[0] === 'pair') openPair(to[1]); else navigate(to[0], to[1])
  }
  const onKey = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(items.length - 1, s + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)) }
    else if (e.key === 'Home') { e.preventDefault(); setSel(0) }
    else if (e.key === 'End') { e.preventDefault(); setSel(items.length - 1) }
    else if (e.key === 'Enter') { e.preventDefault(); go(items[sel]) }
    else if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'Tab') e.preventDefault()        // focus stays in the dialog
  }
  const ICON = { pair: FlaskConical, el: Atom, tab: LayoutGrid, un: Grid3x3, multi: Triangle, search: Search, recent: History }
  const selItem = items[sel]
  return (
    <div className="palette-bg" onMouseDown={onClose}>
      <div className="palette pop" role="dialog" aria-modal="true" aria-label="Quick jump" onMouseDown={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 border-b border-[var(--border)]">
          <Search size={17} className="text-[var(--dim)] shrink-0" />
          <input ref={inp} value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKey} role="combobox" aria-expanded="true" aria-controls="palette-list"
            aria-activedescendant={selItem ? `pal-${sel}` : undefined} aria-label="Jump to a page, element, system or alloy" autoComplete="off" spellCheck={false}
            placeholder="Al-La · Ti · Co-Cr-Ni · CoCrFeMnNi · benchmark…" />
          <button className="kbd" onClick={onClose} aria-label="Close quick jump">esc</button>
        </div>
        <div ref={listRef} id="palette-list" role="listbox" className="max-h-[56vh] overflow-y-auto py-1">
          {SECTIONS.map(([k, title]) => {
            const its = items.filter(i => i.kind === k); if (!its.length) return null
            return (
              <div key={k} role="group" aria-label={title}>
                <div className="sect">{title}</div>
                {its.map(it => {
                  const i = items.indexOf(it)
                  const Icon = it.icon || ICON[it.orig] || ICON[it.kind] || HelpCircle
                  return (
                    <div key={k + it.id} id={`pal-${i}`} role="option" aria-selected={sel === i} aria-disabled={it.disabled || undefined}
                      className={`row ${sel === i ? 'on' : ''} ${it.disabled ? 'off' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => go(it)}>
                      <Icon size={15} className="text-[var(--dim)] shrink-0" />
                      <span className="font-medium whitespace-nowrap">{it.label}</span>
                      {it.pair && <span className="flex gap-1 ml-1 flex-wrap">{it.pair.truth.map(c => <span key={c} className="badge" style={{ background: CLASS_COLOR[c] + '26', color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</span>)}</span>}
                      {it.sub && <span className="text-[11px] text-[var(--dim)] ml-1 min-w-0 truncate">{it.sub}</span>}
                      {sel === i && !it.disabled && <CornerDownLeft size={13} className="ml-auto shrink-0 text-[var(--faint)]" />}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 px-4 py-2 border-t border-[var(--border)] text-[10.5px] text-[var(--faint)]">
          <span><span className="kbd">↑↓</span> navigate</span><span><span className="kbd">↵</span> open</span><span className="hidden sm:inline"><span className="kbd">?</span> all shortcuts</span>
          <span className="ml-auto">{(pairs || []).length} systems · {Object.values(elements || {}).filter(e => e.has_data).length} elements</span>
        </div>
      </div>
    </div>
  )
}
