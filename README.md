# Team5 움직임·증상 기록

능동 **어깨 외회전**은 정면 촬영으로 수집합니다. 미지원 목 돌리기 항목을 대체하며, 기존 팔 앞으로·옆으로 들기는 유지합니다. 반복별 최대 외회전 추정각의 평균, 관측된 완료/부분 동작, 품질 사유를 저장합니다. 59.1°는 Kinect 연구의 **검증 전 참고 기준**으로만 비교합니다. 촬영·계산 방식과 스마트폰 적용 검증 계획은 [능동 외회전 안내](docs/external-rotation.md)에 정리했습니다.

> 현재 앱은 기존 `App.js`와 `motion-monitor.js`를 사용합니다. 대시보드는 최근 측정 요약·통증·주간 기록 수·변화 그래프로 구성하며, 인사말과 장문 설명·도움말을 제거했습니다. 기록하기 버튼은 하단 바 안에 배치합니다. 촬영 준비·통증 입력·영상 확인을 별도 화면으로 나눕니다. 내 기록은 흰 카드에 날짜·이동 표시와 블루 각도·기본 글자색 통증만 보여주며 총 횟수·날짜 범위 요약 띠와 색상 배지를 제거했습니다. 결측 각도는 ‘—’, 통증 미입력은 ‘미입력’, 통증 유무만 저장된 기록은 원래 응답을 표시합니다. 나머지 정보는 기록을 눌러 확인합니다. 결과 화면에는 전체 증상 기록을 바로 보여주며 영상·결과 해석·분석 정보만 별도 상세 화면으로 연결합니다. 사용하지 않는 Router 화면을 다시 만들지 않으며, 세 동작은 `GuidedCaptureRecorder` 하나에서 안내·구도 확인·녹화를 수행합니다.

촬영 전 동작과 측정 팔을 고르면, 촬영 종료 또는 파일 선택 후 자동으로 업로드·분석을 요청합니다. 별도의 촬영 설정 패널은 없으며 방향은 측정 팔에 맞춰 정합니다. 영상 확인 화면에서는 영상과 통증 시작 시점을 확인하고, 저장한 기록에서 대표 각도와 요약을 봅니다. 전체 지표·반복 수·품질 사유·촬영 조건은 분석 상세에서 확인합니다. 업로드 실패는 같은 파일/요청 ID로 재시도하며, 앱을 다시 열면 최근 촬영과 분석 ID를 복원합니다. 작업자가 꺼져 있으면 대기 상태로 남습니다. 촬영 중 앱이 중단된 영상은 확인 후 수동으로 분석을 시작합니다.

업로드 100%는 파일 전송 완료이며 서버의 영상 검증·변환 완료를 뜻하지 않습니다. `/videos`는 이 처리까지 끝나야 응답합니다. Android 영상 업로드는 React Native의 XHR에 총 10분 제한을 전달하여 Expo legacy 업로드의 별도 60초 응답 대기 제한을 피합니다. iOS는 기존 백그라운드 파일 업로드를 유지합니다. 검증·변환 응답을 받은 뒤에 각도 분석을 요청합니다.

기존 **Expo 58 / React Native 앱**에서 팔 앞으로·옆으로 들기와 외회전 영상을 기록하고, FastAPI·RTMPose-L CPU 작업자가 분석하여 SQLite에 저장합니다. `npm start` 실행 방식을 유지하고, 공통 버튼·입력·목록·카드 규칙으로 UI를 정리합니다.

촬영은 **몸에 표식을 붙이지 않는 방식으로 통일**합니다. 팔 앞으로·옆으로 들기는 화면 수직 기준 팔 각도와 팔꿈치 각도를, 외회전은 전용 외회전 추정각을 계산합니다. 반복·동작 시간·속도와 또래 비교를 유지하며, 실제 사람 영상의 측정 정확도는 검증 전입니다. 이전 기록의 값·단위·분석 이력은 보존하고 새 방식으로 덮어쓰지 않습니다.

## 최초 준비 (사용자가 실행)

Python 3.12와 Node.js 22 이상을 사용합니다.

```bash
cd /Users/ahntaeju/project/Team5
python3.12 -m venv .venv
.venv/bin/python -m pip install -e '.[backend,dev]'
brew install ffmpeg
.venv/bin/python -m analysis.setup_models
```

기존 가상환경에 `opencv-python` 또는 `opencv-python-headless`가 설치되어 있으면 OpenCV 배포판이 중복될 수 있습니다. 그 경우에만 다음과 같이 정리합니다.

```bash
.venv/bin/python -m pip uninstall opencv-python opencv-python-headless
.venv/bin/python -m pip install --force-reinstall 'opencv-contrib-python==5.0.0.93'
```

```bash
cd /Users/ahntaeju/project/Team5/frontend
npm install
```

모델은 설치 명령에서만 내려받으며 ONNX SHA-256을 확인합니다. 분석 중 모델을 자동 다운로드하거나 다른 모델로 바꾸지 않습니다.

## 실행 — 터미널 3개

프런트엔드:

```bash
cd /Users/ahntaeju/project/Team5/frontend
npm start -- --lan --clear
```

백엔드:

```bash
cd /Users/ahntaeju/project/Team5
.venv/bin/python -m uvicorn backend.main:app --reload --reload-dir backend --reload-dir analysis --host 0.0.0.0 --port 8000
```

분석 작업자:

```bash
cd /Users/ahntaeju/project/Team5
.venv/bin/python -m backend.worker
```

기존 백엔드·작업자가 실행 중이면 해당 터미널에서 종료하고 새 코드로 시작합니다. 작업자는 같은 저장소에서 한 개만 실행됩니다. SQLite 대기 작업을 처리하므로 꺼져 있으면 분석은 대기 상태입니다.

## 작업 브랜치에서 변경 화면 확인

**main에 머지하지 않아도 현재 작업 브랜치의 화면을 확인할 수 있습니다.** 현재 브랜치는 `git branch --show-current`로 확인하고, 위 프런트엔드 명령을 이 작업 폴더에서 실행합니다. Expo Go에서 해당 터미널의 QR을 열면 작업 폴더의 코드를 사용합니다.

이번 UI 작업 브랜치는 `refactor/focused-mobile-ui`입니다. 가입 정보 저장 API도 바뀌므로 백엔드도 같은 브랜치 코드로 실행하거나 새 API가 반영된 서버에 연결해야 합니다. 기존 서버에 연결한 채 프런트만 바꾸면 새 가입 요청이 실패할 수 있습니다. 저장 데이터를 지우거나 main에 먼저 머지할 필요는 없습니다.

화면별 변경 사항과 직접 확인할 항목은 [UI 개편 확인 안내](docs/ui-redesign.md)에 정리했습니다.

## 삼성 폰에서 실행

1. Expo Go를 설치합니다.
2. 맥과 폰을 같은 네트워크에 연결합니다.
3. 맥에서 `ipconfig getifaddr en0`로 현재 IP를 확인합니다.
4. `frontend/.env`의 `EXPO_PUBLIC_API_URL=http://현재_맥_IP:8000`을 설정합니다.
5. Expo를 재시작하고 Expo Go에서 QR을 스캔합니다.

Expo 연결에 터널이 필요한 경우 `npx expo start --tunnel ngrok --clear`를 사용할 수 있습니다. **Expo 터널은 백엔드 8000번 포트를 연결해 주지 않습니다.** 폰 브라우저에서 `http://현재_맥_IP:8000/health`가 열려야 업로드·저장·조회가 가능합니다. 맥에서만 열리면 Wi-Fi 기기 간 차단이나 맥 방화벽을 확인합니다.

네이티브 카메라·파일·공유 기능을 사용하는 모바일 구현입니다. `npm run web`은 네이티브 전체 기능의 대체 실행 환경이 아닙니다.

## Windows에서 실행

위 맥 명령과 순서는 같고 경로만 다릅니다. Windows 가상환경의 파이썬은 `.venv/bin/python`이 아니라 `.venv\Scripts\python`입니다. PowerShell 또는 VS Code 터미널에서 `Team5` 폴더 기준으로 실행합니다.

최초 준비:

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -e ".[backend,dev]"
winget install --id Gyan.FFmpeg -e
.venv\Scripts\python -m analysis.setup_models
cd frontend
npm install
```

FFmpeg 설치 후에는 열려 있던 터미널(VS Code 포함)을 모두 닫고 새로 열어야 `ffmpeg`·`ffprobe`를 찾습니다. `ffprobe -version`으로 확인합니다.

실행 — 터미널 3개:

```powershell
# 1. 프런트엔드 (Team5\frontend)
npm start -- --lan --clear

# 2. 백엔드 (Team5)
.venv\Scripts\python -m uvicorn backend.main:app --reload --reload-dir backend --reload-dir analysis --host 0.0.0.0 --port 8000

# 3. 분석 작업자 (Team5)
.venv\Scripts\python -m backend.worker
```

폰에서 실행할 때는 `ipconfig`의 IPv4 주소로 `frontend/.env`에 `EXPO_PUBLIC_API_URL=http://현재_PC_IP:8000`을 설정합니다. 폰 브라우저에서 `/health`가 열리지 않으면 Windows 방화벽에서 Python의 개인 네트워크 접근을 허용합니다.

문제 해결:

- `--reload` 백엔드는 시작 중 import 오류가 나도 감시 프로세스만 남아 켜진 것처럼 보입니다. 앱에서 연결 오류가 나면 `http://127.0.0.1:8000/health`를 먼저 열어 보고, 응답이 없으면 백엔드 터미널의 첫 오류를 확인합니다.
- `.venv` 파이썬은 실행 시 시스템 파이썬을 한 번 더 띄우므로, 작업 관리자에서 서버 하나가 `python.exe` 두 개로 보이는 것은 정상입니다.
- `git pull` 후 `package.json`이나 `pyproject.toml`이 바뀌었다면 `npm install`과 `pip install -e ".[backend,dev]"`를 다시 실행합니다.

## 사용 흐름

회원가입은 계정 만들기(이메일·비밀번호) → 기본 정보(닉네임·출생연도·성별)로 나눕니다. 로그인 후 대시보드 → 기록하기 → 측정 선택(동작·측정 팔·날짜) → 촬영 전 통증 → 촬영 → 영상·통증 시작 시점 확인 → 촬영 후 통증 → 저장 순서입니다. 추가 증상은 별도 입력 화면에서 작성하며, 분석 완료를 기다리지 않고 저장할 수 있습니다. 갤러리 업로드와 영상 없는 기록은 측정 선택 하단의 `영상 가져오기`·`증상만 기록` 버튼으로 바로 시작합니다.

촬영 시 참여자 ID는 입력하지 않습니다. 로그인한 회원에게 영상·분석·증상이 자동 연결됩니다. 내 기록 헤더의 **설정**에서 기본 정보·닉네임·비밀번호 수정, 로그아웃·회원탈퇴를 할 수 있습니다. 출생연도·성별은 계정에 저장하며 촬영 때 다시 입력하지 않습니다. 기존 회원은 이 정보가 없어도 측정과 기록 조회를 계속할 수 있습니다. 회원별 초안·접근 제한·DB 백업·운영자 복구 절차는 [회원 기능 안내](docs/member-auth.md)를 참고하세요. 기존 익명 자료는 보존되지만 신규 회원에게 자동 연결되지 않습니다.

팀 공용 서버는 [공용 서버 실행 안내](docs/shared-server.md)를 따릅니다. `.env.server`의 같은 데이터·모델 경로로 `.venv/bin/python scripts/serve_team.py`가 API와 작업자를 함께 실행합니다. 모든 팀원의 `EXPO_PUBLIC_API_URL`을 같은 서버 주소로 지정해야 하며, Expo 주소로 백엔드를 자동 추정하지 않습니다. 실제 서버 선정·접속 확인은 별도로 필요합니다.

- 팔 앞으로 들기는 구도 확인 후 영상 시작 3초간 편안한 자세로 정지하고, 편안한 범위에서 올리기·내리기를 최대 3회 안내합니다. 녹화가 끝나면 “촬영이 끝났어요”라고 안내합니다. 팔 옆으로 들기도 올리기·내리기를 3회 안내합니다.
- 녹화 기준 구간은 카메라의 실제 영상 시간으로 확인합니다. 첫 진행 신호는 최대 30초 기다리고, 시간 증가가 12초 동안 멈추거나 총 45초 안에 기준 구간을 확보하지 못하면 중단합니다. 단순 경과 시간을 영상 길이로 대체하지 않습니다. 진행 신호가 전혀 없는 경우 앱/Expo Go 업데이트 안내를 구분해서 표시합니다.
- 세 동작 모두 촬영 전에 임시 사진으로 Azure 구도 검사를 수행합니다. 팔 앞으로 들기는 측면, 팔 옆으로 들기·외회전은 양팔이 보이는 정면 구도를 확인합니다. 동작의 관절·각도·횟수 분석은 영상 업로드 후 서버에서 수행합니다.
- 지원 영상: MP4/MOV/M4V, H.264/HEVC, 최대 60초·200MiB·4096픽셀.
- 파일 선택 취소·서버 실패 시 초안을 유지합니다. 통증은 미입력과 0점을 구분합니다.
- 분석 실패 후에도 증상을 저장할 수 있습니다. 영상 없는 기록도 지원합니다.
- 관절이 가려지면 해당 좌표가 필요한 지표만 결측과 사유로 남깁니다. 새 분석은 몸통·머리 상대각이나 어깨 상승 비율을 생성하지 않습니다.
- 다시 분석하면 새 결과 ID를 생성하고 이전 연결 이력을 유지합니다.
- PDF/CSV는 앱의 저장 결과와 같은 데이터를 사용합니다.

## 저장 위치와 버전

SQLite `data/app.sqlite3`, 원본·재생 영상 `data/videos/{video_id}`, 분석 자료 `data/analyses/{analysis_id}`, 모델 `models/`입니다. `TEAM5_DATA_DIR`, `TEAM5_MODEL_DIR`로 변경할 수 있습니다. API와 작업자의 데이터 경로는 같아야 합니다.

기존 CSV·영상은 자동 이관하거나 삭제하지 않습니다. 현재 저장소에 남아 있던 **빈 이전 DB 테이블**은 서버 최초 시작 시 `legacy_...` 이름으로 보존하고 새 테이블을 만듭니다. 이전 형식의 테이블에 실제 기록이 있으면 자동 변경을 중단합니다. 이 경우 원본 DB를 보존한 채 별도 `TEAM5_DATA_DIR`를 사용하거나 데이터 이관이 필요합니다.

- 모델: `rtmpose-l-body7-384-v1`
- 앱의 팔 앞으로 들기: `upper-body-side-comfort-v1` / `upper-body-2d-comfort-raw-v1`
- 기존/갤러리 측면 및 정면 팔 옆으로 들기: `upper-body-side-v2` 또는 `upper-body-front-abduction-v1` / `upper-body-2d-v2`
- 능동 외회전: `upper-body-front-external-rotation-v1` / `external-rotation-2d-v3`
- 이전 `shoulder-flexion-side-v1` / `2d-angles-v1` 기록은 원래의 지표로 조회하며 현재 측정과 비교 그룹을 분리합니다.

새 분석의 `reference_mode`는 `none`입니다. 이전 기록의 촬영 설정은 조회용으로 보존하며 새 촬영·재분석의 선택 항목으로 사용하지 않습니다.

## 분석 CLI와 연구 도구

```bash
.venv/bin/python -m analysis.pipeline --video /absolute/path/video.mp4 --output data/analyses/manual-01 --side right --facing-direction left
.venv/bin/python -m analysis.label_tool --video /absolute/path/video.mp4 --session-id S1 --measurer A --side right --facing-direction left --out data/labels/A.csv
.venv/bin/python -m analysis.evaluate --manifest data/study/manifest.json --out data/study/evaluation.json
```

`analysis.label_tool`과 `analysis.evaluate`는 이전 v1 자료 전용입니다. 현재 카메라 기준 팔 각도나 외회전을 검증하는 명령으로 사용하지 않습니다. 검증 범위는 [검증 계획](docs/validation.md)을 따릅니다.

기존 YOLO 웹캠 경로가 필요하면 `pip install -e '.[legacy]'` 후 `python -m analysis.live --legacy --source 0 --save`를 사용합니다. 이 레거시 경로의 결과는 앱의 RTMPose 분석 버전과 섞어 비교하지 않습니다.

연구 데이터 구성과 판정 한계는 `docs/validation.md`, 촬영 조건은 `docs/protocol.md`, API/구현 범위와 사용자 확인 항목은 `docs/implementation.md`에 정리했습니다.

## 사용자 확인 명령

아래는 로컬 코드 확인 명령입니다. 실행 결과는 해당 변경의 검증 기록을 따릅니다. 실제 기기 촬영과 사람 영상의 정확도 검증은 별도로 수행해야 합니다.

```bash
cd /Users/ahntaeju/project/Team5
.venv/bin/python -m pytest
cd frontend
npm run typecheck
npx expo lint
node --experimental-strip-types --test tests/recording-helpers.test.ts
node --experimental-strip-types --test tests/member-auth.test.ts
```

촬영·업로드·재시작·PDF 한글 표시와 실제 사람 영상의 측정 성능은 별도 확인이 필요합니다. 근거 없는 정확도·MDC·치료 효과 판정은 제공하지 않습니다.

협업은 `CONTRIBUTING.md`와 PR 템플릿을 따릅니다. Jira task 단위 PR, 팀원 1명 승인, squash merge가 원칙입니다.
