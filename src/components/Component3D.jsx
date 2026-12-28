import React, { useEffect, useRef } from 'react'
import { ArrowHelper, BoxGeometry, CapsuleGeometry, Color, ConeGeometry, Curve, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Scene, TorusGeometry, TubeGeometry, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

// Schematic 3D view of the chosen component (three.js, loaded only when the designer asks for it).
// One parametric primitive per component with its load arrows and supports; drag to orbit, scroll or pinch to zoom.
// The picture is a schematic, not to scale. It renders on demand (no animation loop).

export function arrow(from, to, color) {
  const d = new Vector3().subVectors(to, from), len = d.length()
  return new ArrowHelper(d.normalize(), from, len, color, Math.min(0.22, len * 0.35), Math.min(0.12, len * 0.2))
}
function build(kind, mat, ink, soft) {
  const g = new Group()
  const V = (x, y, z) => new Vector3(x, y, z)
  const support = new MeshStandardMaterial({ color: soft, roughness: 0.9 })
  const wedge = (x, z = 0, w = 0.5) => { const m = new Mesh(new CylinderGeometry(0, 0.16, 0.26, 3, 1), support); m.rotation.y = Math.PI / 6; m.scale.z = w / 0.28; m.position.set(x, 0, z); return m }
  const wall = (x, y = 0) => { const m = new Mesh(new BoxGeometry(0.1, 0.9, 0.9), support); m.position.set(x, y, 0); return m }
  if (kind === 'tie') {
    const m = new Mesh(new CylinderGeometry(0.1, 0.1, 2.6, 40), mat); m.rotation.z = Math.PI / 2; g.add(m, wall(-1.35))
    g.add(arrow(V(1.3, 0, 0), V(2.1, 0, 0), ink))
  } else if (kind === 'beam') {
    const m = new Mesh(new BoxGeometry(2.8, 0.24, 0.24), mat); m.position.y = 0.25; g.add(m, wedge(-1.25, 0, 0.3), wedge(1.25, 0, 0.3))
    g.add(arrow(V(0, 1.15, 0), V(0, 0.4, 0), ink))
  } else if (kind === 'panel') {
    const m = new Mesh(new BoxGeometry(2.6, 0.07, 1.5), mat); m.position.y = 0.17; g.add(m, wedge(-1.2, 0, 1.5), wedge(1.2, 0, 1.5))
    g.add(arrow(V(0, 1.0, 0), V(0, 0.24, 0), ink))
  } else if (kind === 'shaft') {
    const m = new Mesh(new CylinderGeometry(0.16, 0.16, 2.6, 48), mat); m.rotation.z = Math.PI / 2; g.add(m, wall(-1.35))
    const arc = new Mesh(new TorusGeometry(0.42, 0.018, 8, 48, Math.PI * 1.5), new MeshBasicMaterial({ color: ink })); arc.rotation.y = Math.PI / 2; arc.position.x = 1.2; g.add(arc)
    const tip = new Mesh(new ConeGeometry(0.07, 0.18, 16), new MeshBasicMaterial({ color: ink })); tip.position.set(1.2, -0.42, 0.02); tip.rotation.x = Math.PI / 2; g.add(tip)
  } else if (kind === 'column') {
    const m = new Mesh(new CylinderGeometry(0.11, 0.11, 2.4, 40), mat); m.position.y = 1.2; g.add(m)
    const base = new Mesh(new BoxGeometry(0.9, 0.08, 0.9), support); base.position.y = -0.04; g.add(base)
    g.add(arrow(V(0, 3.2, 0), V(0, 2.45, 0), ink)); g.position.y = -1.2
  } else if (kind === 'vessel') {
    const shell = mat.clone(); shell.transparent = true; shell.opacity = 0.55; shell.side = DoubleSide
    const m = new Mesh(new CapsuleGeometry(0.55, 1.5, 16, 48), shell); m.rotation.z = Math.PI / 2; g.add(m)
    for (const x of [-0.5, 0.5]) for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.add(arrow(V(x, 0.12 * Math.cos(a), 0.12 * Math.sin(a)), V(x, 0.46 * Math.cos(a), 0.46 * Math.sin(a)), ink)) }
    g.add(arrow(V(0.8, 0, 0), V(1.22, 0, 0), ink), arrow(V(-0.8, 0, 0), V(-1.22, 0, 0), ink))
    g.add(wedge(-0.6, 0, 0.9).translateY(-0.68), wedge(0.6, 0, 0.9).translateY(-0.68))
  } else if (kind === 'spring') {
    class Helix extends Curve { getPoint(t) { const a = t * Math.PI * 2 * 7; return new Vector3(0.42 * Math.cos(a), t * 2 - 1, 0.42 * Math.sin(a)) } }
    g.add(new Mesh(new TubeGeometry(new Helix(), 420, 0.055, 12, false), mat))
    const base = new Mesh(new BoxGeometry(1.2, 0.06, 1.2), support); base.position.y = -1.08; g.add(base)
    g.add(arrow(V(0, 1.95, 0), V(0, 1.12, 0), ink))
  }
  return g
}

// `builder(mat, ink, soft)` (optional) returns the Group to show instead of the stock primitive of `kind`; `sig` is a string that changes
// whenever the builder's inputs change. The renderer and camera are kept while the object is swapped, so a live input does not cost a new WebGL context.
export default function Component3D({ kind, color, theme, onFail, builder, sig }) {
  const host = useRef(null)
  const st = useRef(null)
  useEffect(() => {
    const el = host.current
    let renderer
    try { renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }) } catch (e) { onFail && onFail(); return }
    const scene = new Scene()
    const cam = new PerspectiveCamera(36, 1, 0.1, 50); cam.position.set(3.2, 2.2, 4.2)
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); el.appendChild(renderer.domElement)
    renderer.domElement.setAttribute('aria-hidden', 'true'); renderer.domElement.style.display = 'block'; renderer.domElement.style.touchAction = 'none'
    scene.add(new HemisphereLight(0xffffff, theme === 'light' ? 0x9aa4c0 : 0x1a2340, 1.15))
    const key = new DirectionalLight(0xffffff, 1.6); key.position.set(3, 5, 4); scene.add(key)
    const controls = new OrbitControls(cam, renderer.domElement); controls.enablePan = false; controls.minDistance = 2.5; controls.maxDistance = 12; controls.target.set(0, 0.1, 0)
    const draw = () => renderer.render(scene, cam)
    controls.addEventListener('change', draw)
    const fit = () => { const w = el.clientWidth || 300, h = el.clientHeight || 260; renderer.setSize(w, h, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%'; cam.aspect = w / h; cam.updateProjectionMatrix(); controls.update(); draw() }
    const ro = new ResizeObserver(fit); ro.observe(el); fit()
    st.current = { scene, draw, obj: null }
    return () => {
      st.current = null
      ro.disconnect(); controls.dispose()
      scene.traverse(o => { o.geometry?.dispose?.(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose?.()) })
      renderer.dispose(); renderer.forceContextLoss?.(); renderer.domElement.remove()
    }
  }, [theme])   // eslint-disable-line
  useEffect(() => {
    const s = st.current; if (!s) return
    if (s.obj) { s.scene.remove(s.obj); s.obj.traverse(o => { o.geometry?.dispose?.(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose?.()) }) }
    const ink = theme === 'light' ? 0x141d36 : 0xe8ebf3, soft = theme === 'light' ? 0xb9c6e0 : 0x35426b
    const mat = new MeshStandardMaterial({ color: new Color(color), metalness: 0.35, roughness: 0.45 })
    try { s.obj = builder ? builder(mat, ink, soft) : build(kind, mat, ink, soft) } catch (e) { console.warn('3D view', e); s.obj = new Group() }
    s.scene.add(s.obj); s.draw()
  }, [kind, color, theme, sig])   // eslint-disable-line
  return <div ref={host} className="w-full h-full" />
}
