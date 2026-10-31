# 측정 성능의 탐색적 검증

영상 지표의 측정 오차와 어깨 통증의 원인/예측 성능은 다른 질문입니다. 이 도구는 영상 지표의 측정 성능을 평가하며, 임의의 질환 위험도나 임상 호전 기준을 생성하지 않습니다.

## 상체 v2 검증 범위 — 아직 수행하지 않음

현재 앱의 신규 분석은 `upper-body-side-v2` / `upper-body-2d-v2`입니다. **아래 기존 라벨링 GUI와 평가 명령은 어깨–골반 축을 쓰는 v1 자료 전용**입니다. 코드에서 v1 계산식을 고정했고, 평가 도구는 v2 결과를 받으면 명확한 오류로 중단합니다. v1 라벨을 새 표식 기준값과 같은 지표로 비교하지 않습니다.

v2 자료는 표식 없는 방식과 `aruco_pair` 방식을 나누어 수집하고 다음 항목을 평가해야 합니다. 새 표식 라벨링 GUI와 통계 자동화는 아직 제공하지 않으므로, 아래 작업을 수행했다고 간주하지 않습니다.

| 확인 항목 | 필요한 참조 자료와 비교 |
|---|---|
| 화면 기준 팔 거상각 | 두 독립 라벨러의 같은 프레임 어깨·팔꿈치 좌표와 화면 수직선 |
| 팔꿈치 각도 | 어깨·팔꿈치·손목 수동 좌표 |
| 표식 기준 상대각·기울기 | 표식 0/1의 중심과 상체 관절을 같은 프레임에서 독립 표시. 골반 라벨 불필요 |
| 어깨 상승 비율 | 어깨와 표식의 상대 위치, 시작 구간 표식 간 거리, 표식 재부착 시 차이 |
| 반복·최고점 시각 | 사람이 독립적으로 지정한 반복 시작/끝·화면 기준 최고점·표식 상대각 최고점 |
| 속도·구간 정보 | 실제 타임스탬프에 대응한 궤적, 평활화 설정, 상승/하강 및 각도 구간 체류 시간 |
| 부분 실패 | 귀/손목/표식 가림, 표식 중복·순서 반전, 전체 팔 궤적 잘림, 다중 인물 |
| 반복측정 | 같은 상태·조건의 짧은 간격 2회 영상. 표식 재부착 여부는 별도 조건으로 분리 |

모든 각도는 2차원 투영값입니다. 표식축의 기울기를 흉추 후만각이나 실제 흉추 신전량으로 평가하지 않습니다. 화면 기준 팔 각도와 표식 기준 상대각은 서로 다른 측정값이며, 임상 가동범위·통증 예측 정확도는 별도 검증이 필요합니다. 부착 위치 변경·헐렁한 옷·카메라 회전·측면에서 벗어난 촬영이 값에 미치는 영향을 함께 보고합니다.

실제 참여자 검증 전에는 `validation_status: unvalidated`를 유지합니다. 테스트 코드는 알려진 좌표와 실패 처리의 구현을 확인할 뿐 실제 영상 정확도를 증명하지 않습니다.

## 자료 수집

1. 예비 촬영에서 프로토콜과 품질 규칙을 검토하고 버전을 고정합니다.
2. 참여자 2명 × 10일 × 짧은 간격 2회 = 기본 40개 영상을 수집합니다.
3. 같은 날 두 촬영은 동일 상태/장비/거리/방향/조건에서 10분 이내 진행합니다. 이 두 번을 반복측정 쌍으로 지정합니다.
4. 조명 저하·가림·촬영 방향 변경은 별도 조건으로 기록합니다.
5. 두 라벨러는 모델 결과와 상대방 라벨을 보지 않고 같은 영상의 기준점을 표시합니다.

참여자 ID는 P1/P2처럼 익명으로 기록합니다. 영상·원시 좌표·라벨·증상은 Git에 포함하지 않습니다.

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
