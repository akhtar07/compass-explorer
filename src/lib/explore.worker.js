// Web Worker of the composition explorer: one enumeration per message, columns handed back without copying.
import { runExplore } from './explore'
self.onmessage = e => {
  const { id, ctx, opts } = e.data
  try {
    const r = runExplore(ctx, opts, () => performance.now())
    self.postMessage({ id, r }, [r.units.buffer, ...Object.values(r.cols).map(a => a.buffer)])
  } catch (err) { self.postMessage({ id, err: String(err) }) }
}
