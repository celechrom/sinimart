// The Sini Mart mascot on the customer display, waving in the wind (three.js).
// three.js is loaded only when this screen opens; if WebGL isn't there the plain picture is shown.
import { useEffect, useRef, useState } from 'react'
import mascot from './assets/mascot.png'

export default function Mascot3D({ className }) {
  const box = useRef(null)
  const [plain, setPlain] = useState(false)
  useEffect(() => {
    let stop = () => {}, dead = false
    ;(async () => {
      try {
        const T = await import('three')
        if (dead || !box.current) return
        const W = 360, H = 450
        const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
        renderer.setSize(W, H, false)
        renderer.domElement.style.cssText = 'width:100%;height:auto;display:block'
        box.current.appendChild(renderer.domElement)
        const scene = new T.Scene()
        const cam = new T.PerspectiveCamera(30, W / H, 0.1, 50); cam.position.set(0, 0, 6.2)
        scene.add(new T.AmbientLight(0xffffff, 2.3))
        const sun = new T.DirectionalLight(0xffffff, 0.8); sun.position.set(-2, 2.5, 4); scene.add(sun)
        const tex = await new T.TextureLoader().loadAsync(mascot)
        tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4
        const pw = 2.2, ph = pw * (760 / 600)
        const geo = new T.PlaneGeometry(pw, ph, 28, 36)
        const base = Float32Array.from(geo.attributes.position.array)
        const mat = new T.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.02, side: T.DoubleSide })
        const mesh = new T.Mesh(geo, mat); scene.add(mesh)
        const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const pos = geo.attributes.position
        let raf = 0
        const t0 = performance.now()
        const frame = () => {
          const t = ((performance.now() - t0) / 1000) * (calm ? 0.35 : 1)
          for (let i = 0; i < pos.count; i++) {
            const x = base[i * 3], y = base[i * 3 + 1]
            const u = (x + pw / 2) / pw           // 0 at the left edge … 1 at the hand side
            const k = 0.05 + 0.26 * u * u          // the right side (the waving hand) moves most
            pos.setZ(i, k * Math.sin(u * 5.2 - t * 3.4 + y * 0.9))
            pos.setY(i, y + 0.07 * u * u * Math.sin(u * 6 - t * 3.4))
            pos.setX(i, x - 0.05 * u * Math.sin(u * 5.2 - t * 3.4 + y * 0.9))
          }
          pos.needsUpdate = true; geo.computeVertexNormals()
          mesh.position.y = Math.sin(t * 1.7) * 0.05
          mesh.rotation.y = Math.sin(t * 0.9) * 0.16
          mesh.rotation.z = Math.sin(t * 1.3) * 0.025
          renderer.render(scene, cam)
          raf = requestAnimationFrame(frame)
        }
        frame()
        stop = () => { cancelAnimationFrame(raf); geo.dispose(); mat.dispose(); tex.dispose(); renderer.dispose(); renderer.domElement.remove() }
      } catch { if (!dead) setPlain(true) }
    })()
    return () => { dead = true; stop() }
  }, [])
  return <div ref={box} className={className} aria-hidden="true">{plain && <img src={mascot} alt="" />}</div>
}
