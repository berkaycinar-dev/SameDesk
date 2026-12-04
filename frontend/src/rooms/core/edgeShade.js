// Kutu kenarlarında yumuşak koyuluk (ortam kapatma hissi): her yüz, kenarına EDGE_WIDTH metre kala
// EDGE_DARK oranına kadar kararır. İki kutunun birleştiği yerde iki kenar yan yana koyulaşır; duvar
// ile zemin, raf ile kitap arasında köşe gölgesi gibi okunur. Draw call artmaz.
// InstancedMesh'lerin Lambert malzemesine `onBeforeCompile={shadeEdges}` ile verilir. Genişlik dünya
// biriminde (instanceMatrix ölçeğinden); ince kutularda en kısa yarı boyun %45'ini geçmez.
// shadeJoinedEdges: geometride `aJoin` (edgeJoins) varsa aynı renkli bitişik kutuların ortak kenarı
// koyulaşmaz (parça parça kurulmuş düz duvarda dikiş görünmesin).
const EDGE_WIDTH = '0.025'
const EDGE_DARK = '0.2'
const EDGE_LIGHT = '0.25'
const VARYINGS = `varying vec3 vBoxPos;
varying vec3 vBoxHalf;
varying vec3 vJoinNeg;
varying vec3 vJoinPos;
`

export function shadeJoinedEdges(shader) {
  shader.vertexShader = `#define EDGE_JOIN\nattribute float aJoin;\n${shader.vertexShader}`
  shadeEdges(shader)
}

export function shadeEdges(shader) {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VARYINGS}`).replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>
    #ifdef EDGE_JOIN
      // bitler: -x 1, +x 2, -y 4, +y 8, -z 16, +z 32
      vJoinNeg = mod(floor(aJoin / vec3(1.0, 4.0, 16.0)), 2.0);
      vJoinPos = mod(floor(aJoin / vec3(2.0, 8.0, 32.0)), 2.0);
    #else
      vJoinNeg = vec3(0.0);
      vJoinPos = vec3(0.0);
    #endif
    #ifdef USE_INSTANCING
      vBoxHalf = 0.5 * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    #else
      vBoxHalf = vec3(0.5);
    #endif
    vBoxPos = position * 2.0 * vBoxHalf;`,
  )
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${VARYINGS}`).replace(
    '#include <opaque_fragment>',
    `vec3 gap = vBoxHalf - abs(vBoxPos);
    // bitişik kenar yok sayılır
    gap += 1000.0 * mix(vJoinNeg, vJoinPos, step(0.0, vBoxPos));
    // yüzün kendi ekseninde gap ~0; kenara uzaklık kalan ikisinin küçüğü (üçünün ortancası)
    float edge = gap.x + gap.y + gap.z - min(gap.x, min(gap.y, gap.z)) - max(gap.x, max(gap.y, gap.z));
    float width = min(${EDGE_WIDTH}, 0.45 * min(vBoxHalf.x, min(vBoxHalf.y, vBoxHalf.z)));
    float shade = mix(1.0 - ${EDGE_DARK}, 1.0, smoothstep(0.0, width, edge));
    // kenar vurgusu: koyu bandın en dışında ~1.5 piksel açık çizgi (pahlı kenar). Kalınlık ekran pikseliyle
    // (fwidth); ekranda koyu bandı 5 pikselden dar olan küçük kutularda çizgi yok.
    float px = fwidth(edge);
    float rim = (1.0 - smoothstep(px, 2.0 * px, edge)) * step(5.0 * px, width);
    outgoingLight *= mix(shade, 1.0 + ${EDGE_LIGHT}, rim);
    #include <opaque_fragment>`,
  )
}

// Kutu başına hafif parlaklık farkı (±%4): aynı renkli tahta, taş, kitap sırası düz plastik gibi
// durmasın. Konumdan türetilir; her açılışta aynı. 80 cm'den büyük kutular (duvar, zemin parçaları)
// değişmez: yan yana parçalarda ton bandı olmasın.
export function jitterColor(color, center, size) {
  if (Math.max(...size) > 0.8) return color
  const h = Math.sin(center.x * 127.1 + center.y * 311.7 + center.z * 74.7) * 43758.5453
  return color.multiplyScalar(0.96 + 0.08 * (h - Math.floor(h)))
}

// Aynı renkte, eksene hizalı ve yüz yüze bitişik (ya da biraz iç içe) kutuların ortak kenarlarını işaretler (shadeJoinedEdges
// için aJoin değeri; bitler: -x 1, +x 2, -y 4, +y 8, -z 16, +z 32). items: { center, quat, size, color }.
export function edgeJoins(items) {
  const EPS = 0.002
  const mask = new Float32Array(items.length)
  const byColor = new Map()
  items.forEach((it, i) => {
    if (Math.abs(it.quat.x) + Math.abs(it.quat.y) + Math.abs(it.quat.z) > 1e-4) return
    const c = it.center.toArray()
    const box = { i, min: c.map((v, k) => v - it.size[k] / 2), max: c.map((v, k) => v + it.size[k] / 2) }
    const list = byColor.get(it.color)
    if (list) list.push(box)
    else byColor.set(it.color, [box])
  })
  const overlaps = (a, b, k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) > EPS
  for (const list of byColor.values()) {
    for (const a of list) {
      let bits = 0
      for (const b of list) {
        if (a === b) continue
        for (let k = 0; k < 3; k++) {
          if (!overlaps(a, b, (k + 1) % 3) || !overlaps(a, b, (k + 2) % 3)) continue
          // b, a'nın o yüzüne değiyor ya da içine giriyor ve yüzün ötesine uzanıyor
          if (b.max[k] > a.min[k] - EPS && b.min[k] < a.min[k] - EPS) bits |= 1 << (2 * k)
          if (b.min[k] < a.max[k] + EPS && b.max[k] > a.max[k] + EPS) bits |= 2 << (2 * k)
        }
      }
      mask[a.i] = bits
    }
  }
  return mask
}
