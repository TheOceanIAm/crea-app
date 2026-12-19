import { BlurView } from 'expo-blur'
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  FLOATING_TAB_BAR_BOTTOM_GAP,
  FLOATING_TAB_BAR_HORIZONTAL_INSET,
  FLOATING_TAB_BAR_PILL_HEIGHT,
  focusedTabHasNestedDetail,
} from '@/lib/floatingTabBarLayout'
import { blur, color, radius, size, space } from '@/lib/theme'
import { clearScreenReturn } from '@/lib/screenReturn'

/** Only these routes may appear in the floating bar (expo-router hides others via tabBarItemStyle). */
const MAIN_TAB_ROUTE_NAMES = new Set([
  'feed',
  'dashboard',
  'jobs',
  'workspace-projects',
  'talent-pool',
  'notifications',
  'profile',
])

function isTabVisible(
  routeName: string,
  options: BottomTabBarProps['descriptors'][string]['options']
): boolean {
  if (!MAIN_TAB_ROUTE_NAMES.has(routeName)) return false
  if (options.tabBarButton === null) return false
  if (!options.tabBarIcon) return false

  const itemStyle = StyleSheet.flatten(options.tabBarItemStyle ?? {})
  if (itemStyle.display === 'none') return false

  return true
}

export function FloatingGlassTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets()

  if (focusedTabHasNestedDetail(state)) {
    return null
  }

  const visibleRoutes = state.routes
    .map((route) => ({ route, options: descriptors[route.key].options }))
    .filter(({ route, options }) => isTabVisible(route.name, options))

  return (
    <View
      style={[styles.outer, { paddingBottom: insets.bottom + FLOATING_TAB_BAR_BOTTOM_GAP }]}
      pointerEvents="box-none"
    >
      <View style={styles.pill}>
        {Platform.OS === 'ios' ? (
          <BlurView intensity={blur.tabBar} tint="dark" style={StyleSheet.absoluteFillObject} />
        ) : (
          <BlurView
            intensity={blur.tabBar}
            tint="dark"
            style={StyleSheet.absoluteFillObject}
            experimentalBlurMethod="dimezisBlurView"
          />
        )}
        <View style={styles.row}>
          {visibleRoutes.map(({ route, options }) => {
            const isFocused = state.routes[state.index]?.key === route.key
            const iconColor = isFocused ? color.onAccent : color.textMuted

            const onPress = () => {
              clearScreenReturn()
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              })
              if (!isFocused && !event.defaultPrevented) {
                navigation.navigate(route.name, route.params)
              }
            }

            const onLongPress = () => {
              navigation.emit({ type: 'tabLongPress', target: route.key })
            }

            const label =
              options.tabBarAccessibilityLabel ??
              (typeof options.title === 'string' ? options.title : route.name)

            return (
              <Pressable
                key={route.key}
                accessibilityRole="button"
                accessibilityState={isFocused ? { selected: true } : {}}
                accessibilityLabel={label}
                onPress={onPress}
                onLongPress={onLongPress}
                style={styles.tab}
              >
                <View style={[styles.tabInner, isFocused && styles.tabInnerActive]}>
                  {options.tabBarIcon?.({ focused: isFocused, color: iconColor, size: 22 })}
                </View>
              </Pressable>
            )
          })}
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  outer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: FLOATING_TAB_BAR_HORIZONTAL_INSET,
  },
  pill: {
    height: FLOATING_TAB_BAR_PILL_HEIGHT,
    borderRadius: radius.pill,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.glassBorder,
    backgroundColor: color.glassFill,
    ...Platform.select({
      ios: {
        shadowColor: color.ground,
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.45,
        shadowRadius: 16,
      },
      android: { elevation: 12 },
    }),
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingHorizontal: space.gap,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: size.tabItemH,
  },
  tabInner: {
    alignItems: 'center',
    justifyContent: 'center',
    width: size.tabItemW,
    height: size.tabItemH,
    borderRadius: radius.pill,
  },
  tabInnerActive: {
    backgroundColor: color.accent,
  },
})
