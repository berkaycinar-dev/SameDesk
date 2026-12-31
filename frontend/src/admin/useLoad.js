import { useCallback, useEffect, useState } from 'react'
import { panelError } from './adminApi'

/** Listeyi yükler: { data, error, reload }. load değişince (useCallback) yeniden ister; eski veri o arada kalır. */
export default function useLoad(load) {
  const [state, setState] = useState({ data: null, error: '' })
  const [round, setRound] = useState(0)
  useEffect(() => {
    let stale = false
    load()
      .then((data) => !stale && setState({ data, error: '' }))
      .catch((e) => !stale && setState((s) => ({ ...s, error: panelError(e) })))
    return () => {
      stale = true
    }
  }, [load, round])
  return { ...state, reload: useCallback(() => setRound((n) => n + 1), []) }
}
