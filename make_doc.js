const fs = require('fs');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType,
  ShadingType, HeadingLevel, AlignmentType, LevelFormat, BorderStyle,
} = require('docx');

const FONT = 'Malgun Gothic';
const ACCENT = '1F4E79';
const W = 9026; // A4 content width (1 inch margins)

const run = (t, o = {}) => new TextRun({ text: t, font: FONT, ...o });
// "**굵게**" 표기를 굵은 글씨로 변환
const rich = (s, o = {}) =>
  s.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(p =>
    p.startsWith('**') ? run(p.slice(2, -2), { bold: true, ...o }) : run(p, o));

const P = (s, o = {}) => new Paragraph({ children: rich(s), spacing: { after: 120 }, ...o });
const H1 = s => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run(s)] });
const H2 = s => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [run(s)] });
const H3 = s => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [run(s)] });
const B = (s, level = 0) => new Paragraph({ numbering: { reference: 'bul', level }, children: rich(s), spacing: { after: 60 } });
const N = (s, ref) => new Paragraph({ numbering: { reference: ref, level: 0 }, children: rich(s), spacing: { after: 60 } });
const CODE = s => new Paragraph({
  children: [run(s, { font: 'Consolas', size: 19 })],
  shading: { type: ShadingType.CLEAR, fill: 'F2F2F2' }, spacing: { after: 0 },
});
const GAP = () => new Paragraph({ children: [], spacing: { after: 60 } });

const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' };
const borders = { top: border, bottom: border, left: border, right: border };
function table(widths, rows) {
  return new Table({
    width: { size: W, type: WidthType.DXA },
    columnWidths: widths,
    rows: rows.map((r, i) => new TableRow({
      tableHeader: i === 0,
      children: r.map((c, j) => new TableCell({
        width: { size: widths[j], type: WidthType.DXA },
        borders,
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        shading: i === 0 ? { type: ShadingType.CLEAR, fill: ACCENT }
          : j === 0 ? { type: ShadingType.CLEAR, fill: 'EAF1F8' } : undefined,
        children: String(c).split('|').map(line => new Paragraph({
          children: rich(line.trim(), { size: 19, ...(i === 0 ? { color: 'FFFFFF', bold: true } : {}) }),
          spacing: { after: 40 },
        })),
      })),
    })),
  });
}

const numberedRefs = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8'];

const children = [
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 80 },
    children: [run('심화전공실습 팀 프로젝트 주제 검토안', { bold: true, size: 36, color: ACCENT })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 300 },
    children: [run('졸음운전·휴대폰 사용 감지  vs  병원 환자 낙상 감지', { size: 22, color: '595959' })] }),

  P('이 문서는 팀 주제를 정하기 위한 자료입니다. 1주차 오리엔테이션 자료의 평가기준을 바탕으로 두 후보 주제를 비교하고, 각 주제의 구현 방법과 2인 역할 배분안을 정리했습니다.'),

  // 1
  H1('1. 과목 평가기준 요약'),
  H3('주제 선정 기준 (오리엔테이션 자료)'),
  N('**교과 적합성**: 이미지·비디오를 입력으로 사용하는가?', 'n1'),
  N('**문제 명확성**: 무엇을 입력받아 어떤 결과를 만드는가?', 'n1'),
  N('**데이터 확보**: 사용 가능한 데이터를 적절히 준비할 수 있는가?', 'n1'),
  N('**구현 가능성**: 수업에서 배운 기술로 한 학기 안에 완성할 수 있는가?', 'n1'),
  N('**평가 가능성**: 정확도·오류·처리 결과를 객관적으로 비교할 수 있는가?', 'n1'),
  P('권장: 핵심 기능 1~2개에 집중하고, 데이터와 성능평가 기준을 먼저 확인합니다. 피해야 할 주제: 범위가 너무 크거나 목표가 모호한 주제, 데이터 확보와 결과 검증이 어려운 주제.', { spacing: { before: 120, after: 120 } }),
  H3('기말 프로젝트 채점 (30점)'),
  table([1300, 1300, 1300, 1300, 1300, 1263, 1263], [
    ['문제정의·목표', '데이터 구성', '기술 적용', '구현 완성도', '성능평가·개선', '보고서', '발표·시연'],
    ['4점', '3점', '6점', '7점', '4점', '3점', '3점'],
  ]),
  P('별도로 기타평가(30점) 중 프로젝트 수행과정 10점과 개인 기여도 5점은 팀원별로 따로 평가됩니다.', { spacing: { before: 120, after: 120 } }),

  // 2
  H1('2. 두 주제 비교'),
  table([1700, 3663, 3663], [
    ['기준', '① 졸음운전·휴대폰 사용 감지', '② 환자 낙상 감지'],
    ['교과 적합성', '◎ 얼굴·눈 검출(OpenCV), 눈 뜸/감음 CNN 분류(12주 전이학습), 휴대폰 탐지(13주 YOLO)가 수업과 거의 1:1로 맞음',
      '○ 배경 차분·객체 추적(10주), YOLO 사람 탐지 활용 가능. 정교한 판단에는 자세 추정이 필요할 수 있음(수업 범위 밖)'],
    ['문제 명확성', '◎ "눈 2초 이상 감음", "휴대폰 3초 이상 사용"처럼 정의가 명확함',
      '△ "이상행동"은 모호함 → **낙상만으로 좁히면 ○**'],
    ['데이터 확보', '◎ 공개 데이터셋(MRL Eye 등) + 팀원 직접 촬영이 쉬움',
      '△ 실제 병원 영상은 사용 불가. 공개 데이터셋(UR Fall, Le2i) 또는 안전한 연출 촬영 필요'],
    ['구현 가능성', '◎ 기능 2개로 "핵심 기능 1~2개" 권장에 부합', '○ 낙상만 하면 가능'],
    ['평가 가능성', '◎ 이벤트 탐지율, 오경보, 경고 지연시간 측정이 쉬움',
      '△ 낙상 데이터가 적어 불균형. 클립 단위 평가 설계와 라벨링 부담'],
    ['발표·시연', '◎ 강의실에서 실시간 시연 가능', '△ 실시간 연출이 어려워 녹화 영상 위주'],
  ]),
  P('◎ 매우 적합   ○ 적합   △ 보완 필요', { spacing: { before: 80, after: 160 } }),
  H3('종합 의견'),
  B('**주제 ①이 평가기준에 더 잘 맞습니다.** 데이터·평가지표·시연이 모두 쉬워서 배점이 큰 구현 완성도, 기술 적용, 성능평가 항목에서 안정적입니다. 흔한 주제이므로 전통 방식과 CNN 방식 비교, 조명 조건별 성능 개선 실험으로 차별화하는 것이 좋습니다.'),
  B('**주제 ②는 "낙상 감지"로 좁혀야 합니다.** 기말평가 슬라이드의 예시 그림(스마트 CCTV 이상 탐지)과 방향이 비슷해 교수님 기대와는 맞지만, 데이터와 검증 방법을 계획 단계에서 미리 제시해야 합니다.'),
  B('두 주제 모두 사람 얼굴·신체가 촬영되므로, 팀원 본인 영상이나 공개 데이터셋만 사용합니다(AI 사용 규정의 개인정보 주의사항).'),

  // 3
  H1('3. 주제 ① 졸음운전·휴대폰 사용 감지 구현 가이드'),
  P('**목표 예시**: 웹캠 앞 운전자가 눈을 2초 이상 감거나 휴대폰을 3초 이상 들고 있으면 경고한다.'),
  H3('전체 흐름'),
  CODE('카메라 → 얼굴 검출 ─┬─ 눈 영역 → 뜸/감음 판정 → 지속시간 체크 ─┐'),
  CODE('                    └─ YOLO 휴대폰 탐지 → 지속시간 체크 ───────┴→ 경고·로그'),
  GAP(),
  H3('모듈 A: 졸음 감지'),
  N('**얼굴·눈 검출**: OpenCV Haar Cascade(수업 범위) 또는 MediaPipe Face Mesh(눈 좌표 제공).', 'n2'),
  N('**판정 방법 두 가지를 구현해 비교**: 방법 1은 눈 좌표로 EAR(눈 종횡비)를 계산해 기준값 아래면 감음으로 판정. 방법 2는 눈 부분을 잘라 MobileNetV2 전이학습으로 뜸/감음 분류(MRL Eye Dataset + 직접 촬영).', 'n2'),
  N('**판단 규칙**: 연속 N프레임(약 2초) 감음이면 졸음. 눈 깜빡임에 의한 오경보를 막기 위함.', 'n2'),
  H3('모듈 B: 휴대폰 사용 감지'),
  N('**YOLOv8n 사전학습 모델** 사용. COCO 데이터셋에 cell phone 클래스가 있어 추가 학습 없이 시작 가능(13주).', 'n3'),
  N('**판단 규칙**: 휴대폰 박스가 얼굴 근처나 화면 중앙에 3초 이상 있으면 사용 중으로 판정.', 'n3'),
  N('여유가 되면 직접 촬영한 이미지로 파인튜닝하고 전후 성능 비교(성능평가·개선 점수).', 'n3'),
  H3('통합·평가'),
  B('**통합**: 정상/졸음/휴대폰 상태 머신, 화면 경고, 알림음, 이벤트 로그(CSV).'),
  B('**평가용 데이터**: 팀원이 정상 → 눈 감기 → 폰 보기를 연출한 1~2분 영상 약 10개, 구간별 정답 기록.'),
  B('**지표**: 이벤트 탐지율, 오경보 횟수, 경고까지 걸린 시간, FPS.'),
  B('**개선 실험**: 어두운 조명에서 히스토그램 평활화·CLAHE(3주) 적용 전후 비교, 안경 착용 여부별 비교.'),
  B('**범위 제한**: 웹캠 앞 시뮬레이션으로 한정. 실제 차량·야간·선글라스는 한계로 명시.'),

  // 4
  H1('4. 주제 ② 환자 낙상 감지 구현 가이드'),
  P('**목표 예시**: 고정 카메라 영상에서 사람이 넘어진 뒤 3초 이상 누워 있으면 낙상으로 경고한다.'),
  H3('전체 흐름'),
  CODE('고정 카메라 영상 → 사람 영역 검출 → 특징 계산(자세·속도) → 낙상 판정 → 부동 확인 → 경고'),
  GAP(),
  H3('방법 1: 전통 영상처리 (수업 전반부)'),
  N('**배경 차분(MOG2)**으로 움직이는 사람 영역 검출.', 'n4'),
  N('**모폴로지 연산**(5주)으로 노이즈 제거, 가장 큰 윤곽선 선택(6주).', 'n4'),
  N('**특징 계산**: 박스 가로/세로 비율(누우면 1 이상), 중심점 하강 속도, 타원 맞춤으로 구한 몸 기울기.', 'n4'),
  N('**규칙**: 급격한 하강 + 가로로 긴 자세 + 이후 3초 이상 움직임 없음 → 낙상.', 'n4'),
  H3('방법 2: 딥러닝 (수업 후반부)'),
  B('배경 차분 대신 **YOLO 사람 탐지 + 추적**(10·13주). 조명 변화에 강함.'),
  B('확장 옵션: YOLOv8-pose 관절 좌표로 판단(수업 범위 밖이므로 확장 기능으로 표시).'),
  H3('데이터·평가'),
  B('**데이터**: 공개 데이터셋 UR Fall Detection, Le2i Fall. 직접 촬영 시 매트리스 위에서 천천히 넘어지는 연출만 (안전 최우선).'),
  B('**오경보 테스트 영상 필수**: 앉기, 허리 숙이기, 침대에 눕기 등 일상 동작.'),
  B('**지표**: 클립 단위 재현율·정밀도, 경고 지연시간, 방법 1 vs 방법 2 비교.'),
  B('**개선 실험**: 침대 영역 제외(ROI) 설정 전후 오경보 비교.'),

  // 5
  H1('5. 2인 역할 배분안'),
  P('개인 기여도와 프로젝트 과정은 개인별로 평가되므로, 기능 모듈을 하나씩 맡아 처음부터 끝까지 책임지는 방식을 추천합니다.'),
  H3('주제 ①을 고를 경우'),
  table([1800, 3613, 3613], [
    ['구분', '팀원 A', '팀원 B'],
    ['핵심 모듈', '졸음 감지 (얼굴·눈 검출, EAR 방식, CNN 전이학습)', '휴대폰 감지 (YOLO, 지속시간 판정, 파인튜닝)'],
    ['추가 담당', '기획·일정 관리, 활동기록 정리, 보고서 취합', '두 모듈 통합(상태 머신, 경고 UI), 발표 자료·시연 준비'],
    ['공동 작업', '평가 영상 촬영·라벨링(서로 모델 역할), 성능평가, 조명 개선 실험', '(좌동)'],
  ]),
  P('모듈 A가 더 무거우므로 B가 통합을 맡아 작업량을 맞춥니다.', { spacing: { before: 80, after: 160 } }),
  H3('주제 ②를 고를 경우'),
  table([1800, 3613, 3613], [
    ['구분', '팀원 A', '팀원 B'],
    ['핵심 모듈', '방법 1: 배경 차분, 모폴로지, 특징 규칙', '방법 2: YOLO 탐지·추적 (+선택: pose)'],
    ['추가 담당', '기획·일정, 보고서 취합', '데이터셋 정리·라벨링 관리, 발표·시연'],
    ['공동 작업', '공통 평가 코드 작성, 두 방법 비교 분석, 최종 방식 결정', '(좌동)'],
  ]),
  GAP(),
  H3('일정 (오리엔테이션 주차별 진행 기준)'),
  table([1500, 7526], [
    ['주차', '할 일'],
    ['4주', '주제·역할 확정, 목표와 평가 지표를 문장으로 정리'],
    ['5~7주', '데이터 확보, 각자 모듈의 가장 단순한 버전(전통 방식) 동작'],
    ['8주', '중간고사 (개인 이론 시험)'],
    ['9~13주', '딥러닝 방식 추가, 모듈 통합, 중간점검 대응'],
    ['14주', '평가 영상으로 성능 측정, 개선 실험, 오류 수정'],
    ['15주', '발표·시연, 소스코드와 결과보고서 제출'],
  ]),
  GAP(),
  H3('2인 팀 운영 팁'),
  B('**활동기록을 매주** 남깁니다(날짜, 한 일, 결과, 문제 해결 과정). 개인 기여도 평가의 핵심 근거입니다.'),
  B('**GitHub 저장소를 공유**하면 커밋 기록 자체가 기여 증거가 됩니다.'),
  B('질의응답 대비로 **상대방 모듈도 설명할 수 있어야** 합니다. 2주에 한 번 서로 코드를 설명합니다.'),
  B('생성형 AI를 사용했다면 도구·목적·적용 부분·직접 수정한 내용을 보고서에 공개합니다.'),

  // 6
  H1('6. 카메라 준비 (별도 웹캠이 없을 때)'),
  P('핸드폰을 웹캠으로 사용해 실시간 처리가 가능합니다. 연결되면 OpenCV 코드는 일반 웹캠과 같습니다.'),
  table([2200, 2400, 4426], [
    ['방법', '지원', '특징'],
    ['DroidCam', 'Android, iPhone / Windows', 'USB 연결 지원(지연 적음). 무료 640×480'],
    ['Iriun Webcam', 'Android, iPhone / Windows', '설정이 가장 쉬움 (Wi-Fi)'],
    ['Camo', 'iPhone, Android / Windows', '화질·안정성 좋음. USB 지원, 일부 유료'],
    ['Windows 휴대폰과 연결', 'Android만', '별도 앱 없이 윈도우 설정에서 사용'],
    ['IP Webcam', 'Android', 'Wi-Fi 스트리밍 주소로 접속'],
  ]),
  GAP(),
  CODE('cap = cv2.VideoCapture(1)   # 앱 연결 시: 0이 안 되면 1, 2로 변경'),
  CODE('cap = cv2.VideoCapture("http://<핸드폰 IP>:8080/video")   # IP Webcam'),
  GAP(),
  B('학교 Wi-Fi는 기기 간 통신을 막을 수 있으므로 **발표 시연은 USB 연결**을 권장합니다. 강의실에서 미리 테스트합니다.'),
  B('Colab은 로컬 카메라에 접근할 수 없으므로 **학습은 Colab, 실시간 실행은 노트북 로컬 Python**으로 합니다.'),
  B('아이폰: USB 연결에는 PC에 "Apple Devices" 앱이나 iTunes가 필요합니다. 앱이 화면에 떠 있어야 하므로 자동 잠금을 "안 함"으로 설정합니다. 연속성 카메라는 Mac 전용입니다.'),
  B('해상도 640×480, 거치대 고정(특히 주제 ②는 필수), 충전하면서 사용을 권장합니다.'),

  // 7
  H1('7. 오늘 회의에서 정할 것'),
  N('주제 선택: ① 졸음·휴대폰 감지 / ② 낙상 감지', 'n5'),
  N('목표 문장 한 줄 확정 (입력 → 출력 → 판단 기준)', 'n5'),
  N('역할 배분: 누가 어느 모듈과 추가 담당을 맡을지', 'n5'),
  N('사용할 데이터셋과 직접 촬영 계획', 'n5'),
  N('카메라 방식(핸드폰 기종, USB/Wi-Fi), 공유 저장소(GitHub), 활동기록 양식', 'n5'),
];

const doc = new Document({
  styles: {
    default: { document: { run: { font: FONT, size: 21 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: FONT, size: 28, bold: true, color: ACCENT },
        paragraph: { spacing: { before: 360, after: 160 }, outlineLevel: 0,
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ACCENT, space: 4 } } } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: FONT, size: 24, bold: true, color: ACCENT },
        paragraph: { spacing: { before: 240, after: 120 }, outlineLevel: 1 } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: FONT, size: 22, bold: true, color: '2E2E2E' },
        paragraph: { spacing: { before: 200, after: 100 }, outlineLevel: 2 } },
    ],
  },
  numbering: {
    config: [
      { reference: 'bul', levels: [
        { level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 400, hanging: 260 } } } },
        { level: 1, format: LevelFormat.BULLET, text: '–', alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 800, hanging: 260 } } } },
      ] },
      ...numberedRefs.map(r => ({ reference: r, levels: [
        { level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 400, hanging: 300 } } } },
      ] })),
    ],
  },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 },
      margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
    children,
  }],
});

Packer.toBuffer(doc).then(b => fs.writeFileSync('팀프로젝트_주제검토안.docx', b));
