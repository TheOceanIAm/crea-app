import { Linking, StyleSheet, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native'
import { SocialPlatformIcon, type SocialPlatformId } from '@/components/SocialPlatformIcon'
import { color, radius, size } from '@/lib/theme'

type Props = {
  platform: SocialPlatformId
  url: string | null
  accessibilityLabel: string
  style?: StyleProp<ViewStyle>
}

export function SocialLinkButton({ platform, url, accessibilityLabel, style }: Props) {
  if (!url) return null
  return (
    <TouchableOpacity
      style={[styles.btn, style]}
      onPress={() => Linking.openURL(url).catch(() => {})}
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel}
      activeOpacity={0.85}
    >
      <SocialPlatformIcon platform={platform} size={18} color={color.text} />
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  btn: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.field,
    backgroundColor: color.fieldFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
