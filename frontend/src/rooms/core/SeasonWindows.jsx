import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { BufferAttribute, BufferGeometry } from 'three'
import { currentSeason } from './season'
import { findWindows } from './windows'

// Mevsim efekti (VoxelMeshes çizer, yüksek kalitede): pencere camlarında dışarıda yağan kar (Aralık-Şubat),
// uçuşan çiçek yaprağı (Mart-Mayıs) ya da düşen yaprak (Eylül-Kasım); yazın yok. Parçacıklar camın iç
// yüzünün hemen önünde, bölmenin içinde kalır; dışarıda yağıyormuş gibi okunur. Taneler odanın voxel
// diliyle uyumlu, dünya ölçüsünde kare piksel (dağ evindeki kar gibi), seyrek. Hareket shader'da;
// hareket azaltılmışsa durur. Uzay ve sualtı gibi dışı dünya olmayan temalar kapatır (season={false}).

const DENSITY = 8 // m² cam başına parçacık
const MAX_PARTICLES = 120

// fall: düşüş hızı (m/sn), sway: yana salınım (m), size: kare kenarı (m), colors: rastgele seçilir
const STYLES = {
  winter: { fall: 0.13, sway: 0.03, size: 0.022, colors: ['#ffffff', '#f1f6ff'] },
  spring: { fall: 0.09, sway: 0.06, size: 0.02, colors: ['#ffd1dc', '#f7b6c8', '#fff0f4'] },
  autumn: { fall: 0.11, sway: 0.05, size: 0.024, colors: ['#d9772b', '#c4501f', '#e8a93a'] },
}

const rnd = (n) => {
  const h = Math.sin(n * 57.913 + 3.71) * 43758.5453
  return h - Math.floor(h)
}

function buildGeometry(panes, style) {
  const area = panes.reduce((s, p) => s + p.size[p.j] * p.size[1], 0)
  if (!area) return null
  const scale = Math.min(1, MAX_PARTICLES / (area * DENSITY))
  const origin = []
  const across = []
  const height = []
  const seed = []
  const color = []
  let n = 0
  for (const p of panes) {
    const count = Math.round(p.size[p.j] * p.size[1] * DENSITY * scale)
    // iç yüzün 6 mm önünde, bölmenin sol alt köşesi
    const o = [...p.c]
    o[p.k] += p.n * (p.size[p.k] / 2 + 0.006)
    o[p.j] -= p.size[p.j] / 2
    o[1] -= p.size[1] / 2
    const a = [0, 0, 0]
    a[p.j] = p.size[p.j]
    for (let i = 0; i < count; i++, n++) {
      origin.push(...o)
      across.push(...a)
      height.push(p.size[1])
      seed.push(rnd(n), rnd(n + 0.37), rnd(n + 0.71))
      const hex = style.colors[Math.floor(rnd(n + 0.13) * style.colors.length)]
      const v = parseInt(hex.slice(1), 16)
      color.push(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255)
    }
  }
  if (!n) return null
  const g = new BufferGeometry()
  // position yalnızca sınır kutusu için (asıl konum shader'da)
  g.setAttribute('position', new BufferAttribute(new Float32Array(origin), 3))
  g.setAttribute('aAcross', new BufferAttribute(new Float32Array(across), 3))
  g.setAttribute('aHeight', new BufferAttribute(new Float32Array(height), 1))
  g.setAttribute('aSeed', new BufferAttribute(new Float32Array(seed), 3))
  g.setAttribute('aColor', new BufferAttribute(new Float32Array(color), 3))
  return g
}

const VERTEX = `
attribute vec3 aAcross;
attribute float aHeight;
attribute vec3 aSeed;
attribute vec3 aColor;
uniform float uTime;
uniform float uFall;
uniform float uSway;
uniform float uSize;
uniform float uScreenH;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float speed = uFall * (0.7 + 0.6 * aSeed.z);
  float v = fract(aSeed.y - uTime * speed / aHeight);
  float width = length(aAcross);
  float u = fract(aSeed.x + sin(uTime * (0.8 + aSeed.z) + aSeed.x * 40.0) * uSway / width);
  vec3 p = position + aAcross * u + vec3(0.0, aHeight * v, 0.0);
  vAlpha = smoothstep(0.0, 0.06, v) * smoothstep(1.0, 0.94, v);
  vColor = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  // ortografik: dünya ölçüsü (m) ekran pikseline; tam piksele yuvarlı, keskin kare
  gl_PointSize = max(2.0, floor(uSize * projectionMatrix[1][1] * uScreenH * 0.5 + 0.5));
}`

const FRAGMENT = `
varying vec3 vColor;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(vColor, vAlpha);
}`

export default function SeasonWindows({ glass, solid, animated }) {
  const season = currentSeason()
  const style = STYLES[season]
  const dpr = useThree((s) => s.viewport.dpr)
  const height = useThree((s) => s.size.height)
  const geometry = useMemo(() => (style ? buildGeometry(findWindows(glass, solid), style) : null), [glass, solid, style])
  const params = useMemo(
    () => ({
      uniforms: { uTime: { value: 0 }, uFall: { value: 0 }, uSway: { value: 0 }, uSize: { value: 0.02 }, uScreenH: { value: 1 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
    }),
    [],
  )
  const mat = useRef(null)
  useLayoutEffect(() => {
    const m = mat.current
    if (!m || !style) return
    m.uniforms.uFall.value = style.fall
    m.uniforms.uSway.value = style.sway
    m.uniforms.uSize.value = style.size
    m.uniforms.uScreenH.value = height * dpr
    // hareket azaltılmışsa sabit, rastgele görünen bir an
    if (!animated) m.uniforms.uTime.value = 37
  }, [style, dpr, height, animated, geometry])
  useEffect(() => () => geometry?.dispose(), [geometry])
  // kare isteği yok: odanın 15 fps zamanlayıcısının karelerine katılır (her karede invalidate tam
  // yenileme hızında, bloom'la birlikte tüm odayı çizdiriyordu)
  useFrame(({ clock }) => {
    if (!mat.current || !animated) return
    mat.current.uniforms.uTime.value = clock.elapsedTime
  })
  if (!geometry) return null
  return (
    <points geometry={geometry} renderOrder={2} frustumCulled={false} raycast={() => null}>
      <shaderMaterial ref={mat} args={[params]} />
    </points>
  )
}
