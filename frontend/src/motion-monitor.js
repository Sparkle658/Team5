import { useState } from 'react'
import {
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
  Eye,
  EyeOff,
  FileDown,
  HeartPulse,
  History,
  Info,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  Video,
  X,
} from 'lucide-react-native'
import CameraRecorder from './camera-recorder'
import BodyChart from './body-chart'
import { GROUP_LABELS, regionLabel, selectedGroups } from './body-chart-data'

// Tailwind palette values used by the web version
const c = {
  white: '#ffffff',
  bg: '#f7fafb',
  slate50: '#f8fafc',
  slate100: '#f1f5f9',
  slate200: '#e2e8f0',
  slate300: '#cbd5e1',
  slate400: '#94a3b8',
  slate500: '#64748b',
  slate600: '#475569',
  slate700: '#334155',
  slate800: '#1e293b',
  slate900: '#0f172a',
  teal50: '#f0fdfa',
  teal100: '#ccfbf1',
  teal200: '#99f6e4',
  teal300: '#5eead4',
  teal500: '#14b8a6',
  teal600: '#0d9488',
  teal700: '#0f766e',
  teal800: '#115e59',
  teal900: '#134e4a',
  violet50: '#f5f3ff',
  violet500: '#8b5cf6',
  violet600: '#7c3aed',
  violet700: '#6d28d9',
  amber50: '#fffbeb',
  amber300: '#fcd34d',
  amber500: '#f59e0b',
  amber600: '#d97706',
  amber700: '#b45309',
  rose50: '#fff1f2',
  rose700: '#be123c',
}

const sessions = [
  { id: 's1', date: '2026년 10월 27일', time: '오전 09:42', movement: '팔 앞으로 들기', painScore: 3, painLocations: ['오른쪽 어깨', '등 위쪽'], shoulderElevation: 145, trunkTilt: 8, headTrunkAlignment: 94, confidence: 94, treatments: ['스트레칭', '휴식'], notes: '아침 스트레칭 후 뻣뻣함이 줄었어요.', duration: '00:18' },
  { id: 's2', date: '2026년 10월 25일', time: '오후 06:18', movement: '팔 옆으로 들기', painScore: 4, painLocations: ['오른쪽 어깨'], shoulderElevation: 138, trunkTilt: 10, headTrunkAlignment: 91, confidence: 91, treatments: ['물리치료'], notes: '어깨 높이 위로 올릴 때 약간 불편했어요.', duration: '00:21' },
  { id: 's3', date: '2026년 10월 23일', time: '오전 08:55', movement: '팔 앞으로 들기', painScore: 5, painLocations: ['목', '오른쪽 어깨'], shoulderElevation: 132, trunkTilt: 12, headTrunkAlignment: 88, confidence: 89, treatments: ['진통제 복용'], notes: '약을 먹고 나서 긴장감이 줄었어요.', duration: '00:17' },
  { id: 's4', date: '2026년 10월 20일', time: '오후 07:31', movement: '목 돌리기', painScore: 6, painLocations: ['목', '등 위쪽'], shoulderElevation: 126, trunkTilt: 15, headTrunkAlignment: 84, confidence: 86, treatments: ['휴식'], notes: '왼쪽으로 돌릴 때 움직임이 제한됐어요.', duration: '00:23' },
  { id: 's5', date: '2026년 10월 17일', time: '오전 09:10', movement: '팔 앞으로 들기', painScore: 7, painLocations: ['오른쪽 어깨', '허리'], shoulderElevation: 119, trunkTilt: 18, headTrunkAlignment: 80, confidence: 83, treatments: ['진통제 복용', '휴식'], notes: '기준 측정 세션이에요.', duration: '00:20' },
]

const trend = [
  { day: '18', pain: 7, shoulder: 119, tilt: 18, head: 80 }, { day: '19', pain: 7, shoulder: 121, tilt: 17, head: 81 }, { day: '20', pain: 6, shoulder: 126, tilt: 15, head: 84 }, { day: '21', pain: 6, shoulder: 128, tilt: 14, head: 85 }, { day: '22', pain: 5, shoulder: 130, tilt: 13, head: 87 }, { day: '23', pain: 5, shoulder: 132, tilt: 12, head: 88 }, { day: '24', pain: 4, shoulder: 136, tilt: 11, head: 90 }, { day: '25', pain: 4, shoulder: 138, tilt: 10, head: 91 }, { day: '26', pain: 3, shoulder: 142, tilt: 9, head: 93 }, { day: '27', pain: 3, shoulder: 145, tilt: 8, head: 94 },
]

const tones = {
  teal: { bg: c.teal50, fg: c.teal700 },
  purple: { bg: c.violet50, fg: c.violet700 },
  amber: { bg: c.amber50, fg: c.amber700 },
}

function MetricPill({ label, value, tone = 'teal' }) {
  return (
    <View style={[s.pill, { backgroundColor: tones[tone].bg }]}>
      <Text style={[s.pillLabel, { color: tones[tone].fg }]}>{label.toUpperCase()}</Text>
      <Text style={[s.pillValue, { color: tones[tone].fg }]}>{value}</Text>
    </View>
  )
}

function Header({ title, subtitle, onHelp, onBack, right }) {
  return (
    <View style={s.header}>
      {onBack && (
        <Pressable accessibilityLabel="뒤로 가기" onPress={onBack} style={[s.iconButton, { marginRight: 12 }]}>
          <ArrowLeft size={18} color={c.slate900} />
        </Pressable>
      )}
      <View style={s.flex1}>
        <Text style={s.brand}>테스트</Text>
        <Text style={s.title}>{title}</Text>
        <Text style={s.subtitle}>{subtitle}</Text>
      </View>
      {onHelp && (
        <Pressable accessibilityLabel="도움말 열기" onPress={onHelp} style={[s.iconButton, s.shadowSm]}>
          <CircleHelp size={19} color={c.slate600} />
        </Pressable>
      )}
      {right}
    </View>
  )
}

function Chip({ label, active, onPress, activeStyle, icon }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && activeStyle.box]}>
      {icon}
      <Text style={[s.chipText, active && activeStyle.text]}>{label}</Text>
    </Pressable>
  )
}

// MDC (minimal detectable change): changes smaller than this are within measurement error.
// TODO: 임시값이에요. 연구 근거로 확정한 MDC 값으로 바꿔 주세요.
const MDC = { shoulder: 8, tilt: 3, pain: 2 }

const chartMetrics = {
  shoulder: {
    label: '어깨 각도', unit: '°', color: c.teal500, min: 100, max: 160, step: 20,
    description: '팔을 들어 올린 최대 각도예요. 클수록 팔을 더 높이 들었다는 뜻이에요.',
    upText: '더 높이 들 수 있게 됨', downText: '드는 높이가 낮아짐',
  },
  tilt: {
    label: '몸통 기울기', unit: '°', color: c.violet500, min: 0, max: 20, step: 5,
    description: '팔을 드는 동안 몸통이 옆으로 기울어진 각도예요. 작을수록 몸통을 덜 기울이고 움직였다는 뜻이에요.',
    upText: '몸통이 더 기울어짐', downText: '몸통이 덜 기울어짐',
  },
  pain: {
    label: '통증 점수', unit: '점', color: c.amber500, min: 0, max: 10, step: 2,
    description: '측정할 때 직접 입력한 통증 점수예요. 0점은 통증 없음, 10점은 극심한 통증이에요.',
    upText: '통증이 늘어남', downText: '통증이 줄어듦',
  },
}

const CHART_HEIGHT = 160
const CHART_PAD = 8
const Y_AXIS_WIDTH = 36

function TrendChart({ showNote }) {
  const [metricKey, setMetricKey] = useState('shoulder')
  const [selected, setSelected] = useState(trend.length - 1)
  const [width, setWidth] = useState(0)
  const m = chartMetrics[metricKey]
  const ticks = []
  for (let value = m.min; value <= m.max; value += m.step) ticks.push(value)
  const x = (index) => CHART_PAD + (index * (width - CHART_PAD * 2)) / (trend.length - 1)
  const y = (value) => CHART_PAD + (1 - (value - m.min) / (m.max - m.min)) * (CHART_HEIGHT - CHART_PAD * 2)
  const hitWidth = width / (trend.length - 1)

  return (
    <View style={{ marginTop: 16 }}>
      <View style={s.segment}>
        {Object.entries(chartMetrics).map(([key, item]) => (
          <Pressable key={key} onPress={() => setMetricKey(key)} style={[s.segmentItem, key === metricKey && s.segmentItemActive]}>
            <Text style={[s.segmentText, key === metricKey && s.segmentTextActive]}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.readout}>
        <Text style={s.readoutDate}>10월 {trend[selected].day}일</Text>
        <Text style={[s.readoutValue, { color: m.color }]}>{trend[selected][metricKey]}{m.unit}</Text>
      </View>
      <View style={s.chartArea}>
        <View style={s.yAxis}>
          {ticks.map((tick) => (
            <Text key={tick} style={[s.yTick, { top: y(tick) - 7 }]}>{tick}{m.unit}</Text>
          ))}
        </View>
        <View style={s.flex1} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {width > 0 && (
            <>
              <Svg width={width} height={CHART_HEIGHT}>
                {ticks.map((tick) => (
                  <Line key={tick} x1={0} x2={width} y1={y(tick)} y2={y(tick)} stroke={c.slate200} strokeDasharray="4 4" />
                ))}
                <Line x1={x(selected)} x2={x(selected)} y1={0} y2={CHART_HEIGHT} stroke={c.slate300} />
                <Polyline
                  points={trend.map((item, index) => `${x(index)},${y(item[metricKey])}`).join(' ')}
                  fill="none"
                  stroke={m.color}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {trend.map((item, index) => (
                  <Circle
                    key={item.day}
                    cx={x(index)}
                    cy={y(item[metricKey])}
                    r={index === selected ? 5 : 3}
                    fill={index === selected ? m.color : c.white}
                    stroke={m.color}
                    strokeWidth={2}
                  />
                ))}
              </Svg>
              {trend.map((item, index) => (
                <Pressable
                  key={item.day}
                  accessibilityLabel={`10월 ${item.day}일 ${m.label} ${item[metricKey]}${m.unit}`}
                  onPress={() => setSelected(index)}
                  style={[s.chartHit, { left: x(index) - hitWidth / 2, width: hitWidth }]}
                />
              ))}
            </>
          )}
        </View>
      </View>
      <View style={s.xAxis}>
        {width > 0 && trend.map((item, index) => (
          <Text key={item.day} style={[s.xTick, { left: x(index) - 12 }, index === selected && { color: c.slate700, fontWeight: '700' }]}>
            {item.day}
          </Text>
        ))}
      </View>
      {showNote && <Text style={s.chartNote}>{m.description}</Text>}
    </View>
  )
}

const baseline = sessions[sessions.length - 1]
const latest = sessions[0]
const shortDate = (date) => date.replace(/^\d+년 /, '')

const comparisons = [
  { key: 'shoulder', from: baseline.shoulderElevation, to: latest.shoulderElevation },
  { key: 'tilt', from: baseline.trunkTilt, to: latest.trunkTilt },
  { key: 'pain', from: baseline.painScore, to: latest.painScore },
]

function formatDelta(delta, unit) {
  if (delta === 0) return `0${unit}`
  return `${delta > 0 ? '+' : '−'}${Math.abs(delta)}${unit}`
}

function ComparisonRow({ metricKey, from, to, last }) {
  const m = chartMetrics[metricKey]
  const delta = to - from
  const meaningful = Math.abs(delta) > MDC[metricKey]
  return (
    <View style={[s.compareRow, !last && s.compareDivider]}>
      <View style={s.rowBetween}>
        <Text style={s.compareName}>{m.label}</Text>
        <Text style={s.compareValues}>
          {from}{m.unit} → {to}{m.unit}  <Text style={s.compareDelta}>{formatDelta(delta, m.unit)}</Text>
        </Text>
      </View>
      <View style={[s.rowBetween, { marginTop: 6 }]}>
        <Text style={s.compareDirection}>{delta === 0 ? '변화 없음' : delta > 0 ? m.upText : m.downText}</Text>
        <Text style={[s.mdcBadge, meaningful ? s.mdcMeaningful : s.mdcNoise]}>
          {meaningful ? '의미 있는 변화' : '측정 오차 범위'}
        </Text>
      </View>
    </View>
  )
}

function greeting(hour = new Date().getHours()) {
  if (hour >= 5 && hour < 11) return '좋은 아침이에요'
  if (hour >= 11 && hour < 17) return '좋은 점심이에요'
  if (hour >= 17 && hour < 21) return '좋은 저녁이에요'
  return '좋은 밤이에요'
}

function Dashboard({ onRecord }) {
  const [showInfo, setShowInfo] = useState(false)
  const [showMdcInfo, setShowMdcInfo] = useState(false)
  return (
    <View>
      <Header title={greeting()} />
      <View style={s.main}>
        <View style={s.row8}>
          <MetricPill label="현재 통증" value={`${latest.painScore} / 10`} tone="amber" />
          <MetricPill label="최근 어깨 각도" value={`${latest.shoulderElevation}°`} />
          <MetricPill label="측정 횟수" value="이번 주 5회" tone="purple" />
        </View>
        <View style={[s.card, s.shadowSoft]}>
          <View style={s.rowBetween}>
            <View style={s.flex1}>
              <Text style={s.cardTitle}>기간별 움직임 변화</Text>
              <Text style={s.cardSub}>최근 10일 · 점을 누르면 그날의 값을 볼 수 있어요</Text>
            </View>
            <Pressable
              accessibilityLabel="차트 정보"
              accessibilityState={{ expanded: showInfo }}
              onPress={() => setShowInfo((v) => !v)}
              hitSlop={8}
              style={s.infoButton}
            >
              <Info size={16} color={showInfo ? c.teal600 : c.slate400} />
            </Pressable>
          </View>
          <TrendChart showNote={showInfo} />
        </View>
        <View style={s.darkCard}>
          <View style={s.rowBetween}>
            <View style={s.flex1}>
              <Text style={s.darkEyebrow}>기간 비교</Text>
              <Text style={s.darkTitle}>{shortDate(baseline.date)} → {shortDate(latest.date)}</Text>
            </View>
            <Pressable
              accessibilityLabel="기간 비교 정보"
              accessibilityState={{ expanded: showMdcInfo }}
              onPress={() => setShowMdcInfo((v) => !v)}
              hitSlop={8}
              style={[s.infoButton, s.infoButtonDark]}
            >
              <Info size={16} color={showMdcInfo ? c.teal300 : c.slate400} />
            </Pressable>
          </View>
          <View style={{ marginTop: 12 }}>
            {comparisons.map((item, index) => (
              <ComparisonRow key={item.key} metricKey={item.key} from={item.from} to={item.to} last={index === comparisons.length - 1} />
            ))}
          </View>
          {showMdcInfo && (
            <Text style={s.mdcNote}>
              변화량이 최소 탐지 변화량보다 클 때만 ‘의미 있는 변화’로 표시해요. 그보다 작은 변화는 측정 오차일 수 있어요.
            </Text>
          )}
          {/* <Pressable onPress={onRecord} style={s.whiteButton}>
            <Text style={s.whiteButtonText}>오늘의 체크인 시작하기</Text>
            <ArrowRight size={17} color={c.slate900} />
          </Pressable> */}
          {/* 기록하기랑 중복됨 */}
        </View>
        {/* <View style={s.privacy}>
          <View style={s.privacyIcon}><ShieldCheck size={20} color={c.teal700} /></View>
          <View style={s.flex1}>
            <Text style={s.privacyTitle}>내 데이터는 안전하게 보호돼요</Text>
            <Text style={s.privacyText}>움직임 영상은 암호화되며 본인만 볼 수 있어요.</Text>
          </View>
        </View> */}
      </View>
    </View>
  )
}

const keypoints = [
  ['39%', '47%', c.amber300], ['59%', '47%', c.amber300], ['35%', '58%', c.teal300],
  ['63%', '58%', c.teal300], ['45%', '36%', c.teal300], ['55%', '36%', c.teal300],
]

function CameraMock({ preview = false }) {
  return (
    <View style={s.camera}>
      <View style={s.cameraGlow} />
      <View style={s.guideBody} />
      <View style={s.guideHead} />
      <View style={s.guideTorso} />
      <View style={s.cameraCaption}>
        <Text style={s.cameraCaptionText}>{preview ? '자세 키포인트를 감지했어요' : '상체가 가이드 안에 들어오도록 맞춰 주세요'}</Text>
      </View>
      {preview && keypoints.map(([left, top, color]) => (
        <View key={left + top} style={[s.keypoint, { left, top, backgroundColor: color }]} />
      ))}
    </View>
  )
}

// 기록하기 단계별 도움말
const helpContent = {
  1: {
    title: '촬영 준비하기',
    steps: [
      ['01', '휴대폰 놓기', '카메라를 가슴 높이에 두고 약 2m 떨어져 주세요.'],
      ['02', '밝은 곳 찾기', '창문을 바라보고 강한 역광은 피해 주세요.'],
      ['03', '자연스럽게 움직이기', '상체 전체가 화면에 나오게 하고 가이드를 따라 주세요.'],
    ],
  },
  2: {
    title: '촬영 결과 보는 법',
    steps: [
      ['01', '신뢰도 확인하기', '자세를 얼마나 정확히 인식했는지 나타내요. 신뢰도가 낮다면 ‘다시 촬영’을 눌러 주세요.'],
      ['02', '키포인트 확인하기', '영상 위 점이 어깨와 팔꿈치 위치에 맞게 찍혔는지 확인해 주세요.'],
      ['03', '측정 결과 읽기', '어깨는 팔을 들어 올린 최대 각도로, 클수록 높이 들었다는 뜻이에요. 몸통 기울기는 작을수록 몸통을 덜 기울였다는 뜻이에요.'],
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
              <X size={18} color={c.slate500} />
            </Pressable>
          </View>
          <View style={{ marginTop: 20, gap: 16 }}>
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
          <Pressable onPress={onClose} style={[s.primaryButton, { marginTop: 24 }]}>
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
          <View style={[s.stepperCircle, { backgroundColor: item <= step ? c.teal600 : c.slate100 }]}>
            {item < step
              ? <Check size={14} color={c.white} />
              : <Text style={[s.stepperText, { color: item <= step ? c.white : c.slate400 }]}>{item}</Text>}
          </View>
          <View style={[s.stepperBar, { backgroundColor: item < step ? c.teal600 : c.slate100 }]} />
        </View>
      ))}
    </View>
  )
}

const movements = ['팔 앞으로 들기', '팔 옆으로 들기', '목 돌리기']
const situationOptions = ['팔을 들 때', '오래 앉은 뒤', '자고 일어나서', '운동 중', '컴퓨터 작업 중']
const treatmentOptions = ['스트레칭', '근력 운동', '물리치료', '진통제 복용', '휴식']

const solidTeal = { box: { borderColor: c.teal600, backgroundColor: c.teal600 }, text: { color: c.white } }
const softTeal = { box: { borderColor: c.teal600, backgroundColor: c.teal50 }, text: { color: c.teal700 } }
const softViolet = { box: { borderColor: c.violet500, backgroundColor: c.violet50 }, text: { color: c.violet700 } }

function RecordFlow({ onSaved, onBack }) {
  const [step, setStep] = useState(1)
  const [movement, setMovement] = useState('팔 앞으로 들기')
  const [showHelp, setShowHelp] = useState(true)
  // 통증 부위 그림에서 고른 세부 부위 id, 큰 부위(목·어깨·등)별 강도
  const [painRegions, setPainRegions] = useState([])
  const [groupPain, setGroupPain] = useState({ neck: 3, shoulder: 3, back: 3 })
  const [situations, setSituations] = useState([])
  const [treatments, setTreatments] = useState(['스트레칭'])
  const [chartWidth, setChartWidth] = useState(0)
  const painGroups = selectedGroups(painRegions)
  const [cameraOpen, setCameraOpen] = useState(false)
  // local file uri of the recorded clip, to be uploaded for pose analysis
  const [videoUri, setVideoUri] = useState(null)
  const openCamera = () => {
    setShowHelp(false)
    setCameraOpen(true)
  }
  const handleRecorded = (uri) => {
    setVideoUri(uri)
    setCameraOpen(false)
    setStep(2)
  }
  const toggle = (value, values, setValues) =>
    setValues(values.includes(value) ? values.filter((item) => item !== value) : [...values, value])

  return (
    <View>
      <Header
        title={step === 1 ? '움직임 기록하기' : step === 2 ? '촬영 결과 확인' : '오늘 몸 상태는 어떤가요?'}
        subtitle={step === 1 ? '간단한 체크인은 3분이면 끝나요.' : step === 2 ? '움직임 패턴이 잘 인식됐어요.' : '증상을 입력하면 오늘 기록이 완료돼요.'}
        onHelp={() => setShowHelp(true)}
        onBack={onBack}
      />
      <Stepper step={step} />
      <View style={[s.main, { gap: 20, paddingTop: 16 }]}>
        {step === 1 && (
          <>
            <View>
              <Text style={s.sectionLabel}>동작 선택</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {movements.map((item) => (
                  <Chip key={item} label={item} active={movement === item} onPress={() => setMovement(item)} activeStyle={solidTeal} />
                ))}
              </ScrollView>
            </View>
            <CameraMock />
            <View style={s.row12}>
              <Pressable onPress={openCamera} style={s.outlineButton}><Video size={17} color={c.slate700} /><Text style={s.outlineButtonText}>영상 촬영</Text></Pressable>
              <Pressable style={s.outlineButton}><FileDown size={17} color={c.slate700} /><Text style={s.outlineButtonText}>갤러리에서 업로드</Text></Pressable>
            </View>
            <View style={s.tip}>
              <Target size={18} color={c.teal600} style={{ marginTop: 2 }} />
              <Text style={s.tipText}>휴대폰을 고정하고 양쪽 팔꿈치가 화면에 보이게 해 주세요. 저장하기 전에 촬영 품질을 확인해 드려요.</Text>
            </View>
            <Pressable onPress={() => setStep(2)} style={[s.primaryButton, s.tealShadow]}>
              <Text style={s.primaryButtonText}>샘플 영상으로 계속하기</Text>
              <ArrowRight size={17} color={c.white} />
            </Pressable>
          </>
        )}
        {step === 2 && (
          <>
            <CameraMock preview />
            <View style={s.privacy}>
              <View style={s.privacyIcon}><ShieldCheck size={21} color={c.teal700} /></View>
              <View style={s.flex1}>
                <Text style={[s.privacyTitle, { fontWeight: '700' }]}>촬영 품질 좋음 · 신뢰도 94%</Text>
                <Text style={s.privacyText}>가려진 부분 없이 전체 움직임이 잘 보였어요.</Text>
              </View>
            </View>
            <View style={[s.card, s.shadowSm, { borderRadius: 16 }]}>
              <View style={s.rowBetween}>
                <View>
                  <Text style={s.sectionTitle}>측정 결과</Text>
                  <Text style={s.cardSub}>{movement}</Text>
                </View>
                <Activity size={21} color={c.teal600} />
              </View>
              <View style={[s.row8, { marginTop: 16 }]}>
                <MetricPill label="어깨" value="145°" />
                <MetricPill label="몸통 기울기" value="8°" tone="purple" />
              </View>
            </View>
            <View style={s.row12}>
              <Pressable onPress={() => setStep(1)} style={[s.outlineButton, { minHeight: 48 }]}>
                <RotateCcw size={16} color={c.slate700} /><Text style={s.outlineButtonText}>다시 촬영</Text>
              </Pressable>
              <Pressable onPress={() => setStep(3)} style={[s.primaryButton, { flex: 1.5 }]}>
                <Text style={s.primaryButtonText}>다음</Text><ArrowRight size={17} color={c.white} />
              </Pressable>
            </View>
          </>
        )}
        {step === 3 && (
          <>
            <View style={[s.card, s.shadowSm, { borderRadius: 16 }]}>
              <Text style={s.sectionTitle}>1. 어디가 아픈가요?</Text>
              <Text style={s.cardSub}>그림에서 아픈 부위를 모두 눌러 주세요. 다시 누르면 해제돼요.</Text>
              <View style={{ marginTop: 12 }} onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}>
                {chartWidth > 0 && (
                  <BodyChart
                    selected={painRegions}
                    onToggle={(id) => toggle(id, painRegions, setPainRegions)}
                    width={chartWidth}
                  />
                )}
              </View>
              <Text style={s.selectedRegions}>
                {painRegions.length > 0 ? painRegions.map(regionLabel).join(', ') : '선택한 부위가 없어요 (통증 없음)'}
              </Text>
            </View>
            <View style={[s.card, s.shadowSm, { borderRadius: 16 }]}>
              <Text style={s.sectionTitle}>2. 얼마나 아픈가요?</Text>
              {painGroups.length === 0 ? (
                <Text style={s.cardSub}>아픈 부위를 고르면 부위별로 강도를 입력할 수 있어요.</Text>
              ) : (
                painGroups.map((group) => (
                  <View key={group} style={{ marginTop: 12 }}>
                    <View style={s.rowBetween}>
                      <Text style={s.metricLabel}>{GROUP_LABELS[group]}</Text>
                      <Text style={s.painValue}>{groupPain[group]}<Text style={s.painUnit}> / 10</Text></Text>
                    </View>
                    <Slider
                      accessibilityLabel={`${GROUP_LABELS[group]} 통증 강도 0에서 10`}
                      style={{ marginTop: 4, height: 40 }}
                      minimumValue={0}
                      maximumValue={10}
                      step={1}
                      value={groupPain[group]}
                      onValueChange={(value) => setGroupPain((prev) => ({ ...prev, [group]: value }))}
                      minimumTrackTintColor={c.teal600}
                      maximumTrackTintColor={c.slate200}
                      thumbTintColor={c.teal600}
                    />
                    <View style={s.rowBetween}>
                      <Text style={s.tinyMuted}>통증 없음</Text>
                      <Text style={s.tinyMuted}>극심한 통증</Text>
                    </View>
                  </View>
                ))
              )}
            </View>
            <View style={[s.card, s.shadowSm, { borderRadius: 16 }]}>
              <Text style={s.sectionTitle}>3. 언제 아팠고, 어떤 관리를 했나요?</Text>
              <Text style={[s.tinyMuted, { marginTop: 12, marginBottom: 8, fontSize: 12 }]}>아팠던 상황</Text>
              <View style={s.wrap}>
                {situationOptions.map((item) => (
                  <Chip key={item} label={item} active={situations.includes(item)} onPress={() => toggle(item, situations, setSituations)} activeStyle={softTeal} />
                ))}
              </View>
              <Text style={[s.tinyMuted, { marginTop: 16, marginBottom: 8, fontSize: 12 }]}>최근 운동·치료</Text>
              <View style={s.wrap}>
                {treatmentOptions.map((item) => (
                  <Chip key={item} label={item} active={treatments.includes(item)} onPress={() => toggle(item, treatments, setTreatments)} activeStyle={softViolet} />
                ))}
              </View>
              <TextInput
                accessibilityLabel="메모"
                placeholder="그 밖에 달라진 점이 있나요? (선택)"
                placeholderTextColor={c.slate400}
                multiline
                style={[s.notes, { marginTop: 16 }]}
              />
            </View>
            <Pressable onPress={onSaved} style={[s.primaryButton, s.tealShadow]}>
              <Text style={s.primaryButtonText}>기록 저장</Text><Check size={17} color={c.white} />
            </Pressable>
            <Pressable onPress={() => setStep(2)}>
              <Text style={s.linkText}>뒤로가기</Text>
            </Pressable>
          </>
        )}
      </View>
      <HelpModal visible={showHelp} step={step} onClose={() => setShowHelp(false)} />
      <CameraRecorder visible={cameraOpen} onClose={() => setCameraOpen(false)} onRecorded={handleRecorded} />
    </View>
  )
}

const deltaColors = { teal: c.teal600, purple: c.violet600, amber: c.amber600 }

function DetailView({ record, onBack }) {
  const [overlay, setOverlay] = useState(true)
  const metrics = [
    ['최대 어깨 거상 각도', `${record.shoulderElevation}°`, '+26°', 'teal'],
    ['몸통 / 등 기울기', `${record.trunkTilt}°`, '−10°', 'purple'],
  ]
  return (
    <View>
      <View style={[s.header, { alignItems: 'center', justifyContent: 'flex-start', gap: 12 }]}>
        <Pressable accessibilityLabel="기록으로 돌아가기" onPress={onBack} style={s.iconButton}>
          <ArrowLeft size={18} color={c.slate900} />
        </Pressable>
        <View>
          <Text style={s.brand}>측정 리포트</Text>
          <Text style={[s.title, { fontSize: 20, marginTop: 0 }]}>{record.date}</Text>
        </View>
      </View>
      <View style={s.main}>
        <View>
          <CameraMock preview={overlay} />
          <View style={s.durationBadge}>
            <Play size={13} color={c.white} fill={c.white} />
            <Text style={s.durationText}>{record.duration}</Text>
          </View>
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: overlay }}
            accessibilityLabel="스켈레톤 표시"
            onPress={() => setOverlay((v) => !v)}
            hitSlop={8}
            style={s.overlayToggle}
          >
            {overlay ? <Eye size={16} color={c.white} /> : <EyeOff size={16} color={c.white} />}
          </Pressable>
        </View>
        <View style={[s.card, s.shadowSm]}>
          <View style={s.rowBetween}>
            <Text style={s.cardTitle}>움직임 지표</Text>
            <Text style={s.confidenceBadge}>신뢰도 {record.confidence}%</Text>
          </View>
          <View style={{ marginTop: 16, gap: 12 }}>
            {metrics.map(([label, value, delta, tone], index) => (
              <View key={label} style={[s.rowBetween, index < metrics.length - 1 && s.metricDivider]}>
                <View>
                  <Text style={s.metricLabel}>{label}</Text>
                  <Text style={s.metricSub}>이전 측정 대비</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.metricValue}>{value}</Text>
                  <Text style={[s.metricDelta, { color: deltaColors[tone] }]}>{delta}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
        <View style={[s.card, s.shadowSm]}>
          <Text style={s.cardTitle}>증상 기록</Text>
          <View style={[s.rowBetween, { marginTop: 16 }]}>
            <Text style={{ fontSize: 14, color: c.slate500 }}>통증 강도</Text>
            <Text style={[s.painValue, { fontSize: 18 }]}>{record.painScore} / 10</Text>
          </View>
          <View style={[s.wrap, { marginTop: 12 }]}>
            {record.painLocations.map((item) => <Text key={item} style={[s.tag, { backgroundColor: c.rose50, color: c.rose700 }]}>{item}</Text>)}
            {record.treatments.map((item) => <Text key={item} style={[s.tag, { backgroundColor: c.violet50, color: c.violet700 }]}>{item}</Text>)}
          </View>
          <Text style={s.quote}>“{record.notes}”</Text>
        </View>
      </View>
    </View>
  )
}

function painTone(score) {
  if (score <= 3) return { backgroundColor: c.teal50, color: c.teal700 }
  if (score <= 5) return { backgroundColor: c.amber50, color: c.amber700 }
  return { backgroundColor: c.rose50, color: c.rose700 }
}

function Records({ onOpen }) {
  return (
    <View>
      <Header
        title="내 기록"
        subtitle="지금까지의 움직임 기록을 한곳에서 볼 수 있어요."
        right={
          <Pressable style={[s.exportButton, s.shadowSm]}>
            <FileDown size={15} color={c.slate600} />
            <Text style={s.exportText}>CSV 내보내기</Text>
          </Pressable>
        }
      />
      <View style={[s.main, { gap: 12 }]}>
        <View style={s.recordsSummary}>
          <View style={[s.row8, { alignItems: 'center' }]}>
            <History size={18} color={c.teal700} />
            <Text style={s.recordsCount}>총 5회 기록</Text>
          </View>
          <Text style={{ fontSize: 12, color: c.teal700 }}>10월 17일 – 10월 27일</Text>
        </View>
        {sessions.map((record) => {
          const tone = painTone(record.painScore)
          return (
            <Pressable key={record.id} onPress={() => onOpen(record)} style={[s.recordRow, s.shadowSoft]}>
              <View style={[s.painBox, { backgroundColor: tone.backgroundColor }]}>
                <Text style={[s.painBoxValue, { color: tone.color }]}>{record.painScore}</Text>
                <Text style={[s.painBoxLabel, { color: tone.color }]}>통증</Text>
              </View>
              <View style={s.flex1}>
                <Text numberOfLines={1} style={s.recordTitle}>{record.date} · {record.time}</Text>
                <Text style={s.recordSub}>어깨 최대 각도: <Text style={s.recordStrong}>{record.shoulderElevation}°</Text></Text>
                <View style={s.recordTags}>
                  {record.treatments.map((item) => (
                    <Text key={item} numberOfLines={1} style={s.recordTag}>{item}</Text>
                  ))}
                </View>
              </View>
              <ChevronRight size={18} color={c.slate300} />
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

function NavItem({ label, Icon, active, onPress }) {
  const color = active ? c.teal800 : c.slate400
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
      <Pressable onPress={() => setTab('record')} style={[s.navRecord, s.tealShadow]}>
        <Text style={s.navPlus}>+</Text>
        <Text style={s.navRecordText}>기록하기</Text>
      </Pressable>
      <NavItem label="내 기록" Icon={HeartPulse} active={tab === 'records'} onPress={() => setTab('records')} />
    </View>
  )
}

export default function MotionMonitor() {
  const [tab, setTab] = useState('dashboard')
  const [detail, setDetail] = useState(null)
  const content = detail
    ? <DetailView record={detail} onBack={() => setDetail(null)} />
    : tab === 'dashboard'
      ? <Dashboard onRecord={() => setTab('record')} />
      : tab === 'record'
        ? <RecordFlow onSaved={() => setTab('records')} onBack={() => setTab('dashboard')} />
        : <Records onOpen={setDetail} />

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={s.screen}>
      {/* key resets scroll position when the screen changes */}
      <ScrollView key={detail ? detail.id : tab} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {content}
      </ScrollView>
      {!detail && tab !== 'record' && <BottomNav tab={tab} setTab={setTab} />}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  flex1: { flex: 1 },
  row8: { flexDirection: 'row', gap: 8 },
  row12: { flexDirection: 'row', gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  main: { gap: 16, paddingHorizontal: 16, paddingBottom: 112 },

  shadowSm: { shadowColor: '#0f172a', shadowOpacity: 0.06, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  shadowSoft: { shadowColor: '#0f172a', shadowOpacity: 0.05, shadowRadius: 15, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  tealShadow: { shadowColor: c.teal600, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6 },

  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 28, paddingBottom: 16 },
  brand: { fontSize: 12, fontWeight: '600', letterSpacing: 2, color: c.teal600 },
  title: { marginTop: 4, fontSize: 24, fontWeight: '700', letterSpacing: -0.5, color: c.slate900 },
  subtitle: { marginTop: 4, fontSize: 14, color: c.slate500 },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, borderWidth: 1, borderColor: c.slate200, backgroundColor: c.white },

  pill: { flex: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  pillLabel: { fontSize: 10, fontWeight: '600', letterSpacing: 1, opacity: 0.7 },
  pillValue: { marginTop: 2, fontSize: 14, fontWeight: '700' },

  card: { borderRadius: 24, borderWidth: 1, borderColor: c.slate100, backgroundColor: c.white, padding: 16 },
  cardTitle: { fontSize: 16, fontWeight: '600', color: c.slate900 },
  cardSub: { marginTop: 4, fontSize: 12, color: c.slate500 },
  infoButton: { borderRadius: 999, backgroundColor: c.slate50, padding: 8 },
  infoButtonDark: { backgroundColor: 'rgba(255,255,255,0.08)' },
  sectionTitle: { fontSize: 14, fontWeight: '600', color: c.slate800 },
  sectionLabel: { marginBottom: 8, fontSize: 14, fontWeight: '600', color: c.slate800 },

  segment: { flexDirection: 'row', gap: 4, borderRadius: 12, backgroundColor: c.slate100, padding: 4 },
  segmentItem: { flex: 1, alignItems: 'center', borderRadius: 9, paddingVertical: 8 },
  segmentItemActive: { backgroundColor: c.white, shadowColor: '#0f172a', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { fontSize: 12, fontWeight: '600', color: c.slate500 },
  segmentTextActive: { color: c.slate900 },
  readout: { marginTop: 16, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  readoutDate: { fontSize: 12, fontWeight: '500', color: c.slate500 },
  readoutValue: { fontSize: 22, fontWeight: '700' },
  chartArea: { marginTop: 8, height: CHART_HEIGHT, flexDirection: 'row' },
  yAxis: { width: Y_AXIS_WIDTH },
  yTick: { position: 'absolute', right: 6, fontSize: 10, color: c.slate400 },
  chartHit: { position: 'absolute', top: 0, bottom: 0 },
  xAxis: { height: 18, marginTop: 4, marginLeft: Y_AXIS_WIDTH },
  xTick: { position: 'absolute', width: 24, textAlign: 'center', fontSize: 10, fontWeight: '500', color: c.slate400 },
  chartNote: { marginTop: 12, borderRadius: 12, backgroundColor: c.slate50, padding: 12, fontSize: 12, lineHeight: 18, color: c.slate500, overflow: 'hidden' },

  darkCard: { borderRadius: 24, backgroundColor: c.slate900, padding: 20, shadowColor: '#0f172a', shadowOpacity: 0.16, shadowRadius: 15, shadowOffset: { width: 0, height: 12 }, elevation: 6 },
  darkEyebrow: { fontSize: 12, fontWeight: '500', letterSpacing: 1.5, color: c.teal300 },
  darkTitle: { marginTop: 4, fontSize: 18, fontWeight: '600', color: c.white },
  compareRow: { paddingVertical: 12 },
  compareDivider: { borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.1)' },
  compareName: { fontSize: 14, fontWeight: '600', color: c.white },
  compareValues: { fontSize: 14, color: c.slate300 },
  compareDelta: { fontWeight: '700', color: c.white },
  compareDirection: { flex: 1, fontSize: 12, color: c.teal200 },
  mdcBadge: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, fontSize: 11, fontWeight: '600' },
  mdcMeaningful: { backgroundColor: 'rgba(45,212,191,0.2)', color: c.teal200 },
  mdcNoise: { backgroundColor: 'rgba(255,255,255,0.1)', color: c.slate300 },
  mdcNote: { marginTop: 8, fontSize: 11, lineHeight: 16, color: c.slate400 },
  whiteButton: { marginTop: 20, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 12, backgroundColor: c.white, paddingHorizontal: 16 },
  whiteButtonText: { fontSize: 14, fontWeight: '600', color: c.slate900 },

  privacy: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, borderColor: c.teal100, backgroundColor: c.teal50, padding: 16 },
  privacyIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: c.teal100 },
  privacyTitle: { fontSize: 14, fontWeight: '600', color: c.teal900 },
  privacyText: { marginTop: 2, fontSize: 12, lineHeight: 18, color: c.teal700 },

  camera: { height: 288, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 32, backgroundColor: c.slate900 },
  cameraGlow: { position: 'absolute', top: '10%', width: 260, height: 260, borderRadius: 130, backgroundColor: c.slate700, opacity: 0.35 },
  // guides are positioned explicitly so they stay centered in the 288px-tall camera box
  guideBody: { position: 'absolute', top:' 14', left: '50%', marginLeft: -88, width: 176, height: 260, borderRadius: 88, borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(94,234,212,0.9)' },
  guideHead: { position: 'absolute', top: 52, left: '50%', marginLeft: -30, width: 60, height: 60, borderRadius: 30, borderWidth: 2, borderColor: 'rgba(94,234,212,0.8)' },
  guideTorso: { position: 'absolute', top: 118, left: '50%', marginLeft: -62, width: 124, height: 124, borderRadius: 56, borderWidth: 2, borderColor: 'rgba(94,234,212,0.8)' },
  cameraCaption: { position: 'absolute', bottom: 16, borderRadius: 999, backgroundColor: 'rgba(15,23,42,0.6)', paddingHorizontal: 12, paddingVertical: 6 },
  cameraCaptionText: { fontSize: 11, textAlign: 'center', color: c.teal100 },
  keypoint: { position: 'absolute', width: 8, height: 8, borderRadius: 4 },

  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(2,6,23,0.4)', padding: 16 },
  modalCard: { borderRadius: 32, backgroundColor: c.white, padding: 24 },
  modalEyebrow: { fontSize: 12, fontWeight: '600', letterSpacing: 1.5, color: c.teal600 },
  modalTitle: { marginTop: 4, fontSize: 20, fontWeight: '700', color: c.slate900 },
  modalClose: { borderRadius: 999, backgroundColor: c.slate100, padding: 8 },
  stepNumber: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: c.teal50 },
  stepNumberText: { fontSize: 12, fontWeight: '700', color: c.teal700 },
  stepTitle: { fontSize: 14, fontWeight: '600', color: c.slate800 },
  stepText: { marginTop: 2, fontSize: 12, lineHeight: 18, color: c.slate500 },

  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingBottom: 8 },
  stepperItem: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepperCircle: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  stepperText: { fontSize: 12, fontWeight: '700' },
  stepperBar: { flex: 1, height: 4, borderRadius: 2 },

  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, borderWidth: 1, borderColor: c.slate200, backgroundColor: c.white, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { fontSize: 12, fontWeight: '600', color: c.slate600 },

  primaryButton: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12, backgroundColor: c.teal600 },
  primaryButtonText: { fontSize: 14, fontWeight: '600', color: c.white },
  outlineButton: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12, borderWidth: 1, borderColor: c.slate200, backgroundColor: c.white },
  outlineButtonText: { fontSize: 14, fontWeight: '600', color: c.slate700 },
  linkText: { textAlign: 'center', fontSize: 12, fontWeight: '600', color: c.slate500 },

  tip: { flexDirection: 'row', gap: 12, borderRadius: 16, backgroundColor: c.slate50, padding: 16 },
  tipText: { flex: 1, fontSize: 12, lineHeight: 18, color: c.slate500 },

  painValue: { fontSize: 24, fontWeight: '700', color: c.amber600 },
  painUnit: { fontSize: 12, fontWeight: '500', color: c.slate400 },
  tinyMuted: { fontSize: 10, color: c.slate400 },
  selectedRegions: { marginTop: 12, overflow: 'hidden', borderRadius: 12, backgroundColor: c.slate50, padding: 10, fontSize: 12, lineHeight: 18, color: c.slate600 },
  notes: { minHeight: 96, borderRadius: 16, borderWidth: 1, borderColor: c.slate200, backgroundColor: c.white, padding: 16, fontSize: 14, color: c.slate800, textAlignVertical: 'top' },

  durationBadge: { position: 'absolute', bottom: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, backgroundColor: 'rgba(15,23,42,0.7)', paddingHorizontal: 12, paddingVertical: 8 },
  durationText: { fontSize: 12, fontWeight: '600', color: c.white },
  overlayToggle: { position: 'absolute', bottom: 12, right: 12, width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: 'rgba(15,23,42,0.7)' },
  confidenceBadge: { overflow: 'hidden', borderRadius: 999, backgroundColor: c.teal50, paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, fontWeight: '600', color: c.teal700 },
  metricDivider: { borderBottomWidth: 1, borderBottomColor: c.slate100, paddingBottom: 12 },
  metricLabel: { fontSize: 14, fontWeight: '500', color: c.slate700 },
  metricSub: { marginTop: 2, fontSize: 12, color: c.slate400 },
  metricValue: { fontSize: 16, fontWeight: '700', color: c.slate900 },
  metricDelta: { fontSize: 12, fontWeight: '600' },
  tag: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, fontWeight: '600' },
  quote: { marginTop: 16, overflow: 'hidden', borderRadius: 12, backgroundColor: c.slate50, padding: 12, fontSize: 14, lineHeight: 22, color: c.slate600 },

  exportButton: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, borderWidth: 1, borderColor: c.slate200, backgroundColor: c.white, paddingHorizontal: 12, paddingVertical: 8 },
  exportText: { fontSize: 12, fontWeight: '600', color: c.slate600 },
  recordsSummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 16, backgroundColor: c.teal50, paddingHorizontal: 16, paddingVertical: 12 },
  recordsCount: { fontSize: 12, fontWeight: '600', color: c.teal800 },
  recordRow: { minHeight: 86, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, borderColor: c.slate100, backgroundColor: c.white, padding: 16 },
  painBox: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  painBoxValue: { fontSize: 18, fontWeight: '700', lineHeight: 20 },
  painBoxLabel: { fontSize: 9, fontWeight: '600' },
  recordTitle: { fontSize: 14, fontWeight: '600', color: c.slate800 },
  recordSub: { marginTop: 4, fontSize: 12, color: c.slate500 },
  recordStrong: { fontWeight: '600', color: c.slate700 },
  recordTags: { marginTop: 8, flexDirection: 'row', gap: 6, overflow: 'hidden' },
  recordTag: { flexShrink: 1, overflow: 'hidden', borderRadius: 999, backgroundColor: c.violet50, paddingHorizontal: 8, paddingVertical: 2, fontSize: 10, fontWeight: '600', color: c.violet700 },

  nav: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: c.slate100, backgroundColor: 'rgba(255,255,255,0.97)', paddingHorizontal: 16, paddingTop: 12 },
  navItem: { minWidth: 76, alignItems: 'center', gap: 4, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  navItemActive: { backgroundColor: c.teal100 },
  navText: { fontSize: 10, fontWeight: '600' },
  navTextActive: { fontWeight: '800' },
  navRecord: { marginTop: -28, width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 28, backgroundColor: c.teal600 },
  navPlus: { fontSize: 24, fontWeight: '300', lineHeight: 26, color: c.white },
  navRecordText: { fontSize: 10, fontWeight: '700', color: c.white },
})
