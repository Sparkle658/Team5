const fs = require('fs');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType,
  ShadingType, HeadingLevel, AlignmentType, LevelFormat, BorderStyle,
} = require('docx');

const FONT = 'Malgun Gothic';
const ACCENT = '1F4E79';
const W = 9026;

const run = (t, o = {}) => new TextRun({ text: t, font: FONT, ...o });
const rich = (s, o = {}) =>
  s.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(p =>
    p.startsWith('**') ? run(p.slice(2, -2), { bold: true, ...o }) : run(p, o));
const P = (s, o = {}) => new Paragraph({ children: rich(s), spacing: { after: 120 }, ...o });
const H1 = s => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run(s)] });
const H3 = s => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [run(s)] });
const B = s => new Paragraph({ numbering: { reference: 'bul', level: 0 }, children: rich(s), spacing: { after: 60 } });
const GAP = () => new Paragraph({ children: [], spacing: { after: 80 } });

const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' };
const borders = { top: border, bottom: border, left: border, right: border };
function table(widths, rows, { firstColShade = true } = {}) {
  return new Table({
    width: { size: W, type: WidthType.DXA },
    columnWidths: widths,
    rows: rows.map((r, i) => new TableRow({
      tableHeader: i === 0,
      cantSplit: true,
      children: r.map((c, j) => new TableCell({
        width: { size: widths[j], type: WidthType.DXA },
        borders,
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        shading: i === 0 ? { type: ShadingType.CLEAR, fill: ACCENT }
          : (j === 0 && firstColShade) ? { type: ShadingType.CLEAR, fill: 'EAF1F8' } : undefined,
        children: String(c).split('|').map(line => new Paragraph({
          children: rich(line.trim(), { size: 19, ...(i === 0 ? { color: 'FFFFFF', bold: true } : {}) }),
          spacing: { after: 40 },
        })),
      })),
    })),
  });
}

// 안건 표: 안건 | 예시안 | 결정
const DEC = '☐ 예시안대로|☐ 변경:';
const agenda = rows => table([2100, 4626, 2300],
  [['안건', '예시안', '결정'], ...rows.map(([a, b, c]) => [a, b, c ?? DEC])]);

const children = [
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 80 },
    children: [run('5조 킥오프 회의 안건', { bold: true, size: 36, color: ACCENT })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 300 },
    children: [run('자세 추정 기반 어깨 거상 동작·몸통 보상 측정 및 변화 기록 시스템', { size: 21, color: '595959' })] }),

  table([2000, 7026], [
    ['항목', '내용'],
    ['일시', '2026.10.06 (    :    ~    :    )'],
    ['참석', '안태주, 고현우'],
    ['회의 목표', '① 제안서 빈칸을 채워 제출 준비 완료 ② 각자 따로 개발하기 위한 공통 약속(지표, 각도 기준, 촬영 프로토콜, CSV, 협업 방식) 확정'],
    ['기록자', ''],
  ]),
  GAP(),
  H3('진행 순서 (약 60분)'),
  table([900, 5126, 1500, 1500], [
    ['순서', '안건', '시간', '우선순위'],
    ['1', '제안서 확정', '15분', '★ 필수'],
    ['2', '지표 정의·각도 기준', '10분', '★ 필수'],
    ['3', '촬영 프로토콜', '10분', '★ 필수'],
    ['4', '공통 코드·CSV·샘플 데이터', '10분', '예시안 수용 가능'],
    ['5', '협업 환경', '10분', '★ 필수'],
    ['6', '할 일 정리', '5분', '★ 필수'],
  ]),
  P('시간이 부족하면 4번은 예시안을 그대로 받아들이고 넘어갑니다. 결정 칸의 "예시안대로"에 체크하거나 바뀐 내용을 적으면 됩니다.',
    { spacing: { before: 120, after: 120 } }),

  // 1
  H1('1. 제안서 확정 ★'),
  agenda([
    ['팀장', '안태주 (주제 제안자). 일정 관리, 주간 회의록, 최종 취합 담당'],
    ['지표 담당', '안태주: 팔 지표 + 팀장 / 고현우: 몸통 지표 + 실시간 시연|팔 쪽 코드가 적어 팀장 업무를 더하면 작업량이 비슷해짐'],
    ['측정할 팔', '통증이 있는 팀원은 아픈 쪽, 다른 팀원은 주로 쓰는 팔'],
    ['통증 기록', '안태주(P1)만 기록, 고현우(P2)는 측정 지표만|촬영 직전·직후에 촬영 프로그램으로 입력'],
    ['통증 기록 공개 범위', '보고서·발표에는 그래프만 공개, 수치 공개 여부는 P1 본인이 결정|※ 반드시 본인 의사 확인'],
    ['지인 참여', '하지 않음 → 제안서 "가능할 경우 지인 동원" 문구 삭제|(참여 시: 인원, 일정, 동의 방법 결정)'],
    ['정확도 목표', '거상 각도 MAE 10° 이내(최소), 5° 이내(도전) / 몸통 지표 MAE 5° 이내|"목표 수치는 6~7주차 예비 측정 후 조정할 수 있다" 문구 추가'],
    ['참고문헌 1·2번', '영어 원제목, 학술지명, 권호, 쪽수로 수정|Desmeules: JOSPT 55(4) 235–274, 2025 / Kamonseki: Disability and Rehabilitation 45(18) 2925–2935, 2023'],
    ['수행 기간·제출일', '4주차 ~ 15주차의 실제 날짜 기입, 제출일 기입', '수행 기간:|제출일:'],
    ['제출 담당', '팀장이 LMS 제출, 다른 팀원이 정상 등록 확인', '제출 마감:'],
    ['파일 정리', '제안서_5조_v2를 최종본으로 하고 이전 파일은 보관용으로 이름 변경'],
  ]),

  // 2
  H1('2. 지표 정의·각도 기준 ★'),
  agenda([
    ['측정 동작', '측면 촬영, 어깨 굴곡(팔을 앞으로 들어 올리기)'],
    ['최대 거상 각도', '반복 1회 중 어깨→팔꿈치 벡터와 어깨→골반 벡터 사이 각도의 최댓값|팔 내림 = 0°, 앞으로 수평 = 90°, 머리 위 = 180°'],
    ['등 기울기', '정지 구간에서 골반→어깨 선과 수직선 사이 각도의 평균|수직 = 0°, 앞으로 숙이면 +, 뒤로 젖히면 −'],
    ['몸통 젖혀짐', '등 기울기 − (최대 거상 순간의 몸통 기울기)|뒤로 젖혀질수록 + (예: 서 있을 때 +3°, 최대 거상 때 −5° → 8°)'],
    ['단위', '도(°), 소수점 첫째 자리까지 저장'],
    ['동작 구간 판정', '정지: 거상 각도 20° 미만이 1초 이상|반복 시작·끝: 30°를 넘어 올라갈 때 / 30° 아래로 내려갈 때|유효 반복: 최댓값 90° 이상|※ 담당자가 조정 가능, 바꾸면 README에 기록'],
  ]),

  // 3
  H1('3. 촬영 프로토콜 ★'),
  H3('환경'),
  agenda([
    ['거리·높이', '피험자 몸 중심에서 2.5m, 카메라 높이 1.1m (명치 높이)'],
    ['해상도', '640×480, 30 FPS, 가로 화면|팔을 머리 위로 들었을 때 손끝부터 무릎까지 화면 안에'],
    ['바닥 표시', '테이프로 발 위치와 카메라 위치 표시, 다음 촬영에도 그대로 사용'],
    ['정측면 확인', '화면에서 양쪽 어깨가 겹쳐 보이고 양쪽 발끝이 겹쳐 보이면 정측면'],
    ['배경·조명·복장', '단색 벽, 밝은 실내 조명, 역광 금지 / 몸에 붙는 반팔, 측정 팔은 맨살'],
    ['카메라 장비', '각자 노트북 웹캠 사용, 높이가 안 맞으면 핸드폰 웹캠 앱(USB 연결)', '안태주:|고현우:'],
  ]),
  H3('동작·세션'),
  agenda([
    ['동작 순서', '3초 정지 → [2초 올리기 → 1초 유지 → 2초 내리기 → 2초 쉬기] × 5회 → 3초 정지|팔꿈치를 펴고 엄지가 위를 향하게'],
    ['세션 구성', 'upright(바른 자세) → slouched(구부정) → trunk_extend(몸통 젖히며 들기) → gt(정답 측정)|조건 사이 1분 휴식, 세션당 약 15분'],
    ['정답 측정', '바른 자세에서만. 위팔 바깥쪽에 핸드폰을 암밴드로 고정, 기울기 앱 화면 녹화|45° → 90° → 최대, 각 3초 유지', '사용할 앱:|암밴드 준비:'],
    ['세션 횟수', '9~12주차 주 2회, 서로 다른 날 (사람당 최소 4세션), 매번 같은 시간대'],
  ]),

  // 4
  H1('4. 공통 코드·CSV·샘플 데이터'),
  agenda([
    ['모델·설정', 'yolov8n-pose, 입력 크기 640, 관절점 신뢰도 0.5 미만은 빈 값'],
    ['피험자·측정 쪽', '박스가 가장 큰 사람 / 어깨·팔꿈치·골반 신뢰도 합이 큰 쪽'],
    ['보간·평활화', '연속 5프레임 이하 공백만 직선 보간 / 좌표 이동평균, 지난 프레임만 사용, 기본 창 크기 5'],
    ['CSV 파일', 'sessions, keypoints, frames, reps, ground_truth, pain_log (6개, 열 이름은 README 기준)'],
    ['CSV 규칙', 'data/csv/에 저장, utf-8-sig 인코딩|session_id = 참여자_날짜_순번 (예: P1_20261103_01)|조건 이름: upright / slouched / trunk_extend / gt, 측정 쪽: L / R'],
    ['샘플 데이터', '고현우가 upright 조건 영상 1개(약 40초) 촬영, sample/에 저장|첫 실행 결과를 둘이 영상과 대조해 expected.json 확정 (반복 5회 등)'],
  ]),

  // 5
  H1('5. 협업 환경 ★'),
  agenda([
    ['GitHub', 'Private 저장소, 고현우가 생성 후 안태주 초대|VS Code 에이전트로 뼈대 생성'],
    ['데이터 공유', 'Google Drive 공유 폴더 (영상, CSV, 통증 기록). GitHub에는 올리지 않음'],
    ['개발 환경', '둘 다 Python 3.12 가상환경|Mac 사용 여부 확인', '각자 OS:'],
    ['정기 회의', '매주 일요일 저녁 9시, 30분, 온라인', '요일·시간:|도구:'],
    ['연락 규칙', '급한 일은 카톡, 작업 관련 질문과 결정은 GitHub Issue'],
    ['기록', '회의록은 docs/meetings/에 팀장이 작성|AI 사용 기록은 docs/ai_usage.md에 각자 추가'],
    ['코드 규칙', '작업 전 git pull, 자기 담당 파일만 수정, common.py 수정은 Issue로 먼저 합의|push 전 pytest와 샘플 영상으로 확인'],
  ]),

  // 6
  H1('6. 담당 파일 (참고)'),
  table([1600, 3713, 3713], [
    ['구분', '팔 담당', '몸통 담당'],
    ['코드', 'arm.py, report.py', 'trunk.py, record.py, label_tool.py, live.py'],
    ['테스트', 'test_arm.py', 'test_trunk.py'],
    ['분석 노트북', 'A_accuracy (정확도·MDC)|A_smoothing (개선 실험 1)', 'B_accuracy (정확도·MDC)|B_camera_angle (개선 실험 2)'],
    ['문서', '각도 계산 방법 설명 (보고서용)', 'docs/protocol.md'],
    ['공동', 'common.py, test_common.py, README.md, sample/', ''],
  ]),
  P('live.py는 몸통 담당 파일이지만 arm.py를 불러다 씁니다. ArmTracker.update()가 돌려주는 값의 이름(elev, rep_done, peak_time 등)은 바꾸지 않고, 바꿔야 하면 Issue로 먼저 알립니다.',
    { spacing: { before: 120, after: 120 } }),

  // 7
  H1('7. 할 일 정리 ★'),
  table([4426, 1500, 1500, 1600], [
    ['할 일', '담당 (예시)', '마감', '완료'],
    ['제안서 빈칸 채우기, 참고문헌·목표 수치 수정', '안태주', '', '☐'],
    ['제안서 LMS 제출, 등록 확인', '안태주 / 고현우', '', '☐'],
    ['Private 저장소 생성, 뼈대 코드 생성, 초대', '고현우', '', '☐'],
    ['Google Drive 공유 폴더 생성', '안태주', '', '☐'],
    ['각자 Python 3.12 환경 설치, pytest 실행 확인', '둘 다', '', '☐'],
    ['common.py 온라인 검토', '둘 다', '', '☐'],
    ['샘플 영상 촬영, expected.json 확정', '고현우', '', '☐'],
    ['기울기 측정 앱·암밴드 준비, 사용 테스트', '안태주', '', '☐'],
    ['docs/protocol.md 초안 (오늘 결정 반영)', '고현우', '', '☐'],
    ['오늘 회의록 작성 (docs/meetings/)', '기록자', '', '☐'],
  ]),
  GAP(),
  H3('다음 회의'),
  table([2000, 7026], [
    ['항목', '내용'],
    ['일시', ''],
    ['안건', 'common.py 검토 결과, 샘플 데이터 기대 결과 확정, 각자 개발 시작 점검'],
    ['기타 메모', '| | '],
  ]),
];

const doc = new Document({
  styles: {
    default: { document: { run: { font: FONT, size: 21 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: FONT, size: 26, bold: true, color: ACCENT },
        paragraph: { spacing: { before: 320, after: 140 }, outlineLevel: 0, keepNext: true,
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ACCENT, space: 4 } } } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: FONT, size: 22, bold: true, color: '2E2E2E' },
        paragraph: { spacing: { before: 200, after: 100 }, outlineLevel: 2, keepNext: true } },
    ],
  },
  numbering: {
    config: [{ reference: 'bul', levels: [
      { level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 400, hanging: 260 } } } },
    ] }],
  },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 },
      margin: { top: 1300, bottom: 1300, left: 1440, right: 1440 } } },
    children,
  }],
});

Packer.toBuffer(doc).then(b => fs.writeFileSync(process.argv[2], b));
