// Festive dress-up for the Sini Mart mascot (customer display).
// Props are attached to the mascot's own rig, so a hat on the handle swings with the handle's spring and
// the thing in its waving hand moves with the arm. Everything is drawn with canvas (no image files).
// dress = { head, hand, colors }  — see MASCOT in cdsThemes.js for who wears what.

const TAU = Math.PI * 2

function paint(T, w, h, fn) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  fn(c.getContext('2d'), w, h)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 4
  return t
}
const star = (x, cx, cy, r, ri, n, rot = -Math.PI / 2) => {
  x.beginPath()
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n,
      rr = i % 2 ? ri : r
    x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)
  }
  x.closePath()
}
const glow = (x, w, h, inner, outer) => {
  const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
  g.addColorStop(0, inner)
  g.addColorStop(1, outer)
  x.fillStyle = g
  x.fillRect(0, 0, w, h)
}

// ---- the props: each returns { tex, w, h, anchor, ox } (size in world units) ----
const HEADS = {
  santa: (T) => ({
    w: 0.56,
    h: 0.38,
    tex: paint(T, 256, 174, (x) => {
      x.fillStyle = '#d8232a'
      x.beginPath()
      x.moveTo(10, 150)
      x.quadraticCurveTo(30, 22, 170, 24)
      x.quadraticCurveTo(232, 28, 238, 104)
      x.lineTo(248, 150)
      x.closePath()
      x.fill()
      x.fillStyle = 'rgba(0,0,0,.14)'
      x.beginPath()
      x.moveTo(150, 30)
      x.quadraticCurveTo(225, 40, 238, 104)
      x.lineTo(248, 150)
      x.lineTo(190, 150)
      x.closePath()
      x.fill()
      x.fillStyle = '#fff'
      x.beginPath()
      x.roundRect(0, 128, 256, 44, 22)
      x.fill()
      x.strokeStyle = '#e6e6e6'
      x.lineWidth = 3
      x.beginPath()
      x.roundRect(0, 128, 256, 44, 22)
      x.stroke()
    }),
    pom: { x: 0.5 * 0.56 * (238 / 128 - 1), y: 0.38 * (1 - 104 / 174), r: 0.062, color: '#fff' },
  }),
  party: (T, c) => ({
    w: 0.34,
    h: 0.46,
    tex: paint(T, 170, 230, (x) => {
      x.beginPath()
      x.moveTo(8, 214)
      x.lineTo(85, 14)
      x.lineTo(162, 214)
      x.closePath()
      x.save()
      x.clip()
      x.fillStyle = c[1]
      x.fillRect(0, 0, 170, 230)
      x.strokeStyle = c[0]
      x.lineWidth = 16
      for (let i = -2; i < 10; i++) {
        x.beginPath()
        x.moveTo(-20 + i * 36, 240)
        x.lineTo(60 + i * 36, 0)
        x.stroke()
      }
      x.restore()
      x.fillStyle = c[0]
      x.beginPath()
      x.roundRect(4, 204, 162, 22, 11)
      x.fill()
    }),
    pom: { x: 0, y: 0.46 - 0.03, r: 0.05, color: c[0] },
  }),
  songkok: (T) => ({
    w: 0.46,
    h: 0.3,
    tex: paint(T, 230, 150, (x) => {
      x.fillStyle = '#17171a'
      x.beginPath()
      x.moveTo(40, 144)
      x.lineTo(26, 20)
      x.quadraticCurveTo(115, -2, 204, 20)
      x.lineTo(190, 144)
      x.closePath()
      x.fill()
      x.fillStyle = '#d4a017'
      x.fillRect(36, 112, 158, 12)
      x.fillStyle = 'rgba(255,255,255,.12)'
      x.beginPath()
      x.moveTo(60, 20)
      x.quadraticCurveTo(115, 10, 170, 20)
      x.lineTo(172, 40)
      x.quadraticCurveTo(115, 30, 58, 40)
      x.closePath()
      x.fill()
    }),
  }),
  crescent: (T, c) => ({
    w: 0.4,
    h: 0.36,
    tex: paint(T, 200, 180, (x) => {
      x.fillStyle = c[0]
      x.beginPath()
      x.arc(92, 96, 76, 0, TAU)
      x.fill()
      x.globalCompositeOperation = 'destination-out'
      x.beginPath()
      x.arc(122, 80, 66, 0, TAU)
      x.fill()
      x.globalCompositeOperation = 'source-over'
      x.fillStyle = c[0]
      star(x, 150, 52, 22, 9, 5)
      x.fill()
    }),
    twinkle: true,
  }),
  lantern: (T, c) => ({
    w: 0.26,
    h: 0.3,
    tex: paint(T, 160, 190, (x) => {
      x.fillStyle = c[1]
      x.beginPath()
      x.ellipse(80, 100, 66, 74, 0, 0, TAU)
      x.fill()
      x.strokeStyle = 'rgba(0,0,0,.22)'
      x.lineWidth = 3
      for (const rx of [22, 46, 66]) {
        x.beginPath()
        x.ellipse(80, 100, rx, 74, 0, 0, TAU)
        x.stroke()
      }
      x.fillStyle = c[0]
      x.fillRect(46, 16, 68, 16)
      x.fillRect(46, 168, 68, 16)
      x.strokeStyle = c[0]
      x.lineWidth = 6
      x.beginPath()
      x.moveTo(80, 16)
      x.lineTo(80, 4)
      x.stroke()
    }),
    tassel: { y: 0.3 * (1 - 184 / 190), color: c[0] },
  }),
  lotus: (T) => ({
    w: 0.42,
    h: 0.3,
    tex: paint(T, 256, 180, (x) => {
      for (const a of [-72, -44, 44, 72, -20, 20, 0]) {
        x.save()
        x.translate(128, 172)
        x.rotate((a * Math.PI) / 180)
        const g = x.createLinearGradient(0, 0, 0, -120)
        g.addColorStop(0, '#fdd5e6')
        g.addColorStop(1, '#f06fa4')
        x.fillStyle = g
        x.strokeStyle = '#d9457f'
        x.lineWidth = 3
        x.beginPath()
        x.ellipse(0, -56, 26, 62, 0, 0, TAU)
        x.fill()
        x.stroke()
        x.restore()
      }
      x.fillStyle = '#ffd84d'
      x.beginPath()
      x.arc(128, 150, 14, 0, TAU)
      x.fill()
    }),
    pulse: true,
  }),
  marigold: (T) => ({
    w: 0.44,
    h: 0.26,
    tex: paint(T, 250, 150, (x) => {
      for (const [cx, cy, r] of [
        [62, 92, 44],
        [188, 92, 44],
        [125, 70, 54],
      ]) {
        for (let i = 0; i < 12; i++) {
          x.fillStyle = i % 2 ? '#f59a0c' : '#ffb938'
          x.beginPath()
          x.arc(cx + Math.cos((i * TAU) / 12) * r * 0.62, cy + Math.sin((i * TAU) / 12) * r * 0.62, r * 0.4, 0, TAU)
          x.fill()
        }
        x.fillStyle = '#d96a00'
        x.beginPath()
        x.arc(cx, cy, r * 0.34, 0, TAU)
        x.fill()
      }
    }),
  }),
}

// held things. kind 'up': stands on the hand. kind 'hang': hangs from the hand on a string and swings.
const HANDS = {
  cane: (T) => ({
    kind: 'up',
    w: 0.17,
    h: 0.36,
    ox: 0.036,
    tex: paint(T, 130, 280, (x) => {
      const path = () => {
        x.beginPath()
        x.moveTo(45, 272)
        x.lineTo(45, 74)
        x.arc(75, 74, 30, Math.PI, 0, false)
        x.lineTo(105, 100)
      }
      x.lineCap = 'round'
      x.strokeStyle = '#fff'
      x.lineWidth = 26
      path()
      x.stroke()
      x.lineCap = 'butt'
      x.strokeStyle = '#d8232a'
      x.lineWidth = 26
      x.setLineDash([13, 15])
      path()
      x.stroke()
      x.setLineDash([])
    }),
  }),
  sparkler: (T, c) => ({
    kind: 'up',
    w: 0.03,
    h: 0.3,
    tex: paint(T, 24, 240, (x) => {
      x.fillStyle = '#9a9a9a'
      x.fillRect(9, 0, 6, 240)
    }),
    spark: { color: c[0] },
  }),
  fanous: (T, c) => ({
    kind: 'up',
    w: 0.17,
    h: 0.3,
    tex: paint(T, 130, 230, (x) => {
      x.fillStyle = c[0]
      x.fillRect(30, 196, 70, 18)
      x.fillRect(42, 12, 46, 8)
      x.fillStyle = c[1]
      x.beginPath()
      x.moveTo(34, 196)
      x.lineTo(22, 98)
      x.quadraticCurveTo(65, 70, 108, 98)
      x.lineTo(96, 196)
      x.closePath()
      x.fill()
      x.fillStyle = '#ffe9a3'
      x.beginPath()
      x.moveTo(46, 188)
      x.lineTo(40, 114)
      x.quadraticCurveTo(65, 96, 90, 114)
      x.lineTo(84, 188)
      x.closePath()
      x.fill()
      x.fillStyle = c[0]
      x.beginPath()
      x.moveTo(24, 98)
      x.quadraticCurveTo(65, 20, 106, 98)
      x.quadraticCurveTo(65, 82, 24, 98)
      x.fill()
      x.beginPath()
      x.arc(65, 14, 8, 0, TAU)
      x.fill()
    }),
    flicker: true,
  }),
  ketupat: (T) => ({
    kind: 'hang',
    w: 0.2,
    h: 0.34,
    tex: paint(T, 140, 240, (x) => {
      x.strokeStyle = '#b08d57'
      x.lineWidth = 4
      x.beginPath()
      x.moveTo(70, 0)
      x.lineTo(70, 44)
      x.stroke()
      x.beginPath()
      x.moveTo(70, 44)
      x.lineTo(130, 118)
      x.lineTo(70, 192)
      x.lineTo(10, 118)
      x.closePath()
      x.save()
      x.clip()
      x.fillStyle = '#2e9c4a'
      x.fillRect(0, 0, 140, 240)
      x.strokeStyle = '#8fdc9f'
      x.lineWidth = 7
      for (let i = -6; i < 10; i++) {
        x.beginPath()
        x.moveTo(i * 22, 40)
        x.lineTo(i * 22 + 160, 200)
        x.stroke()
        x.beginPath()
        x.moveTo(i * 22 + 160, 40)
        x.lineTo(i * 22, 200)
        x.stroke()
      }
      x.restore()
      x.strokeStyle = '#1d6e33'
      x.lineWidth = 4
      x.beginPath()
      x.moveTo(70, 44)
      x.lineTo(130, 118)
      x.lineTo(70, 192)
      x.lineTo(10, 118)
      x.closePath()
      x.stroke()
      x.strokeStyle = '#2e9c4a'
      x.lineWidth = 5
      for (const dx of [-14, 0, 14]) {
        x.beginPath()
        x.moveTo(70 + dx * 0.4, 192)
        x.lineTo(70 + dx, 236)
        x.stroke()
      }
    }),
  }),
  angpao: (T) => ({
    kind: 'hang',
    w: 0.15,
    h: 0.31,
    tex: paint(T, 120, 250, (x) => {
      x.strokeStyle = '#d4a017'
      x.lineWidth = 4
      x.beginPath()
      x.moveTo(60, 0)
      x.lineTo(60, 70)
      x.stroke()
      x.fillStyle = '#d4162a'
      x.beginPath()
      x.roundRect(16, 70, 88, 160, 8)
      x.fill()
      x.fillStyle = '#f0b429'
      x.beginPath()
      x.moveTo(16, 70)
      x.lineTo(60, 120)
      x.lineTo(104, 70)
      x.closePath()
      x.fill()
      x.beginPath()
      x.arc(60, 165, 24, 0, TAU)
      x.fill()
      x.strokeStyle = '#d4162a'
      x.lineWidth = 4
      x.beginPath()
      x.arc(60, 165, 15, 0, TAU)
      x.stroke()
    }),
  }),
  flag: (T) => ({
    kind: 'flag',
    w: 0.04,
    h: 0.52,
    tex: paint(T, 24, 400, (x) => {
      x.fillStyle = '#e9e1d0'
      x.fillRect(8, 0, 8, 400)
      x.fillStyle = '#d4a017'
      x.beginPath()
      x.arc(12, 6, 8, 0, TAU)
      x.fill()
    }),
    flagTex: paint(T, 392, 224, (x, w, h) => {
      for (let i = 0; i < 14; i++) {
        x.fillStyle = i % 2 ? '#fff' : '#cc0001'
        x.fillRect(0, (i * h) / 14, w, h / 14 + 1)
      }
      const cw = w * 0.5,
        ch = (h * 8) / 14
      x.fillStyle = '#010066'
      x.fillRect(0, 0, cw, ch)
      x.fillStyle = '#ffcc00'
      x.beginPath()
      x.arc(cw * 0.36, ch / 2, ch * 0.3, 0, TAU)
      x.fill()
      x.fillStyle = '#010066'
      x.beginPath()
      x.arc(cw * 0.43, ch / 2, ch * 0.24, 0, TAU)
      x.fill()
      x.fillStyle = '#ffcc00'
      star(x, cw * 0.62, ch / 2, ch * 0.27, ch * 0.12, 14)
      x.fill()
    }),
  }),
  diya: (T) => ({
    kind: 'up',
    w: 0.2,
    h: 0.1,
    tex: paint(T, 160, 80, (x) => {
      x.fillStyle = '#b84a14'
      x.beginPath()
      x.moveTo(10, 24)
      x.quadraticCurveTo(80, 90, 150, 24)
      x.quadraticCurveTo(80, 36, 10, 24)
      x.fill()
      x.fillStyle = '#e07a2a'
      x.beginPath()
      x.ellipse(80, 24, 70, 10, 0, 0, TAU)
      x.fill()
      x.fillStyle = '#ffd36b'
      x.beginPath()
      x.ellipse(80, 24, 52, 6, 0, 0, TAU)
      x.fill()
    }),
    flame: true,
  }),
}

const flameTex = (T) =>
  paint(T, 80, 130, (x) => {
    const g = x.createLinearGradient(0, 130, 0, 0)
    g.addColorStop(0, '#ff7a00')
    g.addColorStop(0.6, '#ffc233')
    g.addColorStop(1, '#fff3b0')
    x.fillStyle = g
    x.beginPath()
    x.moveTo(40, 4)
    x.bezierCurveTo(78, 60, 76, 124, 40, 126)
    x.bezierCurveTo(4, 124, 2, 60, 40, 4)
    x.fill()
    x.fillStyle = 'rgba(255,255,255,.7)'
    x.beginPath()
    x.ellipse(40, 100, 12, 20, 0, 0, TAU)
    x.fill()
  })
const glowTex = (T, a) => paint(T, 128, 128, (x, w, h) => glow(x, w, h, a, 'rgba(255,200,80,0)'))
const sparkTex = (T, col) =>
  paint(T, 128, 128, (x, w, h) => {
    glow(x, w, h, 'rgba(255,255,255,.9)', 'rgba(255,255,255,0)')
    x.strokeStyle = col
    x.lineWidth = 5
    x.lineCap = 'round'
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8
      x.beginPath()
      x.moveTo(64 + Math.cos(a) * 10, 64 + Math.sin(a) * 10)
      x.lineTo(64 + Math.cos(a) * (i % 2 ? 36 : 58), 64 + Math.sin(a) * (i % 2 ? 36 : 58))
      x.stroke()
    }
  })

// Builds the props and returns { update(clock, hAng, hVel, dt), burst(x, y) }.
export function dressUp(T, dress, env) {
  const { handle, arm, scene, geos, mats, texs } = env
  const ups = []
  const mesh = (tex, w, h, anchor = 'bottom', ox = 0, extra = {}) => {
    const g = new T.PlaneGeometry(w, h, extra.sx || 1, 1)
    g.translate(ox, anchor === 'bottom' ? h / 2 : anchor === 'top' ? -h / 2 : 0, 0)
    geos.push(g)
    texs.push(tex)
    const m = new T.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      ...(extra.mat || {}),
    })
    mats.push(m)
    return new T.Mesh(g, m)
  }
  const circle = (r, color) => {
    const g = new T.CircleGeometry(r, 20)
    geos.push(g)
    const m = new T.MeshBasicMaterial({ color })
    mats.push(m)
    return new T.Mesh(g, m)
  }
  const c = dress.colors || ['#ffd54a', '#d8232a', '#ffffff']

  // ---------- on top of the handle ----------
  if (dress.head && HEADS[dress.head]) {
    const d = HEADS[dress.head](T, c)
    const g = new T.Group()
    g.position.set(0.163, 0.395, 0.03)
    g.scale.setScalar(1.45)
    handle.add(g)
    const hat = mesh(d.tex, d.w, d.h)
    g.add(hat)
    if (d.pom) {
      const p = circle(d.pom.r, d.pom.color)
      p.position.set(d.pom.x, d.pom.y, 0.01)
      hat.add(p)
      ups.push((t, ha, hv) => {
        p.position.x = d.pom.x + Math.sin(t * 4.2) * 0.012 + hv * 0.01
        p.position.y = d.pom.y + Math.abs(Math.sin(t * 4.2)) * 0.008 - Math.abs(hv) * 0.004
      })
    }
    if (d.tassel) {
      // lantern tassel swings under it
      const tt = new T.Group()
      tt.position.set(0, d.tassel.y, 0)
      hat.add(tt)
      const th = paint(T, 60, 120, (x) => {
        x.fillStyle = d.tassel.color
        x.beginPath()
        x.arc(30, 14, 12, 0, TAU)
        x.fill()
        x.strokeStyle = d.tassel.color
        x.lineWidth = 3
        for (const dx of [-16, -8, 0, 8, 16]) {
          x.beginPath()
          x.moveTo(30, 20)
          x.lineTo(30 + dx, 112)
          x.stroke()
        }
      })
      const tm = mesh(th, 0.09, 0.2, 'top')
      tt.add(tm)
      ups.push((t, ha) => {
        tt.rotation.z = Math.sin(t * 2.4) * 0.22 - ha * 0.8
      })
    }
    if (d.twinkle || d.pulse)
      ups.push((t) => {
        const s = 1 + Math.sin(t * 3) * 0.05
        hat.scale.set(s, s, 1)
      })
    if (d.twinkle) {
      // a little star twinkling beside the crescent
      const sp = mesh(sparkTex(T, c[0]), 0.16, 0.16, 'center')
      sp.position.set(0.17, 0.2, 0.01)
      hat.add(sp)
      ups.push((t) => {
        const s = 0.7 + 0.5 * Math.abs(Math.sin(t * 2.6))
        sp.scale.set(s, s, 1)
        sp.rotation.z = t * 0.6
      })
    }
    ups.push((t) => {
      g.rotation.z = -0.1 + Math.sin(t * 1.4) * 0.03
    })
  }

  // ---------- in the waving hand ----------
  if (dress.hand && HANDS[dress.hand]) {
    const d = HANDS[dress.hand](T, c)
    const g = new T.Group()
    g.position.set(0.17, 0.25, 0.05)
    g.scale.setScalar(1.6)
    arm.add(g)
    if (d.kind === 'hang') {
      const sw = new T.Group()
      g.add(sw)
      sw.add(mesh(d.tex, d.w, d.h, 'top'))
      ups.push((t, ha) => {
        sw.rotation.z = Math.sin(t * 3.1) * 0.2 - ha * 0.6 - arm.rotation.z * 0.8
      })
    } else if (d.kind === 'flag') {
      g.position.set(0.15, 0.2, 0.05)
      g.add(mesh(d.tex, d.w, d.h))
      const fw = 0.36,
        fh = 0.2
      const geo = new T.PlaneGeometry(fw, fh, 24, 1)
      geo.translate(fw / 2 + 0.01, d.h - fh / 2 - 0.02, 0)
      geos.push(geo)
      texs.push(d.flagTex)
      const fm = new T.MeshBasicMaterial({ map: d.flagTex, transparent: true, side: T.DoubleSide, depthWrite: false })
      mats.push(fm)
      const flag = new T.Mesh(geo, fm)
      flag.position.z = 0.01
      g.add(flag)
      const pos = geo.attributes.position,
        base = Float32Array.from(pos.array)
      ups.push((t) => {
        for (let i = 0; i < pos.count; i++) {
          const ox = base[i * 3] - 0.01,
            k = Math.max(0, ox) / fw
          pos.setY(i, base[i * 3 + 1] + Math.sin(t * 7 - ox * 16) * 0.014 * k)
          pos.setZ(i, Math.sin(t * 7 - ox * 16) * 0.02 * k)
        }
        pos.needsUpdate = true
      })
    } else {
      g.add(mesh(d.tex, d.w, d.h, 'bottom', d.ox || 0))
      if (d.flicker) {
        // lit window glows warmly
        const gl = mesh(glowTex(T, 'rgba(255,214,120,.65)'), 0.5, 0.5, 'center')
        gl.position.set(0, d.h * 0.4, -0.01)
        g.add(gl)
        ups.push((t) => {
          gl.material.opacity = 0.75 + Math.sin(t * 9) * 0.12 + Math.sin(t * 13.7) * 0.08
        })
      }
      if (d.flame) {
        const gl = mesh(glowTex(T, 'rgba(255,190,70,.8)'), 0.55, 0.55, 'center')
        gl.position.set(0, 0.17, -0.01)
        g.add(gl)
        const fl = mesh(flameTex(T), 0.085, 0.14, 'bottom')
        fl.position.set(0, 0.07, 0.01)
        g.add(fl)
        ups.push((t) => {
          const f = 1 + Math.sin(t * 17) * 0.1 + Math.sin(t * 29) * 0.07
          fl.scale.set(1 / f, f, 1)
          fl.rotation.z = Math.sin(t * 11) * 0.12 + Math.sin(t * 23) * 0.06
          gl.material.opacity = 0.7 + Math.sin(t * 13) * 0.2
        })
      }
      if (d.spark) {
        const sp = mesh(sparkTex(T, d.spark.color), 0.3, 0.3, 'center')
        sp.position.set(0, d.h + 0.02, 0.01)
        g.add(sp)
        ups.push((t) => {
          const s = 0.8 + 0.45 * Math.abs(Math.sin(t * 14))
          sp.scale.set(s, s, 1)
          sp.rotation.z = t * 3
        })
      }
    }
  }

  // ---------- confetti when the mascot lands from a hop ----------
  const N = 20,
    bits = []
  const bg = new T.PlaneGeometry(0.05, 0.03)
  geos.push(bg)
  for (let i = 0; i < N; i++) {
    const m = new T.MeshBasicMaterial({ color: c[i % c.length], transparent: true, opacity: 0 })
    mats.push(m)
    const p = new T.Mesh(bg, m)
    p.visible = false
    p.position.z = 0.2
    scene.add(p)
    bits.push({ p, m, vx: 0, vy: 0, life: 0, spin: 0 })
  }
  let next = 0
  const burst = (x, y) => {
    for (let i = 0; i < 12; i++) {
      const b = bits[next++ % N]
      b.p.position.set(x + (Math.random() - 0.5) * 0.4, y + 0.1, 0.2)
      b.vx = (Math.random() - 0.5) * 1.6
      b.vy = 0.9 + Math.random() * 1.2
      b.spin = (Math.random() - 0.5) * 14
      b.life = 1
      b.p.visible = true
    }
  }
  const update = (t, ha, hv, dt) => {
    for (const u of ups) u(t, ha, hv)
    for (const b of bits) {
      if (b.life <= 0) continue
      b.life -= dt * 0.9
      b.vy -= 3.2 * dt
      b.p.position.x += b.vx * dt
      b.p.position.y += b.vy * dt
      b.p.rotation.z += b.spin * dt
      b.m.opacity = Math.max(0, Math.min(1, b.life * 1.6))
      if (b.life <= 0) b.p.visible = false
    }
  }
  return { update, burst }
}
