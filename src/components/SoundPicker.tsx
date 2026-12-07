import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import Animated, { useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated'
import { SOUNDS, SOUND_ORDER } from '@/lib/sound'
import { SWEEP } from '@/lib/motion'
import { useColors, useLargeText } from '@/lib/theme'
import { SoundKind } from '@/lib/types'

const AnimatedPath = Animated.createAnimatedComponent(Path)

const POINTS = 72
const WAVE_H = 34

/** A seeded generator, so each sound draws the same line on every render and every phone. */
function seeded(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const normalise = (ys: number[]) => {
  const peak = Math.max(...ys.map(Math.abs)) || 1
  return ys.map((y) => y / peak)
}

/**
 * Noise built the way it's defined: sine waves at every frequency, each one
 * weaker by frequency to the power of half the slope. Pink is a slope of 1,
 * brown a slope of 2, which is why brown comes out as slow rolls and pink keeps
 * its fine grain. Brown's top partials are left off: they're too faint to hear
 * over the rest and only add fuzz at this size.
 */
function noise(slope: number, seed: number, partials: number) {
  const rand = seeded(seed)
  const parts = Array.from({ length: partials }, (_, i) => ({
    f: i + 1,
    phase: rand() * Math.PI * 2,
  }))
  return normalise(
    Array.from({ length: POINTS }, (_, i) =>
      parts.reduce(
        (sum, p) => sum + Math.sin((i / (POINTS - 1)) * p.f * Math.PI * 2 + p.phase) / p.f ** (slope / 2),
        0
      )
    )
  )
}

/**
 * What each sound looks like, drawn from what it is rather than decorated.
 * Waves are swells. Off is a flat line.
 */
const SHAPES: Record<SoundKind, number[]> = (() => {
  const pink = noise(1, 7, 22)
  const brown = noise(2, 23, 9)

  const waves = Array.from({ length: POINTS }, (_, i) => {
    const t = i / (POINTS - 1)
    // two swells, the second a little bigger, the way water comes in
    return Math.sin(t * Math.PI * 2 * 1.75 - 0.6) * (0.65 + 0.35 * t)
  })

  return { off: Array(POINTS).fill(0), pink, brown, waves }
})()

/** How far each line swings, out of half the height. */
const AMPLITUDE: Record<SoundKind, number> = { off: 0, pink: 0.75, brown: 0.95, waves: 0.85 }
/** Pink's texture is the point; the others read better smoothed. */
const SMOOTH: Record<SoundKind, boolean> = { off: false, pink: false, brown: true, waves: true }

function wavePath(kind: SoundKind, w: number) {
  const ys = SHAPES[kind]
  const mid = WAVE_H / 2
  const pts = ys.map((y, i) => ({
    x: 2 + (i / (POINTS - 1)) * (w - 4),
    y: mid - y * AMPLITUDE[kind] * (mid - 2),
  }))
  let length = 0
  for (let i = 1; i < pts.length; i++) {
    length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
  }
  if (!SMOOTH[kind]) {
    return { d: `M ${pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ')}`, length }
  }
  // through the midpoints, with each point as the control: smooth, and no overshoot
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2
    const my = (pts[i].y + pts[i + 1].y) / 2
    d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`
  }
  const last = pts[pts.length - 1]
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`
  return { d, length }
}

/**
 * The line, muted, with the accent drawn over it left to right when it's chosen.
 * Drawn once, on choosing: it doesn't play along with the sound, because
 * nothing in this app loops.
 */
function Wave({ kind, active }: { kind: SoundKind; active: boolean }) {
  const palette = useColors()
  const [w, setW] = useState(0)
  const drawn = useSharedValue(active ? 1 : 0)

  useEffect(() => {
    drawn.value = active ? withTiming(1, SWEEP) : 0
  }, [active, drawn])

  const { d, length } = w > 0 ? wavePath(kind, w) : { d: '', length: 0 }
  // a little spare, since the smoothed curve is shorter than the points it's drawn through
  const dash = length * 1.1 + 2
  const over = useAnimatedProps(() => ({ strokeDashoffset: dash * (1 - drawn.value) }))

  return (
    <View style={{ height: WAVE_H }} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}>
      {w > 0 && (
        <Svg width={w} height={WAVE_H}>
          <Path
            d={d}
            stroke={palette.muted}
            strokeOpacity={active ? 0.25 : 0.55}
            strokeWidth={kind === 'pink' ? 1.5 : 2}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={kind === 'off' ? '2 5' : undefined}
            fill="none"
          />
          {active && (
            <AnimatedPath
              d={d}
              stroke={palette.accent}
              strokeWidth={kind === 'pink' ? 1.75 : 2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={`${dash} ${dash}`}
              animatedProps={over}
              fill="none"
            />
          )}
        </Svg>
      )}
    </View>
  )
}

/**
 * The focus sounds as tiles, each showing the shape of its sound, two by two.
 * Stacked into one column at the accessibility text sizes.
 */
export default function SoundPicker({
  value,
  onChange,
}: {
  value: SoundKind
  onChange: (next: SoundKind) => void
}) {
  const palette = useColors()
  const large = useLargeText()

  return (
    <View
      className="flex-row flex-wrap"
      style={{ gap: 10 }}
      accessibilityRole="radiogroup"
      accessibilityLabel="Focus sound"
    >
      {SOUND_ORDER.map((k) => {
        const active = value === k
        const label = k === 'off' ? 'Off' : SOUNDS[k].label
        const blurb = k === 'off' ? 'Just quiet' : SOUNDS[k].blurb
        return (
          <Pressable
            key={k}
            onPress={() => onChange(k)}
            accessibilityRole="radio"
            accessibilityState={{ selected: active, checked: active }}
            accessibilityLabel={label}
            accessibilityHint={k === 'off' ? undefined : 'Plays a few seconds of it'}
            style={{
              flexBasis: large ? '100%' : '46%',
              flexGrow: 1,
              borderRadius: 16,
              borderWidth: 1.5,
              borderColor: active ? palette.accent : palette.soft,
              backgroundColor: active ? palette.accentSoft : palette.surface,
              paddingHorizontal: 12,
              paddingTop: 12,
              paddingBottom: 11,
            }}
          >
            <Wave kind={k} active={active} />
            <Text
              className="font-hk700 text-subhead mt-2"
              style={{ color: active ? palette.accent : palette.ink }}
              numberOfLines={1}
            >
              {label}
            </Text>
            <Text className="font-hk400 text-muted text-caption mt-0.5">
              {blurb}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}
