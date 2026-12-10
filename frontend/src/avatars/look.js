import { BoxGeometry, Color, InstancedBufferAttribute } from 'three'
import { shadeEdges } from '../rooms/core/edgeShade'

// Kıyafet deseni ve parlayan parçalar: avatar kutularına parça başına iki öznitelik.
// aLook: (desen kimliği, parlama 0/1); aPatColor: desenin ikinci rengi (doğrusal RGB).
// Desen shader'da kutunun kendi koordinatından çizilir (çizgiler kutunun üstünden başlar); uzakta
// desen inceldikçe iki rengin ortalamasına söner (titreşme olmasın). Parlayan parçalar kendi renginde
// ışık verir: yüksek kalitede bloom eşiğini (PostFx 1.6) geçer, düşük kalitede yalnızca parlak görünür.

// options.PATTERNS sırası; 0 desensiz
export const PATTERN_IDS = { none: 0, hstripe: 1, vstripe: 2, dots: 3, plaid: 4, camo: 5, gradient: 6 }

// Parlama gücü (yayılan ışık = renk × güç). Bloom'lu odada eşiği geçsin; bloom yoksa ekranda doymuş kalsın.
export const GLOW_BLOOM = 2.4
export const GLOW_FLAT = 0.85

export function lookGeometry(count) {
  const g = new BoxGeometry()
  g.setAttribute('aLook', new InstancedBufferAttribute(new Float32Array(count * 2), 2))
  g.setAttribute('aPatColor', new InstancedBufferAttribute(new Float32Array(count * 3), 3))
  return g
}

const tmp = new Color()
// Parçaların desen ve parlama bilgisini start indeksinden başlayarak yazar.
export function writeLooks(geometry, start, parts) {
  const look = geometry.getAttribute('aLook')
  const pat = geometry.getAttribute('aPatColor')
  parts.forEach((p, k) => {
    const i = start + k
    look.setXY(i, PATTERN_IDS[p.look?.pattern] ?? 0, p.glow ? 1 : 0)
    tmp.set(p.look?.color ?? '#000000')
    pat.setXYZ(i, tmp.r, tmp.g, tmp.b)
  })
  look.needsUpdate = true
  pat.needsUpdate = true
}

const COMMON = `attribute vec2 aLook;
attribute vec3 aPatColor;
varying vec2 vLook;
varying vec3 vPatColor;
`
const FRAG = `varying vec2 vLook;
varying vec3 vPatColor;
uniform float uGlow;
// filtrelenmiş kare dalga: x'in yarısı 1; piksel başına bir periyottan ince olunca 0.5'e söner
float lookStripe(float x) {
  float w = fwidth(x);
  float s = clamp((abs(fract(x) - 0.5) - 0.25) / max(w, 1e-4) + 0.5, 0.0, 1.0);
  return mix(s, 0.5, clamp(2.0 * w - 0.5, 0.0, 1.0));
}
float lookHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float lookMask(float id, vec3 p, vec3 h) {
  float v = (h.y - p.y) / 0.05;
  float u = (p.x + p.z) / 0.05;
  if (id < 0.5) return 0.0;
  if (id < 1.5) return lookStripe(v);
  if (id < 2.5) return lookStripe(u + 0.25);
  if (id < 3.5) {
    vec2 c = fract(vec2(u, v) * 0.8) - 0.5;
    float r = length(c);
    float w = fwidth(r);
    return mix(1.0 - smoothstep(0.2 - w, 0.2 + w, r), 0.13, clamp(4.0 * fwidth(u) - 1.0, 0.0, 1.0));
  }
  if (id < 4.5) return 0.5 * (lookStripe(v * 0.6) + lookStripe(u * 0.6));
  if (id < 5.5) {
    // voxel kamuflaj: 2 cm'lik hücrelerde iki ölçekli gürültü
    vec3 q = floor(p / 0.02);
    // uzakta iki adımda söner, titreşmez (STYLE: Okunabilirlik): hücre 2 pikselden küçükse ince gürültü
    // ortalamasına (0.5; örtü yine ~%42), 3 hücrelik blok da 2 pikselden küçükse desen ortalama örtüye
    vec3 fw3 = fwidth(p / 0.02);
    float fw = max(fw3.x, max(fw3.y, fw3.z));
    float fine = mix(lookHash(q), 0.5, clamp(2.0 * fw - 1.0, 0.0, 1.0));
    float n = 0.65 * lookHash(floor(q / 3.0)) + 0.35 * fine;
    return mix(step(0.55, n), 0.42, clamp(2.0 * fw / 3.0 - 1.0, 0.0, 1.0));
  }
  // gradyan: kutunun altına doğru ikinci renk
  return smoothstep(h.y, -h.y, p.y);
}
`

// Malzemenin onBeforeCompile'ı: desen, parlama ve kenar gölgesi (shadeEdges). glow: { value } parlama
// gücü; nesne kalıcıdır, kalite değişince value değiştirilir (yeniden derleme gerekmez).
export function shadeLook(glow) {
  return (shader) => {
    shader.uniforms.uGlow = glow
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${COMMON}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n    vLook = aLook;\n    vPatColor = aPatColor;')
    shadeEdges(shader)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n    diffuseColor.rgb = mix(diffuseColor.rgb, vPatColor, lookMask(vLook.x, vBoxPos, vBoxHalf));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n    totalEmissiveRadiance += diffuseColor.rgb * vLook.y * uGlow;')
  }
}
