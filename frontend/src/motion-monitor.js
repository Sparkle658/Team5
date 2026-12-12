import { createContext, useContext, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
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
  ArrowLeft,
  BarChart3,
  Check,
  ChevronRight,
  ClipboardList,
  FileDown,
  HeartPulse,
  Image as ImageIcon,
  Play,
  Plus,
  RotateCcw,
  Settings,
} from 'lucide-react-native'
import { COMFORT_CAPTURE_PROTOCOL, baselineLabel, setupForCamera, setupForLibrary, setupForReanalysis } from './lib/capture-source'
import CameraRecorder from './components/CameraRecorder'
import { RecordDateInput } from './components/RecordDateInput'
import { MovementTiming } from './components/MovementTiming'
import { RomAssessmentCard } from './components/RomAssessmentCard'
import { elevationAngle } from './lib/rom-assessment'
import { Card as UiCard, Button as UiButton, ListRow as UiListRow, StatusNotice as UiStatusNotice, Section as UiSection, SegmentedControl as UiSegmentedControl } from './components/ui'
import { ExternalRotationSummary } from './components/ExternalRotationSummary'
import { armMetricKey, metricLabel, formatMetric, usesCameraVertical, shownMetricKeys } from './lib/measurement-display'
import * as DocumentPicker from 'expo-document-picker'
import { CapturePreview } from './components/CapturePreview'
import { PainOnsetReview } from './components/PainOnsetReview'
import { useCaptureAnalysis } from './lib/useCaptureAnalysis'
import { captureBlockers, externalRotationQualityMessage, qualityReason } from './lib/quality-labels'
import { facingForSide, isExternalRotation, isFrontView } from './lib/capture-protocol'
import { deviceSummary, deviceWarning, summarizeRoll } from './lib/device-level'
import { useDraft } from './lib/draft'
import { legacyRecordStep, previousRecordPage, restoredRecordPage } from './lib/record-flow'
import { bindRecordingSymptoms, completionOptions, painDurationOptions, painPhaseOptionsFor, painSourceLabel, preRecordingPainPresence, setPreRecordingPainPresence, setPreRecordingPainScore, setAfterPain, setNeckPainPresence, setArmTinglingPresence, setArmTinglingScore, setShoulderPainPresence, shoulderPainPresence, setPainOnset, setPainOnsetResponse, stopReasonOptions } from './lib/symptom-recording'
import { AccountScreen } from './components/AccountScreens'
import { useRecordSubmission } from './lib/useRecordSubmission'
import { retrySessionAnalysis } from './lib/retry-session-analysis'
import { SubmissionOutboxProvider, PendingSubmissionNotice, useSubmissionOutbox } from './lib/submission-outbox'
import { CompletionNotificationsProvider, CompletionNotificationBanner } from './lib/notifications'
import { useSessionData, useMovementCatalog } from './lib/useSessionData'
import { errorMessage, getSession, mediaUrl, query, shareDownload } from './lib/api'
import { analysisLabel, comparableRecordsForMovement, durationLabel, measurement, metricValue, movementLabel, previousComparable, recordDate, weekCount } from './lib/session-data'
import { isRecordDate, recordDateTimestamp, toRecordDate } from './lib/record-date'
import BodyChart from './body-chart'
import { theme } from './theme'
import { trendChange } from './lib/trend-change'
import { dailyTrend } from './lib/daily-trend'
import { GROUP_LABELS, regionLabel, selectedGroups } from './body-chart-data'

const AccountMenuContext = createContext(() => {})

function Header({ title, subtitle, onBack, right }) {
  return <View style={s.header}>
    {onBack && <Pressable accessibilityRole="button" accessibilityLabel="뒤로 가기" onPress={onBack} style={s.iconButton}>
      <ArrowLeft size={22} color={theme.text.primary} />
    </Pressable>}
    <View style={s.flex1}>
      <Text accessibilityRole="header" style={s.title}>{title}</Text>
      {!!subtitle && <Text style={s.subtitle}>{subtitle}</Text>}
    </View>
    {right}
  </View>
}

function Chip({ label, active, onPress, activeStyle, icon, disabled = false }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!active, disabled }} disabled={disabled} onPress={onPress} style={[s.chip, active && activeStyle.box, disabled && { opacity: 0.4 }]}>
      {icon}
      <Text style={[s.chipText, active && activeStyle.text]}>{label}</Text>
    </Pressable>
  )
}

const trendMovements = [
  { value: 'shoulder_flexion', label: '앞으로 들기' },
  { value: 'shoulder_abduction', label: '옆으로 들기' },
  { value: 'shoulder_external_rotation', label: '외회전' },
]

const chartMetrics = {
  shoulder: { key: 'arm_trunk_angle_deg', label: '팔 각도', unit: '°' },
  tilt: { key: 'trunk_tilt_deg', label: '몸통', unit: '°' },
  head: { key: 'head_trunk_angle_deg', label: '머리–몸통', unit: '°' },
  pain: { key: 'pain', label: '통증', unit: '점' },
}
const metricNames = {
  external_rotation_deg: '능동 외회전각 · 반복 최대각 평균',
  arm_trunk_angle_deg: '팔–몸통 각도', trunk_tilt_deg: '몸통 전체 기울기', head_trunk_angle_deg: '머리–몸통 상대 기울기',
  arm_elevation_deg: '팔 거상각', elbow_angle_deg: '팔꿈치 각도', shoulder_rise_ratio: '어깨 상승 비율 · 이전 기록',
}

// Metrics listed in a saved record: what was measured, plus the expected ones for its reference mode.
function recordMetricKeys(record) {
  if (armMetricKey(record) === 'external_rotation_deg') return ['external_rotation_deg']
  const expected = usesCameraVertical(record.analysis, record.setup.reference_mode)
    ? ['arm_elevation_deg', 'elbow_angle_deg'] : ['arm_trunk_angle_deg', 'trunk_tilt_deg', 'head_trunk_angle_deg']
  const keys = Object.keys(metricNames).filter(key => record.analysis?.result?.metrics[key] || expected.includes(key))
  return shownMetricKeys(keys, record.analysis, record.setup.reference_mode)
}

function chartMetricsFor(record, movementId) {
  const key = record ? armMetricKey(record) : movementId === 'shoulder_external_rotation' ? 'external_rotation_deg' : 'arm_elevation_deg'
  if (key === 'external_rotation_deg') return {
    shoulder: { key, label: '각도', unit: '°' }, pain: chartMetrics.pain,
  }
  if (key === 'arm_elevation_deg') return {
    shoulder: { key, label: '각도', unit: '°' }, pain: chartMetrics.pain,
  }
  return { ...chartMetrics, shoulder: { ...chartMetrics.shoulder, label: '이전 팔 각도' } }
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

function TrendChart({ records, movementId, emptyMessage }) {
  const [metricKey, setMetricKey] = useState('shoulder')
  const [selectedDate, setSelectedDate] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [width, setWidth] = useState(0)
  const availableMetrics = chartMetricsFor(records[0], movementId)
  const activeMetric = availableMetrics[metricKey] ? metricKey : 'shoulder'
  const m = availableMetrics[activeMetric]
  // One point per day: several records on the same day are drawn as their mean.
  const days = dailyTrend(records, item => metricValue(item, m.key))
  const selectedDay = days.find(day => day.date === selectedDate) ?? days[days.length - 1]
  const selectedRecord = selectedDay?.records.find(item => item.id === selectedId) ?? null
  const showsAverage = !selectedRecord && selectedDay?.records.length > 1
  const selectedValue = selectedRecord ? metricValue(selectedRecord, m.key) : selectedDay?.value ?? null
  const values = days.map(day => day.value).filter(value => value !== null)
  const minimum = activeMetric === 'pain' ? 0 : values.length ? Math.floor(Math.min(...values) / 10) * 10 - 5 : 0
  const maximum = activeMetric === 'pain' ? 10 : values.length ? Math.ceil(Math.max(...values) / 10) * 10 + 5 : 10
  const ticks = Array.from({ length: 5 }, (_, i) => minimum + (maximum - minimum) * i / 4)
  const firstTime = days.length ? recordDateTimestamp(days[0].date) : 0
  const lastTime = days.length ? recordDateTimestamp(days[days.length - 1].date) : 0
  const x = day => firstTime === lastTime ? width / 2 : CHART_PAD + (recordDateTimestamp(day.date) - firstTime) / (lastTime - firstTime) * Math.max(0, width - CHART_PAD * 2)
  const y = value => CHART_PAD + (1 - (value - minimum) / (maximum - minimum)) * (CHART_HEIGHT - CHART_PAD * 2)
  const segments = [[]]
  days.forEach(day => {
    if (day.value === null) segments.push([])
    else segments[segments.length - 1].push(`${x(day)},${y(day.value)}`)
  })
  const baseline = days[0]
  const change = selectedDay && baseline && selectedDay.date !== baseline.date
    ? trendChange(m.key, baseline.value, selectedValue) : null
  const selectDay = day => { setSelectedDate(day.date); setSelectedId(null) }
  const dayLabel = day => `${recordDate(day.date)} ${m.label} ${day.records.length > 1 ? `${day.records.length}회 평균 ` : ''}${measurement(day.value, m.unit)}`
  return <View style={{ gap: theme.space[16] }}>
    <View style={s.segment}>{Object.entries(availableMetrics).map(([key, item]) => <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: key === activeMetric }} onPress={() => setMetricKey(key)} style={[s.segmentItem, key === activeMetric && s.segmentItemActive]}>
      <Text style={[s.segmentText, key === activeMetric && s.segmentTextActive]}>{item.label}</Text>
    </Pressable>)}</View>
    {!days.length ? <Text style={s.chartEmpty}>{emptyMessage}</Text> : <>
      <View style={s.readout}>
        <View style={{ gap: theme.space[4] }}>
          <Text style={s.readoutDate}>{recordDate(selectedDay.date)}{showsAverage ? ` · ${selectedDay.records.length}회 평균` : ''}</Text>
          <Text style={[s.readoutValue, { color: selectedValue === null ? theme.text.secondary : theme.action.primary }]}>{measurement(selectedValue, m.unit, activeMetric === 'pain' ? '미입력' : '측정 불가')}</Text>
        </View>
        {change && <View style={s.changeSummary}>
          <Text style={s.changeCaption}>{recordDate(baseline.date, true)} 대비</Text>
          <Text accessibilityLabel={`${recordDate(baseline.date)} 대비 ${formatDelta(change.delta, m.unit)}`} style={[s.changeValue, { color: theme.data.change[change.tone] }]}>{formatDelta(change.delta, m.unit)}</Text>
        </View>}
      </View>
      {selectedDay.records.length > 1 && <View style={[s.wrap, { marginTop: theme.space[8] }]}>
        <Chip label="평균" active={!selectedRecord} onPress={() => setSelectedId(null)} activeStyle={selectedSoft} />
        {selectedDay.records.map((item, index) => <Chip key={item.id} label={`${index + 1}번째`} active={item.id === selectedRecord?.id} onPress={() => setSelectedId(item.id)} activeStyle={selectedSoft} />)}
      </View>}
      {!values.length ? <Text style={s.cardSub}>{m.label} 측정값 없음</Text> : <View style={s.chartArea}>
        <View style={s.yAxis}>{ticks.map(tick => <Text key={tick} style={[s.yTick, { top: y(tick) - 7 }]}>{Number(tick.toFixed(1))}{m.unit}</Text>)}</View>
        <View style={s.flex1} onLayout={e => setWidth(e.nativeEvent.layout.width)}>{width > 0 && <>
          <Svg width={width} height={CHART_HEIGHT}>
            {ticks.map(tick => <Line key={tick} x1={0} x2={width} y1={y(tick)} y2={y(tick)} stroke={theme.border.divider} strokeDasharray="4 4" />)}
            <Line x1={x(selectedDay)} x2={x(selectedDay)} y1={0} y2={CHART_HEIGHT} stroke={theme.border.divider} />
            {segments.filter(segment => segment.length > 1).map((segment, index) => <Polyline key={index} points={segment.join(' ')} fill="none" stroke={theme.action.primary} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />)}
            {days.filter(day => day.records.length > 1).flatMap(day => day.records.map(item => {
              // Individual records of a multi-record day; the mean point below carries the line.
              const value = metricValue(item, m.key)
              const active = item.id === selectedRecord?.id
              return value === null ? null : <Circle key={item.id} cx={x(day)} cy={y(value)} r={active ? 4 : 2.5} fill={active ? theme.action.primary : theme.surface.card} stroke={theme.action.primary} strokeOpacity={active ? 1 : 0.45} strokeWidth={1.5} />
            }))}
            {days.map(day => day.value === null ? null : <Circle key={day.date} cx={x(day)} cy={y(day.value)} r={day.date === selectedDay.date ? 5 : 3} fill={day.date === selectedDay.date && !selectedRecord ? theme.action.primary : theme.surface.card} stroke={theme.action.primary} strokeWidth={2} />)}
          </Svg>
          {days.map(day => <Pressable key={day.date} accessibilityLabel={dayLabel(day)} onPress={() => selectDay(day)} style={[s.chartHit, { left: Math.max(0, x(day) - 12), width: 24 }]} />)}
        </>}</View>
      </View>}
      <View style={[s.rowBetween, { marginTop: theme.space[4] }]}><Text style={s.tinyMuted}>{recordDate(days[0].date, true)}</Text><Text style={s.tinyMuted}>{recordDate(days[days.length - 1].date, true)}</Text></View>
    </>}
  </View>
}

function formatDelta(delta, unit) {
  if (!Number.isFinite(delta)) return '비교 불가'
  const value = Number(delta.toFixed(unit === '°' ? 1 : 0))
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}${unit}`
}

function Dashboard({ source, onRecord, onOpen, trendMovement, onTrendMovementChange }) {
  const openAccount = useContext(AccountMenuContext)
  const records = source.items
  const latest = records[0]
  const group = comparableRecordsForMovement(records, trendMovement)
  const key = armMetricKey(latest)
  const angle = metricValue(latest, key)
  const pain = metricValue(latest, 'pain')
  const angleLabel = key === 'external_rotation_deg' ? '외회전' : key === 'arm_trunk_angle_deg' ? '이전 팔 각도' : '팔 각도'
  return <View>
    <Header title="대시보드" right={<Pressable accessibilityRole="button" accessibilityLabel="설정" onPress={() => openAccount()} style={s.iconButton}><Settings size={22} color={theme.text.primary} /></Pressable>} />
    <View style={s.main}>
      <DataNotice source={source} />
      {latest ? <Pressable accessibilityRole="button" accessibilityLabel="최근 측정 결과 보기" onPress={() => onOpen(latest)} style={({ pressed }) => [s.latestCard, pressed && { backgroundColor: theme.action.pressed }]}>
        <View style={s.rowBetween}><Text style={s.latestTitle}>최근 측정</Text><ChevronRight size={22} color={theme.action.onPrimary} /></View>
        <Text style={s.latestDate}>{recordDate(latest.captured_at)}</Text>
        <View style={s.latestMeasurement}>
          <Text style={angle !== null ? s.latestValue : s.latestStatus}>{angle !== null ? measurement(angle) : latest.analysis?.status === 'completed' ? '측정 불가' : analysisLabel(latest)}</Text>
          {angle !== null && <Text style={s.latestLabel}>{angleLabel}</Text>}
        </View>
      </Pressable> : source.loaded && <View style={s.card}>
        <Text style={s.cardTitle}>첫 측정을 시작해 보세요</Text>
        <View style={{ marginTop: theme.space[16] }}><UiButton title="촬영하기" onPress={onRecord} /></View>
      </View>}
      <View style={s.row12}>
        <View style={s.summaryTile}><Text style={s.summaryLabel}>동작 후 통증</Text><Text style={s.summaryValue}>{pain === null ? '—' : pain}<Text style={s.summaryUnit}> / 10</Text></Text></View>
        <View style={s.summaryTile}><Text style={s.summaryLabel}>이번 주 기록</Text><Text style={s.summaryValue}>{source.loaded ? weekCount(records) : '—'}<Text style={s.summaryUnit}> 회</Text></Text></View>
      </View>
      <UiCard title="움직임 변화">
        <View style={{ gap: theme.space[16] }}>
          <UiSegmentedControl label="동작" value={trendMovement} options={trendMovements} onChange={onTrendMovementChange} />
          <TrendChart key={trendMovement} records={group} movementId={trendMovement}
            emptyMessage={source.loaded ? '기록이 없어요' : source.error ? '불러오지 못했어요' : '불러오는 중'} />
        </View>
      </UiCard>
    </View>
  </View>
}

function Stepper({ step }) {
  return (
    <View style={flowStyles.progress} accessibilityLabel={`${step}단계, ${['준비', '영상 확인', '기록'][step - 1]}`}>
      {['준비', '영상 확인', '기록'].map((label, index) => (
        <View key={label} style={flowStyles.progressItem}>
          <View style={[flowStyles.progressBar, { backgroundColor: index < step ? theme.action.primary : theme.border.divider }]} />
          <Text style={[flowStyles.progressText, index === step - 1 && flowStyles.selectedText]}>{label}</Text>
        </View>
      ))}
    </View>
  )
}

const selectedSoft = { box: { borderColor: theme.action.primary, backgroundColor: theme.action.soft }, text: { color: theme.action.onSoft } }

function PainScale({ label, value, onChange, disabled = false, showHeading = true, onPreview, minimumLabel = '0 통증 없음', maximumLabel = '10 극심한 통증' }) {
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
    <View style={s.rowBetween}><Text style={s.metricSub}>{minimumLabel}</Text><Text style={s.metricSub}>{maximumLabel}</Text></View>
  </View>
}

function SymptomPresence({ label, present, onPresence, value, onScore, disabled = false, minimumLabel, maximumLabel }) {
  const [preview, setPreview] = useState(undefined)
  const showScore = present === true && !!onScore
  return <View style={{ marginTop: theme.space[12] }}>
    <View style={s.rowBetween}><Text style={[s.metricLabel, s.flex1]}>{label}</Text>{showScore && <Text style={s.painValue}>{preview ?? value ?? '—'}<Text style={s.painUnit}> / 10</Text></Text>}</View>
    <View style={{ marginTop: theme.space[8] }}>
      <UiSegmentedControl label={label} value={present == null ? 'unknown' : present ? 'yes' : 'no'}
        options={[{ value: 'unknown', label: '모르겠음' }, { value: 'yes', label: '있음' }, { value: 'no', label: '없음' }]}
        disabled={disabled} onChange={answer => { setPreview(undefined); onPresence(answer === 'unknown' ? null : answer === 'yes') }} />
    </View>
    {showScore && <PainScale label={label} value={value} onChange={onScore} onPreview={setPreview} disabled={disabled} showHeading={false} minimumLabel={minimumLabel} maximumLabel={maximumLabel} />}
  </View>
}

function PainObservation({ label, value, present, source, recordedAt }) {
  const hasTime = recordedAt && Number.isFinite(Date.parse(recordedAt))
  const missing = present === true ? '있음 · 점수 미입력' : present === false ? '없음' : '미입력'
  return <View style={{ marginTop: theme.space[12] }}>
    <View style={s.symptomRow}><Text style={s.metricLabel}>{label}</Text><Text style={s.metricValue}>{measurement(value, '점', missing)}</Text></View>
    {value != null && <Text style={s.cardSub}>{painSourceLabel(source)}{hasTime ? ` · ${recordDate(recordedAt)}` : ''}</Text>}
  </View>
}

function RecordingSymptomSummary({ symptoms, movementId }) {
  const labelFor = (options, value) => options.find(item => item.value === value)?.label ?? '미입력'
  return <>
    <PainObservation label="촬영 전 어깨 통증" value={symptoms.pain_before} present={symptoms.shoulder_pain_before} source={symptoms.pain_before_source} recordedAt={symptoms.pain_before_recorded_at} />
    {symptoms.pain_during != null && <View style={[s.symptomRow, { marginTop: theme.space[12] }]}><Text style={s.metricLabel}>동작 중 최대 어깨 통증</Text><Text style={s.metricValue}>{measurement(symptoms.pain_during, '점', '미입력')}</Text></View>}
    <PainObservation label="동작 후 어깨 통증" value={symptoms.pain_after} present={symptoms.shoulder_pain} source={symptoms.pain_after_source} recordedAt={symptoms.pain_after_recorded_at} />
    {!!symptoms.pain_phases?.length && <Text style={[s.cardSub, { marginTop: theme.space[12] }]}>통증 발생: {symptoms.pain_phases.map(value => labelFor(painPhaseOptionsFor(movementId), value)).join(', ')}</Text>}
    {symptoms.pain_onset && <Text style={s.cardSub}>통증 시작점: 영상 {symptoms.pain_onset.time_s.toFixed(2)}초 · 환자 회상 입력</Text>}
    {symptoms.pain_after_duration != null && <Text style={s.cardSub}>동작 후 지속: {labelFor(painDurationOptions, symptoms.pain_after_duration)}</Text>}
    {symptoms.completion_status != null && <Text style={s.cardSub}>동작 수행: {labelFor(completionOptions, symptoms.completion_status)}{symptoms.completion_status === 'stopped' && symptoms.stop_reason ? ` · 중단 이유: ${labelFor(stopReasonOptions, symptoms.stop_reason)}` : ''}</Text>}
  </>
}

function SymptomDetails({ symptoms, movementId }) {
  const regions = symptoms.pain_regions ?? []
  const presence = value => value == null ? '모름 / 미입력' : value ? '있음' : '없음'
  return <UiCard title="증상 상세">
    <View><RecordingSymptomSummary symptoms={symptoms} movementId={movementId} /></View>
    <View style={s.symptomSection}>
      <Text style={s.metricLabel}>통증 부위</Text>
      {regions.length ? <View style={s.wrap}>
        {regions.map(region => <Text key={region} style={[s.tag, { backgroundColor: theme.action.soft, color: theme.action.onSoft }]}>{regionLabel(region)}</Text>)}
      </View> : <Text style={s.cardSub}>선택한 부위 없음</Text>}
      {Object.entries(symptoms.group_pain ?? {}).map(([key, value]) => <View key={key} style={s.symptomRow}>
        <Text style={s.metricLabel}>{GROUP_LABELS[key] || key}</Text><Text style={s.metricValue}>{measurement(value, '점', '미입력')}</Text>
      </View>)}
      <View style={s.symptomRow}><Text style={s.metricLabel}>목 통증</Text><Text style={s.metricValue}>{presence(symptoms.neck_pain)}</Text></View>
      <View style={s.symptomRow}><Text style={s.metricLabel}>팔 저림</Text><Text style={s.metricValue}>{measurement(symptoms.arm_tingling_score, '점', presence(symptoms.arm_tingling))}</Text></View>
      {(!!symptoms.other_pain_location?.trim() || symptoms.other_pain_score != null) && <Text style={s.cardSub}>기타 통증: {symptoms.other_pain_location?.trim() || '부위 미입력'}{symptoms.other_pain_score != null ? ` · ${measurement(symptoms.other_pain_score, '점', '미입력')}` : ''}</Text>}
    </View>
    {!!symptoms.situations?.length && <Text style={s.cardSub}>상황: {symptoms.situations.join(', ')}</Text>}
    {!!symptoms.treatments?.length && <Text style={s.cardSub}>운동·치료: {symptoms.treatments.join(', ')}</Text>}
    {!!symptoms.exercise?.trim() && <Text style={s.cardSub}>운동 기록: {symptoms.exercise}</Text>}
    {!!symptoms.notes?.trim() && <View style={s.symptomSection}><Text style={s.metricLabel}>메모</Text><Text style={s.cardSub}>{symptoms.notes}</Text></View>}
  </UiCard>
}

function RecordFlow({ onSaved, onBack, catalogState }) {
  const { draft, ready, storageError, update, persist } = useDraft()
  const page = restoredRecordPage(draft)
  const step = legacyRecordStep(page)
  const movementId = draft.pendingSave?.movement_id ?? draft.setup.movement_id ?? 'shoulder_flexion'
  const [chartWidth, setChartWidth] = useState(0)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [liveCaptureId, setLiveCaptureId] = useState(null)
  const scroll = useRef(null)
  const insets = useSafeAreaInsets()
  const pickerOpen = useRef(false)
  const cameraPreparation = useRef(null)
  const recording = useCaptureAnalysis(!!draft.pendingSave, ready ? draft : null)
  const submission = useRecordSubmission(recording, onSaved)
  const capture = recording.capture
  const symptomsOnly = draft.recordMode === 'symptoms'
    || (!draft.recordMode && ready && recording.ready && !capture && draft.step === 3 && !draft.pendingSave?.video_id)
  const inputLocked = !ready || !recording.ready || !submission.ready || submission.saving || submission.queued || !!draft.pendingSave
  const symptoms = draft.symptoms
  const painRegions = symptoms.pain_regions
  const groupPain = symptoms.group_pain
  const painGroups = selectedGroups(painRegions).filter(group => group !== 'shoulder' && group !== 'neck')
  const setSymptom = (key, value) => update(current => ({ symptoms: { ...current.symptoms, [key]: typeof value === 'function' ? value(current.symptoms[key]) : value } }))
  const updateSymptoms = change => update(current => ({ symptoms: change(current.symptoms) }))
  const setPainRegions = regions => update(current => ({ symptoms: {
    ...current.symptoms, pain_regions: regions,
    group_pain: Object.fromEntries(Object.entries(current.symptoms.group_pain).filter(([key]) => selectedGroups(regions).includes(key) || (key === 'neck' && current.symptoms.neck_pain === true))),
  } }))
  const afterSource = !symptomsOnly && capture?.observation?.source === 'camera' && liveCaptureId === capture.file.requestId ? 'after_recording' : 'recalled'
  const side = draft.setup.side
  const facing = facingForSide(side)
  const setSetup = change => update(current => ({ setup: { ...current.setup, ...change } }))
  const setSide = value => setSetup({ side: value, facing_direction: facingForSide(value) })
  const selectMovement = id => setSetup({ movement_id: id, reference_mode: 'none', ...(isFrontView(id) ? { capture_protocol: undefined } : {}) })
  const captureSetup = { ...draft.setup, movement_id: movementId, reference_mode: 'none', facing_direction: facingForSide(side) }
  const movementChanged = !!capture && (capture.setup.movement_id ?? 'shoulder_flexion') !== movementId
  const analysis = capture?.analysis
  const metrics = analysis?.status === 'completed' ? analysis.result?.metrics : null
  const metricItems = shownMetricKeys(Object.keys(metricNames).filter(key => metrics?.[key]), analysis, capture?.setup.reference_mode)
  const blockers = metrics ? captureBlockers(metricItems.filter(key => metrics[key].quality.status !== 'available').flatMap(key => metrics[key].quality.reasons), { captureProtocol: analysis.result?.versions.protocol }).slice(0, 2) : []
  const pending = analysis && ['queued', 'processing'].includes(analysis.status)
  const validRecordDate = isRecordDate(toRecordDate(draft.capturedAt))
  const blocked = inputLocked || recording.busy || choosing
  const captureBlocked = blocked || !validRecordDate
  const saveBlocked = submission.saving || recording.phase === 'preparing' || !submission.ready || !recording.ready || !ready || (!draft.pendingSave && !validRecordDate)
  const navigationLocked = !ready || submission.saving || recording.phase === 'preparing' || choosing
  const statusText = recording.busy
    ? ({ preparing: '촬영 파일 보관 중', uploading: `업로드 중 ${recording.progress}%`, validating: '영상 확인 중', requesting: '분석 요청 중' }[recording.phase] || '처리 중')
    : analysis?.status === 'queued' ? '분석 대기 중'
    : analysis?.status === 'processing' ? `분석 중 ${Math.round(analysis.progress * 100)}%`
    : analysis?.status === 'completed' ? '분석 완료'
    : analysis?.status === 'failed' ? '분석 실패' : '분석 전'
  const navigate = (next, extra = {}) => {
    if (!ready || submission.saving || draft.pendingSave || submission.queued) return
    update({ recordPage: next, step: legacyRecordStep(next), ...extra })
  }
  const back = () => {
    // Forward navigation and saving stay available during upload. Do not unmount
    // its owner through a back action before it has handed the capture to outbox.
    if (navigationLocked || recording.busy) return
    if (draft.pendingSave || submission.queued) { onBack(); return }
    const previous = previousRecordPage(page, !!capture && !symptomsOnly)
    if (previous) navigate(previous)
    else onBack()
  }
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }) }, [page])
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (cameraOpen) return false
      back()
      return true
    })
    return () => listener.remove()
  })
  const bindPreparedCapture = async (item, restoring = false) => {
    // Keep the snapshot tied to this video even if the app stops between writes.
    await persist(current => {
      if (current.captureFileRequestId === item.file.requestId) return {}
      // Earlier drafts had no explicit file binding. Restoring their video must
      // not erase already-entered symptoms or move step 1/3 back to video review.
      const preserveProgress = restoring && !current.captureFileRequestId && !current.recordPage
      return {
        setup: preserveProgress ? current.setup : item.setup,
        captureFileRequestId: item.file.requestId,
        symptoms: preserveProgress ? current.symptoms : item.observation
          ? { ...bindRecordingSymptoms(current.symptoms, item.observation.preRecording, item.observation.source), ...(item.observation.interrupted ? { completion_status: 'stopped', stop_reason: null } : {}) }
          : current.symptoms,
        preRecording: preserveProgress ? current.preRecording : { present: null, pain: null, recordedAt: null },
        step: preserveProgress ? current.step : 2,
        recordPage: preserveProgress ? restoredRecordPage(current) : 'review',
        recordMode: preserveProgress && current.recordMode ? current.recordMode : item.observation?.source === 'library' ? 'library' : 'camera',
      }
    })
  }
  useEffect(() => {
    if (ready && recording.ready && capture && !draft.pendingSave && draft.captureFileRequestId !== capture.file.requestId) {
      void bindPreparedCapture(capture, true).catch(() => {})
    }
  // Analysis updates must not reset answers for an already-bound video.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, recording.ready, capture?.file.requestId, draft.captureFileRequestId])
  const openCamera = async () => {
    if (captureBlocked || pickerOpen.current) return
    pickerOpen.current = true
    setChoosing(true)
    const setup = setupForCamera({ ...captureSetup, facing_direction: facingForSide(side) })
    const preRecording = { present: preRecordingPainPresence(draft.preRecording), pain: draft.preRecording?.pain ?? null, recordedAt: draft.preRecording?.recordedAt ?? null }
    try {
      await persist({ preRecording, recordMode: 'camera' })
      cameraPreparation.current = { setup, preRecording }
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
    const { device = summarizeRoll([]), side_view_confirmed, external_rotation_setup_confirmed, ...times } = timing ?? {}
    const initialSetup = prepared?.setup ?? setupForCamera(captureSetup)
    const setup = { ...initialSetup, ...device, side_view_confirmed: !!side_view_confirmed,
      ...(isExternalRotation(initialSetup.movement_id) ? { external_rotation_setup_confirmed: !!external_rotation_setup_confirmed } : {}) }
    void recording.select({ uri, name: uri.split('/').pop() || 'capture.mp4' }, setup.side, setup.facing_direction, true, setup,
      { source: 'camera', preRecording: prepared?.preRecording, ...times, interrupted: wasInterrupted },
      async item => {
        setLiveCaptureId(item.file.requestId)
        await bindPreparedCapture(item)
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
              await bindPreparedCapture(item)
          // The picker phase is over; keep recording while upload/analysis continues.
          setChoosing(false)
        })
      }
    } catch (error) {
      Alert.alert('영상 선택', error instanceof Error ? error.message : '영상을 선택하지 못했어요.')
    } finally {
      pickerOpen.current = false
      setChoosing(false)
    }
  }
  const continueVideo = () => {
    if (!capture || blocked) return
    navigate('review', { setup: capture.setup, recordMode: capture.observation?.source === 'library' ? 'library' : 'camera' })
  }
  const showExistingVideo = () => {
    if (!capture || blocked) return
    const canReanalyse = !movementChanged && !pending && JSON.stringify(capture.setup) !== JSON.stringify(setupForReanalysis(captureSetup, capture.setup))
    const actions = [{ text: '현재 영상으로 계속', onPress: continueVideo }]
    if (canReanalyse) actions.push({ text: '선택한 팔로 다시 분석', onPress: () => {
      navigate('review', { recordMode: capture.observation?.source === 'library' ? 'library' : 'camera' })
      void recording.reanalyze(captureSetup)
    } })
    Alert.alert('이어서 작성할 영상', `${movementLabel(capture.setup.movement_id, catalogState.catalog)} · ${capture.setup.side === 'left' ? '왼팔' : '오른팔'}`, [...actions, { text: '취소', style: 'cancel' }])
  }
  const extraCount = painRegions.length + Number(symptoms.neck_pain != null) + Number(symptoms.arm_tingling != null) + Number(!!symptoms.other_pain_location?.trim())
  const pageTitles = {
    target: '측정 선택', before: '촬영 전 통증', review: '영상 확인', after: symptomsOnly ? '증상 기록' : '촬영 후 통증',
    extras: '추가 증상', regions: '통증 부위', 'region-scores': '부위별 통증', neck: '목 통증·팔 저림', other: '기타 통증',
  }
  const primary = page === 'target' ? { title: '촬영하기', disabled: captureBlocked, onPress: () => navigate('before', { recordMode: 'camera' }) }
    : page === 'before' ? { title: capture ? '다시 촬영' : '촬영 시작', disabled: captureBlocked, onPress: () => void openCamera() }
    : page === 'review' ? { title: '다음', disabled: navigationLocked || inputLocked || !capture, onPress: () => navigate('after') }
    : page === 'after' ? { title: draft.pendingSave || submission.queued ? '저장 다시 확인' : '기록 저장', disabled: saveBlocked, busy: submission.saving, onPress: () => void submission.submit(movementId, symptomsOnly) }
    : page === 'regions' ? { title: painGroups.length ? '통증 점수 입력' : '완료', disabled: inputLocked, onPress: () => navigate(painGroups.length ? 'region-scores' : 'extras') }
    : { title: '완료', disabled: inputLocked, onPress: () => navigate(page === 'extras' ? 'after' : 'extras') }
  const reviewWarning = [capture && deviceWarning(capture.setup), ...blockers.map(item => `${item.title}: ${item.action}`)].filter(Boolean).join('\n')

  return <KeyboardAvoidingView style={flowStyles.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={insets.top}>
    <Header title={pageTitles[page]} onBack={navigationLocked || recording.busy ? undefined : back} />
    <Stepper step={step} />
    <ScrollView ref={scroll} style={flowStyles.screen} keyboardShouldPersistTaps="handled" contentContainerStyle={flowStyles.content}>
      {!!storageError && <UiStatusNotice title="기기 저장 확인" message={storageError} tone="error" />}
      {page !== 'review' && !!recording.error && <UiStatusNotice title="영상 처리 확인" message={recording.error} tone="error" />}
      {!!submission.error && <UiStatusNotice title="저장 확인" message={submission.error} tone="error" />}
      {(draft.pendingSave || submission.queued) && <UiStatusNotice title="저장 요청을 보관했어요" message="아래 버튼으로 같은 기록의 저장 결과를 다시 확인해 주세요." />}
      {page === 'target' && <>
        <UiSection title="어떤 동작을 기록할까요?">
          {!!catalogState.error && <UiStatusNotice title="동작을 불러오지 못했어요" message={catalogState.error} tone="error" />}
          {!catalogState.catalog && !catalogState.error && <ActivityIndicator color={theme.action.primary} />}
          <View style={flowStyles.choices}>
            {catalogState.catalog?.movements.filter(item => item.enabled).map(item => <Pressable key={item.id}
              accessibilityRole="radio" accessibilityState={{ checked: movementId === item.id, disabled: blocked }}
              disabled={blocked} onPress={() => selectMovement(item.id)}
              style={[flowStyles.movement, movementId === item.id && flowStyles.selected, blocked && flowStyles.disabled]}>
              <Text style={[flowStyles.movementText, movementId === item.id && flowStyles.selectedText]}>{item.name}</Text>
              <View style={[flowStyles.radio, movementId === item.id && flowStyles.radioSelected]}>
                {movementId === item.id && <Check size={14} color={theme.action.onPrimary} />}
              </View>
            </Pressable>)}
          </View>
          {!!catalogState.error && <UiButton title="동작 다시 불러오기" secondary onPress={catalogState.refresh} />}
        </UiSection>
        <UiSegmentedControl label="측정 팔" value={side} options={[{ value: 'left', label: '왼팔' }, { value: 'right', label: '오른팔' }]} onChange={setSide} disabled={blocked} />
        <View>
          <RecordDateInput value={draft.capturedAt} onChange={capturedAt => update({ capturedAt })} disabled={blocked} />
          {capture && <UiListRow title="이어서 작성할 영상" subtitle={`${movementLabel(capture.setup.movement_id, catalogState.catalog)} · ${capture.setup.side === 'left' ? '왼팔' : '오른팔'}`} onPress={showExistingVideo} disabled={blocked} />}
        </View>
      </>}
      {page === 'before' && <>
        <Text style={flowStyles.context}>{movementLabel(movementId, catalogState.catalog)} · {side === 'left' ? '왼팔' : '오른팔'}</Text>
        <UiCard>
          <SymptomPresence label="현재 어깨 통증" present={preRecordingPainPresence(draft.preRecording)}
            onPresence={value => update(current => ({ preRecording: setPreRecordingPainPresence(current.preRecording, value) }))}
            value={draft.preRecording?.pain} onScore={value => update(current => ({ preRecording: setPreRecordingPainScore(current.preRecording, value) }))} disabled={blocked} />
        </UiCard>
      </>}
      {page === 'review' && <>
        {capture ? <PainOnsetReview key={capture.video?.id ?? capture.file.uri} uri={capture.video ? mediaUrl(capture.video.playback_url) : capture.file.uri}
          videoId={capture.video?.id} timelineVerified={capture.video?.pain_timeline_verified} analysis={analysis} onset={symptoms.pain_onset}
          onChange={value => updateSymptoms(current => setPainOnset(current, value))} painFree={(symptoms.pain_phases ?? []).includes('none')}
          onResponse={value => updateSymptoms(current => setPainOnsetResponse(current, value))} disabled={inputLocked} />
          : <UiStatusNotice title={recording.busy ? '촬영 파일 준비 중' : '사용할 영상이 없어요'} message="뒤로 돌아가 촬영하거나 영상을 선택해 주세요." busy={recording.busy} />}
        {capture && <UiStatusNotice title={statusText} busy={recording.busy || !!pending} />}
        {!!(recording.error || analysis?.error) && <UiStatusNotice title="분석을 확인해 주세요" message={recording.error || analysis.error} tone="error" />}
        {capture && !blocked && (!analysis || analysis.status === 'failed') && <UiButton title={analysis ? '같은 영상으로 분석 재시도' : '분석 시작'} secondary onPress={() => void recording.retry()} />}
        {!!reviewWarning && <UiStatusNotice title="다시 촬영할 때 확인해 주세요" message={reviewWarning} tone="warning" />}
        <UiListRow title="다시 촬영" onPress={() => navigate('before', { recordMode: 'camera' })} disabled={blocked} />
      </>}
      {page === 'after' && <>
        <UiCard>
          <SymptomPresence label={symptomsOnly ? '현재 어깨 통증' : '촬영 후 어깨 통증'} present={shoulderPainPresence(symptoms)}
            onPresence={value => updateSymptoms(current => setShoulderPainPresence(current, value, afterSource))}
            value={symptoms.pain_after} onScore={value => updateSymptoms(current => setAfterPain(current, value, afterSource))} disabled={inputLocked} />
        </UiCard>
        <UiListRow title="추가 증상" subtitle={extraCount ? `${extraCount}개 항목 입력` : '통증 부위, 목 통증, 팔 저림'} onPress={() => navigate('extras')} disabled={inputLocked} />
        {!symptomsOnly && capture && !draft.pendingSave && !submission.queued && <UiListRow title="영상 없이 증상만 저장" onPress={() => {
          Alert.alert('증상만 저장할까요?', '이번 기록에는 영상과 분석 결과를 연결하지 않아요.', [
            { text: '취소', style: 'cancel' }, { text: '증상만 저장', onPress: () => void submission.submit(movementId, true) },
          ])
        }} disabled={saveBlocked} />}
      </>}
      {page === 'extras' && <View>
        <UiListRow title="통증 부위·점수" value={painRegions.length ? `${painRegions.length}곳` : '미입력'} onPress={() => navigate('regions')} disabled={inputLocked} />
        <UiListRow title="목 통증·팔 저림" value={symptoms.neck_pain != null || symptoms.arm_tingling != null ? '입력됨' : '미입력'} onPress={() => navigate('neck')} disabled={inputLocked} />
        <UiListRow title="기타 통증" value={symptoms.other_pain_location?.trim() ? '입력됨' : '미입력'} onPress={() => navigate('other')} disabled={inputLocked} />
      </View>}
      {page === 'regions' && <UiCard title="아픈 부위를 선택해 주세요">
        <Text style={flowStyles.caption}>다시 누르면 선택이 해제돼요.</Text>
        <View pointerEvents={inputLocked ? 'none' : 'auto'} onLayout={event => setChartWidth(event.nativeEvent.layout.width)}>
          {chartWidth > 0 && <BodyChart selected={painRegions} onToggle={id => setPainRegions(painRegions.includes(id) ? painRegions.filter(item => item !== id) : [...painRegions, id])} width={chartWidth} />}
        </View>
        <Text style={flowStyles.caption}>{painRegions.length ? painRegions.map(regionLabel).join(', ') : '선택한 부위 없음'}</Text>
      </UiCard>}
      {page === 'region-scores' && <UiCard>
        {painGroups.length ? painGroups.map(group => <PainScale key={group} label={`${GROUP_LABELS[group]} 통증`} value={groupPain[group] ?? null} disabled={inputLocked}
          onChange={value => setSymptom('group_pain', previous => ({ ...previous, [group]: value }))} />) : <Text style={flowStyles.caption}>추가로 입력할 부위가 없어요.</Text>}
      </UiCard>}
      {page === 'neck' && <UiCard>
        <SymptomPresence label="목 통증" present={symptoms.neck_pain} onPresence={value => updateSymptoms(current => setNeckPainPresence(current, value))}
          value={groupPain.neck} onScore={value => updateSymptoms(current => value === 0 ? setNeckPainPresence(current, false) : { ...current, neck_pain: true, group_pain: { ...current.group_pain, neck: value } })} disabled={inputLocked} />
        <SymptomPresence label="팔 저림" present={symptoms.arm_tingling} onPresence={value => updateSymptoms(current => setArmTinglingPresence(current, value))}
          value={symptoms.arm_tingling_score} onScore={value => updateSymptoms(current => setArmTinglingScore(current, value))}
          minimumLabel="0 저림 없음" maximumLabel="10 매우 심한 저림" disabled={inputLocked} />
      </UiCard>}
      {page === 'other' && <UiCard title="그 밖에 아픈 곳이 있나요?">
        <TextInput accessibilityLabel="기타 통증 부위" value={symptoms.other_pain_location ?? ''}
          onChangeText={value => updateSymptoms(current => ({ ...current, other_pain_location: value, other_pain_score: null }))}
          editable={!inputLocked} maxLength={1000} placeholder="아픈 부위를 적어 주세요" placeholderTextColor={theme.text.secondary} multiline style={flowStyles.input} />
      </UiCard>}
    </ScrollView>
    <View style={[flowStyles.footer, { paddingBottom: Math.max(insets.bottom, theme.space[16]) }]}>
      <UiButton {...primary} />
      {page === 'target' && <View style={flowStyles.alternativeActions}>
        <View style={s.flex1}><UiButton title="영상 가져오기" secondary disabled={captureBlocked}
          icon={<ImageIcon size={20} color={theme.action.primary} />} onPress={() => void pickVideo()} /></View>
        <View style={s.flex1}><UiButton title="증상만 기록" secondary disabled={captureBlocked}
          icon={<ClipboardList size={20} color={theme.action.primary} />} onPress={() => {
            if (!captureBlocked) navigate('after', { recordMode: 'symptoms' })
          }} /></View>
      </View>}
    </View>
    <CameraRecorder visible={cameraOpen} movementId={movementId} side={side} onClose={() => { cameraPreparation.current = null; setCameraOpen(false) }} onRecorded={handleRecorded} />
  </KeyboardAvoidingView>
}

const flowStyles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: theme.ui.screenPadding, paddingTop: theme.ui.sectionGap, paddingBottom: theme.ui.sectionGap, gap: theme.ui.sectionGap },
  footer: { paddingHorizontal: theme.ui.screenPadding, paddingTop: theme.space[12], gap: theme.space[12], borderTopWidth: 1, borderTopColor: theme.border.divider, backgroundColor: theme.surface.card },
  alternativeActions: { flexDirection: 'row', alignItems: 'stretch', gap: theme.space[12] },
  progress: { flexDirection: 'row', paddingHorizontal: theme.ui.screenPadding, gap: theme.space[8] },
  progressItem: { flex: 1, gap: theme.space[8] },
  progressBar: { height: 3, borderRadius: theme.radius[12] },
  progressText: { fontSize: theme.fontSize[12], color: theme.text.secondary, textAlign: 'center' },
  choices: { gap: theme.space[8] },
  movement: { minHeight: theme.ui.rowHeight, padding: theme.space[16], borderRadius: theme.ui.controlRadius, borderWidth: 1, borderColor: theme.border.divider, backgroundColor: theme.surface.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space[12] },
  movementText: { flex: 1, fontSize: theme.ui.bodySize, fontWeight: theme.fontWeight[600], color: theme.text.primary },
  selected: { backgroundColor: theme.action.soft, borderColor: theme.action.primary },
  selectedText: { color: theme.action.primary, fontWeight: theme.fontWeight[600] },
  radio: { width: theme.ui.iconSize, height: theme.ui.iconSize, borderRadius: theme.ui.controlRadius, borderWidth: 1, borderColor: theme.border.control, alignItems: 'center', justifyContent: 'center' },
  radioSelected: { backgroundColor: theme.action.primary, borderColor: theme.action.primary },
  disabled: { opacity: 0.45 },
  context: { color: theme.text.secondary, fontSize: theme.ui.captionSize },
  caption: { color: theme.text.secondary, fontSize: theme.ui.captionSize, lineHeight: theme.lineHeight[22] },
  input: { minHeight: 104, borderWidth: 1, borderColor: theme.border.control, borderRadius: theme.ui.controlRadius, padding: theme.space[12], fontSize: theme.ui.bodySize, color: theme.text.primary, backgroundColor: theme.surface.card, textAlignVertical: 'top' },
})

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
  const openAccount = useContext(AccountMenuContext)
  const insets = useSafeAreaInsets()
  const [page, setPage] = useState('summary')
  const scroll = useRef(null)
  const navigate = next => { setPage(next); scroll.current?.scrollTo({ y: 0, animated: false }) }
  const goBack = () => page === 'summary' ? onBack() : navigate('summary')
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true })
    return () => subscription.remove()
  }, [page, onBack])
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
  const primaryKey = armMetricKey(record)
  const primaryValue = metricValue(record, primaryKey)
  const previousValue = metricValue(previous, primaryKey)
  const primaryMetric = record.analysis?.status === 'completed' ? record.analysis.result?.metrics[primaryKey] : null
  const externalRotation = primaryKey === 'external_rotation_deg'
  const romInput = { movement: record.movement_id, side: record.setup.side, angle: externalRotation ? primaryValue : elevationAngle(record.analysis), symptoms,
    painOnsetAngle: record.pain_onset_observation?.status === 'available' ? record.pain_onset_observation.angle_deg : null,
    other: otherMovementAngle(record, records), comfortRange: record.analysis?.result?.versions.protocol === COMFORT_CAPTURE_PROTOCOL }
  const comparisonAngleLabel = !externalRotation && romInput.angle !== null && (primaryKey !== 'arm_elevation_deg' || primaryValue !== romInput.angle)
    ? metricValue(record, 'arm_elevation_deg') !== null ? '비교에 사용한 팔 거상각' : '비교에 사용한 관찰 최대각'
    : undefined
  const hasInterpretation = record.analysis?.status === 'completed' && (externalRotation || romInput.angle !== null)
  const hasRelatedDetails = !!(record.video || record.video_id || hasInterpretation)
  const titles = { summary: '측정 결과', video: '영상 보기', interpretation: '결과 해석', analysis: '분석 상세' }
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
  return <View style={s.flex1}>
    <Header title={titles[page]} onBack={goBack} />
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.main, { paddingBottom: Math.max(theme.space[24], insets.bottom) }]}>
      <DataNotice source={source} />
      {page === 'summary' && <>
        <Text style={s.cardSub}>{recordDate(record.captured_at)} · {movementLabel(record.movement_id, catalog)} · {record.setup.side === 'left' ? '왼팔' : '오른팔'}</Text>
        <RomAssessmentCard {...romInput} compact comparisonAngleLabel={comparisonAngleLabel} onEditProfile={() => openAccount('profile')} />
        <UiCard>
          <Text style={s.analysisBadge}>{analysisLabel(record)}</Text>
          {primaryValue !== null ? <>
            <Text style={s.metricLabel}>{metricLabel(primaryKey, record.analysis)}</Text>
            <Text style={s.resultValue}>{formatMetric(primaryValue, primaryMetric?.unit)}</Text>
            <Text style={s.cardSub}>{previousValue !== null ? `이전 기록 대비 ${formatDelta(primaryValue - previousValue, '°')}` : '같은 조건의 이전 기록 없음'}</Text>
          </> : <Text style={s.cardTitle}>{!record.video_id ? '증상만 기록했어요' : record.analysis?.status === 'completed' ? '대표 각도 측정 불가' : record.analysis?.status === 'failed' ? '분석을 완료하지 못했어요' : '결과를 준비하고 있어요'}</Text>}
          {externalRotation && primaryMetric && primaryMetric.quality.status !== 'available'
            ? <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>{externalRotationQualityMessage(primaryMetric.quality.reasons) ?? '외회전 분석에 제한이 있어요. 분석 상세에서 이유를 확인해 주세요.'}</Text>
            : primaryValue !== null && primaryMetric?.quality.status === 'caution' && <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>측정 품질에 주의가 필요해요. 분석 상세를 확인해 주세요.</Text>}
          {!!record.analysis?.error && <UiStatusNotice title="분석 실패" message={record.analysis.error} tone="error" />}
          {record.video_id && record.analysis?.status === 'failed' && <UiButton title="분석 다시 시도" secondary busy={retrying} onPress={() => void retryAnalysis()} />}
          {!!retryError && <Text accessibilityRole="alert" style={[s.cardSub, { color: theme.feedback.error.color }]}>{retryError}</Text>}
        </UiCard>
        <SymptomDetails symptoms={symptoms} movementId={record.movement_id} />
        {hasRelatedDetails && <UiCard style={{ gap: 0 }}>
          {!!record.video && <UiListRow title="영상 보기" onPress={() => navigate('video')} />}
          {hasInterpretation && <UiListRow title="결과 해석" onPress={() => navigate('interpretation')} />}
          {!!record.video_id && <UiListRow title="분석 상세" onPress={() => navigate('analysis')} />}
        </UiCard>}
      </>}
      {page === 'video' && (record.video ? <View>
        {symptoms.pain_onset ? <PainOnsetReview key={record.video.id} uri={mediaUrl(record.video.playback_url)} videoId={record.video.id} analysis={record.analysis} onset={symptoms.pain_onset} observation={record.pain_onset_observation} /> : <CapturePreview key={record.video.id} uri={mediaUrl(record.video.playback_url)} />}
        {!symptoms.pain_onset && <View style={s.durationBadge}><Play size={13} color={theme.text.onDark} fill={theme.text.onDark} /><Text style={s.durationText}>{durationLabel(record.video.duration_seconds)}</Text></View>}
      </View> : <UiStatusNotice title="영상 없는 기록" message="영상 없이 저장한 증상 기록이에요." />)}
      {page === 'analysis' && <View style={[s.card, s.shadowSm]}>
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
                <Text style={s.cardSub}>{metric.quality.status === 'available' ? '분석 가능' : metric.quality.status === 'caution' ? '주의' : '측정 불가'} · 유효 분석 구간 {(metric.quality.valid_duration_ratio * 100).toFixed(1)}% · {externalRotation ? '각도 계산' : '유효 반복'} {metric.quality.valid_rep_count}회</Text>
                <Text style={s.cardSub}>최장 누락 {metric.quality.longest_missing_seconds.toFixed(2)}초 · {metric.quality.validation_status === 'unvalidated' ? '오차 검증 전' : metric.quality.validation_status}</Text>
                {metric.quality.reasons.map(reason => <Text key={reason} style={s.cardSub}>· {qualityReason(reason)}</Text>)}
              </>}
            </View>
          })}
        </View>
        <MovementTiming analysis={record.analysis} />
        <Text style={s.cardSub}>변화량은 관찰된 수치 차이예요. 진단·치료 효과·최소검출변화를 판정하지 않아요.</Text>
      </View>}
      {page === 'interpretation' && <>
        <RomAssessmentCard {...romInput} comparisonAngleLabel={comparisonAngleLabel} onEditProfile={() => openAccount('profile')} />
        {externalRotation && <UiCard><ExternalRotationSummary analysis={record.analysis} /></UiCard>}
      </>}
      {page === 'analysis' && <><View style={[s.card, s.shadowSm]}><Text style={s.cardTitle}>촬영 조건·분석 이력</Text>
        <Text style={s.cardSub}>{isFrontView(record.setup.movement_id ?? record.movement_id) ? '정면 촬영' : `화면 ${record.setup.facing_direction === 'left' ? '왼쪽' : '오른쪽'}을 바라봄`} · 렌즈 높이 {record.setup.lens_height_cm == null ? '미입력' : `${record.setup.lens_height_cm}cm`} · 거리 {record.setup.distance_cm == null ? '미입력' : `${record.setup.distance_cm}cm`}</Text>
        {/* Records before the motion sensor kept the old manual check chips. */}
        <Text style={s.cardSub}>{deviceSummary(record.setup) ?? `삼각대 ${record.setup.tripod_used ? '확인' : '미확인'} · 수평 ${record.setup.level_confirmed ? '확인' : '미확인'} (수동 체크)`} · {isFrontView(record.setup.movement_id ?? record.movement_id) ? '정면' : '측면'} {record.setup.side_view_confirmed ? '확인' : '미확인'}</Text>
        {deviceWarning(record.setup) && <Text style={[s.cardSub, { color: theme.feedback.warning.color }]}>{deviceWarning(record.setup)}</Text>}
        <Text style={s.cardSub}>계산 기준: {armMetricKey(record) === 'external_rotation_deg' ? '반대 팔 길이로 정규화한 외회전 추정각' : record.analysis?.result?.versions.metric === '2d-angles-v1' ? '이전 버전의 어깨–골반 기준' : armMetricKey(record) === 'arm_trunk_angle_deg' ? '이전 기록의 표면 기준축 상대각' : '화면 수직 기준 팔 각도'}</Text>
        {armMetricKey(record) === 'external_rotation_deg' && <Text style={s.cardSub}>촬영 카메라: {record.setup.camera_facing === 'front' ? '전면' : record.setup.camera_facing === 'back' ? '후면' : '미확인'} · 좌우 반전: {record.setup.video_mirrored == null ? '미확인' : record.setup.video_mirrored ? '있음' : '없음'} · 팔꿈치 90°·반대 팔 내림: {record.setup.external_rotation_setup_confirmed ? '사용자가 직접 확인' : '미확인'}</Text>}
        <Text style={s.cardSub}>조명: {record.setup.lighting || '미입력'} · 복장: {record.setup.clothing || '미입력'}{record.setup.notes ? `\n${record.setup.notes}` : ''}</Text>
        <Text style={s.cardSub}>{record.analysis_history?.length ? record.analysis_history.map(item => `${item.id.slice(0, 8)} · ${analysisLabel({ analysis: item, video_id: item.video_id })}`).join('\n') : '분석 이력 없음'}</Text>
        {record.analysis?.result?.versions && <Text style={s.cardSub}>{Object.entries(record.analysis.result.versions).map(([key, value]) => `${key}: ${value}`).join('\n')}</Text>}
      </View>
      {!!exportError && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{exportError}</Text>}
      {record.analysis?.status === 'completed' && <Pressable disabled={exporting} onPress={() => void downloadFrames()} style={s.outlineButton}><FileDown size={17} color={theme.action.primary} /><Text style={s.outlineButtonText}>{exporting ? '내보내는 중' : '프레임별 CSV 내보내기'}</Text></Pressable>}
      </>}
    </ScrollView>
  </View>
}

function Records({ onOpen, source }) {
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
    <Header title="내 기록" right={
      <View style={s.row8}>
      <Pressable disabled={exporting || !records.length} onPress={() => Alert.alert('보고서 내보내기', '내 계정에 저장된 기록을 내보내요.', [
        { text: 'CSV', onPress: () => void download('csv') }, { text: 'PDF', onPress: () => void download('pdf') }, { text: '취소', style: 'cancel' },
      ])} accessibilityRole="button" accessibilityLabel={exporting ? '보고서 내보내는 중' : '보고서 내보내기'} style={[s.iconButton, (exporting || !records.length) && { opacity: 0.4 }]}>{exporting ? <ActivityIndicator color={theme.action.primary} /> : <FileDown size={22} color={theme.text.secondary} />}</Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="설정" onPress={() => openAccount()} style={s.iconButton}><Settings size={22} color={theme.text.secondary} /></Pressable>
      </View>
    } />
    <View style={[s.main, { gap: theme.space[12] }]}>
      <DataNotice source={source} />
      {!!error && <Text accessibilityRole="alert" style={[s.tipText, { color: theme.feedback.error.color }]}>{error}</Text>}
      {source.loaded && !records.length && <View style={s.card}><Text style={s.cardTitle}>아직 저장된 기록이 없어요.</Text><Text style={s.cardSub}>새 기록에서 영상이나 증상을 저장하면 여기에 표시돼요.</Text></View>}
      {records.map(record => {
        const pain = metricValue(record, 'pain')
        const angle = measurement(metricValue(record, armMetricKey(record)), '°', '—')
        const painText = pain !== null ? `${pain}점` : record.symptoms.shoulder_pain === true ? '있음' : record.symptoms.shoulder_pain === false ? '없음' : '미입력'
        return <Pressable key={record.id} accessibilityRole="button" accessibilityLabel={`${recordDate(record.captured_at)}, 각도 ${angle === '—' ? '측정값 없음' : angle}, 통증 ${painText}`} onPress={() => onOpen(record)} style={({ pressed }) => [s.recordRow, pressed && { backgroundColor: theme.action.soft }]}>
          <View style={s.rowBetween}>
            <Text style={s.recordTitle}>{recordDate(record.captured_at)}</Text>
            <ChevronRight size={18} color={theme.text.secondary} />
          </View>
          <View style={s.row12}>
            <View style={s.recordValueCell}><Text style={s.recordValueLabel}>각도</Text><Text style={s.recordAngle}>{angle}</Text></View>
            <View style={s.recordValueCell}><Text style={s.recordValueLabel}>통증</Text><Text style={s.recordPain}>{painText}</Text></View>
          </View>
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
      <Icon size={theme.ui.iconSize} color={color} strokeWidth={active ? 2.5 : 2} />
      <Text style={[s.navText, { color }, active && s.navTextActive]}>{label}</Text>
    </Pressable>
  )
}

function BottomNav({ tab, setTab }) {
  const insets = useSafeAreaInsets()
  return (
    <View accessibilityRole="tablist" style={[s.nav, { paddingBottom: Math.max(8, insets.bottom) }]}>
      <NavItem label="대시보드" Icon={BarChart3} active={tab === 'dashboard'} onPress={() => setTab('dashboard')} />
      <NavItem label="기록하기" Icon={Plus} active={tab === 'record'} onPress={() => setTab('record')} />
      <NavItem label="내 기록" Icon={HeartPulse} active={tab === 'records'} onPress={() => setTab('records')} />
    </View>
  )
}

export default function MotionMonitor() {
  return <SubmissionOutboxProvider><MonitorScreen /></SubmissionOutboxProvider>
}

function MonitorScreen() {
  const [accountPage, setAccountPage] = useState(null)
  const openAccount = page => setAccountPage(page === 'profile' ? 'profile' : 'menu')
  const [tab, setTab] = useState('dashboard')
  const [trendMovement, setTrendMovement] = useState('shoulder_flexion')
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
    ? <DetailView key={selectedRecord.id} record={selectedRecord} records={source.items} catalog={catalogState.catalog} source={{ ...source, error: detailError || source.error, refresh: () => { source.refresh(); openRecord(selectedRecord) } }} onBack={() => { opened.current += 1; setDetail(null); setDetailError('') }} />
    : tab === 'dashboard'
      ? <Dashboard source={source} onOpen={openRecord} onRecord={() => setTab('record')} trendMovement={trendMovement} onTrendMovementChange={setTrendMovement} />
      : tab === 'record'
        ? <RecordFlow catalogState={catalogState} onSaved={record => { opened.current += 1; setTab('records'); setDetail(record); setDetailError(''); source.refresh() }} onBack={() => { setTab('dashboard'); source.refresh() }} />
        : <Records source={source} onOpen={openRecord} />
  return <CompletionNotificationsProvider onOpenRecord={record => { setAccountPage(null); setTab('records'); openRecord(record); source.refresh() }}><AccountMenuContext.Provider value={openAccount}><SafeAreaView edges={['top', 'left', 'right']} style={s.screen}>
    <CompletionNotificationBanner />
    {selectedRecord || tab === 'record' ? content : <ScrollView key={tab} style={s.flex1} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets><PendingSubmissionNotice />{content}</ScrollView>}
    {!detail && tab !== 'record' && <BottomNav tab={tab} setTab={setTab} />}
    {accountPage && <AccountScreen initialPage={accountPage} onBack={() => setAccountPage(null)} />}
  </SafeAreaView></AccountMenuContext.Provider></CompletionNotificationsProvider>
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.surface.page },
  flex1: { flex: 1 },
  row8: { flexDirection: 'row', gap: theme.space[8] },
  row12: { flexDirection: 'row', gap: theme.space[12] },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[8] },
  main: { gap: theme.ui.sectionGap, paddingHorizontal: theme.ui.screenPadding, paddingBottom: theme.space[24] },

  shadowSm: {},
  shadowSoft: {},
  primaryShadow: {},

  header: { flexDirection: 'row', alignItems: 'center', gap: theme.space[12], paddingHorizontal: theme.ui.screenPadding, paddingTop: theme.space[20], paddingBottom: theme.space[20] },
  title: { fontSize: theme.ui.titleSize, fontWeight: theme.fontWeight[700], letterSpacing: theme.tracking.tight, color: theme.text.primary },
  subtitle: { marginTop: theme.space[4], fontSize: theme.fontSize[14], color: theme.text.secondary },
  iconButton: { width: 48, height: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: theme.ui.controlRadius, borderWidth: 1, borderColor: theme.border.divider, backgroundColor: theme.surface.card },

  latestCard: { borderRadius: theme.ui.cardRadius, backgroundColor: theme.action.primary, padding: theme.space[20] },
  latestTitle: { fontSize: theme.ui.bodySize, fontWeight: theme.fontWeight[600], color: theme.action.onPrimary },
  latestDate: { marginTop: theme.space[4], fontSize: theme.ui.captionSize, color: theme.action.onPrimary },
  latestMeasurement: { marginTop: theme.space[20], flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: theme.space[8] },
  latestValue: { fontSize: theme.ui.resultSize, fontWeight: theme.fontWeight[700], letterSpacing: theme.tracking.tight, color: theme.action.onPrimary },
  latestStatus: { fontSize: theme.ui.sectionTitleSize, fontWeight: theme.fontWeight[600], color: theme.action.onPrimary },
  latestLabel: { fontSize: theme.ui.captionSize, color: theme.action.onPrimary },
  summaryTile: { flex: 1, borderRadius: theme.ui.cardRadius, borderWidth: 1, borderColor: theme.border.divider, backgroundColor: theme.surface.card, padding: theme.ui.cardPadding, gap: theme.space[8] },
  summaryLabel: { fontSize: theme.ui.captionSize, color: theme.text.secondary },
  summaryValue: { fontSize: theme.fontSize[28], fontWeight: theme.fontWeight[700], color: theme.text.primary },
  summaryUnit: { fontSize: theme.ui.captionSize, fontWeight: theme.fontWeight[500], color: theme.text.secondary },

  card: { borderRadius: theme.ui.cardRadius, borderWidth: 1, borderColor: theme.border.divider, backgroundColor: theme.surface.card, padding: theme.ui.cardPadding },
  cardTitle: { fontSize: theme.ui.sectionTitleSize, fontWeight: theme.fontWeight[600], color: theme.text.primary },
  cardSub: { marginTop: theme.space[4], fontSize: theme.ui.captionSize, lineHeight: theme.lineHeight[22], color: theme.text.secondary },
  sectionTitle: { fontSize: theme.ui.sectionTitleSize, fontWeight: theme.fontWeight[600], color: theme.text.primary },
  sectionLabel: { marginBottom: theme.space[8], fontSize: theme.ui.bodySize, fontWeight: theme.fontWeight[600], color: theme.text.primary },
  preparationDivider: { marginTop: theme.space[8], paddingTop: theme.space[4], borderTopWidth: 1, borderTopColor: theme.border.divider },
  disclosureAction: { minHeight: 44, justifyContent: 'center', paddingVertical: theme.space[8] },

  segment: { flexDirection: 'row', gap: theme.space[4], borderRadius: theme.radius[12], backgroundColor: theme.surface.muted, padding: theme.space[4] },
  segmentItem: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[9], paddingVertical: theme.space[8] },
  segmentItemActive: { backgroundColor: theme.surface.card, ...theme.elevation.segment },
  segmentText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], color: theme.text.secondary },
  segmentTextActive: { color: theme.action.primary },
  readout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: theme.space[12] },
  readoutDate: { fontSize: theme.ui.captionSize, color: theme.text.secondary },
  readoutValue: { fontSize: theme.fontSize[28], fontWeight: theme.fontWeight[700] },
  changeSummary: { alignItems: 'flex-end', gap: theme.space[4] },
  changeCaption: { fontSize: theme.fontSize[12], color: theme.text.secondary },
  changeValue: { fontSize: theme.ui.sectionTitleSize, fontWeight: theme.fontWeight[600] },
  chartEmpty: { paddingVertical: theme.space[24], textAlign: 'center', fontSize: theme.ui.captionSize, color: theme.text.secondary },
  chartArea: { marginTop: theme.space[8], height: CHART_HEIGHT, flexDirection: 'row' },
  yAxis: { width: Y_AXIS_WIDTH },
  yTick: { position: 'absolute', right: 6, fontSize: theme.fontSize[10], color: theme.text.secondary },
  chartHit: { position: 'absolute', top: 0, bottom: 0 },

  camera: { height: 288, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: theme.radius[32], backgroundColor: theme.surface.dark },
  cameraCaptionText: { fontSize: theme.fontSize[11], textAlign: 'center', color: theme.camera.text },


  stepper: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.space[20], paddingBottom: theme.space[8] },
  stepperItem: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: theme.space[8] },
  stepperCircle: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[14] },
  stepperText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[700] },
  stepperBar: { flex: 1, height: 4, borderRadius: theme.radius[2] },

  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: theme.space[4], borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.border.control, backgroundColor: theme.surface.card, paddingHorizontal: theme.space[12], paddingVertical: theme.space[8] },
  chipText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], color: theme.text.secondary },

  primaryButton: { minHeight: theme.ui.controlHeight, padding: theme.space[12], flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.space[8], borderRadius: theme.ui.controlRadius, backgroundColor: theme.action.primary },
  primaryButtonText: { fontSize: theme.ui.bodySize, fontWeight: theme.fontWeight[600], color: theme.action.onPrimary },
  outlineButton: { minHeight: theme.ui.controlHeight, padding: theme.space[12], flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.space[8], borderRadius: theme.ui.controlRadius, borderWidth: 1, borderColor: theme.border.control, backgroundColor: theme.surface.card },
  outlineButtonText: { fontSize: theme.ui.bodySize, fontWeight: theme.fontWeight[600], color: theme.text.primary },
  linkText: { textAlign: 'center', fontSize: theme.ui.captionSize, fontWeight: theme.fontWeight[600], color: theme.action.primary },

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
  metricLabel: { fontSize: theme.ui.bodySize, fontWeight: theme.fontWeight[500], color: theme.text.primary },
  metricSub: { marginTop: theme.space[2], fontSize: theme.ui.captionSize, color: theme.text.secondary },
  metricValue: { fontSize: theme.fontSize[16], fontWeight: theme.fontWeight[700], color: theme.text.primary },
  metricDelta: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600] },
  symptomRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: theme.space[8] },
  symptomSection: { borderTopWidth: 1, borderTopColor: theme.border.divider, paddingTop: theme.space[16], gap: theme.space[12] },
  tag: { overflow: 'hidden', borderRadius: theme.radius.pill, paddingHorizontal: theme.space[10], paddingVertical: theme.space[4], fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600] },
  quote: { marginTop: theme.space[16], overflow: 'hidden', borderRadius: theme.radius[12], backgroundColor: theme.surface.muted, padding: theme.space[12], fontSize: theme.fontSize[14], lineHeight: theme.lineHeight[22], color: theme.text.secondary },

  exportButton: { flexDirection: 'row', alignItems: 'center', gap: theme.space[6], borderRadius: theme.radius[12], borderWidth: 1, borderColor: theme.border.control, backgroundColor: theme.surface.card, paddingHorizontal: theme.space[12], paddingVertical: theme.space[8] },
  exportText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], color: theme.text.secondary },
  recordRow: { gap: theme.space[12], borderRadius: theme.ui.cardRadius, borderWidth: 1, borderColor: theme.border.divider, backgroundColor: theme.surface.card, padding: theme.ui.cardPadding },
  recordTitle: { flexShrink: 1, fontSize: theme.ui.bodySize, fontWeight: theme.fontWeight[600], color: theme.text.primary },
  recordValueCell: { flex: 1, flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: theme.space[8] },
  recordValueLabel: { fontSize: theme.ui.captionSize, color: theme.text.secondary },
  recordAngle: { fontSize: theme.fontSize[24], fontWeight: theme.fontWeight[700], color: theme.action.primary },
  recordPain: { fontSize: theme.fontSize[24], fontWeight: theme.fontWeight[600], color: theme.text.primary },
  resultValue: { fontSize: theme.ui.resultSize, fontWeight: theme.fontWeight[700], color: theme.action.primary },

  nav: { flexDirection: 'row', alignItems: 'stretch', borderTopWidth: 1, borderTopColor: theme.border.divider, backgroundColor: theme.surface.card, paddingHorizontal: theme.space[8], paddingTop: theme.space[8], gap: theme.space[8] },
  navItem: { flex: 1, minHeight: theme.ui.navHeight, alignItems: 'center', justifyContent: 'center', gap: theme.space[4], borderRadius: theme.ui.controlRadius, paddingHorizontal: theme.space[4], paddingVertical: theme.space[8] },
  navItemActive: { backgroundColor: theme.action.soft },
  navText: { fontSize: theme.fontSize[12], fontWeight: theme.fontWeight[600], textAlign: 'center' },
  navTextActive: { fontWeight: theme.fontWeight[800] },
})
