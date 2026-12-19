import type { Href } from 'expo-router'

type BackRouter = {
  navigate: (href: Href) => void
  back: () => void
  canGoBack: () => boolean
}

/** Route to reopen when a screen was opened from somewhere else, such as the dashboard. */
let returnHref: Href | null = null

export function setScreenReturn(href: Href) {
  returnHref = href
}

export function peekScreenReturn(): Href | null {
  return returnHref
}

export function takeScreenReturn(): Href | null {
  const href = returnHref
  returnHref = null
  return href
}

export function clearScreenReturn() {
  returnHref = null
}

function hrefPath(href: Href): string {
  return typeof href === 'string' ? href : href.pathname
}

function isFeedHref(href: Href): boolean {
  const path = hrefPath(href)
  return path === '/feed' || path === '/(tabs)/feed'
}

/** Label for the screen that opened this one. */
export function screenReturnLabel(href: Href | null, fallback = 'Dashboard'): string {
  if (!href) return fallback
  const path = hrefPath(href).replace(/\/+$/, '')
  if (path === '/(tabs)/profile' || path === '/profile') return 'Settings'
  if (path === '/(tabs)/profile-preview' || path === '/profile-preview') return 'Preview'
  if (path === '/(tabs)/dashboard' || path === '/dashboard') return 'Dashboard'
  if (path === '/(tabs)/talent-pool' || path === '/talent-pool') return 'Talent pool'
  if (path === '/(tabs)/jobs' || path === '/jobs') return 'Jobs'
  if (path === '/(tabs)/workspace-projects' || path === '/workspace-projects') return 'Projects'
  if (path === '/(tabs)/notifications' || path === '/notifications') return 'Alerts'
  if (path === '/(tabs)/company-applications' || path === '/company-applications') return 'Applications'
  return fallback
}

/** Open the screen that launched this one, usually the dashboard. Never the hidden feed. */
export function returnToPreviousScreen(router: BackRouter, fallback: Href = '/(tabs)/dashboard') {
  const target = takeScreenReturn()
  if (target && !isFeedHref(target)) {
    router.navigate(target)
    return
  }
  router.navigate(fallback)
}
