// The Sini Mart mascot on the customer display — a little rigged character (three.js):
// it waves, hops with squash & stretch, wiggles, blinks and looks around.
// three.js is loaded only when this screen opens; if WebGL isn't there the plain picture is shown.
import { useEffect, useRef, useState } from 'react'
import still from '../assets/mascot.png'
import bodyPng from '../assets/mascot-body.png'
import handlePng from '../assets/mascot-handle.png'
import armPng from '../assets/mascot-arm.png'
import leglPng from '../assets/mascot-legl.png'
import legrPng from '../assets/mascot-legr.png'

const S = 2.2 / 770                                  // world units per drawing unit
const P = (x, y) => [(x - 435) * S, -(y - 507.5) * S]  // drawing coords (the SVG) → world
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const ease = (v) => v * v * (3 - 2 * v)
const win = (t, a, b, f = 0.25) => ease(clamp((t - a) / f)) * (1 - ease(clamp((t - (b - f)) / f))) // 0→1→0 envelope between a and b

export default function Mascot3D({ className }) {
  const box = useRef(null)
  const [plain, setPlain] = useState(false)
  useEffect(() => {
    let stop = () => {}, dead = false
    ;(async () => {
      try {
        const T = await import('three')
        if (dead || !box.current) return
        const W = 360, H = 520
        const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
        renderer.setSize(W, H, false)
        renderer.domElement.style.cssText = 'width:100%;height:auto;display:block'
        box.current.appendChild(renderer.domElement)
        const scene = new T.Scene()
        const vw = 2.5, vh = vw * H / W
        const cam = new T.OrthographicCamera(-vw / 2, vw / 2, vh / 2 - 0.12, -vh / 2 - 0.12, 0.1, 10); cam.position.z = 5

        const load = new T.TextureLoader()
        const tex = {}
        for (const [k, u] of Object.entries({ body: bodyPng, handle: handlePng, arm: armPng, legl: leglPng, legr: legrPng })) {
          tex[k] = await load.loadAsync(u); tex[k].colorSpace = T.SRGBColorSpace; tex[k].anisotropy = 4
        }
        if (dead) return
        const geos = [], mats = []
        const mk = (g, m) => { geos.push(g); mats.push(m); return new T.Mesh(g, m) }
        const layer = (k, z) => { const m = mk(new T.PlaneGeometry(770 * S, 975 * S), new T.MeshBasicMaterial({ map: tex[k], transparent: true })); m.position.z = z; return m }
        // a part that turns about a pivot (drawing coords): group sits at the pivot, picture is shifted back
        const part = (k, px, py, z) => {
          const g = new T.Group(), [wx, wy] = P(px, py); g.position.set(wx, wy, z)
          const m = layer(k, 0); m.position.set(-wx, -wy, 0); g.add(m); return g
        }
        const black = new T.MeshBasicMaterial({ color: 0x141414 }); mats.push(black)
        const dot = (cx, cy, rx, ry) => { const g = new T.CircleGeometry(1, 28); geos.push(g); const m = new T.Mesh(g, black); const [x, y] = P(cx, cy); m.position.set(x, y, 0); m.scale.set(rx * S, ry * S, 1); return m }

        // feet pivot = root
        const [fx, fy] = P(425, 948)
        const root = new T.Group(); root.position.set(fx, fy, 0); scene.add(root)
        const rig = new T.Group(); rig.position.set(-fx, -fy, 0); root.add(rig)
        // soft shadow on the floor
        const sg = new T.CircleGeometry(1, 32); geos.push(sg)
        const sm = new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 }); mats.push(sm)
        const shadow = new T.Mesh(sg, sm); shadow.position.set(fx, fy - 0.02, -0.5); shadow.scale.set(0.55, 0.09, 1); scene.add(shadow)

        const legL = part('legl', 322, 842, 0.02), legR = part('legr', 492, 838, 0.02)
        const body = layer('body', 0.03)
        const handle = part('handle', 380, 250, 0.04)
        const arm = part('arm', 704, 582, 0.04)
        rig.add(legL, legR, body, handle, arm)
        // face
        const face = new T.Group(); face.position.z = 0.05; rig.add(face)
        const eyeL = dot(290, 475, 37, 52), eyeR = dot(495, 465, 37, 50); face.add(eyeL, eyeR)
        const smile = new T.Group(); { const [mx, my] = P(400, 650); smile.position.set(mx, my, 0)
          const pts = [P(280, 598), P(398, 708), P(522, 588)].map(([x, y]) => new T.Vector3(x - mx, y - my, 0))
          const tube = new T.TubeGeometry(new T.QuadraticBezierCurve3(...pts), 24, 27 * S, 12, false); geos.push(tube)
          smile.add(new T.Mesh(tube, black))
          for (const p of [pts[0], pts[2]]) { const c = dot(0, 0, 27, 27); c.position.set(p.x, p.y, 0); smile.add(c) } }
        face.add(smile)

        const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const CYCLE = 9.5
        let raf = 0, last = performance.now(), clock = 0
        let hAng = 0, hVel = 0, prevY = 0
        const frame = (now) => {
          const dt = Math.min(0.05, (now - last) / 1000) * (calm ? 0.35 : 1); last = now; clock += dt
          const t = clock % CYCLE
          // --- hops (two, with squash & stretch) ---
          let hop = 0, sx = 1, sy = 1, air = 0
          const HOPS = [3.7, 4.75], D = 0.95, HH = 0.36
          for (const h0 of HOPS) {
            const u = (t - h0) / D
            if (u < 0 || u > 1) continue
            if (u < 0.2) { const k = ease(u / 0.2); sy *= 1 - 0.17 * k; sx *= 1 + 0.12 * k }
            else if (u < 0.82) { const v = (u - 0.2) / 0.62; hop = 4 * v * (1 - v) * HH; air = Math.sin(Math.PI * v); sy *= 1 + 0.09 * air; sx *= 1 - 0.05 * air }
            else { const w = Math.sin(Math.PI * (u - 0.82) / 0.18); sy *= 1 - 0.19 * w; sx *= 1 + 0.14 * w }
          }
          // --- wiggle dance (legs step, body rocks, little bounces) ---
          const dance = win(t, 6.3, 8.9, 0.35)
          const beat = clock * 7.5
          const bounce = dance * Math.abs(Math.sin(beat)) * 0.07
          const breath = Math.sin(clock * 2.2) * 0.012
          // --- wave (arm up and down) ---
          const wave = win(t, 0.3, 3.0, 0.35)
          root.position.set(fx, fy + hop + bounce, 0)
          root.scale.set(sx * (1 - breath), sy * (1 + breath * 1.5), 1)
          const lean = Math.sin(clock * 1.1) * 0.012 + wave * Math.sin(clock * 3.3) * 0.035 + dance * Math.sin(beat) * 0.075
          root.rotation.z = lean
          // face looks around and shifts a little with the motion
          const look = Math.sin(clock * 0.7) * 0.012 + wave * 0.014
          face.position.x = look + dance * Math.sin(beat) * 0.015
          face.position.y = Math.sin(clock * 0.5) * 0.006 + air * 0.012
          // blink every ~2.9 s (double blink now and then)
          const bt = clock % 2.9, blink = bt < 0.14 ? Math.sin(Math.PI * bt / 0.14) : (clock % 11 > 8.6 && clock % 11 < 8.85 ? Math.sin(Math.PI * (clock % 11 - 8.6) / 0.25) : 0)
          eyeL.scale.y = 52 * S * (1 - 0.92 * blink); eyeR.scale.y = 50 * S * (1 - 0.92 * blink)
          // big happy mouth while waving, hopping or dancing
          const joy = Math.max(wave * 0.8, air, dance)
          smile.scale.set(1 + 0.12 * joy, 1 + 0.55 * joy + Math.sin(clock * 1.6) * 0.03, 1)
          // arm waves (a lot while waving, flaps up in the air)
          arm.rotation.z = 0.12 * Math.sin(clock * 1.3) + wave * (0.22 + 0.38 * Math.sin(clock * 11)) + air * 0.6 + dance * 0.3 * Math.sin(beat * 2)
          // legs: tuck in the air, step in the dance, shuffle when waving
          const step = dance * Math.sin(beat)
          legL.rotation.z = air * 0.4 + step * 0.35 + wave * Math.sin(clock * 3.3) * 0.04
          legR.rotation.z = -air * 0.4 + step * 0.35 - wave * Math.sin(clock * 3.3) * 0.04
          legL.position.y = P(0, 842)[1] + Math.max(0, step) * 0.06
          legR.position.y = P(0, 838)[1] + Math.max(0, -step) * 0.06
          // handle swings with a springy lag behind the motion
          const vy = (hop + bounce - prevY) / Math.max(dt, 0.001); prevY = hop + bounce
          const target = -vy * 0.09 - lean * 2.5 + Math.sin(clock * 1.7) * 0.03
          hVel += (90 * (target - hAng) - 7 * hVel) * dt; hAng += hVel * dt
          handle.rotation.z = clamp(hAng, -0.6, 0.6)
          // shadow follows the jump
          const f = 1 - 0.45 * clamp(hop / HH)
          shadow.scale.set(0.55 * f, 0.09 * f, 1); sm.opacity = 0.18 * f
          renderer.render(scene, cam)
          raf = requestAnimationFrame(frame)
        }
        raf = requestAnimationFrame(frame)
        stop = () => { cancelAnimationFrame(raf); geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); Object.values(tex).forEach((x) => x.dispose()); renderer.dispose(); renderer.domElement.remove() }
      } catch { if (!dead) setPlain(true) }
    })()
    return () => { dead = true; stop() }
  }, [])
  return <div ref={box} className={className} aria-hidden="true">{plain && <img src={still} alt="" />}</div>
}
