# shoulder-measure (Team5)

측면에서 촬영한 **어깨 들기(굴곡) 동작** 영상에서 YOLOv8-pose(COCO 17 관절점)로 관절점을 추출해

1. **어깨 최대 거상 각도**
2. **등(몸통) 기울기**
3. **동작 중 몸통 젖혀짐** (보상 동작)

을 측정하고 CSV로 기록하는 컴퓨터 비전 팀 프로젝트입니다. 분석·서버는 Python 3.12, 앱은 React Native(Expo)로 작성합니다.

## 팀원별 담당 파일

| 담당 | 파일 | 내용 |
|---|---|---|
| 공통 | `analysis/common.py` | 모델 로드, 관절점 추출, 각도 계산, 평가 지표, CSV 저장 (**함수 이름·입출력 형식 변경 금지**) |
| 팀원 A (팔 지표) | `analysis/arm.py` | `ArmTracker`: 거상 각도 평활화, 반복(rep) 구분, 최대 거상 |
| | `analysis/report.py` | 세션별 측정 이력·통증 점수 그래프 |
| 팀원 B (몸통 지표) | `analysis/trunk.py` | `TrunkTracker`: 몸통 기울기, 기준 자세(baseline), 정지/동작 구분 |
| | `analysis/label_tool.py` | 영상 프레임 수동 라벨링 → `ground_truth.csv` |
| | `analysis/record.py` | 촬영 조건 입력 + 웹캠 녹화 → `sessions.csv` |
| | `analysis/live.py` | 통합 실행 (팔·몸통 결과를 합치는 유일한 곳) |

```
Team5/
├── frontend/          React Native + Expo 앱
│   └── src/
│       ├── app/         화면·라우팅 (expo-router)
│       ├── components/  공통 UI
│       ├── api/         서버 통신
│       └── lib/         촬영 파일·초안 관리
├── backend/           FastAPI·DB·분석 작업 관리
├── analysis/          자세 추정·움직임 계산 파이프라인
│   ├── notebooks/       분석용 노트북
│   └── sample/          샘플 영상과 기대 결과 (저장소에 포함)
├── configs/           촬영·분석 기준
├── tests/             pytest 테스트
├── docs/              촬영 프로토콜(protocol.md), 회의록(meetings/)
├── .github/           CI (pytest, 프론트엔드 타입 검사)
├── data/              실제 영상과 CSV (git 제외, Google Drive 공유)
└── pyproject.toml     Python 의존성·pytest 설정
```

## 설치 (Windows)

### Python (analysis, backend)

```powershell
py -3.12 -m venv .venv
.venv\Scripts\activate
pip install -e ".[backend,dev]"
```

macOS/Linux는 `python3.12 -m venv .venv` → `source .venv/bin/activate`.
YOLO 가중치(`yolov8n-pose.pt`)는 처음 실행할 때 자동으로 내려받습니다.

### 프론트엔드 (Node.js 22 이상)

```powershell
cd frontend
npm install
copy .env.example .env      # EXPO_PUBLIC_API_URL을 백엔드 주소로 수정
npm start
```

## 실행 예

```powershell
python -m analysis.live --source 0                                   # 웹캠
python -m analysis.live --source analysis/sample/sample.mp4          # 영상 파일
python -m analysis.live --source analysis/sample/sample.mp4 --save   # data/에 CSV 저장
python -m analysis.record                                            # 촬영 조건 입력 + 녹화
python -m analysis.label_tool --video data/videos/XXX.mp4 --measurer A
python -m analysis.report --mdc 5.0
uvicorn backend.main:app --reload                                    # 백엔드 서버
pytest
```

반드시 저장소 루트에서 `python -m analysis.<모듈>` 형식으로 실행합니다.

## 각도 기준

| 항목 | 기준 |
|---|---|
| 단위 | 도(°) |
| 어깨 거상 각도 (`elev`) | 어깨→팔꿈치 벡터와 어깨→골반 벡터 사이 각. **팔을 내린 상태 = 0°**, 앞으로 수평 = 90°, 머리 위 = 180° |
| 몸통 기울기 (`trunk_tilt`) | 골반→어깨 선과 수직선 사이 각. **몸통 수직 = 0°**, **바라보는 방향으로 숙이면 +**, 뒤로 젖히면 − |
| 몸통 젖혀짐 (`trunk_ext`) | `trunk_tilt − baseline` (baseline = 시작 후 3초 정지 구간 평균). 음수면 기준보다 뒤로 젖힘 |

## CSV 형식

모든 CSV는 `data/` 아래에 `utf-8-sig` 인코딩으로 저장하며, 코드에서도 아래 열 이름을 그대로 사용합니다.

### sessions.csv — 촬영 세션 1개당 1행 (`record.py`)

| 열 | 설명 |
|---|---|
| session_id | `YYYYMMDD_HHMMSS_참여자_조건` |
| date, time | 촬영 날짜, 시각 |
| participant | P1, P2 … (이름 사용 금지) |
| condition | `upright` / `slouched` / `trunk_extend` |
| side | 카메라 쪽 팔 `left` / `right` |
| camera_angle | 카메라 각도(°), 정측면 = 90 |
| distance_m, camera_height_m | 카메라 거리, 높이 (m) |
| lighting, clothing | 조명, 복장 |
| device, resolution, fps | 촬영 장비, 해상도(`WxH`), 프레임률 |
| model, smoothing_window | 분석에 쓴 모델, 평활화 창 크기 |
| video_file | 영상 경로 |
| notes | 비고 |

### keypoints.csv — 프레임 × 관절점 17개 (`live.py --save`)

| 열 | 설명 |
|---|---|
| session_id, frame, time_s | 세션, 프레임 번호, 시각(초) |
| keypoint | COCO 관절점 이름 (`nose` … `right_ankle`) |
| x, y, conf | 픽셀 좌표, 신뢰도 |

### frames.csv — 프레임당 1행 (`live.py --save`)

| 열 | 설명 |
|---|---|
| session_id, frame, time_s | 세션, 프레임 번호, 시각(초) |
| phase | `stand` / `move` |
| rep_no | 반복 번호 |
| detected | 어깨·팔꿈치·골반 검출 여부 (1/0) |
| elev_raw, elev_smooth | 거상 각도 원값, 평활화 값 |
| trunk_tilt | 몸통 기울기 |
| trunk_ext | 몸통 젖혀짐 (`trunk_tilt − baseline`) |

### reps.csv — 반복 1회당 1행 (`live.py --save`)

| 열 | 설명 |
|---|---|
| session_id, rep_no | 세션, 반복 번호 |
| max_elev | 최대 거상 각도 |
| trunk_tilt_static | 정지 자세 몸통 기울기 (baseline) |
| trunk_ext_at_max | 최대 거상 시점의 몸통 젖혀짐 |
| time_to_peak_s | 반복 시작 → 최대 거상까지 걸린 시간(초) |
| detect_rate | 해당 반복 구간 관절점 검출률 (0~1) |

### ground_truth.csv — 정답값 (`label_tool.py` 또는 수기 입력)

| 열 | 설명 |
|---|---|
| session_id, frame | 세션, 프레임 번호 |
| target | `elev` / `trunk_tilt` |
| true_value | 정답 각도(°) |
| method | `inclinometer_app` / `manual_label` |
| measurer | 측정자 |

### pain_log.csv — 통증 기록 (수기 입력)

| 열 | 설명 |
|---|---|
| date, participant | 날짜, 참여자(P1…) |
| pain_score | 통증 점수 0~10 |
| location | 통증 부위 |
| pain_during_move | 동작 중 통증 여부/정도 |
| exercise | 수행한 운동 |
| notes | 비고 |

## 협업 규칙

1. 작업 전에 항상 `git pull`.
2. **자기 담당 파일만 수정**한다.
3. `common.py` 수정은 **GitHub Issue로 먼저 합의**한 뒤 진행한다.
4. push 전에 `pytest`와 sample 영상 실행(`python -m analysis.live --source analysis/sample/sample.mp4`)으로 확인한다.
5. `data/`와 촬영 영상은 GitHub가 아니라 **Google Drive 공유 폴더**에 둔다.
6. 참여자는 이름 대신 **P1, P2**로 기록한다.
