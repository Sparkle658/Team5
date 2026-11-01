# Team5 협업 규칙

- 프런트엔드: Expo 58 + React Native. `npm start` 실행을 유지하며 Vite로 전환하지 않습니다.
- 백엔드: FastAPI + Pydantic, DB: SQLite.
- 자세 추정: RTMPose-L + rtmlib + ONNX Runtime CPU + OpenCV + FFmpeg.
- 패키지 매니저: npm. Expo 패키지는 설치된 SDK에 맞춰 `npx expo install`로 추가합니다.
- 브랜치: `main`, `feat/기능`, `fix/수정`, `refactor/개선`, `chore/의존성-스타일`.
- 실제 Jira backlog task 단위로 PR을 나누며, 기본 병합은 squash merge입니다.
- 팀원 최소 1명의 승인을 받은 뒤 병합합니다. 자동 승인·자동 병합은 하지 않습니다.
- PR은 저장소 템플릿을 사용하고 실제 실행 여부와 미검증 내용을 명시합니다.
- 사용자 요청에 따라 로컬 테스트·빌드·시뮬레이터 실행은 사용자가 수행합니다. 테스트 코드 작성과 소스 검토는 별개입니다.
- 기존 작업 트리, 영상·CSV, 공통 계산 API는 보존합니다. 관련 없는 파일을 초기화하지 않습니다.
- 데이터·모델은 Git에 올리지 않습니다. 관절 점수는 정확도 확률이 아니며 임의 MDC·진단 문구를 넣지 않습니다.

## 앱 디자인 변경

- [DESIGN.md](DESIGN.md)의 YAML을 디자인 토큰 원본으로 사용합니다. 일반 UI와 통증·추이·오류 색상을 역할별로 구분합니다.
- 화면 코드는 `frontend/src/theme`를 참조합니다. 새 토큰에는 목적, 사용 컴포넌트, 데이터 색상 여부를 문서에 적습니다.
- 문서를 수정한 뒤 `frontend`에서 `npm run design:generate`를 실행하고, 문서와 생성 파일을 같은 PR에 포함합니다. 생성 파일을 직접 고치지 않습니다.
- `npm run design:lint`, `npm run design:check`, `npm run lint`, `npm run typecheck`와 기기 확인은 사용자가 실행합니다. 미실행 항목은 PR 검증 표에 ‘미실행—사용자 확인 예정’으로 기록합니다.
- 색상 PR에서 기존 배치·탭 아이콘·글자 크기·버튼 모양·촬영 및 분석 동작을 변경하지 않습니다. 기존 통증 색상·추이 색상과 결측 표시는 별도로 확인합니다.
- 비교할 화면: 대시보드, 촬영 준비, 카메라, 결과, 증상 입력, 내 기록, 상세. 통증 0/3/4/5/6/10/미입력, 밝고 어두운 촬영 장면, 선택·비활성·오류 상태를 확인합니다.
