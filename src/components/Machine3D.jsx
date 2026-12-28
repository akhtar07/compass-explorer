import React from 'react'
import { BoxGeometry, ConeGeometry, Curve, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector3 } from 'three'
import { journal } from '../lib/machine'
import Component3D, { arrow } from './Component3D'

// 3D view of a machine element, rebuilt from the live inputs (SI units). Proportions are true; the whole part is scaled so that its
// largest dimension fills the view. Loads are arrows, mating or supporting parts are grey. Same viewer as the component designer.

const V = (x, y, z) => new Vector3(x, y, z)
const clampR = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
// annulus (or annular sector) of radii ri < ro extruded along +z by depth; centred on z
function ring(ro, ri, depth, mat, sweep = Math.PI * 2) {
  const s = new Shape()
  if (sweep >= Math.PI * 2 - 1e-6) { s.absarc(0, 0, ro, 0, Math.PI * 2, false); if (ri > 0) { const h = new Path(); h.absarc(0, 0, ri, 0, Math.PI * 2, true); s.holes.push(h) } }
  else { s.absarc(0, 0, ro, 0, sweep, false); if (ri > 0) s.absarc(0, 0, ri, sweep, 0, true); else s.lineTo(0, 0); s.closePath() }
  const g = new ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 48 }); g.translate(0, 0, -depth / 2)
  return new Mesh(g, mat)
}
function torqueArc(x, r, ink) {
  const g = new Group(), m = new MeshBasicMaterial({ color: ink })
  const arc = new Mesh(new TorusGeometry(r, 0.016, 8, 48, Math.PI * 1.5), m); arc.rotation.y = Math.PI / 2; arc.position.x = x
  const tip = new Mesh(new ConeGeometry(0.06, 0.16, 16), m); tip.position.set(x, -r, 0.02); tip.rotation.x = Math.PI / 2
  g.add(arc, tip); return g
}
function gearShape(N, rp, mod) {
  const s = new Shape(), ra = rp + mod, rr = rp - 1.25 * mod, p = 2 * Math.PI / N
  for (let i = 0; i < N; i++) {
    const a = i * p
    const pt = (r, f) => [r * Math.cos(a + f * p), r * Math.sin(a + f * p)]
    const q = [pt(rr, 0), pt(rr, 0.22), pt(ra, 0.36), pt(ra, 0.64), pt(rr, 0.78)]
    q.forEach(([x, y], j) => (i === 0 && j === 0 ? s.moveTo(x, y) : s.lineTo(x, y)))
  }
  s.closePath()
  const h = new Path(); h.absarc(0, 0, Math.max(rr * 0.25, mod), 0, Math.PI * 2, true); s.holes.push(h)
  return s
}

export function buildMachine(el, i, mat, ink, soft) {
  const g = new Group()
  const support = new MeshStandardMaterial({ color: soft, roughness: 0.9 })
  const ghost = new MeshStandardMaterial({ color: soft, roughness: 0.9, transparent: true, opacity: 0.45, side: DoubleSide })
  if (el === 'shaft') {
    const k = 2.6 / Math.max(i.L, i.d * 2.2), L = i.L * k, r = clampR(i.d * k / 2, 0.02, 0.6)
    const m = ring(r, clampR((i.di || 0) * k / 2, 0, r * 0.95), L, mat); m.rotation.y = Math.PI / 2; g.add(m)
    for (const x of [-L / 2 + 0.12, L / 2 - 0.12]) { const b = new Mesh(new BoxGeometry(0.16, r * 0.9 + 0.3, r * 2.6), support); b.position.set(x, -r - (r * 0.9 + 0.3) / 2 + r * 0.55, 0); g.add(b) }
    g.add(arrow(V(0, r + 0.85, 0), V(0, r + 0.06, 0), ink), torqueArc(L / 2 + 0.12, r + 0.22, ink))
  } else if (el === 'spring') {
    const H0 = Math.max(i.L0, (i.Na + 2) * i.d), k = 2.4 / Math.max(H0, i.D + i.d), R = i.D * k / 2, rw = clampR(i.d * k / 2, 0.012, R * 0.45), H = H0 * k, n = Math.max(1, i.Na + (i.nEnd ?? 2))
    class Helix extends Curve { getPoint(t) { const a = t * Math.PI * 2 * n; return new Vector3(R * Math.cos(a), (t - 0.5) * (H - 2 * rw), R * Math.sin(a)) } }
    g.add(new Mesh(new TubeGeometry(new Helix(), Math.min(1600, Math.round(n * 48)), rw, 10, false), mat))
    for (const y of [-H / 2 - 0.03, H / 2 + 0.03]) { const b = new Mesh(new CylinderGeometry(R + rw + 0.12, R + rw + 0.12, 0.06, 40), support); b.position.y = y; g.add(b) }
    g.add(arrow(V(0, H / 2 + 0.85, 0), V(0, H / 2 + 0.08, 0), ink))
  } else if (el === 'bolt') {
    const k = 2.0 / Math.max(i.L + 1.6 * i.D, 3.2 * i.D), L = i.L * k, r = i.D * k / 2
    const sh = new Mesh(new CylinderGeometry(r, r, L + 1.3 * r, 32), mat); sh.position.y = -0.35 * r; g.add(sh)
    const head = new Mesh(new CylinderGeometry(1.75 * r, 1.75 * r, 1.3 * r, 6), mat); head.position.y = L / 2 + 0.65 * r; g.add(head)
    if (i.config !== 'tapped') { const nut = new Mesh(new CylinderGeometry(1.75 * r, 1.75 * r, 1.6 * r, 6), mat); nut.position.y = -L / 2 - 0.8 * r; g.add(nut) }
    for (const s of [1, -1]) { const p = new Mesh(new BoxGeometry(7 * r, L / 2 - 0.01, 5 * r), ghost); p.position.y = s * L / 4; g.add(p) }
    g.add(arrow(V(2.6 * r, L / 4, 0), V(2.6 * r, L / 4 + 0.8, 0), ink), arrow(V(2.6 * r, -L / 4, 0), V(2.6 * r, -L / 4 - 0.8, 0), ink))
  } else if (el === 'cylinder') {
    const k = 2.4 / Math.max(i.L, 2 * i.b), b = i.b * k, a = clampR(i.a * k, 0, b * 0.98), L = Math.min(i.L * k, 2.6)
    const m = ring(b, a, L, mat, Math.PI * 1.5); m.rotation.y = Math.PI / 2; m.rotation.x = -Math.PI / 4; g.add(m)
    for (let j = 0; j < 4; j++) { const t = Math.PI * (0.9 + j * 0.4); g.add(arrow(V(0, 0.12 * a * Math.cos(t), 0.12 * a * Math.sin(t)), V(0, 0.92 * a * Math.cos(t), 0.92 * a * Math.sin(t)), ink)) }
  } else if (el === 'fit') {
    const k = 2.2 / Math.max(2 * i.C, i.Lf * 2.4), C = i.C * k, R = clampR(i.R * k, 0.02, C * 0.97), Lf = i.Lf * k
    const hub = ring(C, R, Lf, mat, Math.PI * 1.5); hub.rotation.y = Math.PI / 2; g.add(hub)
    const sh = ring(R, clampR((i.A || 0) * k, 0, R * 0.95), Lf * 2.4, support); sh.rotation.y = Math.PI / 2; g.add(sh)
    g.add(torqueArc(Lf * 1.2 + 0.1, R + 0.2, ink))
  } else if (el === 'disk') {
    const k = 1.25 / i.b, b = 1.25, a = i.shape === 'solid' ? 0 : clampR(i.a * k, 0, b * 0.97), t = clampR(i.t * k, 0.02, 1.2)
    const m = ring(b, a, t, mat); m.rotation.x = Math.PI / 2; g.add(m)
    const im = new MeshBasicMaterial({ color: ink })
    const arc = new Mesh(new TorusGeometry(b + 0.16, 0.016, 8, 48, Math.PI * 1.2), im); arc.rotation.x = Math.PI / 2; arc.position.y = t / 2 + 0.02; g.add(arc)
    const tip = new Mesh(new ConeGeometry(0.06, 0.16, 16), im); tip.position.set(b + 0.16, t / 2 + 0.02, 0.03); tip.rotation.x = -Math.PI / 2; g.add(tip)
  } else if (el === 'column') {
    const w = i.section === 'rect' ? Math.max(i.bw, i.h) : i.d, k = 2.6 / Math.max(i.L, w * 3), L = i.L * k
    let m
    if (i.section === 'rect') m = new Mesh(new BoxGeometry(Math.max(i.bw * k, 0.02), L, Math.max(i.h * k, 0.02)), mat)
    else { m = ring(Math.max(i.d * k / 2, 0.012), i.section === 'tube' ? clampR(i.di * k / 2, 0, i.d * k / 2 * 0.97) : 0, L, mat); m.rotation.x = Math.PI / 2 }
    g.add(m)
    const base = new Mesh(new BoxGeometry(0.9, 0.07, 0.9), support); base.position.y = -L / 2 - 0.035; g.add(base)
    g.add(arrow(V(0, L / 2 + 0.8, 0), V(0, L / 2 + 0.04, 0), ink))
  } else if (el === 'gear') {
    const N1 = Math.round(clampR(i.N1, 6, 200)), N2 = Math.round(clampR(i.N2, 6, 200)), cd = i.m * (N1 + N2) / 2, k = 2.7 / (i.m * (N1 + N2) + 2 * i.m), mod = i.m * k, F = clampR(i.F * k, 0.03, 1.2)
    const g1 = new Mesh(new ExtrudeGeometry(gearShape(N1, N1 * mod / 2, mod), { depth: F, bevelEnabled: false, curveSegments: 24 }), mat)
    const g2 = new Mesh(new ExtrudeGeometry(gearShape(N2, N2 * mod / 2, mod), { depth: F, bevelEnabled: false, curveSegments: 24 }), support)
    g1.position.set(-cd * k / 2 + (N1 - N2) * mod / 4, 0, -F / 2); g2.position.set(cd * k / 2 + (N1 - N2) * mod / 4, 0, -F / 2)
    g2.rotation.z = Math.PI - Math.PI / N2     // a tooth of the gear faces a gap of the pinion on the line of centres
    g.add(g1, g2); g.rotation.x = -0.5
  } else if (el === 'rolling') {
    // schematic: the rings are a fifth of the section each, the rolling elements fill the rest (ball) or 0.55 of it (roller); nothing here enters the life
    const k = 2.5 / i.Do, Ro = 1.25, Ri = clampR(i.db * k / 2, 0.08, Ro * 0.9), B = clampR(i.B * k, 0.06, 1.6), sec = Ro - Ri, t = sec * 0.2, Rm = (Ro + Ri) / 2
    const Z = Math.round(clampR(i.Z, 3, 60)), roller = i.mode === 'roller', rb = Math.min(roller ? sec * 0.3 : Math.min(sec * 0.3, B * 0.42), Math.PI * Rm / Z * 0.94)
    const outer = ring(Ro, Ro - t, B, mat, Math.PI * 1.5), inner = ring(Ri + t, Ri, B, mat)
    outer.rotation.z = Math.PI / 4; g.add(outer, inner)                       // a quarter of the outer ring is cut away to show the rolling elements
    for (let j = 0; j < Z; j++) {
      const a = 2 * Math.PI * j / Z
      const m = roller ? new Mesh(new CylinderGeometry(rb, rb, B * 0.7, 20), support) : new Mesh(new SphereGeometry(rb, 20, 14), support)
      if (roller) m.rotation.x = Math.PI / 2
      m.position.set(Rm * Math.cos(a), Rm * Math.sin(a), 0); g.add(m)
    }
    g.add(arrow(V(0, Ro + 0.8, 0), V(0, Ro + 0.05, 0), ink))
    if (i.Fa > 0) g.add(arrow(V(0, 0, B / 2 + 0.9), V(0, 0, B / 2 + 0.1), ink))
    g.rotation.x = -0.35; g.rotation.y = 0.45
  } else if (el === 'journal') {
    // true diameter and length; the clearance is drawn at 14 % of the radius (about a hundred times too large) so that the eccentric gap shows
    const k = 2.0 / Math.max(i.d * 1.5, i.l), r = clampR(i.d * k / 2, 0.15, 0.9), L = clampR(i.l * k, 0.08, 2.0), c = r * 0.14
    const v = i.d > 0 && i.l > 0 && i.cd > 0 && i.mu > 0 && i.rpm > 0 && i.W > 0 ? journal(i) : { n: 0, phi: 0 }
    const ex = v.n * c * Math.sin(v.phi), ey = -v.n * c * Math.cos(v.phi)        // load downward, rotation counter-clockwise seen from the front: the journal sits low and downstream
    g.add(ring(r + c + r * 0.38, r + c, L, mat))
    const sh = new Mesh(new CylinderGeometry(r, r, L * 1.7, 48), support); sh.rotation.x = Math.PI / 2; sh.position.set(ex, ey, 0); g.add(sh)
    const im = new MeshBasicMaterial({ color: ink }), z = L * 0.85 + 0.02
    const arc = new Mesh(new TorusGeometry(r * 0.55, 0.016, 8, 48, Math.PI * 1.5), im); arc.position.set(ex, ey, z); g.add(arc)
    const tip = new Mesh(new ConeGeometry(0.06, 0.16, 16), im); tip.position.set(ex + 0.03, ey - r * 0.55, z); tip.rotation.z = -Math.PI / 2; g.add(tip)
    g.add(arrow(V(ex, ey + r + c + r * 0.38 + 0.85, L * 0.75), V(ex, ey + r + 0.04, L * 0.75), ink))
    g.rotation.x = -0.3; g.rotation.y = 0.4
  }
  return g
}

export default function Machine3D({ el, inp, color, theme, onFail }) {
  const sig = el + JSON.stringify(inp)
  return <Component3D kind={el} color={color} theme={theme} onFail={onFail} sig={sig} builder={(mat, ink, soft) => buildMachine(el, inp, mat, ink, soft)} />
}
