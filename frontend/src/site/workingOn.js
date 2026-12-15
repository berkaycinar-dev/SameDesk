import { useCallback } from 'react'
import { currentUser } from './auth'
import { saveMyProfile, useMyProfile } from './profileStore'

// "Ne üzerinde çalışıyorum" satırı: kullanıcının kendi yazdığı kısa metin. Sunucuda, profilin parçası
// (PUT /users/me/profile, workingOn); oda arkadaşları oda listesinde görür. Boş kaydetmek siler.
export const WORKING_ON_MAX = 60

/**
 * [metin ('' = yok), kaydet(metin)]: oturumdaki kullanıcının satırı. Metin kırpılır ve WORKING_ON_MAX karakterde
 * kesilir. kaydet bir Promise döner; sunucu reddederse (ağ, sınır) hata fırlatır, satır eski hâlinde kalır.
 */
export default function useWorkingOn(username) {
  const me = currentUser()
  const mine = !!username && me?.username === username
  const profile = useMyProfile(mine ? me.id : null)
  const text = (mine && profile?.workingOn) || ''
  const save = useCallback(
    async (value) => {
      if (!mine) return
      const clean = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, WORKING_ON_MAX)
      await saveMyProfile({ workingOn: clean })
    },
    [mine],
  )
  return [text, save]
}
