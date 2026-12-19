import { useEffect, useState, type ComponentType } from 'react'
import { Linking, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { X } from 'lucide-react-native'
import { IconButton } from '@/components/ui/IconButton'
import { ICON_STROKE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { nativeBinaryHasWebView } from '@/lib/nativeWebView'
import type { PortfolioVideoEmbed } from '@/lib/portfolioVideoEmbed'

type WebViewMessageEvent = { nativeEvent: { data: string } }
type NativeWebViewComponent = ComponentType<{
  source: { html: string; baseUrl?: string }
  style?: object
  allowsFullscreenVideo?: boolean
  allowsInlineMediaPlayback?: boolean
  mediaPlaybackRequiresUserAction?: boolean
  javaScriptEnabled?: boolean
  domStorageEnabled?: boolean
  setSupportMultipleWindows?: boolean
  originWhitelist?: string[]
  onMessage?: (event: WebViewMessageEvent) => void
}>

function loadNativeWebView(): NativeWebViewComponent | null {
  if (Platform.OS === 'web') return null
  if (!nativeBinaryHasWebView()) return null
  try {
    return require('react-native-webview').WebView as NativeWebViewComponent
  } catch {
    return null
  }
}

function playerDocument(embedUrl: string): string {
  const src = embedUrl.replace(/"/g, '')
  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;background:#000;height:100%}iframe{position:absolute;inset:0;width:100%;height:100%;border:0}</style></head><body><iframe src="${src}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen playsinline></iframe></body></html>`
}

type Props = {
  title: string
  client?: string
  embed: PortfolioVideoEmbed
  onClose: () => void
}

export function PortfolioVideoModal({ title, client, embed, onClose }: Props) {
  const { width: windowWidth } = useWindowDimensions()
  const [showPlayer, setShowPlayer] = useState(false)
  const WebView = showPlayer ? loadNativeWebView() : null
  const html = showPlayer ? playerDocument(embed.embedUrl) : ''
  const cardWidth = windowWidth - space.screenTop * 2
  const clientLabel = client?.trim() ?? ''

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShowPlayer(true))
    return () => {
      cancelAnimationFrame(frame)
      setShowPlayer(false)
    }
  }, [embed.embedUrl])

  const close = () => {
    setShowPlayer(false)
    onClose()
  }

  return (
    <Modal visible animationType="fade" transparent onRequestClose={close}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" />
        <View style={[styles.card, { width: cardWidth }]}>
          <View style={styles.frame}>
            {WebView ? (
              <WebView
                source={{ html, baseUrl: 'https://creaservices.de' }}
                style={styles.web}
                allowsFullscreenVideo
                allowsInlineMediaPlayback
                mediaPlaybackRequiresUserAction={false}
                javaScriptEnabled
                domStorageEnabled
                setSupportMultipleWindows={false}
                originWhitelist={['*']}
              />
            ) : showPlayer ? (
              <Pressable style={styles.fallback} onPress={() => Linking.openURL(embed.watchUrl).catch(() => {})}>
                <Text style={styles.fallbackText}>Open on {embed.label}</Text>
              </Pressable>
            ) : null}
            <View style={styles.close} pointerEvents="box-none">
              <IconButton
                accessibilityLabel="Close"
                onPress={close}
                icon={<X size={20} color={color.text} strokeWidth={ICON_STROKE} />}
              />
            </View>
          </View>
          <View style={styles.meta}>
            <Text style={styles.title} numberOfLines={2}>
              {title}
            </Text>
            {clientLabel ? (
              <Text style={styles.client} numberOfLines={1}>
                {clientLabel}
              </Text>
            ) : null}
            <Pressable onPress={() => Linking.openURL(embed.watchUrl).catch(() => {})} style={styles.external}>
              <Text style={styles.externalText}>Open on {embed.label}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    backgroundColor: color.ground,
    borderRadius: radius.block,
    overflow: 'hidden',
  },
  close: {
    position: 'absolute',
    top: space.gap,
    right: space.gap,
  },
  title: typeScale.rowTitle,
  client: { ...typeScale.rowMeta, marginTop: space.gap },
  frame: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: color.ground,
  },
  web: { ...StyleSheet.absoluteFillObject, backgroundColor: color.ground },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  fallbackText: { ...typeScale.button, color: color.text },
  meta: { padding: space.screenTop },
  external: { minHeight: size.touch, alignItems: 'flex-start', justifyContent: 'center' },
  externalText: { ...typeScale.caption, color: color.text },
})
