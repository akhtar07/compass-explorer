// Story mode: five guided walks that drive the real pages. A story is a JSON script (src/stories/*.json):
//   steps[] = { nav: [tab, extra], brief?: true, target: css, text: [sentence, sentence], values?: { name: { sel, attr?, re? } }, expect?: [{ sel, attr?, re }] }
// Rules of a script:
//   - a sentence never holds a digit: every number is a {name} placeholder read from the page (readValue);
//     scripts/verify_stories.py and the walk test enforce this;
//   - `expect` states what the sentence assumes about the data (for example "the conformal set holds an undecided
//     class"); when the page no longer says so, the step shows the neutral fallback instead of a wrong sentence;
//   - `brief` (story level) holds choices only (part, base, elements); the pages compute the numbers of the brief;
//   - `ref` (step level) is a literature reference for a qualitative statement, the only field where a year may appear.
import { useSyncExternalStore } from 'react'
import shaft from '../stories/shaft.json'
import alcu from '../stories/alcu.json'
import cantor from '../stories/cantor.json'
import cufe from '../stories/cufe.json'
import unassessed from '../stories/unassessed.json'

export const STORIES = [shaft, alcu, cantor, cufe, unassessed]
export const STORY = Object.fromEntries(STORIES.map(s => [s.id, s]))

// ---- the running story: { id, i, saved: { b, last } } or null; kept for the browser tab so that a reload resumes it
const KEY = 'story:run'
let state = null
try { const s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (s && STORY[s.id] && s.i >= 0 && s.i < STORY[s.id].steps.length) state = s } catch {}
const subs = new Set()
const set = s => { state = s; try { s ? sessionStorage.setItem(KEY, JSON.stringify(s)) : sessionStorage.removeItem(KEY) } catch {} subs.forEach(f => f()) }
const sub = f => { subs.add(f); return () => subs.delete(f) }
export const useStory = () => useSyncExternalStore(sub, () => state)
export const storyNow = () => state

const hashBrief = () => new URLSearchParams((window.location.hash.split('?')[1] || '')).get('b') || ''
// start: the reader's own brief (address and local copy) is put aside and comes back when the story is left
export function startStory(id, i = 0) {
  if (!STORY[id]) return
  let last = null
  try { last = localStorage.getItem('brief:last') } catch {}
  const saved = state?.saved || { b: hashBrief(), last }
  set({ id, i: Math.max(0, Math.min(STORY[id].steps.length - 1, i | 0)), saved })
}
export const stepStory = d => { if (state) { const n = STORY[state.id].steps.length; set({ ...state, i: Math.max(0, Math.min(n - 1, state.i + d)) }) } }
export function endStory() {
  const saved = state?.saved
  set(null)
  return saved || { b: '', last: null }
}
// the local copy of the last brief is the reader's again (the provider stores every brief it sees, the story's too)
export function restoreLast(saved) { try { saved?.last ? localStorage.setItem('brief:last', saved.last) : localStorage.removeItem('brief:last') } catch {} }

// ---- reading the page
const clean = t => (t || '').replace(/\s+/g, ' ').trim()
// one value: the text (or an attribute) of the first element matching `sel`, optionally the first group of `re`; null when absent
export function readValue(spec, root = document) {
  let el
  try { el = root.querySelector(spec.sel) } catch { return null }
  if (!el) return null
  let t = clean(spec.attr ? el.getAttribute(spec.attr) : el.innerText ?? el.textContent)
  if (spec.re) { const m = t.match(new RegExp(spec.re)); if (!m) return null; t = clean(m[1] || m[0]) }
  return t || null
}
// a sentence as parts: strings and { name } placeholders
export const parts = s => s.split(/(\{\w+\})/).filter(Boolean).map(p => (/^\{\w+\}$/.test(p) ? { name: p.slice(1, -1) } : p))
// the brief of the address belongs to the story when it carries the story's choices
export const sameChoices = (cur, seed) => !!cur && !!seed && cur.base === seed.base && (cur.el || '') === (seed.el || '') && (seed.sol || []).every(e => (cur.sol || []).includes(e))
