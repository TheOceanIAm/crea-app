import { Stack } from 'expo-router'
import { color } from '@/lib/theme'

export default function JobsStackLayout() {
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
