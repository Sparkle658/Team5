---
version: alpha
name: Team5 Motion Monitor
description: 화면별 목적을 분리한 블루·화이트 UI와 독립된 통증·추이 데이터 색상
colors:
  primary: '#176BDB'
  primary-pressed: '#1256B3'
  primary-soft: '#EEF5FF'
  navy: '#183153'
  on-dark-accent: '#B8D8FF'
  surface: '#FFFFFF'
  background: '#F5F8FC'
  on-surface: '#172033'
  on-surface-muted: '#626A7D'
  divider: '#DCE0E9'
  control-outline: '#7D8499'
  data-pain-low: '#0F766E'
  data-pain-low-surface: '#F0FDFA'
  data-pain-moderate: '#B45309'
  data-pain-moderate-surface: '#FFFBEB'
  data-pain-high: '#BE123C'
  data-pain-high-surface: '#FFF1F2'
  data-pain-location: '#F97316'
  data-pain-value: '#D97706'
  data-pain-control: '#0D9488'
  data-trend-arm: '#14B8A6'
  data-trend-arm-text: '#0D9488'
  data-trend-trunk: '#8B5CF6'
  data-trend-trunk-text: '#7C3AED'
  data-trend-pain: '#F59E0B'
  data-trend-pain-text: '#D97706'
  data-change-on-dark: '#99F6E4'
  data-change-highlight: '#2DD4BF'
  data-change-positive: '#16804A'
  data-change-negative: '#BE123C'
  data-change-neutral: '#626A7D'
  feedback-error: '#BE123C'
  feedback-error-surface: '#FFF1F2'
  feedback-error-on-dark: '#FDA4AF'
  feedback-warning: '#B45309'
  feedback-warning-surface: '#FFFBEB'
  core-result-blue: '#183153'
  core-result-blue-surface: '#EEF5FF'
  core-result-yellow: '#B45309'
  core-result-yellow-surface: '#FFFBEB'
  core-result-red: '#BE123C'
  core-result-red-surface: '#FFF1F2'
  core-result-unrated: '#172033'
  core-result-unrated-surface: '#FFFFFF'
typography:
  body:
    fontFamily: system-ui
    fontSize: 16px
  size-9: { fontSize: 9px }
  size-10: { fontSize: 10px }
  size-11: { fontSize: 11px }
  size-12: { fontSize: 12px }
  size-13: { fontSize: 13px }
  size-14: { fontSize: 14px }
  size-15: { fontSize: 15px }
  size-16: { fontSize: 16px }
  size-17: { fontSize: 17px }
  size-18: { fontSize: 18px }
  size-19: { fontSize: 19px }
  size-20: { fontSize: 20px }
  size-22: { fontSize: 22px }
  size-24: { fontSize: 24px }
  size-27: { fontSize: 27px }
  size-28: { fontSize: 28px }
  size-40: { fontSize: 40px }
  size-64: { fontSize: 64px }
  weight-300: { fontWeight: 300 }
  weight-500: { fontWeight: 500 }
  weight-600: { fontWeight: 600 }
  weight-700: { fontWeight: 700 }
  weight-800: { fontWeight: 800 }
  line-16: { lineHeight: 16px }
  line-17: { lineHeight: 17px }
  line-18: { lineHeight: 18px }
  line-20: { lineHeight: 20px }
  line-21: { lineHeight: 21px }
  line-22: { lineHeight: 22px }
  line-23: { lineHeight: 23px }
  line-24: { lineHeight: 24px }
  line-26: { lineHeight: 26px }
  line-28: { lineHeight: 28px }
  line-48: { lineHeight: 48px }
  tracking-tight: { letterSpacing: -0.5px }
  tracking-1: { letterSpacing: 1px }
  tracking-1-5: { letterSpacing: 1.5px }
  tracking-2: { letterSpacing: 2px }
spacing:
  '0': 0px
  '2': 2px
  '3': 3px
  '4': 4px
  '5': 5px
  '6': 6px
  '7': 7px
  '8': 8px
  '9': 9px
  '10': 10px
  '12': 12px
  '14': 14px
  '16': 16px
  '18': 18px
  '20': 20px
  '24': 24px
  '28': 28px
  '40': 40px
  '52': 52px
  '56': 56px
  '64': 64px
  '112': 112px
rounded:
  '2': 2px
  '4': 4px
  '9': 9px
  '12': 12px
  '14': 14px
  '16': 16px
  '20': 20px
  '24': 24px
  '28': 28px
  '30': 30px
  '32': 32px
  '56': 56px
  '88': 88px
  '130': 130px
  pill: 999px
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.surface}'
    rounded: '{rounded.12}'
    height: '{spacing.52}'
  button-primary-pressed:
    backgroundColor: '{colors.primary-pressed}'
    textColor: '{colors.surface}'
  button-secondary:
    backgroundColor: '{colors.primary-soft}'
    textColor: '{colors.on-surface}'
    rounded: '{rounded.12}'
    height: '{spacing.52}'
  card:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.on-surface}'
    rounded: '{rounded.16}'
    padding: '{spacing.16}'
  card-dark:
    backgroundColor: '{colors.navy}'
    textColor: '{colors.surface}'
    rounded: '{rounded.16}'
    padding: '{spacing.20}'
  input:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.on-surface}'
    typography: '{typography.body}'
    rounded: '{rounded.12}'
    height: '{spacing.52}'
  chip-selected:
    backgroundColor: '{colors.primary-soft}'
    textColor: '{colors.on-surface}'
    rounded: '{rounded.pill}'
  tab-active:
    backgroundColor: '{colors.primary-soft}'
    textColor: '{colors.primary}'
  metric-brand:
    backgroundColor: '{colors.primary-soft}'
    textColor: '{colors.navy}'
  metric-neutral:
    backgroundColor: '{colors.background}'
    textColor: '{colors.on-surface}'
  pain-low:
    backgroundColor: '{colors.data-pain-low-surface}'
    textColor: '{colors.data-pain-low}'
  pain-moderate:
    backgroundColor: '{colors.data-pain-moderate-surface}'
    textColor: '{colors.data-pain-moderate}'
  pain-high:
    backgroundColor: '{colors.data-pain-high-surface}'
    textColor: '{colors.data-pain-high}'
  feedback-error:
    backgroundColor: '{colors.feedback-error-surface}'
    textColor: '{colors.feedback-error}'
  feedback-warning:
    backgroundColor: '{colors.feedback-warning-surface}'
    textColor: '{colors.feedback-warning}'
  core-result-blue:
    backgroundColor: '{colors.core-result-blue-surface}'
    textColor: '{colors.core-result-blue}'
  core-result-yellow:
    backgroundColor: '{colors.core-result-yellow-surface}'
    textColor: '{colors.core-result-yellow}'
  core-result-red:
    backgroundColor: '{colors.core-result-red-surface}'
    textColor: '{colors.core-result-red}'
  core-result-unrated:
    backgroundColor: '{colors.core-result-unrated-surface}'
    textColor: '{colors.core-result-unrated}'
  camera:
    backgroundColor: '{colors.navy}'
    textColor: '{colors.surface}'
    rounded: '{rounded.32}'
---

# Team5 디자인 시스템

## Overview

영상으로 어깨 움직임을 기록하고 통증과 함께 확인하는 Expo / React Native 앱이다.
이 문서의 YAML이 디자인 토큰의 원본이다. 숫자는 React Native의 논리적 길이이며 PixelRatio를 추가로 곱하지 않는다.
형식은 [google-labs-code/design.md 명세](https://github.com/google-labs-code/design.md/blob/main/docs/spec.md)의 `alpha` 버전을 따른다.

사용자가 제공한 4번 참고 이미지의 흰 표면·블루 강조·정돈된 목록을 기준으로 한다. 팔레트는 참고 이미지에서 추출한 정확한 원본 HEX가 아니라 앱에 맞게 정한 값이다.
일반 UI는 라이트 테마, 카메라는 어두운 표면을 사용한다. 새 다크 테마·폰트·그라데이션·블러는 추가하지 않는다.

실행 경로는 `frontend/index.js → App.js → src/motion-monitor.js`다. 기존 MotionMonitor 안에서 화면을 분리하며 다른 Router 트리를 만들지 않는다.
대시보드는 최근 측정 결과를 파란 요약 카드로 강조하고, 통증·이번 주 기록 수와 흰 변화 그래프를 배치한다. 기존의 별도 기간 비교 카드는 그래프 옆의 짧은 변화량으로 합친다. 기록하기 버튼은 하단 바 안에서 나머지 두 항목과 같은 기준선에 배치한다.
움직임 변화에서는 ‘앞으로 들기·옆으로 들기·외회전’을 선택한다. 초기 선택은 앞으로 들기이며, 탭 이동이나 새 기록 수신으로 선택 동작이 바뀌지 않는다. 각 동작 안에서 같은 팔·비교 조건의 기록만 연결하며 비교 기준이 없는 과거 기록은 한 건만 표시한다. 최신 기록의 동작을 차트 전체에 자동 적용하지 않는다. 지표 이름은 ‘각도·통증’으로 간단히 표시하고 과거 지표는 원래 의미를 유지한다.
헤더에는 화면 제목과 필요한 행동만 둔다. 닉네임·시간대 인사말, 차트의 동작·측정 팔 설명, 제외된 기록 수 설명을 표시하지 않는다. 도움말 버튼·정보 아이콘·별도 도움말 모달은 제거하고, 촬영에 필요한 구도·자세 안내는 카메라 흐름 안에 유지한다.
촬영·증상·결과의 화면 구조는 아래 역할에 맞게 개편한다. 이전의 색상 작업에 한정된 배치·크기 유지 규칙을 이번 개편에 적용하지 않는다.

## Colors

| 역할 | 토큰 | 사용 기준 |
| --- | --- | --- |
| 주요 동작 | primary / primary-pressed | 주요 버튼·선택·링크 / 눌림 상태 |
| 선택 표면 | primary-soft | 활성 탭·선택 컨트롤·정보 요약 |
| 어두운 표면 | navy / on-dark-accent | 카메라 / 어두운 배경의 글자·가이드 |
| 기본 표면 | surface / background | 흰 카드·입력 / 옅은 페이지 배경 |
| 글자 | on-surface / on-surface-muted | 제목·본문 / 보조 설명 |
| 선 | divider / control-outline | 영역 구분 / 입력·선택 컨트롤의 테두리 |

브랜드 색상은 정보의 중요도와 행동을 구분한다. 대시보드의 그래프와 선택 수치는 선택한 지표와 관계없이 `primary` 블루를 사용한다. 통증 입력·신체 그림·오류 색상은 브랜드 팔레트와 독립적으로 보존한다. 내 기록 목록의 통증은 배지 없이 기본 글자색으로 표시한다.

| 데이터 | 보존하는 표현 |
| --- | --- |
| 통증 단계 | 0–3점 `data-pain-low`, 4–5점 `data-pain-moderate`, 6–10점 `data-pain-high`와 대응 배경 |
| 통증 부위 | 신체 그림의 `data-pain-location`과 기존 선택 투명도 |
| 통증 수치·입력 | `data-pain-value`, 슬라이더 `data-pain-control` |
| 대시보드 그래프·선택 수치 | `primary`; 초록·보라·주황으로 지표를 장식하지 않음 |
| 관찰된 변화량 | `data-change-positive` 초록 / `data-change-negative` 빨강 / `data-change-neutral` 중립 |
| 결측 | 중립색과 ‘미입력’·‘측정 불가’; 0이나 낮은 통증으로 대체하지 않음 |
| 오류·경고 | `feedback-*`; 통증과 같은 값이어도 의미 토큰은 분리 |

통증 구간은 기존 표시 관례이며 진단 기준이 아니다. 저장 API의 실제 수치만 표시하고 각도 증가를 치료 효과로 판정하는 규칙을 추가하지 않는다.
변화량 색상은 같은 조건으로 비교 가능한 유효 수치에만 적용한다. 팔 거상·외전·외회전 각도 증가와 통증 점수 감소는 초록, 반대 방향은 빨강이다. 변화 없음·결측·비교 불가와 방향을 해석하지 않는 몸통·머리 각도는 중립색이다. 색상과 함께 부호·수치·단위를 보여주며 ‘호전’·‘악화’ 같은 진단 문구를 만들지 않는다. 기존 `data-trend-*`, `data-change-on-dark`, `data-change-highlight`는 상세 화면 등 호환을 위해 유지하지만 대시보드 장식에 사용하지 않는다.

기존 또래 비교 카드의 제목을 ‘핵심 결과’로 바꾸고 기록 결과 맨 위에 배치한다. 기존 지표·수치·임계값·판정과 진료 권고를 유지하며 카드 전체 배경과 본문 글자색에 `theme.coreResult` 전용 토큰을 적용한다.

| 핵심 결과 역할 | 기존 비교·권고 단계 | 표면 / 글자 |
|---|---|---|
| `coreResult.red` | `urgency`가 `prompt`/`consult`이거나 `RomLevel`이 `very_low`/`low` | 연한 빨강 / 짙은 빨강 |
| `coreResult.yellow` | `RomLevel`이 `below` | 연한 노랑 / 짙은 황갈색 |
| `coreResult.blue` | `RomLevel`이 `typical` | 기존 primary-soft / navy와 같은 색값 |
| `coreResult.unrated` | 프로필 미입력 또는 `unrated` | 흰색 / 기본 글자색 |

`prompt`/`consult` 권고를 가장 먼저 적용한다. 프로필이 없거나 `unrated`여도 이 권고가 있으면 빨강을 사용한다. 색상은 기존 비교·권고 단계의 표현이며 새로운 판정 기준을 추가하지 않는다. 증상만으로 단계를 다시 정하거나, 이번 표시 변경을 위해 새로운 나이·측정 품질·프로토콜 제한을 추가하지 않는다.

`core-result-*`는 같은 색값을 쓰더라도 `feedback-*`, `data-pain-*`, `data-trend-*`, `data-change-*`와 독립된 역할이다. 기존 통증 입력·추이·오류 표시의 색값과 구간은 그대로 유지한다. 저장된 각도·증상·분석 이력도 변경하지 않는다.

앱의 참고 근거·참고문헌 섹션과 버튼·외부 링크는 제거한다. 또래 비교 내용과 연구 문서의 출처는 보존한다. 기존 판정 기준과 한계는 [또래 비교·진료 안내 근거](docs/peer-norms.md)를 따른다.

세 동작 모두 `RomAssessmentCard` 하나를 사용한다. 외회전에는 Gill 2020 Table 3의 같은 나이·성별·팔별 Q1·Q3·평균·SD를 연결한다. 사용자가 확인한 기존 앱 규칙에 따라 Q1 이상은 파랑, Q1 미만은 노랑, 평균−2SD 미만은 빨강·진료 상담 권고이며 기존 증상에 따른 진료 권고가 우선한다. 외회전에 거상 전용 90°/45°·통증 호·일상생활 각도를 적용하지 않는다. 표시 순서는 다른 동작과 동일하게 측정각 → 또래 판정 → 또래 일반 범위 → 권고다. 별도 외회전 카드, 59.1° 기준 문구, 비교 보류·분석 완료 대기 설명을 핵심 결과에 넣지 않는다. 유효한 주의 상태 측정각은 다른 동작과 같이 비교하고 품질 정보는 기존 분석 표시에서 다룬다. 대표각 결측은 공통 카드의 결측 처리에 따르며, 0°나 관찰 최대각으로 대체하지 않는다. 이 색상·진료 경계는 연구가 검증한 진단 기준이 아니라 합의한 앱 표시 규칙이다.

접근성 목표는 일반 글자 4.5:1, 큰 글자와 식별이 필요한 컨트롤 3:1이다. 데이터 색상과 카메라 영상 위의 대비는 실제 기기 검증 대상으로 남는다.

## Typography

플랫폼 시스템 글꼴을 사용한다. 글자 확대를 막지 않고 고정 높이로 텍스트를 자르지 않는다.

| 역할 | 크기 / 굵기 | 적용 |
| --- | --- | --- |
| 화면 제목 | 24 / 700 | 공통 헤더·가입 화면 |
| 영역 제목 | 18 / 600 | 카드·입력 묶음 |
| 본문·버튼 | 16 / 기본 또는 600 | 입력값·행·주요 동작 |
| 보조 설명 | 14 / 기본 | 짧은 설명·상태·보조값 |
| 대표 결과 | 40 / 700 | 기록 결과의 대표 각도 한 개 |
| 하단 탭 | 12 / 500 또는 600 | 아이콘 아래 라벨 |

새 `size-40`, `line-24`, `line-28`, `line-48`은 결과 수치와 본문의 행간을 위한 토큰이다. 기존 숫자 토큰은 카메라·그래프·저장된 결과 표현의 호환을 위해 유지한다.
SVG의 fontSize는 viewBox 좌표이므로 앱 본문 크기로 치환하지 않는다.

## Layout

- 화면 좌우 여백 20, 큰 영역 사이 24, 카드 안쪽 여백 16을 기본으로 한다.
- `theme.ui`는 화면 여백·간격·컴포넌트 크기·대표 글자 크기를 의미 이름으로 제공한다.
- 주요 버튼·입력은 최소 높이 52, 일반 선택 행은 최소 56이다. `spacing.52`·`spacing.56`은 이 용도이며 고정 높이로 쓰지 않는다.
- 하단 바는 최소 높이 64에 기기 안전영역을 더한다. `spacing.64`는 하단 바 크기다. 세 항목이 같은 폭·높이를 사용하고 기록하기도 바 밖으로 돌출되지 않는다.
- 촬영 흐름에서는 하단 바를 숨긴다. 키보드·안전영역을 고려하고, 작은 화면이나 글자 확대 시 스크롤을 허용한다.
- 새 입력 화면은 기본 정보 묶음을 최대 3개로 제한한다. 장문 설명과 추가 입력은 별도 화면으로 이동한다.
- 카메라의 9:16 영상 영역, 구도 확인, 동작별 촬영 조건은 유지한다. 세 동작 모두 부착물 없이 촬영하며 별도의 촬영 설정 패널은 없다.

## Elevation & Depth

기본 카드·목록은 테두리와 여백으로 구분한다. 주요 버튼에 큰 그림자를 추가하지 않는다.
`theme.elevation`의 기존 이름은 호환을 위해 유지하되 small/soft/segment는 약한 깊이, primary/dark는 그림자 없는 표면으로 정리한다.
반투명 표면은 문서의 색상으로 합성한다. 모달·카메라 설명·영상 배지는 영상 가독성을 위한 기존 투명도를 유지한다.

## Shapes

| 역할 | 모서리 |
| --- | --- |
| 기본 카드·결과 카드 | 16 |
| 입력·버튼·선택 컨트롤·하단 활성 항목 | 12 |
| 작은 상태 배지 | pill |
| 기존 카메라·미리보기 | 기존 영상 기하 유지 |

원형은 아이콘·기존 카메라 조작 등 의미가 있는 경우에만 사용한다. 장식용 원형 기록 버튼을 다시 만들지 않는다.

## Components

공통 구현은 `frontend/src/components/ui.tsx`에 둔다. 화면별 역할은 같고 밀도만 달라지는 새 버튼·카드 구현을 만들지 않는다.

- **Page:** 안전영역, 키보드 대응, 제목, 선택적 뒤로가기, 스크롤 가능한 본문.
- **Section:** 제목·짧은 설명·관련 입력을 묶는다. 기본 배경을 추가하지 않는다.
- **Card:** 흰 표면·16 모서리·16 안쪽 여백. 핵심 결과와 의미 있는 그룹에만 사용한다.
- **Button:** 주요 파란 버튼 / 보조 버튼. 52 이상 높이, 16 글자, 12 모서리. 화면당 주요 행동은 하나다. 기록 방식은 하단의 파란 촬영 버튼과 그 아래 같은 폭의 아이콘 보조 버튼 두 개로 구분한다. 보조 방식 선택에 시스템 알림창을 사용하지 않는다.
- **Field:** 표시되는 라벨, 16 입력값, 12 모서리, 52 이상 높이. placeholder만으로 의미를 전달하지 않는다.
- **ListRow:** 제목·선택적 보조 설명·값·이동 표시. 같은 역할의 목록은 같은 정렬을 사용한다.
- **SegmentedControl:** 좌우·성별 등의 짧은 단일 선택. 선택 상태는 색상과 접근성 상태로 함께 표현한다.
- **StatusNotice:** 진행·오류·주의 중 현재 필요한 상태 하나를 짧게 보여준다. 실패를 성공처럼 표시하거나 임의의 수치로 대체하지 않는다.
- **신체 그림·통증 입력:** 기존 SVG 터치 영역과 데이터 색상, 통증 유무·미입력·0점 구분을 유지한다.

## Screen responsibilities

| 화면 | 기본 노출 | 이동할 내용 |
| --- | --- | --- |
| 대시보드 | 최근 측정 강조 카드·통증·주간 기록 수·변화 그래프와 변화량 | 닉네임·인사·설명·별도 기간 비교 카드·도움말 제거 |
| 계정 만들기 | 이메일·비밀번호·확인 | 닉네임·출생연도·성별은 다음 단계 |
| 기본 정보 | 닉네임·출생연도·성별 | 기존 회원의 수정은 설정 |
| 측정 선택 | 동작·팔·날짜 | 하단 촬영 버튼 아래 영상 가져오기·증상만 기록 직접 선택 |
| 촬영 전 통증 | 어깨 통증 유무·점수 | 구도·자세 안내는 카메라 흐름 |
| 촬영 | 현재 필요한 구도·자세 안내 | 장문 설명 |
| 영상 확인 | 영상·통증 시작 시점·짧은 상태 | 측정값·또래 해석은 저장 결과 |
| 촬영 후 통증 | 어깨 통증·추가 증상 링크·저장 | 부위별 점수·목/저림·기타는 별도 입력 |
| 내 기록 | 날짜·대표 각도·통증 | 동작·측정 팔·분석 상태 등 나머지 정보는 기록 선택 후 결과 화면 |
| 기록 결과 | 최상단 핵심 결과(기존 또래 비교 요약)·대표 각도·이전 대비·전체 증상 기록 | 영상·결과 해석·분석 상세 |

카메라 촬영의 직전 통증은 해당 영상에 고정한다. 갤러리 영상에 현재 입력을 촬영 전 실측으로 붙이지 않는다.
저장은 분석 완료를 기다리지 않고 기존 outbox를 사용한다. 화면 분리로 요청 ID·초안·저장 중인 본문을 재생성하지 않는다.
기존 기록의 값·단위·분석 이력은 보존한다. 외회전의 대표각과 관찰 최대각을 바꾸어 표시하지 않는다.
내 기록 목록은 흰 카드마다 날짜·이동 표시와 각도·통증 두 값만 보여준다. 각도는 블루, 통증은 기본 글자색으로 표시하며 통증 색상 배지와 총 횟수·날짜 범위 요약 띠는 사용하지 않는다. 기록을 열면 동작·측정 팔·분석 상태 등 상세 정보를 확인한다. 결측 각도는 ‘—’, 통증 미입력은 ‘미입력’으로 표시하고, 통증 유무만 저장된 기록은 원래의 ‘있음/없음’ 응답을 유지한다.
결과 화면의 증상 기록은 부위·점수·목 통증·저림·메모 등 저장된 내용을 본문에 바로 표시하며, 별도의 ‘증상 상세’ 페이지나 펼치기 동작을 요구하지 않는다.
팔 저림은 유무를 선택하고 ‘있음’이면 0~10점 강도를 입력한다. 유무만 답한 경우 점수를 만들어 넣지 않는다. ‘그 밖에 아픈 곳이 있나요?’는 부위만 적는 입력이며 점수를 묻지 않는다. 기존 기록에 저장된 기타 통증 점수는 결과에서 계속 표시한다.

## Do’s and Don’ts

1. 디자인 변경은 이 문서부터 수정하고 `frontend`에서 `npm run design:generate`를 실행한다. 생성 파일은 직접 편집하지 않는다.
2. 앱 소스에 HEX·RGB·HSL·이름 색상을 직접 입력하지 않는다. `transparent`와 SVG `none`은 허용한다.
3. 같은 값이어도 통증·오류·브랜드의 의미 토큰을 합치지 않는다. 데이터 색상을 일괄 치환하지 않는다.
4. 하나의 긴 입력 화면을 작은 카드로만 쪼개지 않는다. 처리할 일에 따라 화면을 분리한다.
5. 촬영 설정과 회원 프로필 입력을 측정 과정에 추가하지 않는다.
6. npm, Jira 작업 단위 PR, 팀원 1명 승인, squash merge 규칙을 따른다. 기존 작업 트리와 lockfile 변경을 보존한다.

사용자 실행 명령:

```bash
cd frontend
npm run design:generate
npm run design:lint
npm run design:check
npm run lint
npm run typecheck
npm start
```

현재 작업에서는 토큰 생성만 구현자가 실행하고, 프런트 검사·빌드·시뮬레이터는 사용자 실행 대상으로 둔다.
변경 화면 확인에는 main 머지가 필요 없다. 현재 작업 브랜치에서 Expo를 실행한다. 화면별 확인 항목은 [UI 개편 확인 안내](docs/ui-redesign.md)를 따른다.
