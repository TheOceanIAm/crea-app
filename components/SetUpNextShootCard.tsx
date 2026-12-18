import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ArrowUpRight } from 'lucide-react-native'
import { Button } from '@/components/ui/Button'
import { GlassCard } from '@/components/ui/GlassCard'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { color, size, space, type as typeScale } from '@/lib/theme'

/** Empty dashboard when the account does not own a project yet. Same actions as before. */
export function SetUpNextShootCard({
  canCreate,
  onCreate,
  onSecondary,
  secondaryLabel,
  lockedHint = 'Upgrade to Pro or Workspace to create a private project. You can still open work a company books you on.',
  footer,
}: {
  canCreate: boolean
  onCreate: () => void
  onSecondary: () => void
  secondaryLabel: string
  lockedHint?: string
  footer?: ReactNode
}) {
  return (
    <GlassCard>
      <View style={styles.stack}>
        <Text style={styles.kicker}>Current project</Text>
        <Text style={typeScale.hero}>Set up your next shoot</Text>
        <Text style={styles.body}>
          Brief, crew, call sheet, and budget in one place. Invite people when you are ready.
        </Text>
        {canCreate ? (
          <Button label="Set up your next shoot" onPress={onCreate} />
        ) : (
          <Text style={styles.hint}>{lockedHint}</Text>
        )}
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={secondaryLabel}
          onPress={onSecondary}
          style={styles.link}
        >
          <Text style={styles.linkText}>{secondaryLabel}</Text>
          <ArrowUpRight size={16} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
        </Pressable>
        {footer}
      </View>
    </GlassCard>
  )
}

const styles = StyleSheet.create({
  stack: {
    gap: space.gap,
  },
  kicker: {
    ...typeScale.caption,
    color: color.textOnGlass,
  },
  body: {
    ...typeScale.rowMeta,
    color: color.textOnGlass,
  },
  hint: {
    ...typeScale.rowMeta,
    color: color.textOnGlass,
  },
  link: {
    alignSelf: 'flex-start',
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
  },
  linkText: {
    ...typeScale.pillButton,
    color: color.text,
  },
})
