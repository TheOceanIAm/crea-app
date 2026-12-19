import { Stack } from 'expo-router'
import { color } from '@/lib/theme'

export default function InvoicesStackLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: color.ground },
        animation: 'slide_from_right',
      }}
    />
  )
}
