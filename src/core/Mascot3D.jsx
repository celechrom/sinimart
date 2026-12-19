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
import { dressUp } from './mascotFestive'

const S = 2.2 / 770 // world units per drawing unit
const P = (x, y) => [(x - 435) * S, -(y - 507.5) * S] // drawing coords (the SVG) → world
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const ease = (v) => v * v * (3 - 2 * v)

// ---------- the moves ----------
const TAU = Math.PI * 2
const env = (u) => ease(clamp(u / 0.14)) * (1 - ease(clamp((u - 0.86) / 0.14))) // fade in and out of a move
// hops starting at `starts` (seconds into the move), each D long with squash & stretch; flags the landing frame (for confetti)
function hops(Z, tm, pt, starts, D, HH) {
  for (const h0 of starts) {
    if (pt < h0 + 0.82 * D && tm >= h0 + 0.82 * D) Z.land = true
    const u = (tm - h0) / D
    if (u < 0 || u > 1) continue
    if (u < 0.2) {
      const k = ease(u / 0.2)
      Z.sy *= 1 - 0.17 * k
      Z.sx *= 1 + 0.12 * k
    } else if (u < 0.82) {
      const v = (u - 0.2) / 0.62
      Z.hop = 4 * v * (1 - v) * HH
      Z.air = Math.sin(Math.PI * v)
      Z.sy *= 1 + 0.09 * Z.air
      Z.sx *= 1 - 0.05 * Z.air
    } else {
      const w = Math.sin((Math.PI * (u - 0.82)) / 0.18)
      Z.sy *= 1 - 0.19 * w
      Z.sx *= 1 + 0.14 * w
    }
  }
}
const wob = (k) => Math.exp(-3.2 * k) * Math.sin(k * TAU * 3.4) // jelly wobble after a poke
const WAVE = {
  dur: 2.8,
  run(Z, u) {
    Z.wave = env(u)
  },
}
// everyday mascot: calm shop-greeter moves
const DAY = {
  wave: WAVE,
  hop: {
    dur: 2.3,
    run(Z, u, tm, pt) {
      hops(Z, tm, pt, [0.15, 1.2], 0.95, 0.36)
    },
  },
  wiggle: {
    dur: 2.8,
    run(Z, u) {
      Z.dance = env(u)
    },
  },
  stroll: {
    dur: 3.4,
    run(Z, u, tm, pt, c) {
      const e = env(u),
        ph = c * 9
      Z.x = Math.sin(u * TAU) * 0.2 * e
      Z.step = e * Math.sin(ph)
      Z.hop = Math.abs(Math.sin(ph)) * 0.03 * e
      Z.look = Math.cos(u * TAU) * 0.035 * e
      Z.rot = -Math.cos(u * TAU) * 0.03 * e
    },
  },
  look: {
    dur: 3.2,
    run(Z, u) {
      const e = env(u)
      Z.look = Math.sin(u * TAU * 1.5) * 0.065 * e
      Z.rot = Math.sin(u * TAU * 1.5 + 0.7) * 0.055 * e
    },
  },
  nod: {
    dur: 2.0,
    run(Z, u) {
      const b = Math.pow(Math.sin(u * Math.PI * 2), 2) * env(u)
      Z.sy = 1 - 0.13 * b
      Z.sx = 1 + 0.06 * b
      Z.rot = 0.1 * b
      Z.close = 0.9 * b
      Z.joy = 0.3 * b
    },
  },
  jelly: {
    dur: 2.2,
    run(Z, u) {
      const k = Math.max(0, u - 0.12),
        w = wob(k) * (u > 0.12 ? 1 : 0)
      Z.hop = u < 0.18 ? 4 * (u / 0.18) * (1 - u / 0.18) * 0.16 : 0
      Z.sx = 1 + 0.16 * w
      Z.sy = 1 - 0.16 * w
      Z.joy = 0.5 * (1 - u)
    },
  },
  stretch: {
    dur: 2.8,
    run(Z, u) {
      const e = env(u)
      Z.sy = 1 + 0.09 * e
      Z.sx = 1 - 0.05 * e
      Z.armUp = 0.9 * e
      Z.close = 0.85 * e
      Z.joy = 0.6 * e
      Z.rot = Math.sin(u * TAU * 3) * 0.02 * e
    },
  },
}
// festive mascot: livelier — cheering, twirling, a faster dance, a greeting bow, showing off what it holds
const FEST = {
  wave: WAVE,
  cheer: {
    dur: 3.0,
    run(Z, u, tm, pt) {
      hops(Z, tm, pt, [0.1, 0.8, 1.5], 0.7, 0.42)
      Z.armUp = 0.9 * env(u)
      Z.joy = 1
    },
  },
  twirl: {
    dur: 1.8,
    run(Z, u, tm, pt) {
      const k = ease(clamp((u - 0.1) / 0.7))
      Z.flip = Math.cos(k * TAU)
      Z.hop = Math.sin(Math.PI * k) * 0.26
      Z.air = Math.sin(Math.PI * k)
      Z.joy = 1
      if (pt < 0.8 * 1.8 && tm >= 0.8 * 1.8) Z.land = true
    },
  },
  dance: {
    dur: 3.6,
    run(Z, u) {
      Z.dance = env(u)
      Z.beatK = 10.5
      Z.armUp = 0.6 * env(u)
    },
  },
  greet: {
    dur: 2.6,
    run(Z, u) {
      const b = Math.pow(Math.sin(Math.PI * clamp((u - 0.12) / 0.74)), 2)
      Z.sy = 1 - 0.17 * b
      Z.sx = 1 + 0.07 * b
      Z.rot = 0.13 * b
      Z.close = b
      Z.joy = 0.6 * b
    },
  },
  show: {
    dur: 3.0,
    run(Z, u, tm, pt, c) {
      const e = env(u)
      Z.armUp = (1 + 0.12 * Math.sin(c * 6)) * e
      Z.rot = 0.05 * Math.sin(c * 3) * e
      Z.look = 0.03 * e
      Z.joy = 0.7 * e
      Z.hop = Math.abs(Math.sin(c * 6)) * 0.03 * e
    },
  },
  strut: {
    dur: 3.4,
    run(Z, u, tm, pt, c) {
      const e = env(u),
        ph = c * 11
      Z.x = Math.sin(u * TAU) * 0.24 * e
      Z.step = e * Math.sin(ph)
      Z.hop = Math.abs(Math.sin(ph)) * 0.05 * e
      Z.armUp = 0.35 * e * (0.5 + 0.5 * Math.sin(ph))
      Z.joy = 0.6 * e
      Z.rot = -Math.cos(u * TAU) * 0.04 * e
    },
  },
  pop: {
    dur: 2.0,
    run(Z, u, tm, pt) {
      const k = Math.max(0, u - 0.12),
        w = wob(k) * (u > 0.12 ? 1 : 0)
      Z.hop = u < 0.2 ? 4 * (u / 0.2) * (1 - u / 0.2) * 0.3 : 0
      Z.sx = 1 + 0.18 * w
      Z.sy = 1 - 0.18 * w
      Z.joy = 1 - u
      if (pt < 0.2 && tm >= 0.2) Z.land = true
    },
  },
}

// ---------- six 9.5-second routines for each mascot ([start second, move]); they play one after another and repeat ----------
const CYCLE = 9.5
const DAY_SETS = [
  [
    [0.3, 'wave'],
    [3.7, 'hop'],
    [6.3, 'wiggle'],
  ], // 1 greeter
  [
    [0.3, 'look'],
    [3.9, 'stroll'],
    [7.5, 'nod'],
  ], // 2 wander
  [
    [0.3, 'stretch'],
    [3.4, 'jelly'],
    [5.9, 'wave'],
  ], // 3 stretch and settle
  [
    [0.2, 'nod'],
    [2.5, 'hop'],
    [5.0, 'look'],
  ], // 4 friendly nod
  [
    [0.3, 'stroll'],
    [3.9, 'look'],
    [7.3, 'nod'],
  ], // 5 window shopping
  [
    [0.3, 'jelly'],
    [2.8, 'wiggle'],
    [5.9, 'stretch'],
  ], // 6 lively
]
const FEST_SETS = [
  [
    [0.3, 'wave'],
    [3.3, 'cheer'],
    [6.5, 'twirl'],
  ], // 1 festive hello
  [
    [0.3, 'dance'],
    [4.2, 'pop'],
    [6.4, 'show'],
  ], // 2 dance party
  [
    [0.3, 'strut'],
    [3.9, 'twirl'],
    [5.9, 'greet'],
  ], // 3 parade
  [
    [0.3, 'greet'],
    [3.2, 'wave'],
    [6.2, 'cheer'],
  ], // 4 greetings
  [
    [0.3, 'show'],
    [3.5, 'pop'],
    [5.7, 'dance'],
  ], // 5 show it off
  [
    [0.3, 'cheer'],
    [3.5, 'strut'],
    [7.1, 'twirl'],
  ], // 6 celebrate
]

export default function Mascot3D({ className, dress }) {
  const dressKey = dress ? `${dress.head}|${dress.hand}|${(dress.colors || []).join()}` : ''
  const box = useRef(null)
  const [plain, setPlain] = useState(false)
  useEffect(() => {
    let stop = () => {},
      dead = false
    ;(async () => {
      try {
        const T = await import('three')
        if (dead || !box.current) return
        const W = 360,
          H = 520
        const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
        renderer.setSize(W, H, false)
        renderer.domElement.style.cssText = 'width:100%;height:auto;display:block'
        box.current.appendChild(renderer.domElement)
        const scene = new T.Scene()
        const vw = 2.5,
          vh = (vw * H) / W
        const sh = dress ? 0.12 : -0.12 // dressed up: more room above for the hat
        const cam = new T.OrthographicCamera(-vw / 2, vw / 2, vh / 2 + sh, -vh / 2 + sh, 0.1, 10)
        cam.position.z = 5

        const load = new T.TextureLoader()
        const tex = {}
        for (const [k, u] of Object.entries({
          body: bodyPng,
          handle: handlePng,
          arm: armPng,
          legl: leglPng,
          legr: legrPng,
        })) {
          tex[k] = await load.loadAsync(u)
          tex[k].colorSpace = T.SRGBColorSpace
          tex[k].anisotropy = 4
        }
        if (dead) return
        const geos = [],
          mats = []
        const mk = (g, m) => {
          geos.push(g)
          mats.push(m)
          return new T.Mesh(g, m)
        }
        const layer = (k, z) => {
          const m = mk(
            new T.PlaneGeometry(770 * S, 975 * S),
            new T.MeshBasicMaterial({ map: tex[k], transparent: true, side: T.DoubleSide }),
          )
          m.position.z = z
          return m
        }
        // a part that turns about a pivot (drawing coords): group sits at the pivot, picture is shifted back
        const part = (k, px, py, z) => {
          const g = new T.Group(),
            [wx, wy] = P(px, py)
          g.position.set(wx, wy, z)
          const m = layer(k, 0)
          m.position.set(-wx, -wy, 0)
          g.add(m)
          return g
        }
        const black = new T.MeshBasicMaterial({ color: 0x141414, side: T.DoubleSide })
        mats.push(black)
        const dot = (cx, cy, rx, ry) => {
          const g = new T.CircleGeometry(1, 28)
          geos.push(g)
          const m = new T.Mesh(g, black)
          const [x, y] = P(cx, cy)
          m.position.set(x, y, 0)
          m.scale.set(rx * S, ry * S, 1)
          return m
        }

        // feet pivot = root
        const [fx, fy] = P(425, 948)
        const root = new T.Group()
        root.position.set(fx, fy, 0)
        scene.add(root)
        const rig = new T.Group()
        rig.position.set(-fx, -fy, 0)
        root.add(rig)
        // soft shadow on the floor
        const sg = new T.CircleGeometry(1, 32)
        geos.push(sg)
        const sm = new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 })
        mats.push(sm)
        const shadow = new T.Mesh(sg, sm)
        shadow.position.set(fx, fy - 0.02, -0.5)
        shadow.scale.set(0.55, 0.09, 1)
        scene.add(shadow)

        const legL = part('legl', 322, 842, 0.02),
          legR = part('legr', 492, 838, 0.02)
        const body = layer('body', 0.03)
        const handle = part('handle', 380, 250, 0.04)
        const arm = part('arm', 704, 582, 0.04)
        rig.add(legL, legR, body, handle, arm)
        // face
        const face = new T.Group()
        face.position.z = 0.05
        rig.add(face)
        const eyeL = dot(290, 475, 37, 52),
          eyeR = dot(495, 465, 37, 50)
        face.add(eyeL, eyeR)
        const smile = new T.Group()
        {
          const [mx, my] = P(400, 650)
          smile.position.set(mx, my, 0)
          const pts = [P(280, 598), P(398, 708), P(522, 588)].map(([x, y]) => new T.Vector3(x - mx, y - my, 0))
          const tube = new T.TubeGeometry(new T.QuadraticBezierCurve3(...pts), 24, 27 * S, 12, false)
          geos.push(tube)
          smile.add(new T.Mesh(tube, black))
          for (const p of [pts[0], pts[2]]) {
            const c = dot(0, 0, 27, 27)
            c.position.set(p.x, p.y, 0)
            smile.add(c)
          }
        }
        face.add(smile)

        const extraTex = []
        const fest = dress ? dressUp(T, dress, { handle, arm, scene, geos, mats, texs: extraTex }) : null
        const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        let raf = 0,
          last = performance.now(),
          clock = 0
        let hAng = 0,
          hVel = 0,
          prevY = 0
        // Six routines per mascot, 9.5 s each, one after another. Everyday mascot and festive mascot have their own sets.
        const festive = !!dress
        const MOVES = festive ? FEST : DAY
        const SETS = festive ? FEST_SETS : DAY_SETS
        let seg = null,
          pt = -1
        const frame = (now) => {
          const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)) * (calm ? 0.35 : 1)
          last = now
          clock += dt // never negative: the first frame can be stamped just before setup finished
          const lt = clock % CYCLE
          let nowSeg = null
          for (const sg of SETS[Math.max(0, Math.floor(clock / CYCLE)) % SETS.length])
            if (lt >= sg[0] && lt < sg[0] + MOVES[sg[1]].dur) nowSeg = sg
          if (nowSeg !== seg) {
            seg = nowSeg
            pt = -1
          }
          // what this frame asks of the body (moves only fill in what they need)
          const Z = {
            hop: 0,
            sx: 1,
            sy: 1,
            air: 0,
            dance: 0,
            beatK: 7.5,
            wave: 0,
            x: 0,
            rot: 0,
            flip: 1,
            look: 0,
            step: 0,
            armUp: 0,
            joy: 0,
            close: 0,
            land: false,
          }
          if (seg) {
            const mv = MOVES[seg[1]],
              tm = lt - seg[0]
            mv.run(Z, clamp(tm / mv.dur), tm, pt, clock)
            pt = tm
          }
          const beat = clock * Z.beatK
          const bounce = Z.dance * Math.abs(Math.sin(beat)) * (festive ? 0.1 : 0.07)
          const breath = Math.sin(clock * 2.2) * 0.012
          const flip = Math.abs(Z.flip) < 0.03 ? 0.03 * (Z.flip < 0 ? -1 : 1) : Z.flip
          root.position.set(fx + Z.x, fy + Z.hop + bounce, 0)
          root.scale.set(Z.sx * flip * (1 - breath), Z.sy * (1 + breath * 1.5), 1)
          const lean =
            Math.sin(clock * 1.1) * 0.012 +
            Z.wave * Math.sin(clock * 3.3) * 0.035 +
            Z.dance * Math.sin(beat) * (festive ? 0.1 : 0.075) +
            Z.rot
          root.rotation.z = lean
          // face looks around and shifts a little with the motion
          const look = Math.sin(clock * 0.7) * 0.012 + Z.wave * 0.014 + Z.look
          face.position.x = look + Z.dance * Math.sin(beat) * 0.015
          face.position.y = Math.sin(clock * 0.5) * 0.006 + Z.air * 0.012
          // blink every ~2.9 s (double blink now and then); happy squint during bows and stretches
          const bt = clock % 2.9,
            blink0 =
              bt < 0.14
                ? Math.sin((Math.PI * bt) / 0.14)
                : clock % 11 > 8.6 && clock % 11 < 8.85
                  ? Math.sin((Math.PI * ((clock % 11) - 8.6)) / 0.25)
                  : 0
          const blink = Math.max(blink0, Z.close)
          eyeL.scale.y = 52 * S * (1 - 0.92 * blink)
          eyeR.scale.y = 50 * S * (1 - 0.92 * blink)
          // big happy mouth while waving, hopping, dancing or cheering
          const joy = Math.max(Z.wave * 0.8, Z.air, Z.dance, Z.joy)
          smile.scale.set(1 + 0.12 * joy, 1 + 0.55 * joy + Math.sin(clock * 1.6) * 0.03, 1)
          // arm: waves, flaps up in the air, swings in the dance, lifts for stretches and showing the prop
          arm.rotation.z =
            0.12 * Math.sin(clock * 1.3) +
            Z.wave * (0.22 + 0.38 * Math.sin(clock * 11)) +
            Z.air * 0.6 +
            Z.dance * 0.3 * Math.sin(beat * 2) +
            Z.armUp * 0.85
          // legs: tuck in the air, step in the dance or a stroll
          const step = Z.dance * Math.sin(beat) + Z.step
          legL.rotation.z = Z.air * 0.4 + step * 0.35 + Z.wave * Math.sin(clock * 3.3) * 0.04
          legR.rotation.z = -Z.air * 0.4 + step * 0.35 - Z.wave * Math.sin(clock * 3.3) * 0.04
          legL.position.y = P(0, 842)[1] + Math.max(0, step) * 0.06
          legR.position.y = P(0, 838)[1] + Math.max(0, -step) * 0.06
          // handle swings with a springy lag behind the motion
          const vy = (Z.hop + bounce - prevY) / Math.max(dt, 0.001)
          prevY = Z.hop + bounce
          const target = -vy * 0.09 - lean * 2.5 + Math.sin(clock * 1.7) * 0.03
          hVel += (90 * (target - hAng) - 7 * hVel) * dt
          hAng += hVel * dt
          handle.rotation.z = clamp(hAng, -0.6, 0.6)
          if (fest) {
            if (Z.land) fest.burst(root.position.x, fy)
            fest.update(clock, hAng, hVel, dt)
          }
          // shadow follows the jump and the walk
          const f = 1 - 0.45 * clamp(Z.hop / 0.42)
          shadow.position.x = fx + Z.x
          shadow.scale.set(0.55 * f * Math.abs(flip), 0.09 * f, 1)
          sm.opacity = 0.18 * f
          renderer.render(scene, cam)
          raf = requestAnimationFrame(frame)
        }
        raf = requestAnimationFrame(frame)
        stop = () => {
          cancelAnimationFrame(raf)
          geos.forEach((g) => g.dispose())
          mats.forEach((m) => m.dispose())
          Object.values(tex).forEach((x) => x.dispose())
          extraTex.forEach((x) => x.dispose())
          renderer.dispose()
          renderer.domElement.remove()
        }
      } catch {
        if (!dead) setPlain(true)
      }
    })()
    return () => {
      dead = true
      stop()
    }
  }, [dressKey]) // eslint-disable-line
  return (
    <div ref={box} className={className} aria-hidden="true">
      {plain && <img src={still} alt="" />}
    </div>
  )
}
