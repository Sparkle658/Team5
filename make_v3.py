import copy
import sys
from lxml import etree

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
q = lambda t: '{%s}%s' % (W, t)
XML_SPACE = '{http://www.w3.org/XML/1998/namespace}space'
path = sys.argv[1]
tree = etree.parse(path)
body = tree.getroot().find(q('body'))


def text(el):
    return ''.join(t.text or '' for t in el.iter(q('t')))


def base_rpr(p):
    for r in p.iter(q('r')):
        if r.find(q('t')) is not None and r.find(q('rPr')) is not None:
            rpr = copy.deepcopy(r.find(q('rPr')))
            for b in rpr.findall(q('b')) + rpr.findall(q('bCs')) + rpr.findall(q('i')) + rpr.findall(q('iCs')):
                rpr.remove(b)
            return rpr
    return None


def set_runs(p, segs):
    """segs: str 또는 [(text, bold)]. 기존 서식(rPr)을 유지하며 문단 내용을 교체."""
    if isinstance(segs, str):
        segs = [(segs, False)]
    rpr = base_rpr(p)
    for ch in list(p):
        if ch.tag != q('pPr'):
            p.remove(ch)
    for s, bold in segs:
        r = etree.SubElement(p, q('r'))
        rp = copy.deepcopy(rpr) if rpr is not None else etree.Element(q('rPr'))
        if bold:
            rp.insert(0, etree.Element(q('b')))
        if len(rp):
            r.append(rp)
        t = etree.SubElement(r, q('t'))
        t.text = s
        t.set(XML_SPACE, 'preserve')


def label(lbl, rest, bold=True):
    return [(lbl, bold), (': ' + rest, False)]


def para(start):
    for p in body.findall(q('p')):
        if text(p).strip().startswith(start):
            return p
    raise KeyError(start)


def fill_list(first_start, items):
    p = para(first_start)
    num = etree.tostring(p.find(q('pPr')).find(q('numPr')))
    group = [p]
    nxt = p.getnext()
    while nxt is not None and nxt.tag == q('p') and nxt.find(q('pPr')) is not None \
            and nxt.find(q('pPr')).find(q('numPr')) is not None \
            and etree.tostring(nxt.find(q('pPr')).find(q('numPr'))) == num:
        group.append(nxt)
        nxt = nxt.getnext()
    while len(group) < len(items):
        c = copy.deepcopy(group[-1])
        group[-1].addnext(c)
        group.append(c)
    for extra in group[len(items):]:
        body.remove(extra)
    for g, it in zip(group, items):
        set_runs(g, it)


def set_cell(tc, s):
    ps = tc.findall(q('p'))
    for extra in ps[1:]:
        tc.remove(extra)
    set_runs(ps[0], s)


def ensure_keep_next(p):
    pPr = p.find(q('pPr'))
    if pPr is None:
        pPr = etree.Element(q('pPr'))
        p.insert(0, pPr)
    if pPr.find(q('keepNext')) is None:
        pPr.insert(1 if pPr.find(q('pStyle')) is not None else 0, etree.Element(q('keepNext')))


def fill_table(tbl, rows, keep_together=False):
    body_rows = tbl.findall(q('tr'))[1:]
    while len(body_rows) < len(rows):
        c = copy.deepcopy(body_rows[-1])
        body_rows[-1].addnext(c)
        body_rows.append(c)
    for extra in body_rows[len(rows):]:
        tbl.remove(extra)
    for tr, vals in zip(body_rows, rows):
        for tc, v in zip(tr.findall(q('tc')), vals):
            if v is not None:
                set_cell(tc, v)
    if keep_together:
        for tr in tbl.findall(q('tr'))[:-1]:
            for p in tr.iter(q('p')):
                ensure_keep_next(p)


tbls = body.findall(q('tbl'))

# ===== 1. 기본 정보 (초안의 실제 정보 반영) =====
fill_table(tbls[0], [
    [None, '자세 추정 기반 어깨 거상 동작·몸통 보상 측정, 피드백 및 변화 기록 시스템'],
    [None, '안태주 / 010-6684-0840'],
    [None, '고현우'],
    [None, '2026.10.11 ~ 2026.12.15'],
    [None, '2026.10.__'],
])

# ===== 2. 프로젝트 개요 =====
set_runs(para('한 줄 요약'), label('한 줄 요약',
    '어깨 통증으로 재활운동과 경과 관찰이 필요한 사람을 위해, 카메라 영상에서 자세 추정으로 어깨 거상 각도와 '
    '몸통 기울기·젖혀짐을 측정하고, 기준을 벗어난 보상 움직임을 알려주며, 통증 기록과 함께 날짜별로 비교할 수 있게 하는 프로젝트'))

fill_list('현재 상황', [
    label('배경',
        '팀원 한 명은 4년 전 어깨 통증이 생긴 뒤 약 1년간 MRI, CT, X-ray, 초음파 검사를 받고 소염진통제, 충격파, '
        '프롤로 주사, 도수치료 등을 시도했지만 명확한 원인을 찾지 못했다. 이후 목·등·코어 등 관련 부위를 대상으로 '
        '몇 개월간 스트레칭과 운동을 시도하면서 개선을 경험했지만, 어떤 변화가 개선에 기여했는지는 명확하게 파악하기 어려웠다.',
        bold=False),
    label('문제점',
        '어깨 통증은 목·몸통 자세 등 여러 요인이 얽혀 생길 수 있어, 어깨만 보고 문제를 규정하면 시행착오가 길어질 수 있다. '
        '그러나 환자가 의료진에게 전달할 수 있는 정보는 통증의 정도와 "어떨 때 아프다"는 구두 설명뿐이다. 운동을 안내받아도 '
        '실제로 목표한 움직임이 이루어지는지 확인하기 어렵고, 움직임과 통증의 변화를 같은 기준으로 비교할 객관적 기록이 없다.',
        bold=False),
    label('필요성',
        '회전근개 건병증 임상진료지침은 능동적 운동 재활을 초기 치료로 권고하고, 어깨 가동범위를 각도기나 스마트폰 측정 앱 같은 '
        '객관적 도구로 측정하도록 권고한다[1]. 스마트폰 영상만으로 사람의 움직임을 측정하고 그 정확도를 검증한 연구도 있다[2]. '
        '일반 카메라와 자세 추정 기술로 어깨와 몸통 움직임을 같은 조건에서 반복 측정하고 통증 기록과 나란히 비교할 수 있다면, '
        '환자의 운동 실천과 전문가의 경과 평가를 돕는 객관적 자료가 된다.',
        bold=False),
])

set_runs(para('기존 사례와의 차별점'), label('기존 사례와의 차별점',
    '각도기 측정은 측정자에 따라 값이 달라지고 한 번에 한 관절만 잴 수 있으며, 병원에서 사용하는 마커 기반 3차원 동작분석은 '
    '정확하지만 고가의 전문 장비와 시설이 필요하다. 단순히 자세 각도를 표시하는 방식과 달리, 본 프로젝트는 하나의 동작에서 '
    '어깨와 몸통의 보상 움직임을 동시에 측정하고, 반복 측정으로 구한 최소 감지 변화량(MDC)을 기준으로 날짜 간 차이가 의미 있는 '
    '변화인지 함께 제시한다.'))

# ===== 3. 목표 및 기대 성과 =====
set_runs(para('③'),
    '③ 동작 중 몸통 젖혀짐을 자동 측정하고, 몸통 보상이 기준을 넘으면 화면으로 알려주며, 통증 기록과 함께 날짜별로 비교하는 '
    '리포트를 제공한다. 측정의 정확도와 반복성은 독립적으로 만든 정답값과 비교해 검증한다.')

fill_list('정확도:', [
    '정확도: 어깨 최대 거상 각도는 핸드폰 기울기 측정 앱 측정값(바른 자세 조건) 대비, 등 기울기·몸통 젖혀짐은 두 팀원이 '
    '독립적으로 라벨링한 합의값 대비 평균 절대 오차(MAE) 5° 이내',
    '반복성: 서로 다른 날 2회 이상 측정하여 세 지표의 최소 감지 변화량(MDC) 8° 이내',
    '변화 감지: 바른 자세 / 구부정한 자세 / 몸통을 젖히며 들기 조건 간 지표 차이를 측정하여 MDC와 비교',
    '시스템 성능: 관절점 검출 성공률 95% 이상, 노트북 실시간 처리 15 FPS 이상, 가림·구도 변화에 따른 추적 실패율 보고',
    '수행 피드백: 몸통 젖혀짐이 기준을 넘으면 경고하고, 정상 동작과 보상 동작 영상에서 잘못된 경고·놓친 경고 비율을 산출',
    '개선 실험 2건 이상: 좌표 평활화 적용 전후 반복성 비교, 카메라 각도(0°·15°·30°)별 오차 비교',
    '목표 수치는 10월 중순 예비 측정 결과를 바탕으로 조정할 수 있다.',
])

set_runs(para('최종 결과물'), label('최종 결과물',
    '측정·피드백 프로그램과 시연 영상, 소스코드, 촬영·측정 기준서, 날짜별 비교 리포트(그래프), 측정 데이터(CSV), '
    '측정·피드백 평가 보고서, 발표 자료'))
set_runs(para('기대 효과'), label('기대 효과',
    '사용자는 운동 중 몸통 보상 없이 목표한 움직임을 수행하는지 확인하고, 통증 경과를 말과 기억 대신 수치와 그래프로 전달할 수 '
    '있다. 의료진·운동 지도자는 어깨 동작과 몸통 보상을 함께 보며 운동 계획을 재검토할 참고 자료를 얻는다. 장기적으로 '
    '재활의 시행착오를 줄이는 것을 지향하되, 움직임 교정 훈련이 일반 운동보다 낫지 않았다는 연구도 있으므로[4], 이번 '
    '프로젝트에서는 치료 효과나 통증 원인 판별을 검증했다고 주장하지 않는다.'))

# ===== 4. 주요 내용 및 수행 방법 =====
set_runs(para('대상 및 범위'), label('대상 및 범위',
    '팀원 2명(가능하면 동의한 성인 추가)의 측면 촬영 어깨 굴곡(팔 앞으로 들기) 동작. 포함: 세 지표 측정, 몸통 보상 피드백, '
    '통증 점수(0~10) 기록, 날짜별 비교 리포트.'))
set_runs(para('제외'), '제외: 통증 원인 진단과 운동 처방, 통증 개선 효과 검증, 실제 환자 대상 측정, 3차원 측정, 질환 분류 모델의 신규 학습.')

fill_list('자료 조사', [
    label('자료 조사',
        '어깨 통증 평가 지침에서 필요한 관찰 항목을 정리하고[1], 스마트폰 영상 기반 동작 측정의 검증 방법[2], 흉추 자세와 '
        '어깨 가동범위의 관계[3], 움직임 교정 훈련의 효과[4], 증상 변화의 해석[5], 자세 추정 모델의 관절점 정의와 한계[6][7]를 검토한다.',
        bold=False),
    label('조사·실험',
        '측면 촬영 프로토콜(3초 정지 → 팔 들기 5회, 조건: 바른 자세 / 구부정한 자세 / 몸통을 젖히며 들기)에 따라 팀원이 각자 '
        '본인을 서로 다른 날 2회 이상 촬영하고, 카메라 위치·거리·높이·조명과 수행 조건을 기록한다. 정답값은 거상 각도는 핸드폰 '
        '기울기 측정 앱으로, 몸통 지표는 두 팀원이 CV 결과를 보지 않고 같은 해부학적 기준점 정의에 따라 기준 프레임을 독립 '
        '라벨링한 뒤 불일치를 보고하고 합의값을 사용한다. 기준값 조정에 쓴 세션과 최종 검증 세션은 분리한다. 지표별 MAE·편향, '
        '반복성(MDC), 가림·구도 변화에 따른 추적 실패율을 산출하고, 카메라 각도와 평활화 전후를 비교한다.',
        bold=False),
    label('제작·개발',
        'Python, OpenCV, Ultralytics YOLOv8-pose(COCO 17개 관절점)를 기본으로 하고 MediaPipe Pose와 정확도·속도를 비교해 '
        '최종 모델을 정한다. NumPy·Pandas·Matplotlib, Google Colab(분석), 노트북 로컬 실행(실시간 시연), 핸드폰 카메라(웹캠 앱·USB '
        '연결), GitHub를 사용한다. 처리 흐름: 영상 → 관절점 검출 → 좌표 평활화 → 정지/동작 구간 분리 → 지표 계산 → 보상 '
        '피드백 → CSV 저장 → 비교 리포트. 시간이 남으면 Streamlit으로 업로드·비교 화면을 추가한다.',
        bold=False),
])

set_runs(para('진행 절차'), label('진행 절차',
    '문헌 조사·기능 정의 → 촬영·측정 기준 수립 → 예비 촬영과 목표 수치 조정 → 지표별 측정 기능 구현 → 독립 정답값 기반 '
    '측정 검증 → 통합과 수행 피드백 → 결과 분석·발표'))

# ===== 5. 역할 분담 (초안의 담당 영역 + v2의 구체적 업무) =====
fill_table(tbls[1], [
    ['안태주', '팀장 / 팔(어깨) 지표 담당',
     '어깨 최대 거상 각도 모듈(거상 각도 계산·반복 동작 구분), 본인 촬영 데이터 수집(서로 다른 날 2회 이상), 핸드폰 기울기 '
     '측정 앱으로 정답값 측정, 거상 각도 정확도·반복성(MAE·MDC) 분석, 개선 실험 1(평활화 창 크기 비교), 날짜별 비교 리포트, '
     '어깨 통증 관련 문헌 정리',
     '일정 관리·회의록·최종 취합 / 보고서: 기술 적용·어깨 결과·개선 실험 1'],
    ['고현우', '몸통(등) 지표 담당 / 자료 조사',
     '등 기울기·몸통 젖혀짐 모듈(몸통 기울기 계산·정지/동작 구간 구분), 본인 촬영 데이터 수집(서로 다른 날 2회 이상), 정답 '
     '라벨링 도구 제작, 몸통 지표 정확도·반복성(MAE·MDC) 분석, 개선 실험 2(카메라 각도별 비교), 실시간 시연·피드백 프로그램, '
     '선행 연구 정리',
     '보고서: 데이터 구성·몸통 결과·개선 실험 2·한계'],
    ['전원', '공동',
     '공통 코드(관절점 추출·각도·평가 함수), CSV 형식·각도 기준, 촬영 프로토콜, 샘플 데이터 확정 / 몸통 지표 독립 라벨링과 '
     '불일치 확인 / 통합: 실시간 시연에 두 지표 연결, 두 사람 데이터 교차 분석, 결과표 통합, 발표',
     '발표는 담당 지표별로 분담'],
])

# ===== 6. 추진 일정 (초안의 실제 날짜 + v2의 활동) =====
fill_table(tbls[2], [
    ['1. 주제 선정·기획', '10.01~10.11',
     '주제·지표 확정, 제안서 작성, 공통 코드·CSV 형식·각도 기준·촬영 프로토콜·샘플 데이터 확정', '전원', '진행 중'],
    ['2. 자료 조사·측정 기준 수립', '10.09~10.16',
     '사례·문헌 조사, 관절점·라벨링 기준 문서화, 예비 촬영과 목표 수치 조정', '전원', '예정'],
    ['3. 개별 기능 구현(MVP)', '10.26~11.06',
     '팔: 거상 각도·반복 동작 구분 / 몸통: 몸통 기울기·구간 구분, 라벨링 도구 / 실시간 화면에 통합 실행', '지표별 각자', '예정'],
    ['4. 측정·검증', '11.07~11.22',
     '각자 본인 촬영(서로 다른 날 2회 이상), 정답값 측정과 독립 라벨링, 정확도·반복성·실패율 분석, 개선 실험', '지표별 각자', '예정'],
    ['5. 통합·폴리싱', '11.23~11.29',
     '두 지표 통합, 수행 피드백, 날짜별 비교 리포트, 오류 수정과 기능 개선', '전원', '예정'],
    ['6. 마무리·발표', '11.30~12.15',
     '데이터 교차 분석, 결과표 통합, 보고서 작성, 시연 리허설, 발표·최종 제출', '전원', '예정'],
], keep_together=True)

# ===== 7. 리스크 (v2 + 초안 통합) =====
fill_table(tbls[3], [
    ['2D 영상 한계(단안 추정 오차)와 가림',
     '바닥 표시로 촬영 위치·높이 고정, 카메라 각도별 오차 실험으로 허용 범위를 촬영 가이드로 제시, 신뢰도가 낮은 구간과 실패 사례를 함께 보고'],
    ['관절점 좌표 흔들림, 팔을 머리 위로 들 때 검출 오류', '이동평균 평활화, 신뢰도가 낮은 프레임 제외, 평활화 전후 비교'],
    ['정답값(기준 라벨)의 불확실성', '기준점 정의를 문서화하고 두 팀원이 독립 라벨링 후 불일치를 확인, 정답값 자체의 오차도 함께 명시'],
    ['소규모 표본과 평가 편향', '기준값 조정 세션과 검증 세션 분리, 결과는 예비 실험 범위에서 해석'],
    ['의료진·환자 데이터 미확보, 진단으로 오해할 가능성',
     '측정·기록 도구로 범위를 명시하고 임상 유용성·진단 성능·치료 효과를 검증했다고 주장하지 않음'],
    ['개인정보 노출 또는 촬영 부담',
     '팀원·동의자 영상만 사용하고 식별정보 최소화, 원본 영상과 통증 기록은 공개 저장소에 올리지 않음, 통증을 참고 동작을 반복하도록 요구하지 않음'],
    ['기록 부담', '정해진 동작의 짧은 세션(약 15분)으로 진행하고 통증 기록 항목을 5개 이내로 제한'],
    ['학교 Wi-Fi에서 핸드폰 카메라 연결 실패', 'USB 연결 방식 또는 녹화 영상 사용'],
    ['원격 협업 시 서로의 작업을 기다리느라 생기는 일정 지연',
     '공통 코드·데이터 형식을 확정해 각자 독립 개발, 지표별로 촬영부터 분석까지 각자 완결, 온라인 회의와 GitHub로 진행 공유'],
])

# ===== 8. 참고자료 (초안의 정식 표기 형식) =====
fill_list('Desmeules', [
    'Desmeules F, Roy JS, Lafrance S, et al. Rotator Cuff Tendinopathy Diagnosis, Nonsurgical Medical Care, and Rehabilitation: '
    'A Clinical Practice Guideline. J Orthop Sports Phys Ther. 2025;55(4):235–274. https://doi.org/10.2519/jospt.2025.13182',
    'Uhlrich SD, Falisse A, Kidziński Ł, et al. OpenCap: Human movement dynamics from smartphone videos. PLOS Computational Biology. '
    '2023;19(10):e1011462. https://doi.org/10.1371/journal.pcbi.1011462',
    'Kebaetse M, McClure P, Pratt NA. Thoracic position effect on shoulder range of motion, strength, and three-dimensional scapular '
    'kinematics. Arch Phys Med Rehabil. 1999;80:945–950.',
    'Kamonseki DH, et al. Scapular movement training is not superior to standardized exercises in the treatment of individuals with '
    'chronic shoulder pain and scapular dyskinesis: randomized controlled trial. Disabil Rehabil. 2023;45(18):2925–2935. '
    'https://doi.org/10.1080/09638288.2022.2114552',
    'Meakins A, May S, Littlewood C. Reliability of the Shoulder Symptom Modification Procedure and association of within-session and '
    'between-session changes with functional outcomes. BMJ Open Sport & Exercise Medicine. 2018;4:e000342. '
    'https://doi.org/10.1136/bmjsem-2018-000342',
    'Google for Developers. Pose landmark detection guide. Google AI Edge. '
    'https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker',
    'Ultralytics. Pose Estimation. https://docs.ultralytics.com/tasks/pose/',
])

# 표 머리글 행이 다음 행과 떨어지지 않게
for tbl in body.findall(q('tbl')):
    for p in tbl.findall(q('tr'))[0].iter(q('p')):
        ensure_keep_next(p)

# 일정 표: 기간 열을 넓혀 날짜 줄바꿈 방지
widths = [1750, 1450, 3560, 1600, 1000]
grid = tbls[2].find(q('tblGrid'))
for gc, w in zip(grid.findall(q('gridCol')), widths):
    gc.set(q('w'), str(w))
for tr in tbls[2].findall(q('tr')):
    for tc, w in zip(tr.findall(q('tc')), widths):
        tc.find(q('tcPr')).find(q('tcW')).set(q('w'), str(w))

tree.write(path, xml_declaration=True, encoding='UTF-8', standalone=True)
print('done')
