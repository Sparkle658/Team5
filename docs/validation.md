# 측정 성능의 탐색적 검증

능동 외회전의 일반 스마트폰 측정과 59.1° 문헌 기준 이전 검증은 [외회전 검증 계획](external-rotation.md#검증-계획--실제-참여자-검증은-미수행)을 따릅니다. 아래의 기존 v1 라벨링 도구를 외회전 평가 도구로 사용하지 않습니다.

외회전 계산 v4의 회귀 검증에는 시작 자세 대비 위팔 변화 기록, 동작 완료와 최대각 측정 가능 여부의 분리, 작은 움직임 보존, 고정 척도를 이용한 반복 구분, 기하 검사 전 좌표 안정화, 현재 관절 미검출 유지, 짧은 최대각 이외 구간의 탈락과 긴 단절 구분, 제외된 큰 동작으로 인한 대표값 선택 편향 차단을 포함합니다. 최대각은 0.15초 연속 각도 관측과 전체 중앙값 구간 지원을 요구하며, 더 낮은 동작 구간의 각도 결측과 실제 최대 신호 구간의 관측 부족을 구분합니다. 결측이 있어도 지원된 관측 최대각은 보존하되 경고와 문헌 비교 보류는 유지하고, 지원 없는 높은 값으로 최대각을 대체하지 않는지 확인합니다. 기존 영상의 저장 관절 좌표로 v1/v2/v3/v4를 재생 비교하며 기존 분석 결과를 덮어쓰지 않습니다. 이는 판정 코드 검증이고 모델 검출 정확도·임상 정확도 검증은 아닙니다.

영상 지표의 측정 오차와 어깨 통증의 원인/예측 성능은 다른 질문입니다. 이 도구는 영상 지표의 측정 성능을 평가하며, 임의의 질환 위험도나 임상 호전 기준을 생성하지 않습니다.

## 현재 팔 앞으로·옆으로 들기 검증 범위 — 아직 수행하지 않음

새 촬영은 몸에 부착물을 붙이지 않는 방식으로 통일합니다. 측면의 `upper-body-side-comfort-v1`·`upper-body-side-v2`와 정면의 `upper-body-front-abduction-v1` 자료를 각각 평가합니다. 원시 좌표를 사용하는 편안한 범위/raised 계산과 기존 평활화 계산도 버전별로 분리합니다.

**아래 [기존 v1 라벨링](#기존-v1-라벨링)·[기존 v1 평가 manifest](#기존-v1-평가-manifest)의 GUI와 평가 명령은 어깨–골반 축을 쓰는 v1 자료 전용**입니다. v1의 상대각 라벨을 현재 화면 기준 팔 각도의 정답으로 사용하지 않습니다. 현재 계산법의 화면 기준 팔 거상각·외전각, 팔꿈치 각도, 짧은 간격 반복측정은 아래 [v2 라벨링·평가](#표식-없는-v2-라벨링평가) 도구로 평가합니다. 반복·최고점 시각, 속도·구간 정보, 부분 실패 유형은 아직 자동으로 평가하지 않습니다. 실제 자료로 다음 검증을 수행하기 전에는 수행한 것으로 간주하지 않습니다.

| 확인 항목 | 필요한 참조 자료와 비교 |
|---|---|
| 화면 기준 팔 거상각·외전각 | 두 독립 라벨러의 같은 프레임 어깨·팔꿈치 좌표와 화면 수직선 |
| 팔꿈치 각도 | 같은 프레임의 어깨·팔꿈치·손목 수동 좌표 |
| 반복·최고점 시각 | 사람이 독립적으로 지정한 반복 시작/끝과 화면 기준 최고점 |
| 편안한 범위의 관찰 최대각 | 전체 영상 최대각과 해당 시각, 완료 반복/부분 동작의 구분 |
| 속도·구간 정보 | 실제 타임스탬프에 대응한 관절 궤적, 원시/평활화 계산 설정, 상승/하강 및 각도 구간 체류 시간 |
| 부분 실패 | 어깨·팔꿈치·손목 가림, 팔 궤적 잘림, 관절 추정 누락, 다중 인물 |
| 반복측정 | 같은 상태·장비·거리·방향의 짧은 간격 두 영상에서 대표값 차이 |

각도는 2차원 투영값입니다. 화면 기준 팔 각도에는 몸통 움직임과 카메라 회전이 영향을 주며, 해부학적 관절 가동범위나 통증 예측 정확도는 별도 검증이 필요합니다. 헐렁한 옷·가림·촬영 방향과 영상 흔들림에 따른 오차와 측정 불가율을 함께 보고합니다.

실제 참여자 검증 전에는 `validation_status: unvalidated`를 유지합니다. 합성 좌표와 API 테스트는 계산·저장·실패 처리를 확인할 뿐 실제 영상 정확도를 증명하지 않습니다. 또래 비교의 기준 자료와 측정 방식 차이는 [또래 비교 근거](peer-norms.md)에 따릅니다.

저장된 이전 결과는 원래 지표와 버전 그대로 조회합니다. 새 분석에 맞춰 과거 값을 다시 쓰거나 서로 다른 측정 정의를 같은 검증 집단으로 합치지 않습니다.

핵심 결과 UI는 기존 또래 비교 지표·임계값·판정을 유지하고 제목·상단 배치·기존 비교/권고 단계에 따른 카드 색상만 변경합니다. 앱의 참고 근거 UI는 제거하지만 이 문서의 연구 출처는 보존합니다. 저장값·분석 방식은 바꾸지 않으며, 화면 변경을 측정 정확도나 임상 타당성 검증으로 간주하지 않습니다.

외회전 핵심 결과는 공통 또래 비교 규칙의 경계(Q1·평균−2SD), 성별·측정 팔·연령 행 선택, 거상 전용 규칙 제외, 과거 `caution` 기록의 대표각 보존을 확인합니다. Gill Table 3은 5° 단위 육안 평가 자료이며 해당 분포 경계가 진료 필요성을 검증한 것은 아닙니다. 앱 검사·테스트·실기기 실행 여부는 구현 보고와 구분합니다.

## 자료 수집

1. 예비 촬영에서 프로토콜과 품질 규칙을 검토하고 버전을 고정합니다.
2. 참여자 2명 × 10일 × 짧은 간격 2회 = 기본 40개 영상을 수집합니다.
3. 같은 날 두 촬영은 동일 상태/장비/거리/방향/조건에서 10분 이내 진행합니다. 이 두 번을 반복측정 쌍으로 지정합니다.
4. 조명 저하·가림·촬영 방향 변경은 별도 조건으로 기록합니다.
5. 두 라벨러는 모델 결과와 상대방 라벨을 보지 않고 같은 영상의 기준점을 표시합니다.

참여자 ID는 P1/P2처럼 익명으로 기록합니다. 영상·원시 좌표·라벨·증상은 Git에 포함하지 않습니다.

## 표식 없는 v2 라벨링·평가

대상: `upper-body-side-comfort-v1`(앞으로 들기), `upper-body-side-raised-v1`, `upper-body-side-v2`, `upper-body-front-abduction-v1`(옆으로 들기)의 표식 없는 기록. v1 기록·표식(aruco) 기록은 거부합니다.

능동 외회전(`upper-body-front-external-rotation-v1`, `external_rotation_deg`)은 **반복측정(MDC 후보)·측정 불가율·기록 시간만** 같은 명령으로 계산합니다. 대표값은 작업자가 저장한 값(v4: 완료 반복 관측 최대각의 평균)을 그대로 쓰며, 작업자가 대표값을 보류한 기록은 측정 불가로 셉니다. 계산 버전(v1~v4)마다 별도 그룹입니다. 외회전의 정확도는 화면 라벨이 아니라 각도계·3D 장비 비교가 필요하므로([외회전 검증 계획](external-rotation.md#검증-계획--실제-참여자-검증은-미수행)) 라벨을 넣어도 무시하고 경고를 남깁니다. 기록표의 동작은 `바깥으로 돌리기`로 적습니다.

### 라벨링 (`analysis.label_tool_v2`)

처음 하는 사람은 화면 조작과 점 찍는 위치를 그림 없이 단계별로 정리한 [라벨링 따라 하기](labeling-guide.md)를 먼저 보세요.

```bash
.venv/bin/python -m analysis.label_tool_v2 --video /absolute/path/video.mp4 --session-id S1 --measurer A --side right --out data/study/labels/A.csv
.venv/bin/python -m analysis.label_tool_v2 --video /absolute/path/video.mp4 --session-id S1 --measurer B --side right --out data/study/labels/B.csv
```

- 어깨 → 팔꿈치 → (선택) 손목 순서로 클릭합니다. 골반·귀·표식은 표시하지 않습니다.
- 각도는 분석 작업자와 **같은 함수**(`analysis.metrics.calculate_metrics`)로 계산합니다. 라벨과 모델의 차이는 관절 위치 차이만 반영합니다.
- `b` 기준 자세(처음 3초), `u` 공통 프레임, `m` 최고점 + 반복 번호(`1`~`3`). 두 라벨러는 같은 b/u 프레임을 표시하고, 최고점은 각자 독립적으로 고릅니다.
- 모델 결과와 상대방 라벨을 보지 않습니다. 라벨 CSV는 Git에 넣지 않습니다.

### 촬영 기록표

촬영할 때마다 [`docs/templates/capture-log-template.xlsx`](templates/capture-log-template.xlsx)의 첫 시트에 한 줄씩 적습니다(작성 방법·예시 시트 포함). 각 행의 **분석 ID 앞 8자리**로 앱 기록 CSV와 연결합니다. 앱이 저장하지 않는 촬영 시각, 회차, 폰 재설치, 기록 시간, 재촬영 횟수만 손으로 적습니다. 채운 기록표는 `data/study/`에 두고 Git에 넣지 않습니다.

### 평가 (`analysis.evaluate_v2`)

**앱 CSV + 기록표 (권장, 서버 파일 불필요)**

```bash
.venv/bin/python -m analysis.evaluate_v2 --records-csv data/study/records.csv --log data/study/capture-log.xlsx --out data/study/evaluation_v2.json
# 정확도까지: 앱에서 내려받은 영상별 프레임 CSV 폴더와 두 라벨 파일 추가
.venv/bin/python -m analysis.evaluate_v2 --records-csv data/study/records.csv --log data/study/capture-log.xlsx --frames-dir data/study/frames --labels data/study/labels/A.csv data/study/labels/B.csv --out data/study/evaluation_v2.json
```

- 반복측정 쌍은 같은 참여자·날짜·동작·팔의 회차 1·2로 자동 구성합니다. 폰 재설치 여부는 촬영 조건으로 그룹을 나눕니다.
- 라벨링할 때 `--session-id`에는 기록표의 분석 ID(앞 8자리)를 그대로 씁니다.
- 프레임 CSV는 앱의 "프레임별 CSV 내보내기" 파일(`frames-<분석ID>.csv`)을 이름 그대로 한 폴더에 모읍니다.
- 결과 파일의 `capture_log`에 기록 시간(평균·3분 이내 비율), 재촬영 횟수, 결과별 건수가 들어갑니다. 실행하면 요약도 화면에 출력됩니다.
- 엑셀(.xlsx)을 읽으려면 `openpyxl`이 필요합니다(`pip install -e ".[dev]"`). 없으면 기록표를 CSV로 저장해 넣어도 됩니다.

**manifest + 서버 분석 폴더**

manifest 형식은 v1과 같습니다. `label_files`가 없는 기록도 반복측정(MDC 후보)과 측정 불가율 계산에는 포함됩니다. 폰 재설치 같은 촬영 조건은 `conditions`에 적습니다(예: `{"phone_reset": true}`). 조건이 다르면 별도 그룹이 됩니다.

```bash
.venv/bin/python -m analysis.evaluate_v2 --manifest data/study/manifest.json --out data/study/evaluation_v2.json
# 왼팔·오른팔을 한 그룹으로 합칠 때 (같은 사람의 양팔은 독립이 아님이 limitations에 기록됨)
.venv/bin/python -m analysis.evaluate_v2 --manifest data/study/manifest.json --out data/study/evaluation_v2_pooled.json --pool-sides
```

| 산출값 | 의미 |
|---|---|
| `same_frame` | 같은 프레임에서 모델 각도와 두 라벨러 평균의 MAE·편향·95% 일치한계 |
| `interrater` | 두 라벨러 사이 차이 |
| `representative` | 영상 대표값 비교. 앞으로 들기(comfort)는 반복 최고점의 **최대**, 그 외는 **중앙값**으로 작업자와 같은 규칙 |
| `short_interval_repeat` | 같은 쌍(trial 1·2, 기본 10분 이내, `--max-repeat-seconds`로 변경)의 자동값 차이. `sem = SD/√2`, `mdc95_candidate = 1.96 × SD`(10쌍 이상) |
| `unavailable_video_ratio` | 분석 실패·측정 불가 영상 비율 |

`mdc95`는 검토 전까지 항상 `null`이며, 후보값을 앱 기준에 자동 반영하지 않습니다. 라벨은 2D 관절 위치이므로 MAE는 실제 관절 가동범위의 정확도가 아니라 **관절 위치 추정의 정확도**입니다.

## 기존 v1 라벨링

```bash
cd /Users/ahntaeju/project/Team5
.venv/bin/python -m analysis.label_tool --video /absolute/path/video.mp4 --session-id S1 --measurer A --side right --facing-direction left --out data/study/A.csv
.venv/bin/python -m analysis.label_tool --video /absolute/path/video.mp4 --session-id S1 --measurer B --side right --facing-direction left --out data/study/B.csv
```

어깨·팔꿈치·골반·귀를 표시합니다. 가려진 귀는 추측해 찍지 않고 결측으로 남깁니다. 같은 프레임 비교용 기준/지정 프레임과 각 라벨러가 독립적으로 고른 반복 최고점 평가를 구분합니다. 화면의 키 안내를 따라 baseline/uniform/peak 태그와 반복 번호를 기록합니다.

## 기존 v1 평가 manifest

manifest의 모든 상대 경로는 **manifest 파일이 있는 디렉터리** 기준입니다. 아래 예시는 `data/study/manifest.json`에 둘 때의 구조입니다. 실제 분석 ID와 영상 ID를 사용합니다.

```json
{
  "records": [
    {
      "session_id": "S1",
      "participant_id": "P1",
      "captured_at": "2026-11-07T10:00:00+09:00",
      "movement_id": "shoulder_flexion",
      "side": "right",
      "conditions": {
        "facing_direction": "left",
        "distance_cm": 200,
        "lens_height_cm": 138,
        "lighting": "normal",
        "clothing": "fitted"
      },
      "analysis_dir": "../analyses/실제_분석_ID",
      "label_files": ["A.csv", "B.csv"],
      "repeat_pair_id": "P1-day1",
      "trial": 1
    }
  ]
}
```

같은 반복 촬영 쌍의 두 번째 기록은 `session_id`, `captured_at`, `analysis_dir`를 바꾸고 동일 `repeat_pair_id`와 `trial: 2`를 사용합니다. 각 CSV에는 해당 `session_id`의 라벨이 있어야 합니다. 조건과 버전이 다르면 별도 평가 그룹이 됩니다.

```bash
.venv/bin/python -m analysis.evaluate --manifest data/study/manifest.json --out data/study/evaluation.json
```

## 산출값과 해석

- `same_frame`: 두 라벨러 값의 평균을 참조한 같은 프레임 각도 MAE·편향·일치한계.
- `interrater`: 라벨러끼리의 차이. 수동 참조 자체의 불확실성.
- `representative`: 독립적으로 고른 수동 최고점 대표값과 자동 대표값 차이.
- `daily_change`: 동일 조건의 날짜 간 변화량 오차. trial 1을 사용합니다.
- `short_interval_repeat`: 같은 날 짧은 간격 재촬영 차이의 편향·표준편차.
- `mdc95_candidate`: 10쌍 이상에서 `1.96 × 반복 차이 표준편차`를 계산하는 후보값.
- `mdc95`: 검토 전에는 항상 null. 분포·편향·촬영 조건을 검토하기 전 앱 기준에 자동 반영하지 않습니다.
- 조건별 실패/측정 불가 비율과 유효 시간 비율을 함께 보고합니다.

참여자 수·영상 수·프레임/관측값 수를 구별합니다. 같은 사람의 반복 프레임은 독립 참여자가 아닙니다. 두 사람의 자료는 해당 사람·조건에서의 탐색적 평가이며 작은 표본의 일치한계에는 큰 불확실성이 있습니다.

논문에 보고된 다른 측정법의 MDC를 RTMPose 값에 그대로 적용하지 않습니다. 특히 귀–어깨 값을 C7–이주 CVA로, 어깨–골반 기울기를 흉추 후만각으로 대체하지 않습니다.

## 의학적 참고 근거

- Bullock et al. (2005): 자세에 따라 팔 앞으로 들기 범위는 달랐지만 통증 강도 차이는 유의하지 않았습니다. https://pubmed.ncbi.nlm.nih.gov/15681266/
- Barrett et al. (2016): 흉추 자세·어깨 가동범위 관련성과 통증 발생 기여를 구별해야 합니다. https://pubmed.ncbi.nlm.nih.gov/27475532/
- Land et al. (2017): 전방머리·흉추 자세 차이가 있어도 독립적인 예측요인은 확인되지 않았습니다. https://pubmed.ncbi.nlm.nih.gov/28637601/
- 2025 회전근개 건병증 진료지침: 통증·기능·경추/신경학적 증상과 맥락을 함께 평가합니다. https://doi.org/10.2519/jospt.2025.13182

실제 자료 수집, 독립 라벨링, 통계 검토는 아직 수행하지 않았습니다. 코드를 제공한 것과 측정 정확도를 검증한 것은 다릅니다.
