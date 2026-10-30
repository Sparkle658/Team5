const fs = require('fs');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType,
  ShadingType, HeadingLevel, AlignmentType, LevelFormat, BorderStyle, PageOrientation,
} = require('docx');

const FONT = 'Malgun Gothic';
const ACCENT = '1F4E79';
const W = 14570; // A4 가로, 좌우 여백 2cm

const run = (t, o = {}) => new TextRun({ text: t, font: FONT, ...o });
const rich = (s, o = {}) =>
  s.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(p =>
    p.startsWith('**') ? run(p.slice(2, -2), { bold: true, ...o }) : run(p, o));
const P = (s, o = {}) => new Paragraph({ children: rich(s), spacing: { after: 100 }, ...o });
const H1 = s => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run(s)] });
const B = s => new Paragraph({ numbering: { reference: 'bul', level: 0 }, children: rich(s), spacing: { after: 50 } });
const REF = s => new Paragraph({ children: rich(s, { size: 18 }), spacing: { after: 60 }, indent: { left: 360, hanging: 360 } });
const GAP = () => new Paragraph({ children: [], spacing: { after: 60 } });

const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' };
const borders = { top: border, bottom: border, left: border, right: border };
// 영상 측정 칸 색: 가능(초록) / 대리·조건부(노랑) / 불가·입력(회색)
const MEAS_FILL = { '가능': 'E2F0D9', '대리': 'FFF2CC', '조건부': 'FFF2CC', '어려움': 'F2F2F2', '불가': 'F2F2F2', '범위 밖': 'F2F2F2' };
function table(widths, rows, measCol = -1) {
  return new Table({
    width: { size: W, type: WidthType.DXA },
    columnWidths: widths,
    rows: rows.map((r, i) => new TableRow({
      tableHeader: i === 0,
      cantSplit: true,
      children: r.map((c, j) => {
        let fill;
        if (i === 0) fill = ACCENT;
        else if (j === measCol) {
          const k = Object.keys(MEAS_FILL).find(k => String(c).startsWith(k));
          fill = k ? MEAS_FILL[k] : undefined;
        } else if (j === 0) fill = 'EAF1F8';
        return new TableCell({
          width: { size: widths[j], type: WidthType.DXA },
          borders,
          margins: { top: 50, bottom: 50, left: 90, right: 90 },
          shading: fill ? { type: ShadingType.CLEAR, fill } : undefined,
          children: String(c).split('|').map(line => new Paragraph({
            children: rich(line.trim(), { size: 18, ...(i === 0 ? { color: 'FFFFFF', bold: true } : {}) }),
            spacing: { after: 30 },
          })),
        });
      }),
    })),
  });
}

const FW = [2000, 3700, 2000, 1500, 3570, 1800];
const FH = ['요인', '통증과의 관계 (연구 결과)', '근거 수준', '영상 측정', '측정 방법 (촬영 방향 · 관절점 · 계산)', '출처'];

const children = [
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 60 },
    children: [run('어깨·등 통증 관련 요인 조사표', { bold: true, size: 34, color: ACCENT })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 },
    children: [run('5조 · 2026.10.08 작성 · 다음 회의 검토용 초안 · 어깨: 고현우 / 등·목: 안태주', { size: 19, color: '595959' })] }),

  H1('1. 조사 목적과 표 읽는 법'),
  P('제안서의 세부 목표 "측정 지표 3종 이상 정의"의 근거를 마련하기 위해, 어깨·등 통증과 관련된 요인을 연구 결과와 함께 정리하고 **영상(RTMPose 관절점)으로 측정할 수 있는지**를 판단했다.'),
  B('**영상 측정 칸:** 초록 = 관절점으로 계산 가능 / 노랑 = 대리 지표 또는 조건부 가능 / 회색 = 영상 측정이 어렵거나 불가능하여 사용자 입력 항목으로 돌림'),
  B('**관절점 가정:** RTMPose-L 기본 모델의 COCO 17개 관절점(코, 눈, 귀, 어깨, 팔꿈치, 손목, 골반, 무릎, 발목). 목뿌리(C7), 척추 중간점, 견봉, 견갑골은 없음'),
  B('**근거 수준:** 체계적 문헌고찰·메타분석은 여러 연구를 종합한 결과로 단일 연구보다 근거가 강함. 결과가 엇갈리면 그대로 표시'),
  B('연구 결과 요약은 초록의 결론 기준이다. 보고서·발표에 인용하기 전에 원문 결과표를 확인한다.'),

  // 2. 어깨
  H1('2. 어깨 통증 관련 요인 (담당: 고현우)'),
  table(FW, [
    FH,
    ['어깨 가동범위 감소', '임상진료지침은 어깨 가동범위를 각도기·경사계·스마트폰 측정 앱 같은 객관적 도구로 측정하도록 권고', '임상진료지침', '가능',
      '측면 촬영 · 어깨, 팔꿈치, 골반|어깨→팔꿈치 벡터와 어깨→골반 벡터 사이 각도의 최댓값 (최대 거상 각도)', '[1]'],
    ['등이 굽은 자세 (흉추 후만)', '흉추 후만은 어깨 통증 발생의 중요한 요인이 아닐 수 있음. 다만 등을 펴면 어깨 가동범위가 커진다는 단기(한 번 측정) 연구들은 있음', '체계적 문헌고찰 (장기 효과 근거 부족)', '가능',
      '측면 촬영 · 어깨, 골반|정지 자세에서 골반→어깨 선과 수직선 사이 각도 (몸통 기울기)|바른 자세 vs 구부정한 자세에서 거상 각도 비교', '[2]'],
    ['구부정한 자세에서 팔 들기', '건강한 성인 30명에서 구부정한 자세일 때 팔을 옆으로 드는 가동범위가 줄고 견갑골 움직임이 달라짐', '실험 연구 (단일, 외전 동작)', '가능',
      '측면 촬영으로 굴곡(앞으로 들기)에서 같은 현상이 나타나는지 확인|※ 원 연구는 외전(옆으로 들기)', '[3]'],
    ['머리 위로 팔을 드는 반복 활동', '회전근개 건병증의 위험 요인으로 보고됨', '체계적 문헌고찰·메타분석', '조건부',
      '촬영 세션에서는 일상 빈도를 알 수 없음 → **사용자 입력**(하루 머리 위 작업 시간)으로 기록', '[4]'],
    ['나이 50세 이상, 당뇨', '회전근개 건병증의 위험 요인으로 보고됨', '체계적 문헌고찰·메타분석', '불가',
      '**사용자 입력** (나이대, 기저질환 여부)', '[4]'],
    ['직업적 신체 부담, 심리사회적 요인', '어깨 통증은 신체 부담과 심리사회적 작업 환경 등 여러 요인의 결과로 보이나, 연구 간 결과가 일관적이지 않고 관련성도 강하지 않음', '체계적 문헌고찰 (결과 비일관)', '불가',
      '**사용자 입력** (작업 유형, 필요 시 스트레스 정도)', '[5]'],
    ['견갑골 운동 이상', '무증상 운동선수에서 향후 어깨 통증 위험이 43% 높다는 결과 [6]와, 어깨 손상과 유의한 관련이 없다는 결과 [7]가 **엇갈림**', '메타분석 2건 (결과 상반, 운동선수 대상)', '어려움',
      '견갑골은 피부 아래에서 움직여 2D 관절점으로 측정 어려움 → 이번 범위에서 제외, 향후 과제', '[6][7]'],
  ], 3),

  // 3. 등·목
  H1('3. 등·목 통증 관련 요인 (담당: 안태주)'),
  table(FW, [
    FH,
    ['거북목 (머리 전방 자세)', '성인에서 목 통증이 있는 사람은 머리가 더 앞으로 나와 있고, 목 통증 정도와 유의한 상관. 다만 나이가 중요한 교란 요인이며 청소년에서는 관련 없음', '체계적 문헌고찰·메타분석', '대리',
      '측면 촬영 · 귀, 어깨|귀–어깨 선과 수직선 사이 각도 (대리 지표)|※ 표준 측정(두개척추각)은 C7 필요 → C7 없어 말린 어깨의 영향이 섞임. 거리 대신 각도로 정의', '[8]'],
    ['허리 전만 감소', '허리 통증과 허리 전만 감소 사이에 강한 관련 [9]. 허리 전만 제한이 허리 통증 발생을 예측 [10]', '메타분석, 전향적 코호트 연구의 체계적 문헌고찰', '어려움',
      '2D 관절점에 허리 곡선 점이 없어 직접 측정 어려움 → 마커 방식이 필요하거나 이번 범위에서 제외', '[9][10]'],
    ['몸통 옆굽힘 가동범위 제한', '옆으로 굽히는 가동범위 제한이 허리 통증 발생을 예측', '전향적 코호트 연구의 체계적 문헌고찰', '가능',
      '정면 촬영 · 양 어깨, 양 골반|양 어깨 중점–양 골반 중점 선이 수직선과 이루는 각도의 최댓값 (좌우 각각)|※ 정면 촬영 세션이 추가로 필요', '[10]'],
    ['햄스트링 유연성 제한', '햄스트링 유연성 제한이 허리 통증 발생을 예측', '전향적 코호트 연구의 체계적 문헌고찰', '범위 밖',
      '하체 관절(골반, 무릎, 발목)로 측정은 가능하나 제안서 범위(목·어깨·몸통) 밖', '[10]'],
    ['오래 앉아 있기', '직업적으로 오래 앉는 것 자체가 허리 통증의 독립적 원인이라는 고품질 근거는 찾지 못함', '체계적 문헌고찰 (인과 근거 부족)', '불가',
      '**사용자 입력** (하루 앉아 있는 시간) — 근거가 약하므로 참고 항목으로만', '[11]'],
    ['등(흉추) 통증의 관련 요인', '등 통증은 흔하지만 관련 요인에 대한 근거는 제한적', '체계적 문헌고찰 (근거 제한)', '—',
      '특정 지표의 근거로 쓰기 어려움. 배경 설명용', '[12]'],
  ], 3),

  // 4. 지표 후보
  H1('4. 측정 지표 후보 요약 (회의에서 3종 선정)'),
  table([2300, 1100, 1300, 2000, 3770, 2300, 1800], [
    ['지표 후보', '부위', '촬영', '관절점', '계산', '근거', '우선순위 (제안)'],
    ['어깨 최대 거상 각도', '어깨', '측면', '어깨, 팔꿈치, 골반', '어깨→팔꿈치, 어깨→골반 벡터 사이 각도의 최댓값', '[1][3]', '높음'],
    ['몸통 기울기 (정적)', '등', '측면', '어깨, 골반', '정지 구간 골반→어깨 선과 수직선 사이 각도 평균', '[2][3]', '높음'],
    ['팔 들 때 몸통 젖혀짐', '등', '측면', '어깨, 골반 (+팔 각도)', '정지 시 몸통 기울기 − 최대 거상 순간의 몸통 기울기', '직접 근거 추가 조사 필요', '중간'],
    ['거북목 대리 지표', '목', '측면', '귀, 어깨', '귀–어깨 선과 수직선 사이 각도', '[8] (대리 지표 한계 명시)', '중간'],
    ['몸통 옆굽힘 가동범위', '등', '정면', '양 어깨, 양 골반', '어깨 중점–골반 중점 선의 최대 기울기 (좌우)', '[10]', '중간 (정면 촬영 추가 부담)'],
  ]),
  P('측면 촬영 한 번으로 위 다섯 개 중 네 개를 동시에 얻을 수 있다. 옆굽힘을 넣으면 정면 촬영 세션이 추가되므로 기록 시간 목표(3분)와 함께 검토한다.',
    { spacing: { before: 100, after: 100 } }),

  // 5. 입력 항목
  H1('5. 사용자 입력 항목 후보 (영상으로 측정하지 않는 요인)'),
  table([3500, 6070, 5000], [
    ['항목', '입력 방식 예시', '관련 근거'],
    ['나이대, 기저질환(당뇨 등)', '처음 한 번 입력', '[4]'],
    ['하루 머리 위 작업 시간', '없음 / 1시간 미만 / 1~3시간 / 3시간 이상', '[4]'],
    ['작업 유형', '사무직 / 육체노동 / 학생 / 기타', '[5]'],
    ['하루 앉아 있는 시간', '시간 단위 숫자 (참고 항목)', '[11] (근거 약함)'],
    ['통증 강도·위치, 운동·치료 이력', '측정할 때마다 입력 (제안서의 기록 항목)', '제안서'],
  ]),

  // 6. 해석 주의
  H1('6. 해석할 때 주의할 점'),
  B('**자세와 통증의 관계는 근거가 약하거나 엇갈린다.** 흉추 자세 [2], 견갑골 운동 이상 [6][7], 오래 앉기 [11] 모두 단정할 수 있는 근거가 아니다. 보고서에 "거북목이 어깨 통증을 유발한다"처럼 인과를 단정하지 않는다.'),
  B('이 점은 **"일반적인 자세 규칙으로 원인을 설명하기 어려우니 개인별 장기 기록과 비교가 필요하다"**는 제안서 논리의 근거로 활용할 수 있다.'),
  B('운동선수 대상 연구 [6][7], 건강한 성인 대상 실험 [3]처럼 **대상이 다른 연구**는 어깨 통증 환자에게 그대로 적용하기 어렵다는 점을 함께 적는다.'),

  // 7. 참고문헌
  H1('7. 참고문헌'),
  REF('[1] Desmeules F, Roy JS, Lafrance S, et al. Rotator Cuff Tendinopathy Diagnosis, Nonsurgical Medical Care, and Rehabilitation: A Clinical Practice Guideline. J Orthop Sports Phys Ther. 2025;55(4):235–274. https://doi.org/10.2519/jospt.2025.13182'),
  REF('[2] Barrett E, O\'Keeffe M, O\'Sullivan K, Lewis J, McCreesh K. Is thoracic spine posture associated with shoulder pain, range of motion and function? A systematic review. Man Ther. 2016;26:38–46. https://doi.org/10.1016/j.math.2016.07.008'),
  REF('[3] Kebaetse M, McClure P, Pratt NA. Thoracic position effect on shoulder range of motion, strength, and three-dimensional scapular kinematics. Arch Phys Med Rehabil. 1999;80:945–950.'),
  REF('[4] Leong HT, Fu SC, He X, Oh JH, Yamamoto N, Hang S. Risk factors for rotator cuff tendinopathy: a systematic review and meta-analysis. J Rehabil Med. 2019;51(9):627–637. https://doi.org/10.2340/16501977-2598'),
  REF('[5] van der Windt DA, Thomas E, Pope DP, et al. Occupational risk factors for shoulder pain: a systematic review. Occup Environ Med. 2000;57(7):433–442. https://doi.org/10.1136/oem.57.7.433'),
  REF('[6] Hickey D, Solvig V, Cavalheri V, Harrold M, Mckenna L. Scapular dyskinesis increases the risk of future shoulder pain by 43% in asymptomatic athletes: a systematic review and meta-analysis. Br J Sports Med. 2018;52(2):102–110. https://doi.org/10.1136/bjsports-2017-097559'),
  REF('[7] Hogan C, Corbett JA, Ashton S, et al. Scapular dyskinesis is not an isolated risk factor for shoulder injury in athletes: a systematic review and meta-analysis. Am J Sports Med. 2021;49(10):2843–2853. https://doi.org/10.1177/0363546520968508'),
  REF('[8] Mahmoud NF, Hassan KA, Abdelmajeed SF, Moustafa IM, Silva AG. The relationship between forward head posture and neck pain: a systematic review and meta-analysis. Curr Rev Musculoskelet Med. 2019;12(4):562–577. https://doi.org/10.1007/s12178-019-09594-y'),
  REF('[9] Chun SW, Lim CY, Kim K, Hwang J, Chung SG. The relationships between low back pain and lumbar lordosis: a systematic review and meta-analysis. Spine J. 2017;17(8):1180–1191. https://doi.org/10.1016/j.spinee.2017.04.034'),
  REF('[10] Sadler SG, Spink MJ, Ho A, De Jonge XJ, Chuter VH. Restriction in lateral bending range of motion, lumbar lordosis, and hamstring flexibility predicts the development of low back pain: a systematic review of prospective cohort studies. BMC Musculoskelet Disord. 2017;18(1):179. https://doi.org/10.1186/s12891-017-1534-0'),
  REF('[11] Roffey DM, Wai EK, Bishop P, Kwon BK, Dagenais S. Causal assessment of occupational sitting and low back pain: results of a systematic review. Spine J. 2010;10(3):252–261. https://doi.org/10.1016/j.spinee.2009.12.005'),
  REF('[12] Briggs AM, Smith AJ, Straker LM, Bragge P. Thoracic spine pain in the general population: prevalence, incidence and associated factors in children, adolescents and adults. A systematic review. BMC Musculoskelet Disord. 2009;10:77. https://doi.org/10.1186/1471-2474-10-77'),
];

const doc = new Document({
  styles: {
    default: { document: { run: { font: FONT, size: 20 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: FONT, size: 25, bold: true, color: ACCENT },
        paragraph: { spacing: { before: 280, after: 120 }, outlineLevel: 0, keepNext: true,
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ACCENT, space: 4 } } } },
    ],
  },
  numbering: {
    config: [{ reference: 'bul', levels: [
      { level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 400, hanging: 260 } } } },
    ] }],
  },
  sections: [{
    properties: { page: {
      size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE },
      margin: { top: 1000, bottom: 1000, left: 1134, right: 1134 } } },
    children,
  }],
});

Packer.toBuffer(doc).then(b => fs.writeFileSync(process.argv[2], b));
