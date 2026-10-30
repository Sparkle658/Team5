import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

import {
  DECOR,
  REGIONS,
  SIDE_LABELS,
  SILHOUETTE,
  VIEW_H,
  VIEW_W,
} from './bodyChartData';

const COLORS = {
  body: '#E9EEF3',
  bodyStroke: '#C5CED8',
  decor: '#B8C2CD',
  region: '#94A3B8',
  selected: '#F97316',
};

const SHAPES = { rect: Rect, ellipse: Ellipse, circle: Circle, path: Path };

function Shape({ shape, ...style }) {
  const Comp = SHAPES[shape.type];
  return <Comp {...shape.props} {...style} />;
}

function BodyView({ view, selected, onToggle, width }) {
  const height = (width * VIEW_H) / VIEW_W;
  const regions = REGIONS.filter((r) => r.view === view);

  return (
    <View style={styles.view}>
      <View style={styles.sideLabels}>
        <Text style={styles.sideLabel}>{SIDE_LABELS[view].left}</Text>
        <Text style={styles.sideLabel}>{SIDE_LABELS[view].right}</Text>
      </View>

      <Svg width={width} height={height} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}>
        <G>
          {SILHOUETTE.map((s, i) => (
            <Shape key={`body-${i}`} shape={s} fill={COLORS.body} stroke={COLORS.bodyStroke} strokeWidth={1.5} />
          ))}
          {DECOR[view].map((s, i) => (
            <Shape key={`decor-${i}`} shape={s} fill="none" stroke={COLORS.decor} strokeWidth={1.2} />
          ))}
          {regions.map((r) => {
            const isOn = selected.includes(r.id);
            return (
              <Shape
                key={`${view}-${r.id}`}
                shape={r.shape}
                fill={isOn ? COLORS.selected : COLORS.region}
                fillOpacity={isOn ? 0.85 : 0.18}
                stroke={isOn ? COLORS.selected : COLORS.region}
                strokeWidth={1.2}
                onPress={() => onToggle(r.id)}
              />
            );
          })}
        </G>
      </Svg>

      <Text style={styles.caption}>{view === 'front' ? '앞면' : '뒷면'}</Text>
    </View>
  );
}

/**
 * 앞면·뒷면 통증 부위 그림
 * @param selected 선택된 부위 id 배열 (예: ['shoulder_front_L', 'trapezius_R'])
 * @param onToggle 부위를 눌렀을 때 호출 (id를 넘겨줌)
 * @param width    전체 너비 (두 그림이 반씩 나눠 씀)
 */
export default function BodyChart({ selected = [], onToggle = () => {}, width = 320 }) {
  const each = (width - 16) / 2;
  return (
    <View style={styles.row}>
      <BodyView view="front" selected={selected} onToggle={onToggle} width={each} />
      <BodyView view="back" selected={selected} onToggle={onToggle} width={each} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  view: { alignItems: 'center' },
  sideLabels: { flexDirection: 'row', justifyContent: 'space-between', alignSelf: 'stretch', paddingHorizontal: 4 },
  sideLabel: { fontSize: 11, color: '#64748B' },
  caption: { marginTop: 4, fontSize: 13, fontWeight: '600', color: '#334155' },
});
