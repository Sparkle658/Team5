import { createContext, useContext, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import Slider from '@react-native-community/slider'
import Svg, { Circle, Line, Polyline } from 'react-native-svg'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  ChevronRight,
  CircleHelp,
  FileDown,
  HeartPulse,
  History,
  Info,
  Play,
  RotateCcw,
  ShieldCheck,
  Settings,
  Target,
  Video,
  X,
} from 'lucide-react-native'
import CameraRecorder from './camera-recorder'
import { CaptureInstructions } from './components/CaptureInstructions'
import { FramingGuide } from './components/FramingGuide'
import { MovementTiming } from './components/MovementTiming'
import { armMetricKey, metricLabel, formatMetric, isMarkerFree, shownMetricKeys } from './lib/measurement-display'
import * as DocumentPicker from 'expo-document-picker'
import { CapturePreview } from './components/CapturePreview'
import { useCaptureAnalysis } from './lib/useCaptureAnalysis'
import { captureBlockers, qualityReason } from './lib/quality-labels'
import { facingForSide, isFrontView } from './lib/capture-protocol'
import { deviceSummary, deviceWarning, summarizeRoll } from './lib/device-level'
import { useDraft } from './lib/draft'
import { useAuth } from './lib/auth'
import { AccountScreen } from './components/AccountScreens'
import { useRecordSubmission } from './lib/useRecordSubmission'
import { useSessionData, useMovementCatalog } from './lib/useSessionData'
import { errorMessage, getSession, mediaUrl, query, shareDownload } from './lib/api'
import { analysisLabel, comparableRecords, durationLabel, measurement, metricValue, movementLabel, previousComparable, recordDate, recordTime, weekCount } from './lib/session-data'
import BodyChart from './body-chart'
import { theme, painTone } from './theme'
import { GROUP_LABELS, regionLabel, selectedGroups } from './body-chart-data'

const tones = theme.metric
const AccountMenuContext = createContext(() => {})

function MetricPill({ label, value, tone = 'brand' }) {
  const palette = ['—', '측정 불가', '미입력'].includes(value) ? tones.neutral : tones[tone]
  return (
    <View style={[s.pill, { backgroundColor: palette.bg }]}>
      <Text style={[s.pillLabel, { color: palette.fg }]}>{label.toUpperCase()}</Text>
      <Text style={[s.pillValue, { color: palette.fg }]}>{value}</Text>
    </View>
  )
}

function Header({ title, subtitle, onHelp, onBack, right }) {
  const { user } = useAuth()
  const openAccount = useContext(AccountMenuContext)
  return (
    <View style={s.header}>
      {onBack && (
        <Pressable accessibilityLabel="뒤로 가기" onPress={onBack} style={[s.iconButton, { marginRight: theme.space[12] }]}>
          <ArrowLeft size={18} color={theme.text.primary} />
        </Pressable>
      )}
      <View style={s.flex1}>
        <Pressable accessibilityRole="button" accessibilityLabel="내 계정 열기" onPress={openAccount} hitSlop={8}><Text style={s.brand}>{user?.nickname}</Text></Pressable>
        <Text style={s.title}>{title}</Text>
        <Text style={s.subtitle}>{subtitle}</Text>
      </View>
      {onHelp && (
        <Pressable accessibilityLabel="도움말 열기" onPress={onHelp} style={[s.iconButton, s.shadowSm]}>
          <CircleHelp size={19} color={theme.text.secondary} />
        </Pressable>
      )}
      {right}
    </View>
  )
}

function Chip({ label, active, onPress, activeStyle, icon, disabled = false }) {
  return (
    <Pressable disabled={disabled} onPress={onPress} style={[s.chip, active && activeStyle.box, disabled && { opacity: 0.4 }]}>
      {icon}
      <Text style={[s.chipText, active && activeStyle.text]}>{label}</Text>
    </Pressable>
  )
}

const chartMetrics = {
  shoulder: { key: 'arm_trunk_angle_deg', label: '팔 각도', unit: '°', color: theme.data.trend.arm,
    description: '같은 촬영 조건에서 측정한 팔–몸통 각도예요. 값이 없으면 선을 연결하지 않아요.' },
  tilt: { key: 'trunk_tilt_deg', label: '몸통', unit: '°', color: theme.data.trend.trunk,
    description: '팔 최대 거상 시점의 몸통 전체 기울기예요. 흉추 후만각이 아니에요.' },
  head: { key: 'head_trunk_angle_deg', label: '머리–몸통', unit: '°', color: theme.data.trend.trunk,
    description: '팔 최대 거상 시점의 머리–몸통 상대 기울기예요. 귀가 보이지 않으면 측정 불가예요.' },
  pain: { key: 'pain', label: '통증', unit: '점', color: theme.data.trend.pain,
    description: '사용자가 입력한 동작 중 어깨 통증이에요. 미입력과 0점은 달라요.' },
}
const metricNames = {
  arm_trunk_angle_deg: '팔–몸통 각도', trunk_tilt_deg: '몸통 전체 기울기', head_trunk_angle_deg: '머리–몸통 상대 기울기',
  arm_elevation_deg: '팔 거상각 · 화면 수직 기준', elbow_angle_deg: '팔꿈치 각도', shoulder_rise_ratio: '어깨 상승 · 기준 표식 간격 대비',
}

// Metrics listed in a saved record: what was measured, plus the expected ones for its reference mode.
function recordMetricKeys(record) {
  const expected = isMarkerFree(record.analysis, record.setup.reference_mode)
    ? ['arm_elevation_deg', 'elbow_angle_deg'] : ['arm_trunk_angle_deg', 'trunk_tilt_deg', 'head_trunk_angle_deg']
  const keys = Object.keys(metricNames).filter(key => record.analysis?.result?.metrics[key] || expected.includes(key))
  return shownMetricKeys(keys, record.analysis, record.setup.reference_mode)
}

function chartMetricsFor(record) {
  if (armMetricKey(record) === 'arm_elevation_deg') return { ...chartMetrics,
    shoulder: { ...chartMetrics.shoulder, key: 'arm_elevation_deg', label: '팔·수직', description: '화면 수직 기준 팔 거상각이에요. 몸통 기울기도 포함되며 흉곽 상대각과는 비교하지 않아요.' },
    tilt: { ...chartMetrics.tilt, description: '이 촬영은 표식이 없어 흉곽 기울기를 계산하지 않아요.' },
    head: { ...chartMetrics.head, description: '이 촬영은 표식이 없어 머리–흉곽 상대 기울기를 계산하지 않아요.' },
  }
  if (record?.analysis?.result?.versions.metric === 'upper-body-2d-v2') return { ...chartMetrics,
    shoulder: { ...chartMetrics.shoulder, label: '팔·표식', description: '흉곽 표면의 표식축에 대한 팔 각도예요. 해부학적 견관절 각도가 아니에요.' },
    tilt: { ...chartMetrics.tilt, description: '팔 상대각 최대 시점의 흉곽 표식축 기울기예요. 척추 굽음각이 아니에요.' },
    head: { ...chartMetrics.head, description: '팔 상대각 최대 시점의 머리–흉곽 표식축 기울기예요. 경추 각도가 아니에요.' },
  }
  return chartMetrics
}

function DataNotice({ source }) {
  if (source.error) return <View style={s.tip}>
    <View style={s.flex1}><Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{source.error}</Text>
      {source.loaded && <Text style={s.cardSub}>마지막으로 불러온 기록을 표시하고 있어요.</Text>}
      <Pressable onPress={source.refresh}><Text style={[s.linkText, { marginTop: theme.space[8] }]}>다시 불러오기</Text></Pressable>
    </View>
  </View>
  if (!source.loaded) return <View style={s.row12}><ActivityIndicator color={theme.action.primary} /><Text style={s.cardSub}>기록을 불러오는 중이에요.</Text></View>
  return null
}

const CHART_HEIGHT = 160
const CHART_PAD = 8
const Y_AXIS_WIDTH = 36

function TrendChart({ records, showNote }) {
  const [metricKey, setMetricKey] = useState('shoulder')
  const [selectedId, setSelectedId] = useState(null)
  const [width, setWidth] = useState(0)
  const points = records.slice(0, 10).reverse()
  const availableMetrics = chartMetricsFor(records[0])
  const m = availableMetrics[metricKey]
  const selected = points.find(item => item.id === selectedId) ?? points[points.length - 1]
  const values = points.map(item => metricValue(item, m.key)).filter(value => value !== null)
  const minimum = metricKey === 'pain' ? 0 : values.length ? Math.floor(Math.min(...values) / 10) * 10 - 5 : 0
  const maximum = metricKey === 'pain' ? 10 : values.length ? Math.ceil(Math.max(...values) / 10) * 10 + 5 : 10
  const ticks = Array.from({ length: 5 }, (_, i) => minimum + (maximum - minimum) * i / 4)
  const firstTime = points.length ? new Date(points[0].captured_at).getTime() : 0
  const lastTime = points.length ? new Date(points[points.length - 1].captured_at).getTime() : 0
  const x = item => firstTime === lastTime ? width / 2 : CHART_PAD + (new Date(item.captured_at).getTime() - firstTime) / (lastTime - firstTime) * Math.max(0, width - CHART_PAD * 2)
  const y = value => CHART_PAD + (1 - (value - minimum) / (maximum - minimum)) * (CHART_HEIGHT - CHART_PAD * 2)
  const segments = [[]]
  points.forEach(item => {
    const value = metricValue(item, m.key)
    if (value === null) segments.push([])
    else segments[segments.length - 1].push(`${x(item)},${y(value)}`)
  })
  return <View style={{ marginTop: theme.space[16] }}>
    <View style={s.segment}>{Object.entries(availableMetrics).map(([key, item]) => <Pressable key={key} onPress={() => setMetricKey(key)} style={[s.segmentItem, key === metricKey && s.segmentItemActive]}>
      <Text style={[s.segmentText, key === metricKey && s.segmentTextActive]}>{item.label}</Text>
    </Pressable>)}</View>
    {!points.length ? <Text style={[s.cardSub, { marginTop: theme.space[16] }]}>저장된 기록이 생기면 추이를 표시해요.</Text> : <>
      <View style={s.readout}><Text style={s.readoutDate}>{recordDate(selected.captured_at, true)} {recordTime(selected.captured_at)}</Text>
        <Text style={[s.readoutValue, { color: metricValue(selected, m.key) === null ? theme.text.secondary : m.color }]}>{measurement(metricValue(selected, m.key), m.unit, metricKey === 'pain' ? '미입력' : '측정 불가')}</Text>
      </View>
      {!values.length ? <Text style={s.cardSub}>이 기간에 표시할 {m.label} 값이 없어요.</Text> : <View style={s.chartArea}>
        <View style={s.yAxis}>{ticks.map(tick => <Text key={tick} style={[s.yTick, { top: y(tick) - 7 }]}>{Number(tick.toFixed(1))}{m.unit}</Text>)}</View>
        <View style={s.flex1} onLayout={e => setWidth(e.nativeEvent.layout.width)}>{width > 0 && <>
          <Svg width={width} height={CHART_HEIGHT}>
            {ticks.map(tick => <Line key={tick} x1={0} x2={width} y1={y(tick)} y2={y(tick)} stroke={theme.border.divider} strokeDasharray="4 4" />)}
            <Line x1={x(selected)} x2={x(selected)} y1={0} y2={CHART_HEIGHT} stroke={theme.border.divider} />
            {segments.filter(segment => segment.length > 1).map((segment, index) => <Polyline key={index} points={segment.join(' ')} fill="none" stroke={m.color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />)}
            {points.map(item => { const value = metricValue(item, m.key); return value === null ? null : <Circle key={item.id} cx={x(item)} cy={y(value)} r={item.id === selected.id ? 5 : 3} fill={item.id === selected.id ? m.color : theme.surface.card} stroke={m.color} strokeWidth={2} /> })}
          </Svg>
          {points.map(item => <Pressable key={item.id} accessibilityLabel={`${recordDate(item.captured_at)} ${recordTime(item.captured_at)} ${m.label} ${measurement(metricValue(item, m.key), m.unit)}`} onPress={() => setSelectedId(item.id)} style={[s.chartHit, { left: Math.max(0, x(item) - 12), width: 24 }]} />)}
        </>}</View>
      </View>}
      <View style={[s.rowBetween, { marginTop: theme.space[4] }]}><Text style={s.tinyMuted}>{recordDate(points[0].captured_at, true)}</Text><Text style={s.tinyMuted}>{recordDate(points[points.length - 1].captured_at, true)}</Text></View>
    </>}
    {showNote && <Text style={s.chartNote}>{m.description} 가로축은 실제 기록 시각이며, 조건·버전이 다른 기록은 연결하지 않아요.</Text>}
  </View>
}

function formatDelta(delta, unit) {
  if (!Number.isFinite(delta)) return '비교 불가'
  const value = Number(delta.toFixed(unit === '°' ? 1 : 0))
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}${unit}`
}

function ComparisonRow({ metricKey, from, to, last, metric }) {
  const m = metric || chartMetrics[metricKey]
  const comparable = from !== null && to !== null
  return <View style={[s.compareRow, !last && s.compareDivider]}>
    <View style={s.rowBetween}><Text style={s.compareName}>{m.label}</Text>
      <Text style={s.compareValues}>{measurement(from, m.unit, '—')} → {measurement(to, m.unit, '—')}  <Text style={s.compareDelta}>{comparable ? formatDelta(to - from, m.unit) : '비교 불가'}</Text></Text>
    </View>
    <View style={[s.rowBetween, { marginTop: theme.space[6] }]}>
      <Text style={s.compareDirection}>{comparable ? '관찰된 수치 차이' : '양쪽 기록에 값이 있어야 비교해요'}</Text>
      <Text style={[s.comparisonBadge, s.comparisonNeutral]}>{metricKey === 'pain' ? '사용자 보고' : '오차 검증 전'}</Text>
    </View>
  </View>
}

function greeting(hour = new Date().getHours()) {
  if (hour >= 5 && hour < 11) return '좋은 아침이에요'
  if (hour >= 11 && hour < 17) return '좋은 점심이에요'
  if (hour >= 17 && hour < 21) return '좋은 저녁이에요'
  return '좋은 밤이에요'
}

function Dashboard({ source, catalog, onRecord }) {
  const [showInfo, setShowInfo] = useState(false)
  const [showComparisonInfo, setShowComparisonInfo] = useState(false)
  const records = source.items
  const latest = records[0]
  const group = comparableRecords(records)
  const first = group[group.length - 1]
  const last = group[0]
  const pain = metricValue(latest, 'pain')
  return <View>
    <Header title={greeting()} />
    <View style={s.main}>
      <DataNotice source={source} />
      <View style={s.row8}>
        <MetricPill label="최근 동작 중 통증" value={pain === null ? '미입력' : `${pain} / 10`} tone="pain" />
        <MetricPill label={armMetricKey(latest) === 'arm_elevation_deg' ? '최근 팔 각도 · 수직 기준' : '최근 팔–몸통 각도'} value={measurement(metricValue(latest, armMetricKey(latest)))} />
        <MetricPill label="기록 횟수" value={source.loaded ? `이번 주 ${weekCount(records)}회` : '—'} tone="neutral" />
      </View>
      <View style={[s.card, s.shadowSoft]}>
        <View style={s.rowBetween}><View style={s.flex1}>
          <Text style={s.cardTitle}>기간별 움직임 변화</Text>
          <Text style={s.cardSub}>{group.length ? `${movementLabel(last.movement_id, catalog)} · ${last.setup.side === 'left' ? '왼팔' : '오른팔'} · 같은 조건 최근 ${Math.min(10, group.length)}개 기록` : '실제 저장한 기록으로 표시해요'}</Text>
        </View><Pressable accessibilityLabel="차트 정보" accessibilityState={{ expanded: showInfo }} onPress={() => setShowInfo(v => !v)} hitSlop={8} style={s.infoButton}><Info size={16} color={showInfo ? theme.action.primary : theme.text.secondary} /></Pressable></View>
        <TrendChart records={group} showNote={showInfo} />
        {records.length > group.length && <Text style={s.cardSub}>조건·분석 상태·버전이 다른 {records.length - group.length}개 기록은 이 추이에서 제외했어요.</Text>}
        {source.loaded && !records.length && <Pressable onPress={onRecord} style={[s.primaryButton, { marginTop: theme.space[16] }]}><Text style={s.primaryButtonText}>첫 기록 남기기</Text></Pressable>}
      </View>
      <View style={s.darkCard}>
        <View style={s.rowBetween}><View style={s.flex1}><Text style={s.darkEyebrow}>기간 비교</Text>
          <Text style={s.darkTitle}>{group.length > 1 ? `${recordDate(first.captured_at, true)} → ${recordDate(last.captured_at, true)}` : '같은 조건의 기록을 더 남겨 주세요'}</Text>
        </View><Pressable accessibilityLabel="기간 비교 정보" accessibilityState={{ expanded: showComparisonInfo }} onPress={() => setShowComparisonInfo(v => !v)} hitSlop={8} style={[s.infoButton, s.infoButtonDark]}><Info size={16} color={showComparisonInfo ? theme.action.onDark : theme.text.onDarkMuted} /></Pressable></View>
        {group.length > 1 && <View style={{ marginTop: theme.space[12] }}>{Object.entries(chartMetricsFor(last)).map(([key, metric], index, entries) => <ComparisonRow key={key} metricKey={key} metric={metric} from={metricValue(first, metric.key)} to={metricValue(last, metric.key)} last={index === entries.length - 1} />)}</View>}
        {showComparisonInfo && <Text style={s.comparisonNote}>같은 참여자·동작·측정 팔·촬영 조건·분석 버전의 첫 기록과 최근 기록을 비교해요. 수치 차이는 치료 효과나 측정 오차를 넘는 변화로 판정하지 않아요.</Text>}
      </View>
    </View>
  </View>
}

function CaptureGuidePreview({ facing, referenceMode, front, side }) {
  return <View style={s.camera}>
    <View style={s.cameraGlow} /><View style={{ height: '100%', aspectRatio: 9 / 16, alignSelf: 'center' }}><FramingGuide facing={facing} referenceMode={referenceMode} view={front ? 'front' : 'side'} side={side} /></View>
    <View style={s.cameraCaption}><Text style={s.cameraCaptionText}>촬영 위치 안내 · 관절 인식 결과가 아니에요</Text></View>
  </View>
}

// 기록하기 단계별 도움말
const helpContent = {
  1: {
    title: '촬영 준비하기',
    steps: [
      ['01', '휴대폰 놓기', '후면 기본 카메라를 세로로 놓고 렌즈 중심을 어깨 높이에 수평으로 고정해 주세요. 약 2m부터 거리를 조절하고 촬영 중에는 위치와 줌을 바꾸지 마세요.'],
      ['02', '상체와 팔 전체 담기', '측정 팔이 카메라 가까운 정측면으로 서세요. 머리·귀·어깨·팔꿈치·손목·아래쪽 갈비뼈와 머리 위까지 움직이는 팔이 화면 안에 있어야 해요. 골반과 다리는 필요하지 않아요.'],
      ['03', '자연스럽게 움직이기', '10초 준비 후 녹화가 시작돼요. 첫 3초는 평소 자세로 정지한 뒤 약 2초 올리고 2초 내리기를 5회 목표로 하세요. 등을 일부러 펴거나 휴대폰을 보려고 목을 돌리지 마세요. 불편하면 중단하세요.'],
    ],
  },
  2: {
    title: '촬영 결과 보는 법',
    steps: [
      ['01', '분석 상태 확인하기', '업로드 후 맥의 분석 작업자가 처리해요. 대기 중이면 작업자가 실행 중인지 확인해 주세요.'],
      ['02', '촬영 영상 확인하기', '실제 촬영 영상을 재생해 잘린 부위가 있는지 확인해 주세요. 미리보기에는 추정 관절을 표시하지 않아요.'],
      ['03', '측정 결과 읽기', '표식 없이 측정한 팔 각도는 화면 수직 기준이에요. 흉곽 상대각은 표식 두 개가 보일 때만 계산해요. 유효 분석 구간은 계산 가능한 시간 비율이며 정확도나 통증 위험 확률이 아니에요.'],
    ],
  },
  3: {
    title: '몸 상태 기록하기',
    steps: [
      ['01', '아픈 부위 고르기', '그림에서 아픈 곳을 모두 눌러 주세요. 아픈 곳이 없으면 비워 두고 저장하면 돼요.'],
      ['02', '통증 강도 입력하기', '부위별로 0(통증 없음)부터 10(극심한 통증)까지 오늘 느낀 정도를 골라 주세요.'],
      ['03', '상황과 관리 남기기', '아팠던 상황과 최근 한 운동·치료를 해당하는 만큼 골라 주세요. 메모는 선택이에요.'],
    ],
  },
}

function HelpModal({ visible, step, onClose }) {
  const help = helpContent[step]
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.modalBackdrop}>
        <View style={s.modalCard}>
          <View style={s.rowBetween}>
            <View>
              <Text style={s.modalEyebrow}>도움말</Text>
              <Text style={s.modalTitle}>{help.title}</Text>
            </View>
            <Pressable onPress={onClose} accessibilityLabel="안내 닫기" style={s.modalClose}>
              <X size={18} color={theme.text.secondary} />
            </Pressable>
          </View>
          <View style={{ marginTop: theme.space[20], gap: theme.space[16] }}>
            {help.steps.map(([number, title, text]) => (
              <View key={number} style={s.row12}>
                <View style={s.stepNumber}><Text style={s.stepNumberText}>{number}</Text></View>
                <View style={s.flex1}>
                  <Text style={s.stepTitle}>{title}</Text>
                  <Text style={s.stepText}>{text}</Text>
                </View>
              </View>
            ))}
          </View>
          <Pressable onPress={onClose} style={[s.primaryButton, { marginTop: theme.space[24] }]}>
            <Text style={s.primaryButtonText}>확인했어요</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

function Stepper({ step }) {
  return (
    <View style={s.stepper}>
      {[1, 2, 3].map((item) => (
        <View key={item} style={s.stepperItem}>
          <View style={[s.stepperCircle, { backgroundColor: item <= step ? theme.action.primary : theme.surface.muted }]}>
            {item < step
              ? <Check size={14} color={theme.text.onDark} />
              : <Text style={[s.stepperText, { color: item <= step ? theme.surface.card : theme.text.secondary }]}>{item}</Text>}
          </View>
          <View style={[s.stepperBar, { backgroundColor: item < step ? theme.action.primary : theme.surface.muted }]} />
        </View>
      ))}
    </View>
  )
}

const situationOptions = ['팔을 들 때', '오래 앉은 뒤', '자고 일어나서', '운동 중', '컴퓨터 작업 중']
const treatmentOptions = ['스트레칭', '근력 운동', '물리치료', '진통제 복용', '휴식']

const selectedSolid = { box: { borderColor: theme.action.primary, backgroundColor: theme.action.primary }, text: { color: theme.text.onDark } }
const selectedSoft = { box: { borderColor: theme.action.primary, backgroundColor: theme.action.soft }, text: { color: theme.action.onSoft } }

function PainInput({ label, value, onChange, disabled = false }) {
  return <View style={{ marginTop: theme.space[12] }}>
    <View style={s.rowBetween}><Text style={s.metricLabel}>{label}</Text><Text style={[s.painValue, value == null && { color: theme.text.secondary }]}>{value == null ? '미입력' : value}<Text style={s.painUnit}>{value == null ? '' : ' / 10'}</Text></Text></View>
    <View style={[s.wrap, { marginTop: theme.space[8] }]}>
      <Chip label="입력하기" active={value != null} onPress={() => onChange(value ?? 0)} disabled={disabled} activeStyle={selectedSoft} />
      <Chip label="미입력" active={value == null} onPress={() => onChange(null)} disabled={disabled} activeStyle={selectedSoft} />
    </View>
    {value != null && <Slider accessibilityLabel={`${label} 0에서 10`} style={{ marginTop: theme.space[4], height: 40 }} disabled={disabled} minimumValue={0} maximumValue={10} step={1} value={value} onValueChange={onChange} minimumTrackTintColor={theme.data.pain.control} maximumTrackTintColor={theme.border.divider} thumbTintColor={theme.data.pain.control} />}
    <View style={s.rowBetween}><Text style={s.tinyMuted}>0 통증 없음</Text><Text style={s.tinyMuted}>10 극심한 통증</Text></View>
  </View>
}

function RecordFlow({ onSaved, onBack, catalogState }) {
  const { draft, ready, storageError, update } = useDraft()
  const step = draft.pendingSave ? 3 : draft.step
  const setStep = value => update({ step: value })
  const [movementId, setMovementId] = useState(draft.pendingSave?.movement_id ?? draft.setup.movement_id ?? 'shoulder_flexion')
  const front = isFrontView(movementId)
  const movement = movementLabel(movementId, catalogState.catalog)
  const [showHelp, setShowHelp] = useState(!draft.pendingSave && draft.step === 1)
  const symptoms = draft.symptoms
  const painRegions = symptoms.pain_regions
  const groupPain = symptoms.group_pain
  const situations = symptoms.situations
  const treatments = symptoms.treatments
  const setSymptom = (key, value) => update(current => ({ symptoms: { ...current.symptoms, [key]: typeof value === 'function' ? value(current.symptoms[key]) : value } }))
  const setPainRegions = regions => update(current => ({ symptoms: {
    ...current.symptoms, pain_regions: regions,
    group_pain: Object.fromEntries(Object.entries(current.symptoms.group_pain).filter(([key]) => selectedGroups(regions).includes(key))),
  } }))
  const setGroupPain = value => setSymptom('group_pain', value)
  const setSituations = value => setSymptom('situations', value)
  const setTreatments = value => setSymptom('treatments', value)
  const [chartWidth, setChartWidth] = useState(0)
  const painGroups = selectedGroups(painRegions)
  const [cameraOpen, setCameraOpen] = useState(false)
  const recording = useCaptureAnalysis(!!draft.pendingSave, ready ? draft : null)
  const submission = useRecordSubmission(recording, onSaved)
  const inputLocked = !ready || !recording.ready || submission.saving || !!draft.pendingSave
  const side = draft.setup.side
  const facing = draft.setup.facing_direction
  const referenceMode = draft.setup.reference_mode || 'none'
  const setSetup = change => update(current => ({ setup: { ...current.setup, ...change } }))
  // Choosing the arm also fixes the facing direction; only gallery videos may override it.
  const setSide = value => setSetup({ side: value, facing_direction: facingForSide(value) })
  const setFacing = value => setSetup({ facing_direction: value })
  const facingMismatch = facing !== facingForSide(side)
  // The movement decides the camera view; front-view abduction never uses thorax markers.
  const selectMovement = id => {
    setMovementId(id)
    setSetup({ movement_id: id, ...(isFrontView(id) ? { reference_mode: 'none' } : {}) })
  }
  const captureSetup = { ...draft.setup, movement_id: movementId }
  const [showFacingOverride, setShowFacingOverride] = useState(facingMismatch)
  const [choosing, setChoosing] = useState(false)
  const pickerOpen = useRef(false)
  const [interrupted, setInterrupted] = useState(false)
  const capture = recording.capture
  // A side-view video cannot be re-analysed as front-view abduction, or the reverse.
  const movementChanged = !!capture && (capture.setup.movement_id ?? 'shoulder_flexion') !== movementId
  const analysis = capture?.analysis
  const metrics = analysis?.status === 'completed' ? analysis.result?.metrics : null
  const metricItems = shownMetricKeys(Object.keys(metricNames).filter(key => metrics?.[key]), analysis, capture?.setup.reference_mode || referenceMode)
  const markerFree = metrics ? !!metrics.arm_elevation_deg && analysis.result.reference_mode !== 'aruco_pair' : (capture?.setup.reference_mode || referenceMode) === 'none'
  const summaryKeys = markerFree ? ['arm_elevation_deg', 'elbow_angle_deg'] : ['arm_trunk_angle_deg', 'trunk_tilt_deg', 'head_trunk_angle_deg']
  // Only the fixable causes behind metrics that are not fully usable; the full reason list stays in the record detail.
  const blockers = metrics ? captureBlockers(metricItems.filter(key => metrics[key].quality.status !== 'available').flatMap(key => metrics[key].quality.reasons), { markerFree }).slice(0, 2) : []
  const pending = analysis && ['queued', 'processing'].includes(analysis.status)
  const blocked = !ready || !recording.ready || recording.busy || choosing || inputLocked
  const statusText = recording.busy
    ? ({ preparing: '촬영 파일 보관 중', uploading: `업로드 중 ${recording.progress}%`, validating: '전송 완료 · 영상 검증 중', requesting: '분석 요청 중' }[recording.phase] || '처리 중')
    : analysis?.status === 'queued' ? '분석 대기 중'
    : analysis?.status === 'processing' ? `움직임 분석 중 ${Math.round(analysis.progress * 100)}%`
    : analysis?.status === 'completed' ? '분석 완료 · 오차 검증 전'
    : analysis?.status === 'failed' ? '분석 실패' : '분석 전'
  useEffect(() => {
    if (ready && recording.ready && capture && !draft.pendingSave && draft.captureFileRequestId !== capture.file.requestId) {
      update({ setup: capture.setup, capturedAt: capture.file.capturedAt, captureFileRequestId: capture.file.requestId })
    }
  }, [ready, recording.ready, capture?.file.requestId])
  const openCamera = () => {
    if (blocked) return
    // New recordings always use the measured-arm-toward-camera direction.
    if (facingMismatch) setFacing(facingForSide(side))
    setShowFacingOverride(false)
    setShowHelp(false)
    setCameraOpen(true)
  }
  // Level and stability come from the phone's motion sensor; the view check from the camera checklist.
  const handleRecorded = (uri, wasInterrupted = false, device = summarizeRoll([])) => {
    setCameraOpen(false)
    setInterrupted(wasInterrupted)
    setStep(2)
    void recording.select({ uri, name: `capture-${Date.now()}.${uri.toLowerCase().endsWith('.mov') ? 'mov' : 'mp4'}` }, side, facing, !wasInterrupted, { ...captureSetup, ...device })
  }
  const pickVideo = async () => {
    if (blocked || pickerOpen.current) return
    pickerOpen.current = true
    setChoosing(true)
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'video/*', multiple: false, copyToCacheDirectory: true })
      if (!result.canceled) {
        setInterrupted(false)
        setShowHelp(false)
        setStep(2)
        // Gallery files carry no sensor data or in-app checklist.
        await recording.select(result.assets[0], side, facing, true, { ...captureSetup, ...summarizeRoll([]), side_view_confirmed: false })
      }
    } catch (error) {
      Alert.alert('영상 선택', error instanceof Error ? error.message : '영상을 선택하지 못했어요.')
    } finally {
      pickerOpen.current = false
      setChoosing(false)
    }
  }
  const toggle = (value, values, setValues) =>
    setValues(values.includes(value) ? values.filter((item) => item !== value) : [...values, value])

  return (
    <View>
      <Header
        title={step === 1 ? '움직임 기록하기' : step === 2 ? '촬영 결과 확인' : '오늘 몸 상태는 어떤가요?'}
        subtitle={step === 1 ? '영상과 몸 상태를 기록해 주세요.' : step === 2 ? '촬영한 영상의 실제 분석 결과를 확인해요.' : '증상을 입력하면 오늘 기록이 완료돼요.'}
        onHelp={() => setShowHelp(true)}
        onBack={submission.saving || recording.busy ? undefined : onBack}
      />
      <Stepper step={step} />
      <View style={[s.main, { gap: theme.space[20], paddingTop: theme.space[16] }]}>
        {!!storageError && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{storageError}</Text>}
        {!!submission.error && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{submission.error}</Text>}
        {draft.pendingSave && <Text style={s.chartNote}>저장 요청의 내용을 보존했어요. 아래 버튼으로 같은 기록의 저장 결과를 다시 확인할 수 있어요.</Text>}

        {step === 1 && (
          <>
            <View>
              <Text style={s.sectionLabel}>기록 시각</Text>
              <TextInput accessibilityLabel="시간대를 포함한 기록 시각" value={draft.capturedAt} editable={!blocked} autoCapitalize="none" onChangeText={capturedAt => update({ capturedAt })} style={[s.notes, { minHeight: 48 }]} />
              <Text style={s.cardSub}>기본값은 이번 기록·영상 선택 시각이에요. 과거 영상이면 촬영 시각과 시간대를 직접 입력해 주세요.</Text>
            </View>
            <View>
              <Text style={s.sectionLabel}>동작 선택</Text>
              {!!catalogState.error && <><Text style={[s.cardSub, { color: theme.feedback.error.color }]}>{catalogState.error}</Text><Pressable onPress={catalogState.refresh}><Text style={s.linkText}>동작 안내 다시 불러오기</Text></Pressable></>}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.space[8] }}>
                {catalogState.catalog?.movements.map(item => (
                  <Chip key={item.id} label={item.enabled ? item.name : `${item.name} · 준비 중`} active={movementId === item.id} disabled={blocked || !item.enabled} onPress={() => selectMovement(item.id)} activeStyle={selectedSolid} />
                ))}
              </ScrollView>
            </View>
            <View style={s.wrap} pointerEvents={blocked ? 'none' : 'auto'}>
              {['left', 'right'].map(value => <Chip key={value} label={value === 'left' ? '왼팔 측정' : '오른팔 측정'} active={side === value} onPress={() => setSide(value)} activeStyle={selectedSoft} />)}
            </View>
            {front ? <Text style={s.cardSub}>카메라를 정면으로 마주 보고 서서 {side === 'left' ? '왼팔' : '오른팔'}을 옆으로 들어요. 정면 촬영은 표식을 쓰지 않아요.</Text> : <View>
              <Text style={s.cardSub}>측정할 {side === 'left' ? '왼팔' : '오른팔'}이 카메라 쪽으로 오게,  {facingForSide(side) === 'left' ? '왼쪽' : '오른쪽'} 얼굴이 카메라에서 보이게 옆으로 서 주세요.</Text>
              {showFacingOverride ? <>
                <Text style={[s.cardSub, { marginTop: theme.space[8] }]}>갤러리 영상에서 얼굴이 향한 방향</Text>
                <View style={s.wrap} pointerEvents={blocked ? 'none' : 'auto'}>
                  {['left', 'right'].map(value => <Chip key={value} label={value === 'left' ? '얼굴이 화면 왼쪽' : '얼굴이 화면 오른쪽'} active={facing === value} onPress={() => setFacing(value)} activeStyle={selectedSoft} />)}
                </View>
                {facingMismatch && <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>측정할 팔이 카메라 반대쪽이라 몸에 가려져 검출이 불안정할 수 있어요. 새로 촬영하면 방향이 자동으로 맞춰져요.</Text>}
              </> : <Pressable disabled={blocked} onPress={() => setShowFacingOverride(true)}><Text style={s.linkText}>이미 찍은 영상의 방향이 다르면 변경</Text></Pressable>}
            </View>}
            <Text style={s.cardSub}>촬영 화면에서 휴대폰 수평을 자동으로 측정하고, 촬영 중 흔들림도 함께 기록해요.</Text>
            {!front && <View>
              <Text style={s.sectionLabel}>흉곽 기준 표식</Text>
              <View style={s.wrap}>
                <Chip label="표식 없이 촬영" active={referenceMode === 'none'} disabled={blocked} onPress={() => setSetup({ reference_mode: 'none' })} activeStyle={selectedSoft} />
                <Chip label="표식 2개 사용" active={referenceMode === 'aruco_pair'} disabled={blocked} onPress={() => setSetup({ reference_mode: 'aruco_pair' })} activeStyle={selectedSoft} />
              </View>
            </View>}
            <CaptureGuidePreview facing={facing} referenceMode={referenceMode} front={front} side={side} />
            <CaptureInstructions referenceMode={referenceMode} movementId={movementId} />
            <View style={s.row12}>
              <Pressable disabled={blocked} onPress={openCamera} style={[s.outlineButton, blocked && { opacity: 0.4 }]}><Video size={17} color={theme.text.primary} /><Text style={s.outlineButtonText}>영상 촬영</Text></Pressable>
              <Pressable disabled={blocked} onPress={pickVideo} style={[s.outlineButton, blocked && { opacity: 0.4 }]}><FileDown size={17} color={theme.text.primary} /><Text style={s.outlineButtonText}>갤러리에서 업로드</Text></Pressable>
            </View>
            <View style={s.tip}>
              <Target size={18} color={theme.action.primary} style={{ marginTop: theme.space[2] }} />
              <Text style={s.tipText}>{catalogState.catalog?.movements.find(item => item.id === movementId)?.instructions?.join('\n') || '촬영 안내를 불러오는 중이에요. 영상 없이 증상부터 기록할 수도 있어요.'}{catalogState.catalog && `\n${catalogState.catalog.limits.extensions.join('/').toUpperCase()} · ${catalogState.catalog.limits.max_duration_seconds}초 · ${Math.round(catalogState.catalog.limits.max_bytes / 1024 / 1024)}MiB 이하`}</Text>
            </View>
            {movementChanged && <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>촬영한 영상은 {movementLabel(capture.setup.movement_id ?? 'shoulder_flexion', catalogState.catalog)} 동작이에요. 선택한 동작으로 기록하려면 다시 촬영해 주세요.</Text>}
            {capture && !movementChanged && JSON.stringify(capture.setup) !== JSON.stringify(captureSetup) && <Pressable disabled={blocked || !!pending} onPress={() => { setStep(2); void recording.reanalyze(captureSetup) }} style={s.outlineButton}>
              <RotateCcw size={16} color={theme.text.primary} /><Text style={s.outlineButtonText}>선택한 영상에 촬영 조건 적용·재분석</Text>
            </Pressable>}
            <Pressable disabled={!capture || blocked} onPress={() => setStep(2)} style={[s.primaryButton, s.primaryShadow, (!capture || blocked) && { opacity: 0.4 }]}>
              <Text style={s.primaryButtonText}>{capture ? '선택한 영상 결과 보기' : '영상을 촬영하거나 선택해 주세요'}</Text>
              <ArrowRight size={17} color={theme.text.onDark} />
            </Pressable>
            <Pressable disabled={blocked} onPress={() => setStep(3)}><Text style={s.linkText}>영상 없이 증상 기록하기</Text></Pressable>
          </>
        )}
        {step === 2 && (
          <>
            {capture ? <CapturePreview key={capture.file.uri} uri={capture.file.uri} /> : <View style={s.camera}><Text style={s.cameraCaptionText}>{recording.busy ? '촬영 파일을 준비하고 있어요.' : '사용할 영상이 없어요. 다시 촬영하거나 선택해 주세요.'}</Text></View>}
            {capture && <Text style={s.cardSub}>{capture.file.name} · {(capture.file.size / 1024 / 1024).toFixed(1)}MiB{capture.video ? ` · ${capture.video.duration_seconds.toFixed(1)}초` : ''}{'\n'}{capture.setup.side === 'left' ? '왼팔' : '오른팔'} 측정 · {isFrontView(capture.setup.movement_id) ? '정면 촬영' : `얼굴이 화면 ${capture.setup.facing_direction === 'left' ? '왼쪽' : '오른쪽'}`}{deviceSummary(capture.setup) ? `\n${deviceSummary(capture.setup)}` : ''}</Text>}
            {capture && deviceWarning(capture.setup) && <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>{deviceWarning(capture.setup)}</Text>}
            <View style={s.privacy}>
              <View style={s.privacyIcon}><ShieldCheck size={21} color={theme.action.onSoft} /></View>
              <View style={s.flex1}>
                <Text style={[s.privacyTitle, { fontWeight: theme.fontWeight[700] }]}>{statusText}</Text>
                <Text style={s.privacyText}>{analysis?.status === 'queued' ? '맥에서 분석 작업자를 실행하면 처리돼요.' : metrics ? `검출된 반복 구간 ${analysis.result.repetitions.length}개 · 지표별 유효 반복 수는 아래에서 확인해요.` : '분석이 완료되면 실제 측정값을 표시해요.'}</Text>
                {(recording.busy || pending) && <ActivityIndicator color={theme.action.primary} style={{ marginTop: theme.space[8], alignSelf: 'flex-start' }} />}
              </View>
            </View>
            {interrupted && <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>촬영이 중단됐어요. 영상 확인 후 분석을 시작하거나 다시 촬영해 주세요.</Text>}
            {!!(recording.error || analysis?.error) && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{recording.error || analysis.error}</Text>}
            {capture && !blocked && (!analysis || analysis.status === 'failed') && <Pressable onPress={() => { setInterrupted(false); void recording.retry() }} style={s.outlineButton}>
              <RotateCcw size={16} color={theme.text.primary} /><Text style={s.outlineButtonText}>같은 영상으로 분석 {analysis ? '재시도' : '시작'}</Text>
            </Pressable>}
            {blockers.length > 0 && <View accessibilityRole="alert" style={[s.card, s.shadowSm, { borderRadius: theme.radius[16] }]}>
              <Text style={s.sectionTitle}>다시 촬영할 때 확인해 주세요</Text>
              {blockers.map(blocker => <View key={blocker.id} style={{ marginTop: theme.space[12] }}>
                <Text style={s.metricLabel}>{blocker.title}</Text>
                <Text style={s.cardSub}>{blocker.action}</Text>
              </View>)}
            </View>}
            <View style={[s.card, s.shadowSm, { borderRadius: theme.radius[16] }]}>
              <View style={s.rowBetween}>
                <View>
                  <Text style={s.sectionTitle}>측정 결과</Text>
                  <Text style={s.cardSub}>{movement} · 영상에 투영된 2차원 지표</Text>
                </View>
                <Activity size={21} color={theme.action.primary} />
              </View>
              <View style={[s.row8, { marginTop: theme.space[16] }]}>
                {summaryKeys.slice(0, 2).map((key, index) => <MetricPill key={key} label={metricLabel(key, analysis)} value={metrics ? formatMetric(metricValue({ analysis }, key), metrics[key]?.unit) : '—'} tone={index === 0 ? 'brand' : 'neutral'} />)}
              </View>
              {summaryKeys[2] && <View style={[s.row8, { marginTop: theme.space[8] }]}><MetricPill label={metricLabel(summaryKeys[2], analysis)} value={metrics ? formatMetric(metricValue({ analysis }, summaryKeys[2])) : '—'} tone="neutral" /></View>}
              {markerFree && <Text style={s.cardSub}>팔 각도는 화면 수직 기준이며 몸통 기울기가 포함돼요. 표식 없는 영상은 흉곽 상대각·흉곽 기울기·어깨 상승을 계산하지 않아요.</Text>}
              {metrics && metricItems.map(key => {
                const metric = metrics[key]
                if (!metric) return null
                return <View key={key} style={{ marginTop: theme.space[12] }}>
                  <Text style={s.metricLabel}>{metricLabel(key, analysis)} · {formatMetric(metricValue({ analysis }, key), metric.unit)} · {metric.quality.status === 'available' ? '분석 가능' : metric.quality.status === 'caution' ? '주의' : '측정 불가'}</Text>
                  <Text style={s.cardSub}>유효 분석 구간 {(metric.quality.valid_duration_ratio * 100).toFixed(0)}% · 유효 반복 {metric.quality.valid_rep_count}회</Text>
                  <Text style={s.cardSub}>시작 자세 {formatMetric(metric.baseline, metric.unit)} · 시작 대비 변화 {formatMetric(metric.change, metric.unit)}</Text>
                  {metric.quality.status !== 'available' && captureBlockers(metric.quality.reasons, { markerFree }).slice(0, 1).map(blocker => <Text key={blocker.id} style={s.cardSub}>· {blocker.title}</Text>)}
                </View>
              })}
              <MovementTiming analysis={analysis} />
              <Text style={s.cardSub}>통증 원인·질환을 판정하지 않아요. 표식축은 옷·피부 표면의 기준이며 해부학적 흉곽축이 아니에요. 몸통 기울기는 흉추 후만각, 머리 지표는 경추 각도가 아니에요.</Text>
            </View>
            <View style={s.row12}>
              <Pressable disabled={blocked} onPress={() => setStep(1)} style={[s.outlineButton, { minHeight: 48 }, blocked && { opacity: 0.4 }]}>
                <RotateCcw size={16} color={theme.text.primary} /><Text style={s.outlineButtonText}>다시 촬영</Text>
              </Pressable>
              <Pressable onPress={() => setStep(3)} style={[s.primaryButton, { flex: 1.5 }]}>
                <Text style={s.primaryButtonText}>다음</Text><ArrowRight size={17} color={theme.text.onDark} />
              </Pressable>
            </View>
          </>
        )}
        {step === 3 && (
          <>
            <View pointerEvents={inputLocked ? 'none' : 'auto'} style={[s.card, s.shadowSm, { borderRadius: theme.radius[16] }]}>
              <Text style={s.sectionTitle}>1. 어디가 아픈가요?</Text>
              <Text style={s.cardSub}>그림에서 아픈 부위를 모두 눌러 주세요. 다시 누르면 해제돼요.</Text>
              <View style={{ marginTop: theme.space[12] }} onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}>
                {chartWidth > 0 && (
                  <BodyChart
                    selected={painRegions}
                    onToggle={(id) => toggle(id, painRegions, setPainRegions)}
                    width={chartWidth}
                  />
                )}
              </View>
              <Text style={s.selectedRegions}>
                {painRegions.length > 0 ? painRegions.map(regionLabel).join(', ') : '선택한 부위가 없어요'}
              </Text>
            </View>
            <View pointerEvents={inputLocked ? 'none' : 'auto'} style={[s.card, s.shadowSm, { borderRadius: theme.radius[16] }]}>
              <Text style={s.sectionTitle}>2. 얼마나 아픈가요?</Text>
              <PainInput label="촬영 전 어깨 통증" value={symptoms.pain_before} disabled={inputLocked} onChange={value => setSymptom('pain_before', value)} />
              <PainInput label="동작 중 최대 어깨 통증" value={symptoms.pain_during} disabled={inputLocked} onChange={value => setSymptom('pain_during', value)} />
              {painGroups.map(group => <PainInput key={group} label={`${GROUP_LABELS[group]} 부위 통증`} value={groupPain[group] ?? null} disabled={inputLocked} onChange={value => setGroupPain(previous => ({ ...previous, [group]: value }))} />)}
              {[["neck_pain", "목 통증 동반"], ["arm_tingling", "팔 저림"]].map(([key, label]) => <View key={key} style={{ marginTop: theme.space[12] }}>
                <Text style={s.metricLabel}>{label}</Text><View style={[s.wrap, { marginTop: theme.space[8] }]}>{[[null, '미입력'], [true, '있음'], [false, '없음']].map(([value, text]) => <Chip key={text} label={text} active={symptoms[key] === value} disabled={inputLocked} onPress={() => setSymptom(key, value)} activeStyle={selectedSoft} />)}</View>
              </View>)}
            </View>
            <View pointerEvents={inputLocked ? 'none' : 'auto'} style={[s.card, s.shadowSm, { borderRadius: theme.radius[16] }]}>
              <Text style={s.sectionTitle}>3. 언제 아팠고, 어떤 관리를 했나요?</Text>
              <Text style={[s.tinyMuted, { marginTop: theme.space[12], marginBottom: theme.space[8], fontSize: theme.fontSize[12] }]}>아팠던 상황</Text>
              <View style={s.wrap}>
                {situationOptions.map((item) => (
                  <Chip key={item} label={item} active={situations.includes(item)} onPress={() => toggle(item, situations, setSituations)} activeStyle={selectedSoft} />
                ))}
              </View>
              <Text style={[s.tinyMuted, { marginTop: theme.space[16], marginBottom: theme.space[8], fontSize: theme.fontSize[12] }]}>최근 운동·치료</Text>
              <View style={s.wrap}>
                {treatmentOptions.map((item) => (
                  <Chip key={item} label={item} active={treatments.includes(item)} onPress={() => toggle(item, treatments, setTreatments)} activeStyle={selectedSoft} />
                ))}
              </View>
              <TextInput accessibilityLabel="운동 기록" value={symptoms.exercise} editable={!inputLocked} onChangeText={value => setSymptom('exercise', value)} maxLength={2000} placeholder="운동 종류·시간 등 (선택)" placeholderTextColor={theme.text.secondary} style={[s.notes, { minHeight: 48, marginTop: theme.space[16] }]} />
              <TextInput
                accessibilityLabel="메모"
                value={symptoms.notes}
                onChangeText={value => setSymptom('notes', value)}
                editable={!inputLocked}
                maxLength={5000}
                placeholder="그 밖에 달라진 점이 있나요? (선택)"
                placeholderTextColor={theme.text.secondary}
                multiline
                style={[s.notes, { marginTop: theme.space[16] }]}
              />
            </View>
            <Pressable disabled={submission.saving || recording.busy || !recording.ready || !ready} onPress={() => void submission.submit(movementId)} style={[s.primaryButton, s.primaryShadow, (submission.saving || recording.busy) && { opacity: 0.4 }]}>
              <Text style={s.primaryButtonText}>{submission.saving ? '저장 중' : draft.pendingSave ? '같은 내용으로 저장 재시도' : '기록 저장'}</Text>{submission.saving ? <ActivityIndicator color={theme.action.onPrimary} /> : <Check size={17} color={theme.text.onDark} />}
            </Pressable>
            {capture && !draft.pendingSave && <Pressable disabled={submission.saving || recording.busy} onPress={() => void submission.submit(movementId, true)}><Text style={s.linkText}>영상 없이 증상만 저장</Text></Pressable>}
            <Pressable disabled={inputLocked} onPress={() => setStep(capture ? 2 : 1)}>
              <Text style={s.linkText}>뒤로가기</Text>
            </Pressable>
          </>
        )}
      </View>
      <HelpModal visible={showHelp} step={step} onClose={() => setShowHelp(false)} />
      <CameraRecorder visible={cameraOpen} movementId={movementId} side={side} facingDirection={facing} referenceMode={referenceMode} onClose={() => setCameraOpen(false)} onRecorded={handleRecorded} />
    </View>
  )
}

const deltaColors = { arm_trunk_angle_deg: theme.data.trend.armText, trunk_tilt_deg: theme.data.trend.trunkText, head_trunk_angle_deg: theme.data.trend.trunkText }

function DetailView({ record, records, catalog, source, onBack }) {
  const { user } = useAuth()
  const [exportError, setExportError] = useState('')
  const [exporting, setExporting] = useState(false)
  const exportLock = useRef(false)
  const previous = previousComparable(record, records)
  const symptoms = record.symptoms
  const downloadFrames = async () => {
    if (exportLock.current || record.analysis?.status !== 'completed') return
    exportLock.current = true; setExporting(true); setExportError('')
    try { await shareDownload(`/analyses/${encodeURIComponent(record.analysis.id)}/frames.csv`, 'csv') }
    catch (error) { setExportError(errorMessage(error)) }
    finally { exportLock.current = false; setExporting(false) }
  }
  return <View>
    <View style={[s.header, { alignItems: 'center', justifyContent: 'flex-start', gap: theme.space[12] }]}>
      <Pressable accessibilityLabel="기록으로 돌아가기" onPress={onBack} style={s.iconButton}><ArrowLeft size={18} color={theme.text.primary} /></Pressable>
      <View style={s.flex1}><Text style={s.brand}>{user?.nickname} · 측정 리포트</Text><Text style={[s.title, { fontSize: theme.fontSize[20], marginTop: theme.space[0] }]}>{recordDate(record.captured_at)}</Text><Text style={s.cardSub}>{recordTime(record.captured_at)} · {movementLabel(record.movement_id, catalog)} · {record.setup.side === 'left' ? '왼팔' : '오른팔'}</Text></View>
    </View>
    <View style={s.main}>
      <DataNotice source={source} />
      {record.video ? <View>
        <CapturePreview key={record.video.id} uri={mediaUrl(record.video.playback_url)} />
        <View style={s.durationBadge}><Play size={13} color={theme.text.onDark} fill={theme.text.onDark} /><Text style={s.durationText}>{durationLabel(record.video.duration_seconds)}</Text></View>
      </View> : <View style={s.camera}><Text style={s.cameraCaptionText}>영상 없이 저장한 증상 기록이에요.</Text></View>}
      {record.video && <Text style={s.cardSub}>{record.video.original_filename} · {(record.video.size_bytes / 1024 / 1024).toFixed(1)}MiB · {record.video.width}×{record.video.height}</Text>}
      <View style={[s.card, s.shadowSm]}>
        <View style={s.rowBetween}><Text style={s.cardTitle}>움직임 지표</Text><Text style={s.analysisBadge}>{analysisLabel(record)}</Text></View>
        {!!record.analysis?.error && <Text accessibilityRole="alert" style={[s.cardSub, { color: theme.feedback.error.color }]}>{record.analysis.error}</Text>}
        <View style={{ marginTop: theme.space[16], gap: theme.space[12] }}>
          {Object.entries(metricNames).filter(([key]) => recordMetricKeys(record).includes(key)).map(([key, label], index, entries) => {
            const metric = record.analysis?.status === 'completed' ? record.analysis.result?.metrics[key] : null
            const value = metricValue(record, key)
            const before = metricValue(previous, key)
            return <View key={key} style={index < entries.length - 1 && s.metricDivider}>
              <View style={s.rowBetween}><View style={s.flex1}><Text style={s.metricLabel}>{metricLabel(key, record.analysis) || label}</Text><Text style={s.metricSub}>{previous ? `${recordDate(previous.captured_at, true)} 같은 조건 기록 대비` : '같은 조건의 이전 기록 없음'}</Text></View>
                <View style={{ alignItems: 'flex-end' }}><Text style={s.metricValue}>{formatMetric(value, metric?.unit)}</Text><Text style={[s.metricDelta, { color: value !== null && before !== null ? deltaColors[key] || theme.text.secondary : theme.text.secondary }]}>{value !== null && before !== null ? `${value - before > 0 ? '+' : ''}${formatMetric(value - before, metric?.unit)}` : '비교 불가'}</Text></View>
              </View>
              {metric && <>
                <Text style={s.cardSub}>기준 자세 {formatMetric(metric.baseline, metric.unit)} · 기준 대비 {formatMetric(metric.change, metric.unit)}</Text>
                <Text style={s.cardSub}>{metric.quality.status === 'available' ? '분석 가능' : metric.quality.status === 'caution' ? '주의' : '측정 불가'} · 유효 분석 구간 {(metric.quality.valid_duration_ratio * 100).toFixed(1)}% · 유효 반복 {metric.quality.valid_rep_count}회</Text>
                <Text style={s.cardSub}>최장 누락 {metric.quality.longest_missing_seconds.toFixed(2)}초 · {metric.quality.validation_status === 'unvalidated' ? '오차 검증 전' : metric.quality.validation_status}</Text>
                {metric.quality.reasons.map(reason => <Text key={reason} style={s.cardSub}>· {qualityReason(reason)}</Text>)}
              </>}
            </View>
          })}
        </View>
        <MovementTiming analysis={record.analysis} />
        <Text style={s.cardSub}>변화량은 관찰된 수치 차이예요. 진단·치료 효과·최소검출변화를 판정하지 않아요.</Text>
      </View>
      <View style={[s.card, s.shadowSm]}>
        <Text style={s.cardTitle}>증상 기록</Text>
        <View style={[s.rowBetween, { marginTop: theme.space[16] }]}><Text style={s.metricLabel}>촬영 전 어깨 통증</Text><Text style={s.metricValue}>{measurement(symptoms.pain_before, '점', '미입력')}</Text></View>
        <View style={[s.rowBetween, { marginTop: theme.space[8] }]}><Text style={s.metricLabel}>동작 중 최대 어깨 통증</Text><Text style={[s.painValue, { fontSize: theme.fontSize[18] }, symptoms.pain_during == null && { color: theme.text.secondary }]}>{measurement(symptoms.pain_during, '점', '미입력')}</Text></View>
        <View style={[s.wrap, { marginTop: theme.space[12] }]}>
          {symptoms.pain_regions.map(region => <Text key={region} style={[s.tag, { backgroundColor: theme.data.pain.high.backgroundColor, color: theme.data.pain.high.color }]}>{regionLabel(region)}</Text>)}
          {symptoms.treatments.map((item, index) => <Text key={`${item}-${index}`} style={[s.tag, { backgroundColor: theme.surface.muted, color: theme.text.primary }]}>{item}</Text>)}
        </View>
        {!symptoms.pain_regions.length && <Text style={s.cardSub}>선택한 통증 부위 없음</Text>}
        {Object.entries(symptoms.group_pain).map(([key, value]) => <Text key={key} style={s.cardSub}>{GROUP_LABELS[key] || key}: {measurement(value, '점', '미입력')}</Text>)}
        <Text style={s.cardSub}>목 통증 동반: {symptoms.neck_pain == null ? '미입력' : symptoms.neck_pain ? '있음' : '없음'} · 팔 저림: {symptoms.arm_tingling == null ? '미입력' : symptoms.arm_tingling ? '있음' : '없음'}</Text>
        <Text style={s.cardSub}>상황: {symptoms.situations.join(', ') || '입력 없음'}</Text>
        <Text style={s.cardSub}>운동·치료: {symptoms.treatments.join(', ') || '입력 없음'}</Text>
        <Text style={s.cardSub}>운동 기록: {symptoms.exercise || '입력 없음'}</Text>
        <Text style={s.quote}>{symptoms.notes || '작성한 메모가 없어요.'}</Text>
      </View>
      <View style={[s.card, s.shadowSm]}><Text style={s.cardTitle}>촬영 조건·분석 이력</Text>
        <Text style={s.cardSub}>{isFrontView(record.setup.movement_id ?? record.movement_id) ? '정면 촬영' : `화면 ${record.setup.facing_direction === 'left' ? '왼쪽' : '오른쪽'}을 바라봄`} · 렌즈 높이 {record.setup.lens_height_cm == null ? '미입력' : `${record.setup.lens_height_cm}cm`} · 거리 {record.setup.distance_cm == null ? '미입력' : `${record.setup.distance_cm}cm`}</Text>
        {/* Records before the motion sensor kept the old manual check chips. */}
        <Text style={s.cardSub}>{deviceSummary(record.setup) ?? `삼각대 ${record.setup.tripod_used ? '확인' : '미확인'} · 수평 ${record.setup.level_confirmed ? '확인' : '미확인'} (수동 체크)`} · {isFrontView(record.setup.movement_id ?? record.movement_id) ? '정면' : '측면'} {record.setup.side_view_confirmed ? '확인' : '미확인'}</Text>
        {deviceWarning(record.setup) && <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>{deviceWarning(record.setup)}</Text>}
        <Text style={s.cardSub}>흉곽 기준: {record.analysis?.result?.versions.metric === '2d-angles-v1' ? '이전 버전의 어깨–골반 기준' : record.setup.reference_mode === 'aruco_pair' ? '표식 2개 · 표면 움직임 대리지표' : '표식 없음 · 화면 수직 기준 팔 각도'}</Text>
        <Text style={s.cardSub}>조명: {record.setup.lighting || '미입력'} · 복장: {record.setup.clothing || '미입력'}{record.setup.notes ? `\n${record.setup.notes}` : ''}</Text>
        <Text style={s.cardSub}>{record.analysis_history?.length ? record.analysis_history.map(item => `${item.id.slice(0, 8)} · ${analysisLabel({ analysis: item, video_id: item.video_id })}`).join('\n') : '분석 이력 없음'}</Text>
        {record.analysis?.result?.versions && <Text style={s.cardSub}>{Object.entries(record.analysis.result.versions).map(([key, value]) => `${key}: ${value}`).join('\n')}</Text>}
      </View>
      {!!exportError && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{exportError}</Text>}
      {record.analysis?.status === 'completed' && <Pressable disabled={exporting} onPress={() => void downloadFrames()} style={s.outlineButton}><FileDown size={17} color={theme.action.primary} /><Text style={s.outlineButtonText}>{exporting ? '내보내는 중' : '프레임별 CSV 내보내기'}</Text></Pressable>}
    </View>
  </View>
}

function Records({ onOpen, source, catalog }) {
  const openAccount = useContext(AccountMenuContext)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const exportLock = useRef(false)
  const records = source.items
  const download = async format => {
    if (exportLock.current) return
    exportLock.current = true; setExporting(true); setError('')
    try { await shareDownload(`/reports?${query({ format })}`, format) }
    catch (reason) { setError(errorMessage(reason)) }
    finally { exportLock.current = false; setExporting(false) }
  }
  return <View>
    <Header title="내 기록" subtitle="지금까지의 움직임 기록을 한곳에서 볼 수 있어요." right={
      <View style={{ gap: theme.space[8], alignItems: 'stretch' }}>
      <Pressable disabled={exporting || !records.length} onPress={() => Alert.alert('보고서 내보내기', '내 계정에 저장된 기록을 내보내요.', [
        { text: 'CSV', onPress: () => void download('csv') }, { text: 'PDF', onPress: () => void download('pdf') }, { text: '취소', style: 'cancel' },
      ])} style={[s.exportButton, s.shadowSm, (exporting || !records.length) && { opacity: 0.4 }]}><FileDown size={15} color={theme.text.secondary} /><Text style={s.exportText}>{exporting ? '내보내는 중' : '보고서 내보내기'}</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="설정" onPress={openAccount} style={[s.exportButton, s.shadowSm]}><Settings size={15} color={theme.text.secondary} /><Text style={s.exportText}>설정</Text></Pressable>
      </View>
    } />
    <View style={[s.main, { gap: theme.space[12] }]}>
      <DataNotice source={source} />
      {!!error && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{error}</Text>}
      <View style={s.recordsSummary}><View style={[s.row8, { alignItems: 'center' }]}><History size={18} color={theme.action.onSoft} /><Text style={s.recordsCount}>{source.loaded ? `총 ${records.length}회 기록` : '기록 불러오는 중'}</Text></View>
        <Text style={{ fontSize: theme.fontSize[12], color: theme.action.onSoft }}>{records.length ? `${recordDate(records[records.length - 1].captured_at, true)} – ${recordDate(records[0].captured_at, true)}` : '—'}</Text>
      </View>
      {source.loaded && !records.length && <View style={s.card}><Text style={s.cardTitle}>아직 저장된 기록이 없어요.</Text><Text style={s.cardSub}>새 기록에서 영상이나 증상을 저장하면 여기에 표시돼요.</Text></View>}
      {records.map(record => {
        const pain = metricValue(record, 'pain')
        const tone = painTone(pain)
        return <Pressable key={record.id} onPress={() => onOpen(record)} style={[s.recordRow, s.shadowSoft]}>
          <View style={[s.painBox, { backgroundColor: tone.backgroundColor }]}><Text style={[s.painBoxValue, { color: tone.color }]}>{pain ?? '—'}</Text><Text style={[s.painBoxLabel, { color: tone.color }]}>{pain === null ? '미입력' : '통증'}</Text></View>
          <View style={s.flex1}>
            <Text numberOfLines={1} style={s.recordTitle}>{recordDate(record.captured_at)} · {recordTime(record.captured_at)}</Text>
            <Text style={s.recordSub}>{movementLabel(record.movement_id, catalog)} · {record.setup.side === 'left' ? '왼팔' : '오른팔'}</Text>
            <Text style={s.recordSub}>{metricLabel(armMetricKey(record), record.analysis)}: <Text style={s.recordStrong}>{measurement(metricValue(record, armMetricKey(record)))}</Text></Text>
            <Text style={s.recordSub}>{analysisLabel(record)}</Text>
            {!!record.symptoms.treatments.length && <View style={s.recordTags}>{record.symptoms.treatments.map((item, index) => <Text key={`${item}-${index}`} numberOfLines={1} style={s.recordTag}>{item}</Text>)}</View>}
          </View><ChevronRight size={18} color={theme.text.secondary} />
        </Pressable>
      })}
    </View>
  </View>
}

function NavItem({ label, Icon, active, onPress }) {
  const color = active ? theme.action.primary : theme.text.secondary
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      style={[s.navItem, active && s.navItemActive]}
    >
      <Icon size={20} color={color} strokeWidth={active ? 2.5 : 2} />
      <Text style={[s.navText, { color }, active && s.navTextActive]}>{label}</Text>
    </Pressable>
  )
}

function BottomNav({ tab, setTab }) {
  const insets = useSafeAreaInsets()
  return (
    <View style={[s.nav, { paddingBottom: Math.max(14, insets.bottom) }]}>
      <NavItem label="대시보드" Icon={BarChart3} active={tab === 'dashboard'} onPress={() => setTab('dashboard')} />
      <Pressable onPress={() => setTab('record')} style={[s.navRecord, s.primaryShadow]}>
        <Text style={s.navPlus}>+</Text>
        <Text style={s.navRecordText}>기록하기</Text>
      </Pressable>
      <NavItem label="내 기록" Icon={HeartPulse} active={tab === 'records'} onPress={() => setTab('records')} />
    </View>
  )
}

export default function MotionMonitor() {
  const [accountOpen, setAccountOpen] = useState(false)
  const [tab, setTab] = useState('dashboard')
  const [detail, setDetail] = useState(null)
  const [detailError, setDetailError] = useState('')
  const { ready } = useDraft()
  const source = useSessionData(ready && tab !== 'record')
  const catalogState = useMovementCatalog()
  const listed = detail ? source.items.find(item => item.id === detail.id) : null
  const revision = item => Math.max(Date.parse(item?.updated_at ?? '') || 0, Date.parse(item?.analysis?.updated_at ?? '') || 0)
  const selectedRecord = detail && (!listed || revision(detail) > revision(listed)) ? detail : listed
  const opened = useRef(0)
  useEffect(() => () => { opened.current += 1 }, [])
  const openRecord = record => {
    setDetail(record)
    setDetailError('')
    const ticket = ++opened.current
    void getSession(record.id).then(latest => {
      if (ticket === opened.current) setDetail(latest)
    }).catch(error => { if (ticket === opened.current) setDetailError(errorMessage(error)) })
  }
  const content = selectedRecord
    ? <DetailView key={selectedRecord.id} record={selectedRecord} records={source.items} catalog={catalogState.catalog} source={{ ...source, error: detailError || source.error, refresh: () => { source.refresh(); openRecord(selectedRecord) } }} onBack={() => { opened.current += 1; setDetail(null); setDetailError(''); setTab('records') }} />
    : tab === 'dashboard'
      ? <Dashboard source={source} catalog={catalogState.catalog} onRecord={() => setTab('record')} />
      : tab === 'record'
        ? <RecordFlow catalogState={catalogState} onSaved={record => { opened.current += 1; setTab('records'); setDetail(record); setDetailError(''); source.refresh() }} onBack={() => { setTab('dashboard'); source.refresh() }} />
        : <Records source={source} catalog={catalogState.catalog} onOpen={openRecord} />
  return <AccountMenuContext.Provider value={() => setAccountOpen(true)}><SafeAreaView edges={['top', 'left', 'right']} style={s.screen}>
    <ScrollView key={detail ? detail.id : tab} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>{content}</ScrollView>
    {!detail && tab !== 'record' && <BottomNav tab={tab} setTab={setTab} />}
    {accountOpen && <AccountScreen onBack={() => setAccountOpen(false)} />}
  </SafeAreaView></AccountMenuContext.Provider>
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.surface.page },
  flex1: { flex: 1 },
  row8: { flexDirection: 'row', gap: theme.space[8] },
  row12: { flexDirection: 'row', gap: theme.space[12] },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[8] },
  main: { gap: theme.space[16], paddingHorizontal: theme.space[16], paddingBottom: theme.space[112] },

  shadowSm: theme.elevation.small,
  shadowSoft: theme.elevation.soft,
  primaryShadow: theme.elevation.primary,

  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingHorizontal: theme.space[20], paddingTop: theme.space[28], paddingBottom: theme.space[16] },
  brand: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], letterSpacing: theme.tracking.brand, color: theme.action.primary },
  title: { marginTop: theme.space[4], fontSize: theme.fontSize[24], fontWeight: theme.fontWeight[700], letterSpacing: theme.tracking.tight, color: theme.text.primary },
  subtitle: { marginTop: theme.space[4], fontSize: theme.fontSize[14], color: theme.text.secondary },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[20], borderWidth: 1, borderColor: theme.border.control, backgroundColor: theme.surface.card },

  pill: { flex: 1, borderRadius: theme.radius[12], paddingHorizontal: theme.space[12], paddingVertical: theme.space[8] },
  pillLabel: { fontSize: theme.fontSize[10], fontWeight: theme.fontWeight[600], letterSpacing: theme.tracking.normal, opacity: 0.7 },
  pillValue: { marginTop: theme.space[2], fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[700] },

  card: { borderRadius: theme.radius[24], borderWidth: 1, borderColor: theme.border.divider, backgroundColor: theme.surface.card, padding: theme.space[16] },
  cardTitle: { fontSize: theme.fontSize[16], fontWeight: theme.fontWeight[600], color: theme.text.primary },
  cardSub: { marginTop: theme.space[4], fontSize: theme.fontSize[12], color: theme.text.secondary },
  infoButton: { borderRadius: theme.radius.pill, backgroundColor: theme.surface.muted, padding: theme.space[8] },
  infoButtonDark: { backgroundColor: theme.surface.darkSubtle },
  sectionTitle: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.text.primary },
  sectionLabel: { marginBottom: theme.space[8], fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.text.primary },

  segment: { flexDirection: 'row', gap: theme.space[4], borderRadius: theme.radius[12], backgroundColor: theme.surface.muted, padding: theme.space[4] },
  segmentItem: { flex: 1, alignItems: 'center', borderRadius: theme.radius[9], paddingVertical: theme.space[8] },
  segmentItemActive: { backgroundColor: theme.surface.card, ...theme.elevation.segment },
  segmentText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], color: theme.text.secondary },
  segmentTextActive: { color: theme.action.primary },
  readout: { marginTop: theme.space[16], flexDirection: 'row', alignItems: 'baseline', gap: theme.space[8] },
  readoutDate: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[500], color: theme.text.secondary },
  readoutValue: { fontSize: theme.fontSize[22], fontWeight: theme.fontWeight[700] },
  chartArea: { marginTop: theme.space[8], height: CHART_HEIGHT, flexDirection: 'row' },
  yAxis: { width: Y_AXIS_WIDTH },
  yTick: { position: 'absolute', right: 6, fontSize: theme.fontSize[10], color: theme.text.secondary },
  chartHit: { position: 'absolute', top: 0, bottom: 0 },
  xAxis: { height: 18, marginTop: theme.space[4], marginLeft: Y_AXIS_WIDTH },
  xTick: { position: 'absolute', width: 24, textAlign: 'center', fontSize: theme.fontSize[10], fontWeight: theme.fontWeight[500], color: theme.text.secondary },
  chartNote: { marginTop: theme.space[12], borderRadius: theme.radius[12], backgroundColor: theme.surface.muted, padding: theme.space[12], fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[18], color: theme.text.secondary, overflow: 'hidden' },

  darkCard: { borderRadius: theme.radius[24], backgroundColor: theme.surface.dark, padding: theme.space[20], ...theme.elevation.dark },
  darkEyebrow: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[500], letterSpacing: theme.tracking.wide, color: theme.action.onDark },
  darkTitle: { marginTop: theme.space[4], fontSize: theme.fontSize[18], fontWeight: theme.fontWeight[600], color: theme.text.onDark },
  compareRow: { paddingVertical: theme.space[12] },
  compareDivider: { borderBottomWidth: 1, borderBottomColor: theme.border.onDark },
  compareName: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.text.onDark },
  compareValues: { fontSize: theme.fontSize[14], color: theme.text.onDarkMuted },
  compareDelta: { fontWeight: theme.fontWeight[700], color: theme.text.onDark },
  compareDirection: { flex: 1, fontSize: theme.fontSize[12], color: theme.data.change.onDark },
  comparisonBadge: { overflow: 'hidden', borderRadius: theme.radius.pill, paddingHorizontal: theme.space[8], paddingVertical: theme.space[3], fontSize: theme.fontSize[11], fontWeight: theme.fontWeight[600] },
  comparisonNeutral: { backgroundColor: theme.surface.darkMuted, color: theme.text.onDarkMuted },
  comparisonNote: { marginTop: theme.space[8], fontSize: theme.fontSize[11], lineHeight: theme.lineHeight[16], color: theme.text.onDarkMuted },
  whiteButton: { marginTop: theme.space[20], minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: theme.radius[12], backgroundColor: theme.surface.card, paddingHorizontal: theme.space[16] },
  whiteButtonText: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.text.primary },

  privacy: { flexDirection: 'row', alignItems: 'center', gap: theme.space[12], borderRadius: theme.radius[16], borderWidth: 1, borderColor: theme.action.soft, backgroundColor: theme.action.soft, padding: theme.space[16] },
  privacyIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[20], backgroundColor: theme.action.soft },
  privacyTitle: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.text.primary },
  privacyText: { marginTop: theme.space[2], fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[18], color: theme.action.onSoft },

  camera: { height: 288, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: theme.radius[32], backgroundColor: theme.surface.dark },
  cameraGlow: { position: 'absolute', top: '10%', width: 260, height: 260, borderRadius: theme.radius[130], backgroundColor: theme.camera.glow, opacity: 0.35 },
  // guides are positioned explicitly so they stay centered in the 288px-tall camera box
  guideBody: { position: 'absolute', top:' 14', left: '50%', marginLeft: -88, width: 176, height: 260, borderRadius: theme.radius[88], borderWidth: 2, borderStyle: 'dashed', borderColor: theme.camera.guideStrong },
  guideHead: { position: 'absolute', top: 52, left: '50%', marginLeft: -30, width: 60, height: 60, borderRadius: theme.radius[30], borderWidth: 2, borderColor: theme.camera.guideSoft },
  guideTorso: { position: 'absolute', top: 118, left: '50%', marginLeft: -62, width: 124, height: 124, borderRadius: theme.radius[56], borderWidth: 2, borderColor: theme.camera.guideSoft },
  cameraCaption: { position: 'absolute', bottom: 16, borderRadius: theme.radius.pill, backgroundColor: theme.camera.caption, paddingHorizontal: theme.space[12], paddingVertical: theme.space[6] },
  cameraCaptionText: { fontSize: theme.fontSize[11], textAlign: 'center', color: theme.camera.text },
  keypoint: { position: 'absolute', width: 8, height: 8, borderRadius: theme.radius[4] },

  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: theme.surface.modalBackdrop, padding: theme.space[16] },
  modalCard: { borderRadius: theme.radius[32], backgroundColor: theme.surface.card, padding: theme.space[24] },
  modalEyebrow: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], letterSpacing: theme.tracking.wide, color: theme.action.primary },
  modalTitle: { marginTop: theme.space[4], fontSize: theme.fontSize[20], fontWeight: theme.fontWeight[700], color: theme.text.primary },
  modalClose: { borderRadius: theme.radius.pill, backgroundColor: theme.surface.muted, padding: theme.space[8] },
  stepNumber: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[16], backgroundColor: theme.action.soft },
  stepNumberText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[700], color: theme.action.onSoft },
  stepTitle: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.text.primary },
  stepText: { marginTop: theme.space[2], fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[18], color: theme.text.secondary },

  stepper: { flexDirection: 'row', alignItems: 'center', gap: theme.space[8], paddingHorizontal: theme.space[20], paddingBottom: theme.space[8] },
  stepperItem: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: theme.space[8] },
  stepperCircle: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[14] },
  stepperText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[700] },
  stepperBar: { flex: 1, height: 4, borderRadius: theme.radius[2] },

  chip: { flexDirection: 'row', alignItems: 'center', gap: theme.space[4], borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.border.control, backgroundColor: theme.surface.card, paddingHorizontal: theme.space[12], paddingVertical: theme.space[8] },
  chipText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], color: theme.text.secondary },

  primaryButton: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.space[8], borderRadius: theme.radius[12], backgroundColor: theme.action.primary },
  primaryButtonText: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.action.onPrimary },
  outlineButton: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.space[8], borderRadius: theme.radius[12], borderWidth: 1, borderColor: theme.border.control, backgroundColor: theme.action.soft },
  outlineButtonText: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.text.primary },
  linkText: { textAlign: 'center', fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], color: theme.text.secondary },

  tip: { flexDirection: 'row', gap: theme.space[12], borderRadius: theme.radius[16], backgroundColor: theme.surface.muted, padding: theme.space[16] },
  tipText: { flex: 1, fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[18], color: theme.text.secondary },

  painValue: { fontSize: theme.fontSize[24], fontWeight: theme.fontWeight[700], color: theme.data.pain.value },
  painUnit: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[500], color: theme.text.secondary },
  tinyMuted: { fontSize: theme.fontSize[10], color: theme.text.secondary },
  selectedRegions: { marginTop: theme.space[12], overflow: 'hidden', borderRadius: theme.radius[12], backgroundColor: theme.surface.muted, padding: theme.space[10], fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[18], color: theme.text.secondary },
  notes: { minHeight: 96, borderRadius: theme.radius[16], borderWidth: 1, borderColor: theme.border.control, backgroundColor: theme.surface.card, padding: theme.space[16], fontSize: theme.fontSize[14], color: theme.text.primary, textAlignVertical: 'top' },

  durationBadge: { position: 'absolute', bottom: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: theme.space[8], borderRadius: theme.radius.pill, backgroundColor: theme.camera.badge, paddingHorizontal: theme.space[12], paddingVertical: theme.space[8] },
  durationText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], color: theme.text.onDark },
  overlayToggle: { position: 'absolute', bottom: 12, right: 12, width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.pill, backgroundColor: theme.camera.badge },
  analysisBadge: { flexShrink: 1, overflow: 'hidden', borderRadius: theme.radius.pill, backgroundColor: theme.action.soft, paddingHorizontal: theme.space[10], paddingVertical: theme.space[4], fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], color: theme.action.onSoft },
  metricDivider: { borderBottomWidth: 1, borderBottomColor: theme.border.divider, paddingBottom: theme.space[12] },
  metricLabel: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[500], color: theme.text.primary },
  metricSub: { marginTop: theme.space[2], fontSize: theme.fontSize[12], color: theme.text.secondary },
  metricValue: { fontSize: theme.fontSize[16], fontWeight: theme.fontWeight[700], color: theme.text.primary },
  metricDelta: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600] },
  tag: { overflow: 'hidden', borderRadius: theme.radius.pill, paddingHorizontal: theme.space[10], paddingVertical: theme.space[4], fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600] },
  quote: { marginTop: theme.space[16], overflow: 'hidden', borderRadius: theme.radius[12], backgroundColor: theme.surface.muted, padding: theme.space[12], fontSize: theme.fontSize[14], lineHeight: theme.lineHeight[22], color: theme.text.secondary },

  exportButton: { flexDirection: 'row', alignItems: 'center', gap: theme.space[6], borderRadius: theme.radius[12], borderWidth: 1, borderColor: theme.border.control, backgroundColor: theme.surface.card, paddingHorizontal: theme.space[12], paddingVertical: theme.space[8] },
  exportText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], color: theme.text.secondary },
  recordsSummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: theme.radius[16], backgroundColor: theme.action.soft, paddingHorizontal: theme.space[16], paddingVertical: theme.space[12] },
  recordsCount: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], color: theme.action.primary },
  recordRow: { minHeight: 86, flexDirection: 'row', alignItems: 'center', gap: theme.space[12], borderRadius: theme.radius[16], borderWidth: 1, borderColor: theme.border.divider, backgroundColor: theme.surface.card, padding: theme.space[16] },
  painBox: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[12] },
  painBoxValue: { fontSize: theme.fontSize[18], fontWeight: theme.fontWeight[700], lineHeight: theme.lineHeight[20] },
  painBoxLabel: { fontSize: theme.fontSize[9], fontWeight: theme.fontWeight[600] },
  recordTitle: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.text.primary },
  recordSub: { marginTop: theme.space[4], fontSize: theme.fontSize[12], color: theme.text.secondary },
  recordStrong: { fontWeight: theme.fontWeight[600], color: theme.text.primary },
  recordTags: { marginTop: theme.space[8], flexDirection: 'row', gap: theme.space[6], overflow: 'hidden' },
  recordTag: { flexShrink: 1, overflow: 'hidden', borderRadius: theme.radius.pill, backgroundColor: theme.surface.muted, paddingHorizontal: theme.space[8], paddingVertical: theme.space[2], fontSize: theme.fontSize[10], fontWeight: theme.fontWeight[600], color: theme.text.primary },

  nav: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: theme.border.divider, backgroundColor: theme.surface.nav, paddingHorizontal: theme.space[16], paddingTop: theme.space[12] },
  navItem: { minWidth: 76, alignItems: 'center', gap: theme.space[4], borderRadius: theme.radius[14], paddingHorizontal: theme.space[12], paddingVertical: theme.space[6] },
  navItemActive: { backgroundColor: theme.action.soft },
  navText: { fontSize: theme.fontSize[10], fontWeight: theme.fontWeight[600] },
  navTextActive: { fontWeight: theme.fontWeight[800] },
  navRecord: { marginTop: -28, width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[28], backgroundColor: theme.action.primary },
  navPlus: { fontSize: theme.fontSize[24], fontWeight: theme.fontWeight[300], lineHeight: theme.lineHeight[26], color: theme.text.onDark },
  navRecordText: { fontSize: theme.fontSize[10], fontWeight: theme.fontWeight[700], color: theme.text.onDark },
})
