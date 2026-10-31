import { StyleSheet, Text, View } from 'react-native'
import { theme } from './theme'
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg'

import { DECOR, REGIONS, SIDE_LABELS, SILHOUETTE, VIEW_H, VIEW_W } from './body-chart-data'

const colors = {
  body: theme.body.fill,
  bodyStroke: theme.body.outline,
  decor: theme.body.detail,
  region: theme.body.region,
  selected: theme.data.pain.location,
  label: theme.text.secondary,
  caption: theme.text.primary,
}

const SHAPES = { rect: Rect, ellipse: Ellipse, circle: Circle, path: Path }

function Shape({ shape, ...style }) {
  const Comp = SHAPES[shape.type]
  return <Comp {...shape.props} {...style} />
}

function BodyView({ view, selected, onToggle, width }) {
  const height = (width * VIEW_H) / VIEW_W
  const regions = REGIONS.filter((r) => r.view === view)

  return (
    <View style={s.view}>
      <View style={[s.sideLabels, { width }]}>
        <Text style={s.sideLabel}>{SIDE_LABELS[view].left}</Text>
        <Text style={s.sideLabel}>{SIDE_LABELS[view].right}</Text>
      </View>
      <Svg width={width} height={height} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}>
        <G>
          {SILHOUETTE.map((shape, i) => (
            <Shape key={`body-${i}`} shape={shape} fill={colors.body} stroke={colors.bodyStroke} strokeWidth={1.5} />
          ))}
          {DECOR[view].map((shape, i) => (
            <Shape key={`decor-${i}`} shape={shape} fill="none" stroke={colors.decor} strokeWidth={1.2} />
          ))}
          {regions.map((r) => {
            const on = selected.includes(r.id)
            return (
              <Shape
                key={`${view}-${r.id}`}
                shape={r.shape}
                fill={on ? colors.selected : colors.region}
                fillOpacity={on ? 0.85 : 0.18}
                stroke={on ? colors.selected : colors.region}
                strokeWidth={1.2}
                onPress={() => onToggle(r.id)}
              />
            )
          })}
        </G>
      </Svg>
      <Text style={s.caption}>{view === 'front' ? '앞면' : '뒷면'}</Text>
    </View>
  )
}

// 앞면·뒷면 통증 부위 그림. selected: 선택된 부위 id 배열, onToggle: 부위를 누르면 id를 넘겨줌
/** @param {{ selected?: string[], onToggle?: (id: string) => void, width?: number }} props */
export default function BodyChart({ selected = [], onToggle = () => {}, width = 320 }) {
  const each = Math.max(0, (width - 16) / 2)
  return (
    <View style={s.row}>
      <BodyView view="front" selected={selected} onToggle={onToggle} width={each} />
      <BodyView view="back" selected={selected} onToggle={onToggle} width={each} />
    </View>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  view: { alignItems: 'center' },
  sideLabels: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: theme.space[4] },
  sideLabel: { fontSize: theme.fontSize[11], color: colors.label },
  caption: { marginTop: theme.space[4], fontSize: theme.fontSize[13], fontWeight: theme.fontWeight[600], color: colors.caption },
})
