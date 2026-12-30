import { useEffect, useRef } from 'react'

/* Very light "network" background for the hero: small nodes joined by thin arcs, with dots travelling
   from one node to another (like routes on a map, without drawing a map). Canvas, decorative only.
   Pauses when off screen or the tab is hidden; draws one still frame when the visitor prefers reduced motion. */

const BRAND = '124,92,255'
const CYAN = '150,205,20'

function rng(seed) {
  let s = seed
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296)
}

function build(w, h) {
  const rand = rng(7)
  const count = w < 640 ? 16 : w < 1100 ? 24 : Math.round(Math.min(40, 22 + (w * h) / 60000))
  // Nodes also sit a little OUTSIDE the canvas, so lines run off the edge instead of ending in mid-air.
  const mx = w * 0.06, my = h * 0.06
  const nodes = []
  // Even spread: for every new node try many random spots and keep the one farthest from all existing nodes
  // (no big empty patches, no clumps).
  while (nodes.length < count) {
    let best = null
    for (let t = 0; t < 40; t++) {
      const p = { x: -mx + rand() * (w + mx * 2), y: -my + rand() * (h + my * 2) }
      const d = nodes.length ? Math.min(...nodes.map((n) => Math.hypot(n.x - p.x, n.y - p.y))) : Infinity
      if (!best || d > best.d) best = { ...p, d }
    }
    nodes.push({ x: best.x, y: best.y, ph: rand() * 6.28 })
  }
  const dist = (i, j) => Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y)
  const pairs = new Map()
  const link = (i, j) => { if (i !== j) pairs.set(i < j ? `${i}-${j}` : `${j}-${i}`, [Math.min(i, j), Math.max(i, j)]) }
  // 1) every node joins its 2 nearest neighbours: nobody is left with a loose end
  nodes.forEach((_, i) => {
    nodes.map((__, j) => j).filter((j) => j !== i).sort((x, y) => dist(i, x) - dist(i, y)).slice(0, 2).forEach((j) => link(i, j))
  })
  // 2) join any separate clusters (shortest bridge) until the whole network is one connected graph
  for (;;) {
    const comp = nodes.map((_, i) => i)
    const find = (i) => (comp[i] === i ? i : (comp[i] = find(comp[i])))
    pairs.forEach(([i, j]) => { comp[find(i)] = find(j) })
    let best = null
    nodes.forEach((_, i) => nodes.forEach((__, j) => {
      if (find(i) !== find(j) && (!best || dist(i, j) < best.d)) best = { i, j, d: dist(i, j) }
    }))
    if (!best) break
    link(best.i, best.j)
  }
  const edges = []
  pairs.forEach(([i, j]) => {
    const a = nodes[i], b = nodes[j], d = dist(i, j)
    const bend = (rand() - 0.5) * 0.3 * d
    edges.push({ a: i, b: j, cx: (a.x + b.x) / 2 + (-(b.y - a.y) / d) * bend, cy: (a.y + b.y) / 2 + ((b.x - a.x) / d) * bend })
  })
  // each edge gets a travelling dot with its own speed, offset and direction
  edges.forEach((e) => { e.t = rand(); e.v = 0.07 + rand() * 0.09; e.dir = rand() > 0.5 ? 1 : -1; e.on = rand() > 0.3 })
  return { nodes, edges }
}

const q = (a, c, b, t) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * c + t * t * b

export default function NetworkBg() {
  const ref = useRef(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let w = 0, h = 0, graph = null, raf = 0, last = 0, visible = true

    function size() {
      const r = canvas.getBoundingClientRect()
      w = Math.max(1, r.width); h = Math.max(1, r.height)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      graph = build(w, h)
      draw(0)
    }

    function draw(time) {
      ctx.clearRect(0, 0, w, h)
      const { nodes, edges } = graph
      ctx.lineWidth = 1
      for (const e of edges) {
        const a = nodes[e.a], b = nodes[e.b]
        ctx.strokeStyle = `rgba(${BRAND},0.12)`
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(e.cx, e.cy, b.x, b.y); ctx.stroke()
      }
      for (const n of nodes) {
        const pulse = reduce ? 0 : (Math.sin(time * 0.0016 + n.ph) + 1) / 2
        ctx.fillStyle = `rgba(${BRAND},${0.12 + pulse * 0.08})`
        ctx.beginPath(); ctx.arc(n.x, n.y, 2.6, 0, 6.283); ctx.fill()
        ctx.strokeStyle = `rgba(${BRAND},${0.07 * (1 - pulse)})`
        ctx.beginPath(); ctx.arc(n.x, n.y, 4 + pulse * 9, 0, 6.283); ctx.stroke()
      }
      if (reduce) return
      for (const e of edges) {
        if (!e.on) continue
        const a = nodes[e.a], b = nodes[e.b]
        const t = e.dir > 0 ? e.t : 1 - e.t
        const x = q(a.x, e.cx, b.x, t), y = q(a.y, e.cy, b.y, t)
        // short fading trail behind the dot
        for (let k = 5; k >= 1; k--) {
          const tt = Math.min(1, Math.max(0, e.dir > 0 ? t - k * 0.018 : t + k * 0.018))
          ctx.fillStyle = `rgba(${CYAN},${0.05 * (6 - k)})`
          ctx.beginPath(); ctx.arc(q(a.x, e.cx, b.x, tt), q(a.y, e.cy, b.y, tt), 1.6, 0, 6.283); ctx.fill()
        }
        ctx.fillStyle = `rgba(${BRAND},0.4)`
        ctx.beginPath(); ctx.arc(x, y, 2.4, 0, 6.283); ctx.fill()
      }
    }

    function frame(now) {
      raf = 0
      if (!visible || document.hidden) return
      const dt = Math.min(0.05, (now - (last || now)) / 1000)
      last = now
      for (const e of graph.edges) {
        e.t += e.v * dt
        if (e.t >= 1) { e.t = 0; e.on = Math.random() > 0.3 }
      }
      draw(now)
      raf = requestAnimationFrame(frame)
    }
    function start() { if (!reduce && !raf && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(frame) } }

    size()
    const ro = new ResizeObserver(() => { size(); start() })
    ro.observe(canvas)
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) start() }, { threshold: 0 })
    io.observe(canvas)
    document.addEventListener('visibilitychange', start)
    start()
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', start) }
  }, [])

  return <canvas ref={ref} className="hero__net" aria-hidden="true" />
}
