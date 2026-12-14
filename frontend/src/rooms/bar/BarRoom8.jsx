import BarScene from './BarScene'
import { t } from '../../i18n/index.js'

// 8 kişi · 10x8 · 4 tabureli bar tezgâhı, 1 sedir, yuvarlak masa; arka bar, müzik kutusu, dart, bilardo, ayakta masa.
const LAYOUT = {
  width: 10,
  depth: 8,
  seed: 8208,
  counter: { x: 6.39, length: 3.6, stools: 4 },
  wall: [
    { type: 'door', at: 0.83 },
    { type: 'darts', at: 2.99 },
    { type: 'jukebox', at: 9.35 },
  ],
  windows: [2.9, 5.2, 7],
  booths: [2.9],
  tables: [
    { x: 4.6, z: 4.9 },
  ],
  props: [
    { type: 'pool', x: 8.6, z: 5, facing: '-x' },
    { type: 'hightable', x: 6.2, z: 6.4, facing: '-z' },
  ],
  spots: [
    { id: 'window', get label() { return t('Pencere kenarı') }, x: 0.85, z: 7.15 },
  ],
}

export default function BarRoom8(props) {
  return <BarScene layout={LAYOUT} {...props} />
}
