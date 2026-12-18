/**
 * CREA app design tokens (redesign, December 2026).
 * Copy this file to lib/theme.ts. Every screen reads colours, radii, spacing and
 * type from here. Do not hard-code these values in screens again.
 */
import { Platform, TextStyle, ViewStyle } from 'react-native'

export const color = {
  ground: '#0a0a0a',
  text: '#ffffff',
  textMuted: '#8f8f8f', // meta on the plain ground, below the glow
  textOnGlass: '#b5b5b5', // labels on the glow, and inside the glass card
  textDisabled: '#5c5c5c',
  line: '#262626', // hairline between list rows
  lineOnGlass: 'rgba(255,255,255,0.16)',

  // surfaces
  glassFill: 'rgba(255,255,255,0.08)',
  glassBorder: 'rgba(255,255,255,0.14)',
  glassHighlight: 'rgba(255,255,255,0.10)', // 1 px inner top edge
  fieldFill: 'rgba(255,255,255,0.06)', // inputs, chips
  segmentFill: 'rgba(255,255,255,0.10)', // segmented track, visible on the glow and on the ground
  selectedFill: 'rgba(255,255,255,0.14)', // selected chip / segment
  avatarFill: 'rgba(255,255,255,0.10)',

  // accents, each with one job
  accent: '#ffd45c', // action and position only: primary button, active tab, progress, unread dot
  onAccent: '#0a0a0a',
  good: '#3ecf8e', // good state: Active, Paid, Done, switch on, free day
  goodFill: 'rgba(62,207,142,0.20)',
  warn: '#ff6b6b', // warning: Overdue, Delete, Safety
  warnFill: 'rgba(255,107,107,0.12)',
  warnBorder: 'rgba(255,107,107,0.45)',
  priorityMid: '#ff9f45', // milestone priority P2
  pick: '#8b7cff', // shotlist status "Pick" only

  // chat
  bubbleMine: '#ffffff',
  bubbleMineText: '#0a0a0a',
  bubbleTheirs: 'rgba(255,255,255,0.10)',
} as const

export const radius = {
  card: 28, // the one glass card per screen
  block: 22, // safety block, map
  control: 16, // buttons
  field: 14, // inputs, segmented track
  tile: 12, // file icon, thumbnails
  pill: 999, // pills, chips, tags, avatars, tab bar
} as const

export const space = {
  screenX: 20,
  screenTop: 16,
  section: 18, // vertical gap between blocks on a screen
  group: 12, // items that belong together, such as a row and its buttons
  sectionBreak: 28, // space above a new section label
  cardPad: 20,
  rowY: 12, // list row vertical padding
  gap: 8,
} as const

/** Inner rhythm of a main card hero. Screens use CardHero instead of these numbers. */
export const heroRhythm = {
  afterKicker: space.gap, // 8
  afterValue: 14,
  support: 6,
  beforeBar: 10,
} as const

export const size = {
  touch: 44,
  button: 50,
  field: 50,
  avatar: 40,
  tabBar: 64,
  tabItemW: 56,
  tabItemH: 48,
} as const

/** System font only. Never load a custom font in the app. */
const font = Platform.select({ ios: 'System', default: undefined })
const tnum: TextStyle = { fontVariant: ['tabular-nums'] }

export const type = {
  screenTitle: { fontFamily: font, fontSize: 28, fontWeight: '600', letterSpacing: -0.84, color: color.text },
  subScreenTitle: { fontFamily: font, fontSize: 20, fontWeight: '600', letterSpacing: -0.4, color: color.text },
  hero: { fontFamily: font, fontSize: 30, fontWeight: '600', lineHeight: 36, letterSpacing: -1.05, color: color.text, ...tnum },
  heroLarge: { fontFamily: font, fontSize: 40, fontWeight: '600', lineHeight: 46, letterSpacing: -1.4, color: color.text, ...tnum },
  heroTime: { fontFamily: font, fontSize: 56, fontWeight: '600', lineHeight: 62, letterSpacing: -1.96, color: color.text, ...tnum },
  indexRow: { fontFamily: font, fontSize: 24, fontWeight: '600', letterSpacing: -0.72, color: color.text },
  metric: { fontFamily: font, fontSize: 21, fontWeight: '600', letterSpacing: -0.42, color: color.text, ...tnum },
  rowTitle: { fontFamily: font, fontSize: 16, fontWeight: '500', color: color.text },
  body: { fontFamily: font, fontSize: 16, fontWeight: '400', lineHeight: 24, color: color.text },
  button: { fontFamily: font, fontSize: 16, fontWeight: '600' },
  pillButton: { fontFamily: font, fontSize: 14, fontWeight: '600' },
  rowMeta: { fontFamily: font, fontSize: 13, fontWeight: '400', color: color.textOnGlass },
  label: { fontFamily: font, fontSize: 13, fontWeight: '500', color: color.textOnGlass }, // sentence case, never uppercase, no letterSpacing
  caption: { fontFamily: font, fontSize: 12, fontWeight: '400', color: color.textOnGlass },
  tag: { fontFamily: font, fontSize: 12, fontWeight: '500', color: color.text },
} satisfies Record<string, TextStyle>

export const glassCard: ViewStyle = {
  borderRadius: radius.card,
  padding: space.cardPad,
  backgroundColor: color.glassFill,
  borderWidth: 1,
  borderColor: color.glassBorder,
  overflow: 'hidden',
}
/** Blur behind the glass card and the header buttons: expo-blur BlurView, tint "dark". */
export const blur = { card: 28, control: 20, tabBar: 72 } as const

/**
 * Background glow. One soft radial gradient in the accent colour plus a grain tile.
 * Build once as <ScreenBackground glow /> with react-native-svg (RadialGradient) and
 * assets/grain-256.png tiled at 10 % opacity over the top 200 pt, fading out.
 *   glow A: centre x 8 %, y 0, radius 120 % of width x 200 pt, accent at 16 % -> 0 at the edge
 * Below 200 pt the background is color.ground. Header meta uses color.textOnGlass, not textMuted.
 */
export const glowScreens = [
  'dashboard', 'workspace-projects', 'company-post-job', 'company-applications', 'talent-pool',
  'profile/[userId]', 'jobs', 'invoices/index', 'invoices/[id]', 'invoices/new', 'profile', 'profile-preview',
  'project-calendar', 'availability',
] as const
/** No glow anywhere inside app/project/[id] (all tabs), nor on messages, conversation/[id], notifications. */
