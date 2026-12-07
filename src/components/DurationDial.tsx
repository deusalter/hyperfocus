import { useMemo, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import * as Haptics from 'expo-haptics'
import { FOCUS_MARKS, FOCUS_RANGE } from '@/lib/session'
import { useColors } from '@/lib/theme'

const { min: MIN, max: MAX, step: STEP } = FOCUS_RANGE
const STEPS = (MAX - MIN) / STEP

// The arc opens at the bottom: it starts down and to the left and sweeps
// clockwise over the top. Angles are SVG's, 0 at three o'clock and clockwise.
const START_DEG = 135
const SWEEP_DEG = 270

// laid out at this size and scaled down to fit a narrower card
const BASE_W = 280
const BASE_H = 244
const CX = 140
const CY = 140
const R = 96
const STROKE = 12
const LABEL_R = 128

const rad = (deg: number) => (deg * Math.PI) / 180
const angleOf = (v: number) => START_DEG + ((v - MIN) / (MAX - MIN)) * SWEEP_DEG
const clamp = (v: number) => Math.min(MAX, Math.max(MIN, v))

function point(deg: number, r: number, k: number) {
  return { x: (CX + r * Math.cos(rad(deg))) * k, y: (CY + r * Math.sin(rad(deg))) * k }
}

function arc(from: number, to: number, k: number) {
  const a = point(from, R, k)
  const b = point(to, R, k)
  const large = to - from > 180 ? 1 : 0
  return `M ${a.x} ${a.y} A ${R * k} ${R * k} 0 ${large} 1 ${b.x} ${b.y}`
}

/** Blend two #rrggbb colours, t of the way from a to b. */
function mix(a: string, b: string, t: number) {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  const out = [0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t))
  return `#${out.map((n) => n.toString(16).padStart(2, '0')).join('')}`
}

/**
 * Session length as a dial. Drag the knob, tap anywhere on the ring, or tap one
 * of the lengths written around it. Each five minutes is a detent with a tick of
 * haptics, and nothing is saved until the finger lifts, so a drag doesn't write
 * settings eighteen times.
 */
export default function DurationDial({
  value,
  onChange,
  width,
  onDragging,
}: {
  value: number
  onChange: (minutes: number) => void
  /** the space it has; it never grows past its own size */
  width: number
  /** so a scrolling parent can hold still while the knob is held */
  onDragging?: (dragging: boolean) => void
}) {
  const palette = useColors()
  const k = Math.min(1, width / BASE_W)
  const [draft, setDraft] = useState<number | null>(null)
  const shown = clamp(draft ?? value)

  // read by the gesture, which is built once per size rather than per render
  const live = useRef({ value, onChange, onDragging, last: value })
  live.current.value = value
  live.current.onChange = onChange
  live.current.onDragging = onDragging

  const gesture = useMemo(() => {
    const inRing = (x: number, y: number) => {
      const d = Math.hypot(x / k - CX, y / k - CY)
      return d > R - 32 && d < R + 18
    }
    const valueAt = (x: number, y: number, prev: number | null) => {
      const deg = (Math.atan2(y / k - CY, x / k - CX) * 180) / Math.PI
      let rel = (deg - START_DEG + 720) % 360
      // in the gap at the bottom: whichever end is nearer
      if (rel > SWEEP_DEG) rel = rel - SWEEP_DEG < (360 - SWEEP_DEG) / 2 ? SWEEP_DEG : 0
      const v = MIN + Math.round((rel / SWEEP_DEG) * STEPS) * STEP
      // dragged past an end and round the gap: stay at that end, don't wrap
      if (prev != null && Math.abs(v - prev) > (MAX - MIN) / 2) return prev > (MIN + MAX) / 2 ? MAX : MIN
      return v
    }
    const tick = () => Haptics.selectionAsync().catch(() => {})
    const moveTo = (v: number) => {
      if (v === live.current.last) return
      live.current.last = v
      setDraft(v)
      tick()
    }

    const pan = Gesture.Pan()
      .runOnJS(true)
      .minDistance(2)
      .onTouchesDown((e, manager) => {
        const t = e.allTouches[0]
        if (!t || !inRing(t.x, t.y)) manager.fail()
      })
      .onStart((e) => {
        live.current.last = live.current.value
        live.current.onDragging?.(true)
        moveTo(valueAt(e.x, e.y, null))
      })
      .onUpdate((e) => moveTo(valueAt(e.x, e.y, live.current.last)))
      .onEnd(() => {
        const v = live.current.last
        if (v !== live.current.value) live.current.onChange(v)
      })
      .onFinalize((_, started) => {
        setDraft(null)
        if (started) live.current.onDragging?.(false)
      })

    const tap = Gesture.Tap()
      .runOnJS(true)
      .maxDistance(10)
      .onEnd((e, success) => {
        if (!success || !inRing(e.x, e.y)) return
        const v = valueAt(e.x, e.y, null)
        if (v === live.current.value) return
        tick()
        live.current.onChange(v)
      })

    return Gesture.Race(pan, tap)
  }, [k])

  const choose = (v: number) => {
    if (v === value) return
    Haptics.selectionAsync().catch(() => {})
    onChange(v)
  }

  const end = angleOf(shown)
  const knob = point(end, R, k)
  const held = draft != null

  return (
    <GestureDetector gesture={gesture}>
      <View style={{ width: BASE_W * k, height: BASE_H * k, alignSelf: 'center' }}>
        <View
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Session length"
          accessibilityValue={{ text: `${shown} minutes` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => {
            const delta = e.nativeEvent.actionName === 'increment' ? STEP : -STEP
            choose(clamp(value + delta))
          }}
        >
          <Svg width={BASE_W * k} height={BASE_H * k}>
            <Defs>
              <LinearGradient
                id="dialFill"
                gradientUnits="userSpaceOnUse"
                x1={(CX - R) * k}
                y1={0}
                x2={(CX + R) * k}
                y2={0}
              >
                <Stop offset="0" stopColor={mix(palette.accent, palette.surface, 0.5)} />
                <Stop offset="1" stopColor={palette.accent} />
              </LinearGradient>
            </Defs>

            {/* a tick for every five minutes, inside the ring */}
            {Array.from({ length: STEPS + 1 }, (_, i) => {
              const v = MIN + i * STEP
              const deg = angleOf(v)
              const marked = FOCUS_MARKS.includes(v)
              const a = point(deg, R - STROKE / 2 - 6, k)
              const b = point(deg, R - STROKE / 2 - (marked ? 14 : 10), k)
              return (
                <Line
                  key={v}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={v <= shown ? palette.accent : palette.muted}
                  strokeOpacity={v <= shown ? 0.7 : 0.3}
                  strokeWidth={marked ? 2 : 1.5}
                  strokeLinecap="round"
                />
              )
            })}

            <Path
              d={arc(START_DEG, START_DEG + SWEEP_DEG, k)}
              stroke={palette.soft}
              strokeWidth={STROKE * k}
              strokeLinecap="round"
              fill="none"
            />
            {shown > MIN && (
              <Path
                d={arc(START_DEG, end, k)}
                stroke="url(#dialFill)"
                strokeWidth={STROKE * k}
                strokeLinecap="round"
                fill="none"
              />
            )}

            {held && <Circle cx={knob.x} cy={knob.y} r={24 * k} fill={palette.accent} opacity={0.16} />}
            <Circle cx={knob.x} cy={knob.y + 1} r={14.5 * k} fill="#000" opacity={0.12} />
            <Circle
              cx={knob.x}
              cy={knob.y}
              r={13 * k}
              fill="#ffffff"
              stroke={palette.accent}
              strokeWidth={3}
            />
          </Svg>

          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              height: CY * 2 * k,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              className="font-mono600 text-ink"
              style={{ fontSize: Math.round(52 * k), lineHeight: Math.round(60 * k), letterSpacing: -2 }}
              maxFontSizeMultiplier={1.15}
            >
              {shown}
            </Text>
            <Text className="font-hk600 text-muted text-footnote" maxFontSizeMultiplier={1.2}>
              minutes
            </Text>
          </View>
        </View>

        {/* the usual lengths, written round the outside, each one a tap */}
        {FOCUS_MARKS.map((v) => {
          const p = point(angleOf(v), LABEL_R, k)
          const active = v === shown
          return (
            <Pressable
              key={v}
              onPress={() => choose(v)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`${v} minutes`}
              accessibilityState={{ selected: active }}
              style={{
                position: 'absolute',
                left: p.x - 18,
                top: p.y - 12,
                width: 36,
                height: 24,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: active ? palette.accentSoft : 'transparent',
              }}
            >
              <Text
                className="font-hk700 text-caption"
                style={{ color: active ? palette.accent : palette.muted }}
                maxFontSizeMultiplier={1.2}
              >
                {v}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </GestureDetector>
  )
}
