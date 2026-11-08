---
version: alpha
name: Team5 Motion Monitor
description: 기존 Expo 화면을 유지하는 네이비·블루 UI와 독립된 통증·추이 데이터 색상
colors:
  primary: '#4658E8'
  primary-pressed: '#3445C4'
  primary-soft: '#EEF0FF'
  navy: '#23285C'
  on-dark-accent: '#B8C2FF'
  surface: '#FFFFFF'
  background: '#F4F5F8'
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
  feedback-error: '#BE123C'
  feedback-error-surface: '#FFF1F2'
  feedback-error-on-dark: '#FDA4AF'
  feedback-warning: '#B45309'
  feedback-warning-surface: '#FFFBEB'
typography:
  body:
    fontFamily: system-ui
    fontSize: 14px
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
  line-26: { lineHeight: 26px }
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
  button-primary-pressed:
    backgroundColor: '{colors.primary-pressed}'
    textColor: '{colors.surface}'
  button-secondary:
    backgroundColor: '{colors.primary-soft}'
    textColor: '{colors.on-surface}'
    rounded: '{rounded.12}'
  card:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.on-surface}'
    rounded: '{rounded.24}'
    padding: '{spacing.16}'
  card-dark:
    backgroundColor: '{colors.navy}'
    textColor: '{colors.surface}'
    rounded: '{rounded.24}'
    padding: '{spacing.20}'
  input:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.on-surface}'
    typography: '{typography.body}'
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
  camera:
    backgroundColor: '{colors.navy}'
    textColor: '{colors.surface}'
    rounded: '{rounded.32}'
---

# Team5 디자인 시스템

## Overview

영상으로 움직임을 기록하고 사용자 통증과 함께 확인하는 Expo / React Native 앱이다.
이 문서의 YAML을 디자인 토큰의 원본으로 사용한다. 설명은 토큰의 사용 의도와 예외를 정한다.
형식은 [google-labs-code/design.md 명세](https://github.com/google-labs-code/design.md/blob/main/docs/spec.md)의 `alpha` 버전을 따른다.

참고 이미지의 네이비·블루·화이트를 앱에 맞게 정리한 팔레트이며, 이미지의 정확한 원본 HEX 추출값은 아니다.
현재 라이트 테마와 어두운 카메라 표면을 지원한다. 별도 다크 테마는 정의하지 않는다.

현재 실행 경로는 `frontend/index.js → App.js → src/motion-monitor.js`다.
화면 배치, 대시보드·기록하기·내 기록 아이콘, 글자 크기, 버튼 모양, 간격, 촬영·분석 동작을 유지한다.
비활성 Router 화면은 토큰만 공유하며 이 작업으로 활성화하지 않는다. 백엔드·PDF·앱 아이콘 이미지는 적용 범위 밖이다.

## Colors

| 역할 | 토큰 | 사용 기준 |
| --- | --- | --- |
| 브랜드 동작 | primary / primary-pressed | 주요 버튼·활성 아이콘·링크 / 기존 눌림 상태 |
| 선택 표면 | primary-soft | 선택 칩·보조 버튼·활성 탭 |
| 어두운 표면 | navy / on-dark-accent | 기존 어두운 카드·카메라 / 밝은 링크·가이드 |
| 기본 표면 | surface / background | 흰 카드·입력 / 화면·보조 영역 |
| 글자 | on-surface / on-surface-muted | 본문·제목 / 설명·비활성 탭 |
| 선 | divider / control-outline | 장식·구분선 / 입력·선택 컨트롤의 식별 가능한 테두리 |

일반 UI에 민트·보라·주황색을 장식으로 추가하지 않는다. 통증·추이 색상은 아래 독립된 역할로만 사용한다.

| 데이터 | 보존하는 표현 |
| --- | --- |
| 통증 단계 | 0–3점 `data-pain-low`, 4–5점 `data-pain-moderate`, 6–10점 `data-pain-high`와 대응 배경 |
| 통증 부위 | 신체 그림의 `data-pain-location`; 선택 영역의 기존 투명도 유지 |
| 통증 수치·입력 | 기존 단색 수치 `data-pain-value`, 슬라이더 `data-pain-control`; 단계 판정색과 구분 |
| 팔 각도 추이 | `data-trend-arm`; 기존 상세 변화량 글자에는 `data-trend-arm-text` |
| 몸통 추이 | `data-trend-trunk`; 기존 상세 변화량 글자에는 `data-trend-trunk-text` |
| 통증 추이 | `data-trend-pain` / `data-trend-pain-text` |
| 기존 기간 비교 | `data-change-on-dark`와 `data-change-highlight`의 20% 배경 |
| 결측 | 중립색과 ‘미입력’·‘측정 불가’; 0점이나 낮은 통증으로 색칠하지 않음 |

통증 구간은 기존 표시 관례이며 의학적 진단 기준이 아니다. 화면의 기록·수치·기간·횟수는 저장 API에서 가져온다. 고정 신뢰도·임시 MDC 판정·예시 기록을 사용자 데이터로 표시하지 않는다.
각도 증가를 치료 효과로 해석하는 새 규칙을 만들지 않는다. 데이터 색상은 범례·수치·단위·설명과 함께 사용한다.
기존 대시보드의 통증 요약은 단색 통증 카드이며, 기록 목록의 단계별 통증 배지와 구분한다.
머리–몸통 추이는 기존 몸통 계열 데이터 색상을 공유하며 지표명·단위로 구분한다. 분석 품질은 지표별 유효 시간 비율·반복 수·누락 사유로 표시한다.
실행하지 않는 Router 기록 페이지의 기존 단색 그래프는 `data.trend.legacy`로 보존한다. 현재 메인 화면의 세 가지 추이 색상과 구분한다.

오류·경고는 `feedback-*` 토큰을 사용한다. 통증과 HEX가 같더라도 역할을 합치지 않는다.
일반 완료·선택 표시는 블루와 기존 문구·아이콘을 사용한다. 정적 촬영 가이드의 색상은 관절 검출 성공이나 품질 판정이 아니다.

접근성 목표는 일반 글자 4.5:1, 큰 글자와 식별이 필요한 컨트롤 3:1이다.
기존 데이터 색상을 소형 본문·일반 버튼 글자색으로 확장하지 않는다. 기존 그래프의 색상·투명도와 실제 카메라 영상 위 대비는 사용자 검토 대상이며, 토큰 검사만으로 접근성 검증 완료를 선언하지 않는다.

## Typography

현재 시스템 글꼴을 유지한다. `system-ui`는 RN 생성 시 `fontFamily`를 생략하여 각 플랫폼 기본 글꼴을 사용한다. 새 폰트를 설치하지 않는다.
YAML의 `px`는 이 프로젝트에서 RN의 논리적 길이 숫자로 변환하며 PixelRatio를 추가로 곱하지 않는다.

| 현재 역할 | 크기·굵기 |
| --- | --- |
| 메인 화면 제목 | 24 / 700, 자간 −0.5 |
| 모달 제목 | 20 / 700 |
| 카드 제목 | 16 / 600 |
| 본문·버튼 | 14 / 600 등 현재 컴포넌트 값 |
| 보조 설명 | 12 / 기본 또는 500, 기존 행간 18 유지 |
| 지표 수치 | 14·16·18·22·24 / 700 |
| 탭·작은 배지 | 기존 9·10·11 유지 |
| 카메라 | 제목 17, 본문 14 / 행간 21, 힌트 12 / 행간 17, 카운트다운 64 |
| 기존 별도 페이지 | 15·19·27·28 등 현재 값을 별도 보존 |

토큰은 현재 사용 중인 크기·굵기·행간·자간을 그대로 담는다. 글자 확대를 막거나 모든 글자에 하나의 행간을 덮어쓰지 않는다.
SVG 가이드의 `fontSize=4`는 viewBox 좌표이므로 앱 본문 크기 토큰으로 치환하지 않는다.

## Layout

메인 화면은 가로 여백 16, 카드 간격 16, 기록 단계 간격 20이다. 헤더는 좌우 20·상단 28·하단 16을 유지한다.
하단 내비게이션을 위한 본문 하단 여백 112, `SafeAreaInsets` 계산, 버튼 최소 높이 44·48·50은 그대로 둔다.
카메라의 9:16 contain 영역과 녹화 버튼 배치를 유지한다. 촬영 가이드는 머리·어깨·아래 갈비뼈와 팔 전체 궤적을 포함하는 상체 범위이며, 골반을 기준점으로 요구하지 않는다. 선택적 흉곽 표식 위치도 정적인 구도 안내로 표시한다.

기존 여백을 YAML `spacing`으로 관리한다. 음수 오프셋·차트 좌표·영상 크기·SVG 좌표는 컴포넌트의 기하 계산으로 남긴다.
색상 적용 때문에 화면 구조를 다시 작성하거나 새로운 표준 간격에 맞춰 수치를 반올림하지 않는다.

## Elevation & Depth

그림자는 alpha 명세에 별도 토큰 그룹이 없으므로 `theme.elevation`의 RN 스타일로 관리한다. 색상은 YAML의 navy 또는 primary에서 가져온다.

| 역할 | opacity | radius | offset (x, y) | Android elevation |
| --- | --- | --- | --- | --- |
| 작은 그림자 | 0.06 | 3 | 0, 1 | 1 |
| 부드러운 카드 | 0.05 | 15 | 0, 6 | 2 |
| 주요 버튼 | 0.25 | 12 | 0, 8 | 6 |
| 활성 세그먼트 | 0.08 | 3 | 0, 1 | 1 |
| 어두운 카드 | 0.16 | 15 | 0, 12 | 6 |

반투명 표면은 테마에서 기본 토큰으로 합성한다: 하단 바 흰색 97%, 어두운 정보 버튼 흰색 8%, 어두운 구분선·중립 배지 흰색 10%, 모달 navy 40%, 카메라 설명 navy 60%, 영상 배지 navy 70%, 가이드 on-dark-accent 80%·90%.
배경·그림자 투명도는 기존 값을 유지한다. 새로운 그라데이션이나 블러를 추가하지 않는다.

## Shapes

| 요소 | 현재 모서리 |
| --- | --- |
| 세그먼트 항목 | 9 |
| 기본 버튼·지표·통증 배지 | 12 |
| 탭·별도 공통 버튼 | 14 |
| 보조 카드·메모·카메라 버튼 | 16 |
| 아이콘 버튼·별도 공통 카드 | 20 |
| 메인 카드 | 24 |
| 새 기록 원형 버튼 | 28, 너비·높이 56 유지 |
| 카메라·미리보기·모달 | 32 |
| 칩·작은 배지 | pill (999) |

실루엣의 30·56·88·130 등 기존 곡률도 보존한다. 참고 이미지의 각진 형태를 복사하지 않는다.

## Components

- **주요 버튼:** `action.primary`와 흰색 글자. 기존 높이·아이콘·disabled 투명도·클릭 처리를 유지한다. 별도 눌림 스타일을 사용하는 경우에만 `action.pressed`를 쓴다.
- **보조 버튼·선택 칩:** 연한 블루 배경, 진한 글자, 컨트롤 또는 선택 테두리. 운동·치료 항목도 같은 일반 선택 규칙을 따른다.
- **카드:** 기본 흰색. 이미 어두웠던 카드만 navy. 일반 지표는 brand 또는 neutral 톤이며, 데이터 범례는 해당 데이터 색을 사용한다.
- **탭:** 활성 블루, 비활성 보조 글자색. 기존 BarChart3·기록하기의 +·HeartPulse와 크기를 유지한다.
- **입력:** 흰 배경·본문색·control-outline. placeholder는 보조 글자색. 통증 슬라이더는 `data.pain.control`을 유지한다.
- **촬영 전후 기록:** 촬영 준비 → 촬영 후 기록 → 측정 후 상태의 3단계이며 헤더에는 제목만 표시하고 단계 표시는 균등하게 배치한다. 날짜는 연·월·일만 입력한다. 촬영 전후 어깨·목 통증은 잘 모르겠음/있음/없음을 선택하고, 있음이면 곧바로 점수 슬라이더를 표시한다. 통증 시작 구간은 영상 탐색과 시점 저장·수정하기/선택 완료로 구성하며 환자에게 불필요한 파일 정보·분석 세부 개수·중복 지침은 표시하지 않는다. 촬영 전 입력은 해당 영상에 고정하고 촬영 후 입력으로 덮어쓰지 않는다.
- **촬영 준비의 UI 참고:** [Airbnb의 작업 중심 예약 화면](https://www.airbnb.com/resources/hosting-homes/a/reservations-redesigned-765)과 [Uber의 단계별 선택 설계](https://medium.com/uber-design/designing-the-new-uber-app-16afcc1d3c2e)를 참고한다. 이 프로젝트에서는 자주 쓰는 선택을 먼저 보여 주고 추가 설정을 펼치게 하며, 현재 동작에 필요한 주의사항과 주동작 버튼을 명확히 구분한다.
- **신체 그림:** 기존 SVG·터치 영역·선택 투명도 유지. 비선택 부분은 중립색, 선택 부위만 통증 주황색.
- **추이:** 선·점·선택 수치·변화량의 기존 색상을 각각 데이터 토큰으로 연결한다. 축·눈금·구분선은 중립색.
- **촬영:** `camera`의 어두운 표면과 오류 색을 사용한다. 팔 앞으로 들기는 안내 3개와 시작 버튼만 먼저 보여 주고, 시작 후에는 카메라와 나가기·중단 아이콘만 표시한다. 구도와 동작은 음성으로 안내하며 최대 3회 뒤 실제 녹화가 끝나면 종료를 알린다.
- **안전 영역과 닫기:** 촬영·도움말·설정 모달 안에 SafeAreaProvider/SafeAreaView를 둔다. 팔 앞으로 들기의 닫기는 오른쪽 위 안전 영역 안에 배치하고 최소 48 크기를 확보한다. 긴 안내·오류는 스크롤하며 카메라 화면의 불필요한 문구·정적 인체 그림은 제거한다.
- **설정:** 내 기록의 기존 설정 진입점을 유지한다. 첫 설정 화면에는 닉네임 수정·비밀번호 변경·로그아웃·회원탈퇴 메뉴와 오른쪽 화살표만 표시한다. 입력 폼과 안내·실행 버튼은 선택한 상세 화면에서만 표시하고, 뒤로 가기는 상세 → 설정 → 기존 화면 순서로 동작한다. 헤더는 20/700, 메뉴는 본문 15, 최소 행 높이 56과 기존 중립색·브랜드 토큰을 사용한다. 탈퇴는 별도 화면에서 자료 보존 안내·비밀번호·확인 체크·최종 확인을 거친다.

YAML components는 색상 조합과 대표 모양을 기록한다. 기존 화면에 컴포넌트 스타일 전체를 덮어씌우지 않고 역할별 색상과 동일한 크기 토큰을 적용한다.

## Do’s and Don’ts

1. 디자인 변경은 이 문서부터 수정하고 `frontend`에서 `npm run design:generate`를 실행한다.
2. `src/theme/tokens.generated.ts`를 직접 수정하지 않는다. 생성 결과를 문서와 같은 PR에 포함한다.
3. 화면은 `theme`의 역할 이름을 사용한다. 기존 `teal`, `purple` 같은 장식색 이름을 새 API로 만들지 않는다.
4. 직접 HEX·RGB·HSL·이름 색상을 입력하지 않는다. `transparent`와 SVG `none`은 허용한다.
5. 새 토큰에는 목적·사용 컴포넌트·데이터 색상 여부를 설명한다. 같은 값의 오류·통증 토큰을 하나로 합치지 않는다.
6. 일괄 색상 치환으로 통증·그래프 색을 바꾸지 않는다. 화면 구조나 분석 기능 변경을 색상 PR에 섞지 않는다.
7. 실제 Jira 작업 단위 PR, npm, 팀원 1명 승인, squash merge 규칙을 따른다. 기존 작업 트리와 lockfile 변경을 보존한다.

사용자 실행 명령:

```bash
cd frontend
npm run design:generate   # 문서 수정 후 토큰 갱신 (파일을 씀)
npm run design:lint       # 문서 형식·참조 확인
npm run design:check      # 생성 결과 불일치·직접 색상 입력 확인 (읽기 전용)
npm run lint
npm run typecheck
npm start
```

구현자는 테스트·빌드·시뮬레이터를 임의 실행하지 않는다. 소스 편집·토큰 생성과 실제 기기 검증을 구분한다.
사용자는 기존 배치·아이콘·글자 크기, 통증 0/3/4/5/6/10/미입력, 그래프 색상, 카메라의 밝고 어두운 장면, 선택·비활성·오류 상태를 확인한다.
문서의 primary 변경 후 재생성하면 일반 UI에 반영되고, 데이터 색상과 화면 구조가 유지되는 것이 관리 체계의 완료 기준이다.
