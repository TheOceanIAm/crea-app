import { clearAllCache } from '@/lib/appCache'
import { queryClient } from '@/lib/queryClient'
import { authUserIdKey } from '@/lib/queryKeys'
import { clearWarmedCaches } from '@/lib/warmAppCaches'

/**
 * Drop in-memory state from the previous account.
 * Disk caches stay keyed by user id and can still paint the same account later.
 */
export function resetSessionCaches(nextUserId: string | null): void {
  queryClient.clear()
  clearAllCache()
  clearWarmedCaches()
  queryClient.setQueryData(authUserIdKey, nextUserId)
}
