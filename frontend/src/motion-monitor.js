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
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import Slider from '@react-native-community/slider'
import Svg, { Circle, Line, Polyline } from 'react-native-svg'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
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
  Video,
  X,
} from 'lucide-react-native'
import CameraRecorder from './camera-recorder'
import { COMFORT_CAPTURE_PROTOCOL, baselineLabel, setupForCamera, setupForLibrary, setupForReanalysis } from './lib/capture-source'
import { CaptureInstructions } from './components/CaptureInstructions'
import { RecordDateInput } from './components/RecordDateInput'
import { FramingGuide } from './components/FramingGuide'
import { MovementTiming } from './components/MovementTiming'
import { RomAssessmentCard, RomProfileInput } from './components/RomAssessmentCard'
import { elevationAngle } from './lib/rom-assessment'
import { isUpperBodyMetric, armMetricKey, metricLabel, formatMetric, isMarkerFree, shownMetricKeys } from './lib/measurement-display'
import * as DocumentPicker from 'expo-document-picker'
import { CapturePreview } from './components/CapturePreview'
import { PainOnsetReview } from './components/PainOnsetReview'
import { useCaptureAnalysis } from './lib/useCaptureAnalysis'
import { captureBlockers, qualityReason } from './lib/quality-labels'
import { facingForSide, isFrontView } from './lib/capture-protocol'
import { deviceSummary, deviceWarning, summarizeRoll } from './lib/device-level'
import { useDraft } from './lib/draft'
import { bindRecordingSymptoms, completionOptions, painDurationOptions, painPhaseOptions, painSourceLabel, preRecordingPainPresence, setPreRecordingPainPresence, setPreRecordingPainScore, setAfterPain, setNeckPainPresence, setShoulderPainPresence, shoulderPainPresence, setPainOnset, setPainOnsetResponse, stopReasonOptions } from './lib/symptom-recording'
import { useAuth } from './lib/auth'
import { AccountScreen } from './components/AccountScreens'
import { useRecordSubmission } from './lib/useRecordSubmission'
import { retrySessionAnalysis } from './lib/retry-session-analysis'
import { SubmissionOutboxProvider, PendingSubmissionNotice, useSubmissionOutbox } from './lib/submission-outbox'
import { CompletionNotificationsProvider, CompletionNotificationBanner } from './lib/notifications'
import { useSessionData, useMovementCatalog } from './lib/useSessionData'
import { errorMessage, getSession, mediaUrl, query, shareDownload } from './lib/api'
import { analysisLabel, comparableRecords, durationLabel, measurement, metricValue, movementLabel, previousComparable, recordDate, weekCount } from './lib/session-data'
import { isRecordDate, recordDateTimestamp, toRecordDate } from './lib/record-date'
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

function Header({ title, subtitle, onHelp, onBack, right, titleOnly = false }) {
  const { user } = useAuth()
  const openAccount = useContext(AccountMenuContext)
  return (
    <View style={[s.header, titleOnly && { alignItems: 'center' }]}>
      {onBack && (
        <Pressable accessibilityLabel="뒤로 가기" onPress={onBack} style={[s.iconButton, { marginRight: theme.space[12] }]}>
          <ArrowLeft size={18} color={theme.text.primary} />
        </Pressable>
      )}
      <View style={s.flex1}>
        {!titleOnly && <Pressable accessibilityRole="button" accessibilityLabel="내 계정 열기" onPress={openAccount} hitSlop={8}><Text style={s.brand}>{user?.nickname}</Text></Pressable>}
        <Text style={[s.title, titleOnly && { marginTop: theme.space[0] }]}>{title}</Text>
        {!titleOnly && !!subtitle && <Text style={s.subtitle}>{subtitle}</Text>}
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
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!active, disabled }} disabled={disabled} onPress={onPress} style={[s.chip, active && activeStyle.box, disabled && { opacity: 0.4 }]}>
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
  pain: { key: 'pain', label: '동작 후 통증', unit: '점', color: theme.data.trend.pain,
    description: '사용자가 입력한 동작 후 어깨 통증이에요.' },
}
const metricNames = {
  arm_trunk_angle_deg: '팔–몸통 각도', trunk_tilt_deg: '몸통 전체 기울기', head_trunk_angle_deg: '머리–몸통 상대 기울기',
  arm_elevation_deg: '팔 거상각', elbow_angle_deg: '팔꿈치 각도', shoulder_rise_ratio: '어깨 상승 · 기준 표식 간격 대비',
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
  if (isUpperBodyMetric(record?.analysis?.result?.versions.metric)) return { ...chartMetrics,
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
  const sameDayRecords = selected ? points.filter(item => toRecordDate(item.captured_at) === toRecordDate(selected.captured_at)) : []
  const values = points.map(item => metricValue(item, m.key)).filter(value => value !== null)
  const minimum = metricKey === 'pain' ? 0 : values.length ? Math.floor(Math.min(...values) / 10) * 10 - 5 : 0
  const maximum = metricKey === 'pain' ? 10 : values.length ? Math.ceil(Math.max(...values) / 10) * 10 + 5 : 10
  const ticks = Array.from({ length: 5 }, (_, i) => minimum + (maximum - minimum) * i / 4)
  const firstTime = points.length ? recordDateTimestamp(points[0].captured_at) : 0
  const lastTime = points.length ? recordDateTimestamp(points[points.length - 1].captured_at) : 0
  const x = item => firstTime === lastTime ? width / 2 : CHART_PAD + (recordDateTimestamp(item.captured_at) - firstTime) / (lastTime - firstTime) * Math.max(0, width - CHART_PAD * 2)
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
      <View style={s.readout}><Text style={s.readoutDate}>{recordDate(selected.captured_at)}</Text>
        <Text style={[s.readoutValue, { color: metricValue(selected, m.key) === null ? theme.text.secondary : m.color }]}>{measurement(metricValue(selected, m.key), m.unit, metricKey === 'pain' ? '미입력' : '측정 불가')}</Text>
      </View>
      {sameDayRecords.length > 1 && <View style={[s.wrap, { marginTop: theme.space[8] }]}>
        {sameDayRecords.map((item, index) => <Chip key={item.id} label={`같은 날 기록 ${index + 1}`} active={item.id === selected.id} onPress={() => setSelectedId(item.id)} activeStyle={selectedSoft} />)}
      </View>}
      {!values.length ? <Text style={s.cardSub}>이 기간에 표시할 {m.label} 값이 없어요.</Text> : <View style={s.chartArea}>
        <View style={s.yAxis}>{ticks.map(tick => <Text key={tick} style={[s.yTick, { top: y(tick) - 7 }]}>{Number(tick.toFixed(1))}{m.unit}</Text>)}</View>
        <View style={s.flex1} onLayout={e => setWidth(e.nativeEvent.layout.width)}>{width > 0 && <>
          <Svg width={width} height={CHART_HEIGHT}>
            {ticks.map(tick => <Line key={tick} x1={0} x2={width} y1={y(tick)} y2={y(tick)} stroke={theme.border.divider} strokeDasharray="4 4" />)}
            <Line x1={x(selected)} x2={x(selected)} y1={0} y2={CHART_HEIGHT} stroke={theme.border.divider} />
            {segments.filter(segment => segment.length > 1).map((segment, index) => <Polyline key={index} points={segment.join(' ')} fill="none" stroke={m.color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />)}
            {points.map(item => { const value = metricValue(item, m.key); return value === null ? null : <Circle key={item.id} cx={x(item)} cy={y(value)} r={item.id === selected.id ? 5 : 3} fill={item.id === selected.id ? m.color : theme.surface.card} stroke={m.color} strokeWidth={2} /> })}
          </Svg>
          {points.map(item => <Pressable key={item.id} accessibilityLabel={`${recordDate(item.captured_at)} ${m.label} ${measurement(metricValue(item, m.key), m.unit)}`} onPress={() => setSelectedId(item.id)} style={[s.chartHit, { left: Math.max(0, x(item) - 12), width: 24 }]} />)}
        </>}</View>
      </View>}
      <View style={[s.rowBetween, { marginTop: theme.space[4] }]}><Text style={s.tinyMuted}>{recordDate(points[0].captured_at, true)}</Text><Text style={s.tinyMuted}>{recordDate(points[points.length - 1].captured_at, true)}</Text></View>
    </>}
    {showNote && <Text style={s.chartNote}>{m.description} 가로축은 기록 날짜이며, 조건·버전이 다른 기록은 연결하지 않아요.</Text>}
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
        <MetricPill label="최근 동작 후 어깨 통증" value={pain === null ? '미입력' : `${pain} / 10`} tone="pain" />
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
    <View style={s.cameraCaption}><Text style={s.cameraCaptionText}>{side === 'left' ? '왼팔' : '오른팔'} · {front ? '정면' : '측면'} 구도</Text></View>
  </View>
}

// 기록하기 단계별 도움말
const helpContent = {
  1: {
    title: '촬영 준비하기',
  },
  2: {
    title: '촬영 후 기록하기',
    steps: [
      ['01', '통증 시작 시점 선택하기', '영상을 보며 처음 아팠던 순간에 멈추고 저장해 주세요.'],
      ['02', '선택 확인하기', '수정하기로 다시 고르거나 선택 완료를 눌러 주세요.'],
      ['03', '동작 후 상태 기록하기', '다음을 눌러 부위별 통증과 목 통증, 팔 저림을 입력해 주세요.'],
    ],
  },
  3: {
    title: '측정 후 상태',
    steps: [
      ['01', '동작 후 통증 입력하기', '촬영 전에 고른 부위의 현재 통증을 입력해 주세요.'],
      ['02', '다른 부위 확인하기', '목 통증과 팔 저림을 선택하고, 기타 통증 부위는 직접 적어 주세요.'],
      ['03', '기록 저장하기', '기록 저장을 누르면 분석 결과가 준비되는 동안 다른 화면을 이용할 수 있어요.'],
    ],
  },
}

function HelpModal({ visible, step, onClose, movementId, referenceMode, side }) {
  const help = helpContent[step]
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <SafeAreaProvider>
      <SafeAreaView style={s.modalBackdrop}>
        <View style={s.modalCard}>
          <View style={[s.rowBetween, { flexShrink: 0, gap: theme.space[12] }]}>
            <View style={s.flex1}>
              <Text style={s.modalEyebrow}>도움말</Text>
              <Text style={s.modalTitle}>{help.title}</Text>
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="안내 닫기" style={s.modalClose}>
              <X size={18} color={theme.text.secondary} />
            </Pressable>
          </View>
          <ScrollView style={{ flexShrink: 1, marginTop: theme.space[20] }} contentContainerStyle={{ gap: theme.space[16] }}>
            {step === 1 ? <CaptureInstructions movementId={movementId} referenceMode={referenceMode} side={side} /> : help.steps.map(([number, title, text]) => (
              <View key={number} style={s.row12}>
                <View style={s.stepNumber}><Text style={s.stepNumberText}>{number}</Text></View>
                <View style={s.flex1}>
                  <Text style={s.stepTitle}>{title}</Text>
                  <Text style={s.stepText}>{text}</Text>
                </View>
              </View>
            ))}
          </ScrollView>
          <Pressable onPress={onClose} style={[s.primaryButton, { flex: 0, flexShrink: 0, marginTop: theme.space[24] }]}>
            <Text style={s.primaryButtonText}>확인했어요</Text>
          </Pressable>
        </View>
      </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  )
}

function Stepper({ step }) {
  return (
    <View style={s.stepper}>
      {[1, 2, 3].map((item) => (
        <View key={item} style={s.stepperItem}>
          <View style={[s.stepperBar, { opacity: item === 1 ? 0 : 1, backgroundColor: item <= step ? theme.action.primary : theme.surface.muted }]} />
          <View style={[s.stepperCircle, { backgroundColor: item <= step ? theme.action.primary : theme.surface.muted }]}>
            {item < step
              ? <Check size={14} color={theme.text.onDark} />
              : <Text style={[s.stepperText, { color: item <= step ? theme.surface.card : theme.text.secondary }]}>{item}</Text>}
          </View>
          <View style={[s.stepperBar, { opacity: item === 3 ? 0 : 1, backgroundColor: item < step ? theme.action.primary : theme.surface.muted }]} />
        </View>
      ))}
    </View>
  )
}

const selectedSolid = { box: { borderColor: theme.action.primary, backgroundColor: theme.action.primary }, text: { color: theme.text.onDark } }
const selectedSoft = { box: { borderColor: theme.action.primary, backgroundColor: theme.action.soft }, text: { color: theme.action.onSoft } }

function PainScale({ label, value, onChange, disabled = false, showHeading = true, onPreview }) {
  const [preview, setPreview] = useState(undefined)
  const dragging = useRef(false)
  const displayValue = preview ?? value
  const changePreview = next => {
    if (disabled) return
    setPreview(next)
    onPreview?.(next)
    // Accessibility adjustments do not start a drag gesture.
    if (!dragging.current) onChange(next)
  }
  const commit = next => {
    dragging.current = false
    setPreview(undefined)
    onPreview?.(undefined)
    if (!disabled) onChange(next)
  }
  return <View style={{ marginTop: theme.space[8] }}>
    {showHeading && <View style={s.rowBetween}><Text style={s.metricLabel}>{label}</Text><Text style={s.painValue}>{displayValue ?? '—'}<Text style={s.painUnit}> / 10</Text></Text></View>}
    <Slider accessibilityLabel={`${label} 0에서 10`} style={{ marginTop: theme.space[4], height: 40 }} disabled={disabled} minimumValue={0} maximumValue={10} step={1} value={value ?? 0} onSlidingStart={() => { dragging.current = true }} onValueChange={changePreview} onSlidingComplete={commit} minimumTrackTintColor={theme.data.pain.control} maximumTrackTintColor={theme.border.divider} thumbTintColor={theme.data.pain.control} />
    <View style={s.rowBetween}><Text style={s.tinyMuted}>0 통증 없음</Text><Text style={s.tinyMuted}>10 극심한 통증</Text></View>
  </View>
}

function SymptomPresence({ label, present, onPresence, value, onScore, disabled = false }) {
  const [preview, setPreview] = useState(undefined)
  const showScore = present === true && !!onScore
  return <View style={{ marginTop: theme.space[12] }}>
    <View style={s.rowBetween}><Text style={s.metricLabel}>{label}</Text>{showScore && <Text style={s.painValue}>{preview ?? value ?? '—'}<Text style={s.painUnit}> / 10</Text></Text>}</View>
    <View style={[s.wrap, { marginTop: theme.space[8] }]}>
      {[[null, '잘 모르겠음'], [true, '있음'], [false, '없음']].map(([answer, text]) => <Chip key={text} label={text} active={(present ?? null) === answer} disabled={disabled} onPress={() => { setPreview(undefined); onPresence(answer) }} activeStyle={selectedSoft} />)}
    </View>
    {showScore && <PainScale label={label} value={value} onChange={onScore} onPreview={setPreview} disabled={disabled} showHeading={false} />}
  </View>
}

function PainObservation({ label, value, source, recordedAt }) {
  const hasTime = recordedAt && Number.isFinite(Date.parse(recordedAt))
  return <View style={{ marginTop: theme.space[12] }}>
    <View style={s.rowBetween}><Text style={s.metricLabel}>{label}</Text><Text style={s.metricValue}>{measurement(value, '점', '미입력')}</Text></View>
    {value != null && <Text style={s.cardSub}>{painSourceLabel(source)}{hasTime ? ` · ${recordDate(recordedAt)}` : ''}</Text>}
  </View>
}

function RecordingSymptomSummary({ symptoms }) {
  const labelFor = (options, value) => options.find(item => item.value === value)?.label ?? '미입력'
  return <>
    {symptoms.shoulder_pain_before === true && symptoms.pain_before == null
      ? <View style={[s.rowBetween, { marginTop: theme.space[12] }]}><Text style={s.metricLabel}>촬영 전 어깨 통증</Text><Text style={s.metricValue}>있음</Text></View>
      : <PainObservation label="촬영 전 어깨 통증" value={symptoms.pain_before} source={symptoms.pain_before_source} recordedAt={symptoms.pain_before_recorded_at} />}
    {symptoms.pain_during != null && <View style={[s.rowBetween, { marginTop: theme.space[12] }]}><Text style={s.metricLabel}>동작 중 최대 어깨 통증</Text><Text style={s.metricValue}>{measurement(symptoms.pain_during, '점', '미입력')}</Text></View>}
    {symptoms.shoulder_pain === true && symptoms.pain_after == null
      ? <View style={[s.rowBetween, { marginTop: theme.space[12] }]}><Text style={s.metricLabel}>동작 후 어깨 통증</Text><Text style={s.metricValue}>있음</Text></View>
      : <PainObservation label="동작 후 어깨 통증" value={symptoms.pain_after} source={symptoms.pain_after_source} recordedAt={symptoms.pain_after_recorded_at} />}
    {!!symptoms.pain_phases?.length && <Text style={[s.cardSub, { marginTop: theme.space[12] }]}>통증 발생: {symptoms.pain_phases.map(value => labelFor(painPhaseOptions, value)).join(', ')}</Text>}
    {symptoms.pain_onset && <Text style={s.cardSub}>통증 시작점: 영상 {symptoms.pain_onset.time_s.toFixed(2)}초 · 환자 회상 입력</Text>}
    {symptoms.pain_after_duration != null && <Text style={s.cardSub}>동작 후 지속: {labelFor(painDurationOptions, symptoms.pain_after_duration)}</Text>}
    {symptoms.completion_status != null && <Text style={s.cardSub}>동작 수행: {labelFor(completionOptions, symptoms.completion_status)}{symptoms.completion_status === 'stopped' && symptoms.stop_reason ? ` · 중단 이유: ${labelFor(stopReasonOptions, symptoms.stop_reason)}` : ''}</Text>}
  </>
}

function RecordFlow({ onSaved, onBack, catalogState }) {
  const { draft, ready, storageError, update, persist } = useDraft()
  const step = draft.pendingSave ? 3 : draft.step
  const setStep = value => update({ step: value })
  const [movementId, setMovementId] = useState(draft.pendingSave?.movement_id ?? draft.setup.movement_id ?? 'shoulder_flexion')
  const front = isFrontView(movementId)
  const [showHelp, setShowHelp] = useState(false)
  const [showCaptureSettings, setShowCaptureSettings] = useState(false)
  const [showFraming, setShowFraming] = useState(false)
  const symptoms = draft.symptoms
  const painRegions = symptoms.pain_regions
  const groupPain = symptoms.group_pain
  const setSymptom = (key, value) => update(current => ({ symptoms: { ...current.symptoms, [key]: typeof value === 'function' ? value(current.symptoms[key]) : value } }))
  const updateSymptoms = change => update(current => ({ symptoms: change(current.symptoms) }))
  const setPainRegions = regions => update(current => ({ symptoms: {
    ...current.symptoms, pain_regions: regions,
    group_pain: Object.fromEntries(Object.entries(current.symptoms.group_pain).filter(([key]) => selectedGroups(regions).includes(key) || (key === 'neck' && current.symptoms.neck_pain === true))),
  } }))
  const setGroupPain = value => setSymptom('group_pain', value)
  const [chartWidth, setChartWidth] = useState(0)
  const painGroups = selectedGroups(painRegions)
  const [cameraOpen, setCameraOpen] = useState(false)
  const recording = useCaptureAnalysis(!!draft.pendingSave, ready ? draft : null)
  const submission = useRecordSubmission(recording, onSaved)
  const inputLocked = !ready || !recording.ready || !submission.ready || submission.saving || submission.queued || !!draft.pendingSave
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
    setSetup({ movement_id: id, ...(isFrontView(id) ? { reference_mode: 'none', capture_protocol: undefined } : {}) })
  }
  const captureSetup = { ...draft.setup, movement_id: movementId }
  const [showFacingOverride, setShowFacingOverride] = useState(facingMismatch)
  const [choosing, setChoosing] = useState(false)
  const pickerOpen = useRef(false)
  const cameraPreparation = useRef(null)
  const [liveCaptureId, setLiveCaptureId] = useState(null)
  const capture = recording.capture
  const afterSource = capture?.observation?.source === 'camera' && liveCaptureId === capture.file.requestId ? 'after_recording' : 'recalled'
  // A side-view video cannot be re-analysed as front-view abduction, or the reverse.
  const movementChanged = !!capture && (capture.setup.movement_id ?? 'shoulder_flexion') !== movementId
  const analysis = capture?.analysis
  const metrics = analysis?.status === 'completed' ? analysis.result?.metrics : null
  const metricItems = shownMetricKeys(Object.keys(metricNames).filter(key => metrics?.[key]), analysis, capture?.setup.reference_mode || referenceMode)
  const markerFree = metrics ? !!metrics.arm_elevation_deg && analysis.result.reference_mode !== 'aruco_pair' : (capture?.setup.reference_mode || referenceMode) === 'none'
  const summaryKeys = ['arm_elevation_deg', 'elbow_angle_deg']
  // Only the fixable causes behind metrics that are not fully usable; the full reason list stays in the record detail.
  const blockers = metrics ? captureBlockers(metricItems.filter(key => metrics[key].quality.status !== 'available').flatMap(key => metrics[key].quality.reasons), { markerFree, captureProtocol: analysis.result?.versions.protocol }).slice(0, 2) : []
  const pending = analysis && ['queued', 'processing'].includes(analysis.status)
  const validRecordDate = isRecordDate(toRecordDate(draft.capturedAt))
  const blocked = !ready || !recording.ready || recording.busy || choosing || inputLocked
  const captureBlocked = blocked || !validRecordDate
  const saveBlocked = submission.saving || recording.phase === 'preparing' || !submission.ready || !recording.ready || !ready || (!draft.pendingSave && !validRecordDate)
  const statusText = recording.busy
    ? ({ preparing: '촬영 파일 보관 중', uploading: `업로드 중 ${recording.progress}%`, validating: '전송 완료 · 영상 검증 중', requesting: '분석 요청 중' }[recording.phase] || '처리 중')
    : analysis?.status === 'queued' ? '분석 대기 중'
    : analysis?.status === 'processing' ? `움직임 분석 중 ${Math.round(analysis.progress * 100)}%`
    : analysis?.status === 'completed' ? '분석 완료'
    : analysis?.status === 'failed' ? '분석 실패' : '분석 전'
  const bindPreparedCapture = async item => {
    // The video keeps its own pre-recording snapshot, so restoration can finish
    // this association even if the app closes between the two storage writes.
    await persist(current => current.captureFileRequestId === item.file.requestId ? {} : {
      setup: item.setup,
      captureFileRequestId: item.file.requestId,
      symptoms: item.observation
        ? { ...bindRecordingSymptoms(current.symptoms, item.observation.preRecording, item.observation.source), ...(item.observation.interrupted ? { completion_status: 'stopped', stop_reason: null } : {}) }
        : current.symptoms,
      preRecording: { present: null, pain: null, recordedAt: null },
      step: 2,
    })
  }
  useEffect(() => {
    if (ready && recording.ready && capture && !draft.pendingSave && draft.captureFileRequestId !== capture.file.requestId) {
      void bindPreparedCapture(capture).catch(() => {})
    }
  // A changing analysis result must not reset answers for the same local video.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, recording.ready, capture?.file.requestId, draft.captureFileRequestId])
  const openCamera = async () => {
    if (captureBlocked || pickerOpen.current) return
    pickerOpen.current = true
    setChoosing(true)
    // New recordings always use the measured-arm-toward-camera direction.
    const setup = setupForCamera({ ...captureSetup, facing_direction: facingForSide(side) })
    const preRecording = { present: preRecordingPainPresence(draft.preRecording), pain: draft.preRecording?.pain ?? null, recordedAt: draft.preRecording?.recordedAt ?? null }
    try {
      await persist({ preRecording })
      cameraPreparation.current = { setup, preRecording }
      setShowFacingOverride(false)
      setShowHelp(false)
      setCameraOpen(true)
    } catch {
      Alert.alert('촬영 전 기록', '촬영 전 상태를 기기에 보관하지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요.')
    } finally {
      pickerOpen.current = false
      setChoosing(false)
    }
  }
  const handleRecorded = (uri, wasInterrupted = false, timing) => {
    setCameraOpen(false)
    const prepared = cameraPreparation.current
    cameraPreparation.current = null
    // Level and stability come from the motion sensor; placement from the abduction checklist
    // (flexion placement by the server framing check).
    const { device = summarizeRoll([]), side_view_confirmed, ...times } = timing ?? {}
    const setup = { ...(prepared?.setup ?? setupForCamera(captureSetup)), ...device, side_view_confirmed: !!side_view_confirmed }
    void recording.select({ uri, name: uri.split('/').pop() || 'capture.mp4' }, setup.side, setup.facing_direction, true, setup,
      { source: 'camera', preRecording: prepared?.preRecording, ...times, interrupted: wasInterrupted },
      async item => {
        setLiveCaptureId(item.file.requestId)
        await bindPreparedCapture(item)
        setStep(2)
      })
  }
  const pickVideo = async () => {
    if (captureBlocked || pickerOpen.current) return
    pickerOpen.current = true
    setChoosing(true)
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'video/*', multiple: false, copyToCacheDirectory: true })
      if (!result.canceled) {
        await recording.select(result.assets[0], side, facing, true, setupForLibrary(captureSetup), { source: 'library' }, async item => {
          setLiveCaptureId(null)
          setShowHelp(false)
          await bindPreparedCapture(item)
          setStep(2)
        })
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
        title={step === 1 ? '촬영 준비' : step === 2 ? '촬영 후 기록' : '측정 후 상태'}
        titleOnly
        onHelp={() => setShowHelp(true)}
        onBack={submission.saving || recording.busy ? undefined : onBack}
      />
      <Stepper step={step} />
      <View style={[s.main, { gap: theme.space[20], paddingTop: theme.space[16] }]}>
        {!!storageError && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{storageError}</Text>}
        {step !== 2 && !!recording.error && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{recording.error}</Text>}
        {!!submission.error && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{submission.error}</Text>}
        {draft.pendingSave && <Text style={s.chartNote}>저장 요청의 내용을 보존했어요. 아래 버튼으로 같은 기록의 저장 결과를 다시 확인할 수 있어요.</Text>}

        {step === 1 && (
          <>
            <View style={[s.card, s.shadowSm]}>
              <Text style={s.sectionLabel}>동작 선택</Text>
              {!!catalogState.error && <><Text style={[s.cardSub, { color: theme.feedback.error.color }]}>{catalogState.error}</Text><Pressable onPress={catalogState.refresh}><Text style={s.linkText}>동작 안내 다시 불러오기</Text></Pressable></>}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.space[8] }}>
                {catalogState.catalog?.movements.filter(item => item.enabled).map(item => (
                  <Chip key={item.id} label={item.name} active={movementId === item.id} disabled={blocked} onPress={() => selectMovement(item.id)} activeStyle={selectedSolid} />
                ))}
              </ScrollView>
              <View style={[s.segment, { marginTop: theme.space[12] }]}>
                {['left', 'right'].map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: side === value, disabled: blocked }} disabled={blocked} onPress={() => setSide(value)} style={[s.segmentItem, { minHeight: 44, justifyContent: 'center' }, side === value && s.segmentItemActive]}><Text style={[s.segmentText, side === value && s.segmentTextActive]}>{value === 'left' ? '왼팔' : '오른팔'}</Text></Pressable>)}
              </View>
              <View style={s.preparationDivider}>
                <RecordDateInput value={draft.capturedAt} onChange={capturedAt => update({ capturedAt })} disabled={blocked} />
              </View>
              <View style={s.preparationDivider}>
                <RomProfileInput disabled={blocked} />
              </View>
              <View style={s.preparationDivider}>
                <SymptomPresence label={capture ? '재촬영 전 어깨 통증' : '촬영 전 어깨 통증'} present={preRecordingPainPresence(draft.preRecording)} onPresence={value => update(current => ({ preRecording: setPreRecordingPainPresence(current.preRecording, value) }))} value={draft.preRecording?.pain} onScore={value => update(current => ({ preRecording: setPreRecordingPainScore(current.preRecording, value) }))} disabled={blocked} />
              </View>
              <View style={s.preparationDivider}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: showCaptureSettings }} onPress={() => setShowCaptureSettings(value => !value)} style={s.disclosureRow}>
                  <View style={[s.flex1, s.wrap]}><Text style={s.sectionTitle}>촬영 설정</Text><Text style={s.tinyMuted}>{front ? '정면' : '측면'} · {referenceMode === 'aruco_pair' && !front ? '표식 2개 사용' : '표식 없음'}</Text></View>
                  <ChevronDown size={18} color={theme.text.secondary} style={{ transform: [{ rotate: showCaptureSettings ? '180deg' : '0deg' }] }} />
                </Pressable>
                {showCaptureSettings && <View style={{ gap: theme.space[16], paddingTop: theme.space[12] }}>
                  {!front && <View><Text style={s.sectionLabel}>흉곽 기준 표식</Text><View style={s.wrap}>
                    <Chip label="표식 없음" active={referenceMode === 'none'} disabled={blocked} onPress={() => setSetup({ reference_mode: 'none' })} activeStyle={selectedSoft} />
                    <Chip label="표식 2개" active={referenceMode === 'aruco_pair'} disabled={blocked} onPress={() => setSetup({ reference_mode: 'aruco_pair' })} activeStyle={selectedSoft} />
                  </View></View>}
                  <Text style={s.cardSub}>촬영 화면에서 휴대폰 수평을 자동으로 측정하고, 촬영 중 흔들림도 함께 기록해요.</Text>
                  {!front && <View>
                    <Pressable accessibilityRole="button" accessibilityState={{ expanded: showFacingOverride }} disabled={blocked} onPress={() => setShowFacingOverride(value => !value)} style={s.disclosureAction}><Text style={s.linkText}>갤러리 영상 방향 변경</Text></Pressable>
                    {showFacingOverride && <View style={s.wrap}>{['left', 'right'].map(value => <Chip key={value} label={value === 'left' ? '얼굴이 화면 왼쪽' : '얼굴이 화면 오른쪽'} active={facing === value} disabled={blocked} onPress={() => setFacing(value)} activeStyle={selectedSoft} />)}</View>}
                  </View>}
                </View>}
              </View>
            </View>
            <View pointerEvents={blocked ? 'none' : 'auto'} style={[s.card, s.shadowSm, { borderRadius: theme.radius[16] }]}>
              <Text style={s.sectionTitle}>어디가 아픈가요?</Text>
              <Text style={s.cardSub}>그림에서 아픈 부위를 모두 눌러 주세요. 다시 누르면 해제돼요.</Text>
              <View style={{ marginTop: theme.space[12] }} onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}>
                {chartWidth > 0 && <BodyChart selected={painRegions} onToggle={(id) => toggle(id, painRegions, setPainRegions)} width={chartWidth} />}
              </View>
              <Text style={s.selectedRegions}>{painRegions.length > 0 ? painRegions.map(regionLabel).join(', ') : '선택한 부위가 없어요'}</Text>
            </View>
            {!front && facingMismatch && <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>갤러리 영상에서 측정 팔이 몸에 가려지지 않았는지 확인하세요. 새 촬영의 방향은 자동으로 맞춰집니다.</Text>}
            {front && <View style={s.card}>
              <View style={[s.rowBetween, { marginBottom: theme.space[12] }]}>
                <Text style={s.cardTitle}>촬영 주의사항</Text>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: showFraming }} onPress={() => setShowFraming(value => !value)} style={s.disclosureAction}><Text style={s.linkText}>{showFraming ? '구도 접기' : '구도 보기'}</Text></Pressable>
              </View>
              {showFraming && <View style={{ marginBottom: theme.space[16] }}><CaptureGuidePreview facing={facing} referenceMode={referenceMode} front={front} side={side} /></View>}
              <CaptureInstructions referenceMode={referenceMode} movementId={movementId} side={side} compact />
            </View>}
            {movementChanged && <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>현재 영상과 동작이 달라요. 다시 촬영해 주세요.</Text>}
            {capture && !movementChanged && JSON.stringify(capture.setup) !== JSON.stringify(setupForReanalysis(captureSetup, capture.setup)) && <Pressable disabled={captureBlocked || !!pending} onPress={() => { setStep(2); void recording.reanalyze(captureSetup) }} style={s.outlineButton}>
              <RotateCcw size={16} color={theme.text.primary} /><Text style={s.outlineButtonText}>현재 영상에 설정 적용</Text>
            </Pressable>}
            {capture && <Pressable accessibilityRole="button" disabled={captureBlocked} onPress={() => setStep(2)} style={[s.outlineButton, captureBlocked && { opacity: 0.4 }]}><Text style={s.outlineButtonText}>현재 영상으로 계속</Text><ArrowRight size={17} color={theme.text.primary} /></Pressable>}
            <Pressable accessibilityRole="button" disabled={captureBlocked} onPress={() => setStep(3)} style={s.disclosureAction}><Text style={[s.linkText, { textAlign: 'center' }, captureBlocked && { opacity: 0.4 }]}>영상 없이 증상만 기록</Text></Pressable>
            <View style={{ gap: theme.space[12] }}>
              <Pressable accessibilityRole="button" disabled={captureBlocked} onPress={openCamera} style={[s.primaryButton, s.primaryShadow, captureBlocked && { opacity: 0.4 }]}><Video size={19} color={theme.text.onDark} /><Text style={s.primaryButtonText}>{capture ? '다시 촬영' : '영상 촬영'}</Text></Pressable>
              <Pressable accessibilityRole="button" disabled={captureBlocked} onPress={pickVideo} style={[s.outlineButton, captureBlocked && { opacity: 0.4 }]}><FileDown size={17} color={theme.text.primary} /><Text style={s.outlineButtonText}>갤러리에서 업로드</Text></Pressable>
            </View>
          </>
        )}
        {step === 2 && (
          <>
            {capture ? <PainOnsetReview key={capture.video?.id ?? capture.file.uri} uri={capture.video ? mediaUrl(capture.video.playback_url) : capture.file.uri} videoId={capture.video?.id} timelineVerified={capture.video?.pain_timeline_verified} analysis={analysis} onset={symptoms.pain_onset} onChange={value => updateSymptoms(current => setPainOnset(current, value))} painFree={(symptoms.pain_phases ?? []).includes('none')} onResponse={value => updateSymptoms(current => setPainOnsetResponse(current, value))} disabled={inputLocked} /> : <View style={s.camera}><Text style={s.cameraCaptionText}>{recording.busy ? '촬영 파일을 준비하고 있어요.' : '사용할 영상이 없어요. 다시 촬영하거나 선택해 주세요.'}</Text></View>}
            {capture && deviceSummary(capture.setup) && <Text style={s.cardSub}>{deviceSummary(capture.setup)}</Text>}
            {capture && deviceWarning(capture.setup) && <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>{deviceWarning(capture.setup)}</Text>}
            {!!recording.error && !capture && <Pressable onPress={() => setStep(1)} style={s.outlineButton}><Text style={s.outlineButtonText}>촬영 준비로 돌아가기</Text></Pressable>}
            <View style={s.privacy}>
              <View style={s.privacyIcon}><ShieldCheck size={21} color={theme.action.onSoft} /></View>
              <View style={s.flex1}>
                <Text style={[s.privacyTitle, { fontWeight: theme.fontWeight[700] }]}>{statusText}</Text>
                {analysis?.status !== 'completed' && <Text style={s.privacyText}>{analysis?.status === 'queued' ? '서버에서 순서대로 영상을 분석하고 있어요.' : '분석이 완료되면 실제 측정값을 표시해요.'}</Text>}
                {(recording.busy || pending) && <ActivityIndicator color={theme.action.primary} style={{ marginTop: theme.space[8], alignSelf: 'flex-start' }} />}
              </View>
            </View>
            {!!(recording.error || analysis?.error) && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{recording.error || analysis.error}</Text>}
            {capture && !blocked && (!analysis || analysis.status === 'failed') && <Pressable onPress={() => { void recording.retry() }} style={s.outlineButton}>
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
                <Text style={s.sectionTitle}>측정 결과</Text>
                <Activity size={21} color={theme.action.primary} />
              </View>
              <View style={[s.row8, { marginTop: theme.space[16] }]}>
                {summaryKeys.slice(0, 2).map((key, index) => <MetricPill key={key} label={metricLabel(key, analysis)} value={metrics ? formatMetric(metricValue({ analysis }, key), metrics[key]?.unit) : '—'} tone={index === 0 ? 'brand' : 'neutral'} />)}
              </View>
              <Text style={s.cardSub}>똑바로 선 차렷 자세를 0°로 보았을 때, 팔을 위로 들어 올린 각도를 영상으로 추정한 값이에요.</Text>
            </View>
            {capture && !movementChanged && <RomAssessmentCard compact movement={movementId} side={capture.setup.side} angle={elevationAngle(analysis)} comfortRange={analysis?.result?.versions.protocol === COMFORT_CAPTURE_PROTOCOL} />}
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
              <Text style={s.sectionTitle}>동작 후 부위별 통증</Text>
              <SymptomPresence label="어깨 통증" present={shoulderPainPresence(symptoms)} onPresence={value => updateSymptoms(current => setShoulderPainPresence(current, value, afterSource))} value={symptoms.pain_after} onScore={value => updateSymptoms(current => setAfterPain(current, value, afterSource))} disabled={inputLocked} />
              {painGroups.filter(group => group !== 'shoulder' && group !== 'neck').map(group => <PainScale key={group} label={`${GROUP_LABELS[group]} 부위 통증`} value={groupPain[group] ?? null} disabled={inputLocked} onChange={value => setGroupPain(previous => ({ ...previous, [group]: value }))} />)}
              <SymptomPresence label="목 통증" present={symptoms.neck_pain} onPresence={value => updateSymptoms(current => setNeckPainPresence(current, value))} value={groupPain.neck} onScore={value => updateSymptoms(current => value === 0 ? setNeckPainPresence(current, false) : { ...current, neck_pain: true, group_pain: { ...current.group_pain, neck: value } })} disabled={inputLocked} />
              <SymptomPresence label="팔 저림" present={symptoms.arm_tingling} onPresence={value => setSymptom('arm_tingling', value)} disabled={inputLocked} />
              <Text style={[s.metricLabel, { marginTop: theme.space[20] }]}>기타 통증 부위</Text>
              <TextInput
                accessibilityLabel="기타 통증 부위"
                value={symptoms.other_pain_location ?? ''}
                onChangeText={value => updateSymptoms(current => ({ ...current, other_pain_location: value, ...(value.trim() ? {} : { other_pain_score: null }) }))}
                editable={!inputLocked}
                maxLength={1000}
                placeholder="기타 통증 부위를 입력해 주세요"
                placeholderTextColor={theme.text.secondary}
                multiline
                style={[s.notes, { marginTop: theme.space[8] }]}
              />
              {!!symptoms.other_pain_location?.trim() && <PainScale label="기타 통증 점수" value={symptoms.other_pain_score ?? null} disabled={inputLocked} onChange={value => setSymptom('other_pain_score', value)} />}
            </View>
            <Pressable disabled={saveBlocked} onPress={() => void submission.submit(movementId)} style={[s.primaryButton, s.primaryShadow, saveBlocked && { opacity: 0.4 }]}>
              <Text style={s.primaryButtonText}>{submission.saving ? '저장 중' : '기록 저장'}</Text>{submission.saving ? <ActivityIndicator color={theme.action.onPrimary} /> : <Check size={17} color={theme.text.onDark} />}
            </Pressable>
            {capture && !draft.pendingSave && <Pressable disabled={saveBlocked} onPress={() => void submission.submit(movementId, true)}><Text style={s.linkText}>영상 없이 증상만 저장</Text></Pressable>}
            <Pressable disabled={inputLocked} onPress={() => setStep(capture ? 2 : 1)}>
              <Text style={s.linkText}>뒤로가기</Text>
            </Pressable>
          </>
        )}
      </View>
      <HelpModal visible={showHelp} step={step} onClose={() => setShowHelp(false)} movementId={movementId} referenceMode={referenceMode} side={side} />
      <CameraRecorder visible={cameraOpen} movementId={movementId} side={side} facingDirection={facing} referenceMode={referenceMode} onClose={() => { cameraPreparation.current = null; setCameraOpen(false) }} onRecorded={handleRecorded} />
    </View>
  )
}

const OTHER_MOVEMENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

/** Latest analysed record of the other elevation on the same side within 30 days, for a two-plane pattern. */
function otherMovementAngle(record, records) {
  const other = record.movement_id === 'shoulder_abduction' ? 'shoulder_flexion' : record.movement_id === 'shoulder_flexion' ? 'shoulder_abduction' : null
  const at = Date.parse(record.captured_at)
  if (!other || !Number.isFinite(at)) return null
  const match = (records ?? [])
    .filter(item => item.movement_id === other && item.setup.side === record.setup.side && Math.abs(Date.parse(item.captured_at) - at) <= OTHER_MOVEMENT_WINDOW_MS)
    .map(item => ({ item, angle: elevationAngle(item.analysis) }))
    .filter(entry => entry.angle !== null)
    .sort((a, b) => Math.abs(Date.parse(a.item.captured_at) - at) - Math.abs(Date.parse(b.item.captured_at) - at))[0]
  return match ? { movement: other, angle: match.angle } : null
}

const deltaColors = { arm_trunk_angle_deg: theme.data.trend.armText, trunk_tilt_deg: theme.data.trend.trunkText, head_trunk_angle_deg: theme.data.trend.trunkText }

function DetailView({ record, records, catalog, source, onBack }) {
  const { user } = useAuth()
  const [exportError, setExportError] = useState('')
  const [exporting, setExporting] = useState(false)
  const exportLock = useRef(false)
  const [retrying, setRetrying] = useState(false)
  const [retryError, setRetryError] = useState('')
  const retryLock = useRef(false)
  const detailMounted = useRef(true)
  useEffect(() => { detailMounted.current = true; return () => { detailMounted.current = false } }, [])
  const previous = previousComparable(record, records)
  const symptoms = record.symptoms
  const retryAnalysis = async () => {
    if (retryLock.current || record.analysis?.status !== 'failed' || !record.video_id) return
    retryLock.current = true; setRetrying(true); setRetryError('')
    try {
      await retrySessionAnalysis(record)
      if (detailMounted.current) source.refresh()
    } catch (error) { if (detailMounted.current) setRetryError(errorMessage(error)) }
    finally { retryLock.current = false; if (detailMounted.current) setRetrying(false) }
  }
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
      <View style={s.flex1}><Text style={s.brand}>{user?.nickname} · 측정 리포트</Text><Text style={[s.title, { fontSize: theme.fontSize[20], marginTop: theme.space[0] }]}>{recordDate(record.captured_at)}</Text><Text style={s.cardSub}>{movementLabel(record.movement_id, catalog)} · {record.setup.side === 'left' ? '왼팔' : '오른팔'}</Text></View>
    </View>
    <View style={s.main}>
      <DataNotice source={source} />
      {record.video ? <View>
        {symptoms.pain_onset ? <PainOnsetReview key={record.video.id} uri={mediaUrl(record.video.playback_url)} videoId={record.video.id} analysis={record.analysis} onset={symptoms.pain_onset} observation={record.pain_onset_observation} /> : <CapturePreview key={record.video.id} uri={mediaUrl(record.video.playback_url)} />}
        {!symptoms.pain_onset && <View style={s.durationBadge}><Play size={13} color={theme.text.onDark} fill={theme.text.onDark} /><Text style={s.durationText}>{durationLabel(record.video.duration_seconds)}</Text></View>}
      </View> : <View style={s.camera}><Text style={s.cameraCaptionText}>영상 없이 저장한 증상 기록이에요.</Text></View>}
      <View style={[s.card, s.shadowSm]}>
        <View style={s.rowBetween}><Text style={s.cardTitle}>움직임 지표</Text><Text style={s.analysisBadge}>{analysisLabel(record)}</Text></View>
        {!!record.analysis?.error && <Text accessibilityRole="alert" style={[s.cardSub, { color: theme.feedback.error.color }]}>{record.analysis.error}</Text>}
        {record.video_id && record.analysis?.status === 'failed' && <Pressable accessibilityRole="button" disabled={retrying} onPress={() => void retryAnalysis()} style={[s.outlineButton, retrying && { opacity: 0.4 }]}>
          {retrying ? <ActivityIndicator color={theme.action.primary} /> : <RotateCcw size={17} color={theme.action.primary} />}
          <Text style={s.linkText}>{retrying ? '재분석 요청 중' : '분석 다시 시도'}</Text>
        </Pressable>}
        {!!retryError && <Text accessibilityRole="alert" style={[s.cardSub, { color: theme.feedback.error.color }]}>{retryError}</Text>}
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
                <Text style={s.cardSub}>{baselineLabel(record.analysis?.result?.versions.protocol)} {formatMetric(metric.baseline, metric.unit)} · 기준 대비 {formatMetric(metric.change, metric.unit)}</Text>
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
      <RomAssessmentCard movement={record.movement_id} side={record.setup.side} angle={elevationAngle(record.analysis)} symptoms={symptoms}
        painOnsetAngle={record.pain_onset_observation?.status === 'available' ? record.pain_onset_observation.angle_deg : null}
        other={otherMovementAngle(record, records)} comfortRange={record.analysis?.result?.versions.protocol === COMFORT_CAPTURE_PROTOCOL} />
      <View style={[s.card, s.shadowSm]}>
        <Text style={s.cardTitle}>증상 기록</Text>
        <RecordingSymptomSummary symptoms={symptoms} />
        {(symptoms.pain_regions.length > 0 || symptoms.treatments.length > 0) && <View style={[s.wrap, { marginTop: theme.space[12] }]}>
          {symptoms.pain_regions.map(region => <Text key={region} style={[s.tag, { backgroundColor: theme.data.pain.high.backgroundColor, color: theme.data.pain.high.color }]}>{regionLabel(region)}</Text>)}
          {symptoms.treatments.map((item, index) => <Text key={`${item}-${index}`} style={[s.tag, { backgroundColor: theme.surface.muted, color: theme.text.primary }]}>{item}</Text>)}
        </View>}
        {!symptoms.pain_regions.length && <Text style={s.cardSub}>선택한 통증 부위 없음</Text>}
        {Object.entries(symptoms.group_pain).map(([key, value]) => <Text key={key} style={s.cardSub}>{GROUP_LABELS[key] || key}: {measurement(value, '점', '미입력')}</Text>)}
        <Text style={s.cardSub}>목 통증: {symptoms.neck_pain == null ? '잘 모르겠음' : symptoms.neck_pain ? '있음' : '없음'} · 팔 저림: {symptoms.arm_tingling == null ? '잘 모르겠음' : symptoms.arm_tingling ? '있음' : '없음'}</Text>
        {!!symptoms.other_pain_location?.trim() && <Text style={s.cardSub}>기타 통증 부위: {symptoms.other_pain_location}{symptoms.other_pain_score != null ? ` · ${measurement(symptoms.other_pain_score, '점')}` : ''}</Text>}
        {!!symptoms.situations.length && <Text style={s.cardSub}>상황: {symptoms.situations.join(', ')}</Text>}
        {!!symptoms.treatments.length && <Text style={s.cardSub}>운동·치료: {symptoms.treatments.join(', ')}</Text>}
        {!!symptoms.exercise?.trim() && <Text style={s.cardSub}>운동 기록: {symptoms.exercise}</Text>}
        {!!symptoms.notes?.trim() && <Text style={s.quote}>{symptoms.notes}</Text>}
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
            <Text numberOfLines={1} style={s.recordTitle}>{recordDate(record.captured_at)}</Text>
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
  return <SubmissionOutboxProvider><MonitorScreen /></SubmissionOutboxProvider>
}

function MonitorScreen() {
  const [accountOpen, setAccountOpen] = useState(false)
  const [tab, setTab] = useState('dashboard')
  const [detail, setDetail] = useState(null)
  const [detailError, setDetailError] = useState('')
  const { ready } = useDraft()
  const source = useSessionData(ready && tab !== 'record')
  const outbox = useSubmissionOutbox()
  const savedJobs = outbox.jobs.filter(job => job.state === 'saved').map(job => job.id).join(',')
  const refreshRecords = source.refresh
  useEffect(() => { refreshRecords() }, [savedJobs, refreshRecords])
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
  return <CompletionNotificationsProvider onOpenRecord={record => { setAccountOpen(false); setTab('records'); openRecord(record); source.refresh() }}><AccountMenuContext.Provider value={() => setAccountOpen(true)}><SafeAreaView edges={['top', 'left', 'right']} style={s.screen}>
    <CompletionNotificationBanner />
    <ScrollView key={detail ? detail.id : tab} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>{tab !== 'record' && <PendingSubmissionNotice />}{content}</ScrollView>
    {!detail && tab !== 'record' && <BottomNav tab={tab} setTab={setTab} />}
    {accountOpen && <AccountScreen onBack={() => setAccountOpen(false)} />}
  </SafeAreaView></AccountMenuContext.Provider></CompletionNotificationsProvider>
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
  iconButton: { width: 48, height: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[20], borderWidth: 1, borderColor: theme.border.control, backgroundColor: theme.surface.card },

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
  preparationDivider: { marginTop: theme.space[8], paddingTop: theme.space[4], borderTopWidth: 1, borderTopColor: theme.border.divider },
  disclosureRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space[12] },
  disclosureAction: { minHeight: 44, justifyContent: 'center', paddingVertical: theme.space[8] },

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
  modalCard: { maxHeight: '100%', flexShrink: 1, borderRadius: theme.radius[32], backgroundColor: theme.surface.card, padding: theme.space[24] },
  modalEyebrow: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], letterSpacing: theme.tracking.wide, color: theme.action.primary },
  modalTitle: { marginTop: theme.space[4], fontSize: theme.fontSize[20], fontWeight: theme.fontWeight[700], color: theme.text.primary },
  modalClose: { width: 48, height: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.pill, backgroundColor: theme.surface.muted, padding: theme.space[8] },
  stepNumber: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[16], backgroundColor: theme.action.soft },
  stepNumberText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[700], color: theme.action.onSoft },
  stepTitle: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.text.primary },
  stepText: { marginTop: theme.space[2], fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[18], color: theme.text.secondary },

  stepper: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.space[20], paddingBottom: theme.space[8] },
  stepperItem: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: theme.space[8] },
  stepperCircle: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[14] },
  stepperText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[700] },
  stepperBar: { flex: 1, height: 4, borderRadius: theme.radius[2] },

  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: theme.space[4], borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.border.control, backgroundColor: theme.surface.card, paddingHorizontal: theme.space[12], paddingVertical: theme.space[8] },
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
