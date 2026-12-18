import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native'
import { getMapboxAccessToken, canShowShadowMap } from '@/lib/mapboxConfig'
import { nativeBinaryHasWebView } from '@/lib/nativeWebView'
import { buildSunPlannerMapHtml } from '@/lib/sunPlannerMapHtml'
import { TimeScrubSlider } from '@/components/project/TimeScrubSlider'
import { buildSunPlannerMapPayload } from '@/lib/sunPlannerMapModel'
import type { ProductionShadowMapSectionProps } from '@/components/project/productionShadowMapTypes'
import { color, radius, space, type as typeScale } from '@/lib/theme'

export type { ProductionShadowMapSectionProps } from '@/components/project/productionShadowMapTypes'

const MAP_HEIGHT = 420

type WebViewMessageEvent = { nativeEvent: { data: string } }
type NativeWebViewComponent = React.ComponentType<{
  ref?: React.Ref<{ injectJavaScript: (js: string) => void } | null>
  originWhitelist?: string[]
  source?: { html: string; baseUrl?: string }
  style?: object | object[]
  onMessage?: (event: WebViewMessageEvent) => void
  onLoadStart?: () => void
  onLoadEnd?: () => void
  onError?: () => void
  onHttpError?: () => void
  javaScriptEnabled?: boolean
  domStorageEnabled?: boolean
  allowFileAccess?: boolean
  mixedContentMode?: string
  setSupportMultipleWindows?: boolean
  scrollEnabled?: boolean
  bounces?: boolean
  overScrollMode?: string
  nestedScrollEnabled?: boolean
  androidLayerType?: string
}>

function loadNativeWebView(): NativeWebViewComponent | null {
  if (!nativeBinaryHasWebView()) return null
  try {
    return require('react-native-webview').WebView as NativeWebViewComponent
  } catch {
    return null
  }
}

function injectJson(fnName: string, value: unknown): string {
  // JSON is safe inside a single-quoted JS string when we escape quotes/newlines via stringify twice.
  return `window.${fnName} && window.${fnName}(${JSON.stringify(value)}); true;`
}

export function ProductionShadowMapSection({
  subject,
  onSubjectChange,
  onResetSubject,
  sunAzimuthDeg,
  sunAltitudeDeg,
  subjectHeightM,
  timeLabel,
  timeMinutes,
  onTimeMinutesChange,
  onNudgeMinutes,
  onSetNow,
}: ProductionShadowMapSectionProps) {
  const WebView = loadNativeWebView()
  const token = getMapboxAccessToken()
  const ready = canShowShadowMap()
  const webRef = useRef<{ injectJavaScript: (js: string) => void } | null>(null)
  const mapReadyRef = useRef(false)
  const [mapError, setMapError] = useState<string | null>(null)

  const html = useMemo(() => buildSunPlannerMapHtml(), [])
  const payload = useMemo(
    () =>
      buildSunPlannerMapPayload({
        subject,
        sunAzimuthDeg,
        sunAltitudeDeg,
        subjectHeightM,
        realism: 'subtle',
      }),
    [subject, sunAzimuthDeg, sunAltitudeDeg, subjectHeightM]
  )
  const bootMap = useCallback(() => {
    if (!token || !webRef.current) return
    webRef.current.injectJavaScript(
      injectJson('__creaBoot', {
        token,
        state: payload,
      })
    )
  }, [token, payload])

  const pushUpdate = useCallback(() => {
    if (!mapReadyRef.current || !webRef.current) return
    webRef.current.injectJavaScript(injectJson('__creaUpdate', payload))
  }, [payload])

  useEffect(() => {
    pushUpdate()
  }, [pushUpdate])

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let data: { type?: string; lat?: number; lon?: number; message?: string } | null = null
      try {
        data = JSON.parse(event.nativeEvent.data)
      } catch {
        return
      }
      if (!data?.type) return

      if (data.type === 'script-ready') {
        bootMap()
        return
      }
      if (data.type === 'ready') {
        mapReadyRef.current = true
        setMapError(null)
        pushUpdate()
        return
      }
      if (data.type === 'subject') {
        const lat = Number(data.lat)
        const lon = Number(data.lon)
        if (Number.isFinite(lat) && Number.isFinite(lon)) onSubjectChange(lat, lon)
        return
      }
      if (data.type === 'error') {
        setMapError(data.message || 'Map failed to load')
      }
    },
    [bootMap, onSubjectChange, pushUpdate]
  )

  if (!WebView) {
    return (
      <View style={styles.fallback}>
        <Text style={styles.fallbackTitle}>Sun Planner</Text>
        <Text style={styles.fallbackText}>
          The shadow map needs a current iOS build with WebView. Shot list, call sheet, and crew still work.
        </Text>
      </View>
    )
  }

  if (!ready || !token) {
    return (
      <View style={styles.fallback}>
        <Text style={styles.fallbackTitle}>Sun Planner</Text>
        <Text style={styles.fallbackText}>
          Set EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN (public pk token) to load the Mapbox GL JS shadow map.
        </Text>
      </View>
    )
  }

  return (
    <View style={styles.wrapper}>
      <Text style={styles.hint}>Tap map to place subject. Shadow is a flat-ground estimate (not real mesh).</Text>
      {mapError ? <Text style={styles.mapErr}>{mapError}</Text> : null}
      <View style={styles.mapShell}>
        <WebView
          ref={webRef}
          originWhitelist={['*']}
          source={{ html, baseUrl: 'https://api.mapbox.com' }}
          style={[styles.map, { height: MAP_HEIGHT }]}
          onMessage={onMessage}
          onLoadStart={() => {
            mapReadyRef.current = false
          }}
          onLoadEnd={() => {
            // iOS sometimes finishes load before inline script posts script-ready.
            bootMap()
          }}
          onError={() => setMapError('Map WebView failed to load.')}
          onHttpError={() => setMapError('Map WebView HTTP error.')}
          javaScriptEnabled
          domStorageEnabled
          allowFileAccess
          mixedContentMode="always"
          setSupportMultipleWindows={false}
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          nestedScrollEnabled
          androidLayerType={Platform.OS === 'android' ? 'hardware' : undefined}
        />
      </View>
      <View style={styles.timeOverlay}>
        <View style={styles.timeHead}>
          <Text style={styles.timeLabel}>Time scrub</Text>
          <Text style={styles.timeValue}>{timeLabel}</Text>
        </View>
        <View style={styles.timeStepRow}>
          <TouchableOpacity style={styles.timeStepBtn} onPress={() => onNudgeMinutes(-30)}>
            <Text style={styles.timeStepText}>-30m</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.timeStepBtn} onPress={() => onNudgeMinutes(-15)}>
            <Text style={styles.timeStepText}>-15m</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.timeStepBtn} onPress={onSetNow}>
            <Text style={styles.timeStepText}>Now</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.timeStepBtn} onPress={() => onNudgeMinutes(15)}>
            <Text style={styles.timeStepText}>+15m</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.timeStepBtn} onPress={() => onNudgeMinutes(30)}>
            <Text style={styles.timeStepText}>+30m</Text>
          </TouchableOpacity>
        </View>
        <TimeScrubSlider
          minimumValue={0}
          maximumValue={1439}
          value={timeMinutes}
          onValueChange={onTimeMinutesChange}
        />
      </View>
      <Text style={styles.metaHint}>Dark area = estimated shadow footprint. Yellow line = sun direction.</Text>
      <TouchableOpacity style={styles.resetBtn} onPress={onResetSubject}>
        <Text style={styles.resetText}>Reset subject to location</Text>
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  wrapper: { marginTop: 6 },
  hint: {
    color: color.textOnGlass,
    ...typeScale.caption,
    lineHeight: 15,
    marginBottom: 8,
  },
  mapErr: { ...typeScale.caption, color: color.warn, marginBottom: 6 },
  mapShell: {
    position: 'relative',
    borderRadius: radius.block,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.ground,
  },
  map: { width: '100%', backgroundColor: color.ground },
  timeOverlay: {
    marginTop: 8,
    borderRadius: radius.field,
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: color.fieldFill,
    borderWidth: 1,
    borderColor: color.line,
  },
  timeHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  timeLabel: { ...typeScale.caption, fontWeight: '700' },
  timeValue: { ...typeScale.metric, color: color.text },
  timeStepRow: { flexDirection: 'row', gap: 6, marginBottom: 4 },
  timeStepBtn: {
    flex: 1,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.fieldFill,
    paddingVertical: 5,
    alignItems: 'center',
  },
  timeStepText: { ...typeScale.caption, fontWeight: '700' },
  metaHint: { ...typeScale.caption, marginTop: 8 },
  resetBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.line,
  },
  resetText: { ...typeScale.caption, fontWeight: '800' },
  fallback: {
    padding: 12,
    borderRadius: radius.field,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.fieldFill,
  },
  fallbackTitle: { ...typeScale.rowTitle, fontWeight: '800', marginBottom: 6 },
  fallbackText: { ...typeScale.caption, lineHeight: 17 },
})