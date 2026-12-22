import { useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { queryClient } from '@/lib/queryClient'
import { authUserIdKey } from '@/lib/queryKeys'
import { resetSessionCaches } from '@/lib/resetSessionCaches'

/**
 * Keep the shared auth user id aligned with the current session.
 * A logout or account switch must drop the previous user's query and warm caches.
 */
export function AuthSessionBridge() {
  useEffect(() => {
    let lastUserId: string | null | undefined

    const apply = (userId: string | null) => {
      if (lastUserId === undefined) {
        lastUserId = userId
        queryClient.setQueryData(authUserIdKey, userId)
        return
      }
      if (lastUserId === userId) {
        queryClient.setQueryData(authUserIdKey, userId)
        return
      }
      resetSessionCaches(userId)
      lastUserId = userId
    }

    void supabase.auth.getSession().then(({ data }) => {
      apply(data.session?.user?.id ?? null)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      apply(session?.user?.id ?? null)
    })

    return () => subscription.unsubscribe()
  }, [])

  return null
}
