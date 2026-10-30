import copy
import sys
from lxml import etree

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
q = lambda t: '{%s}%s' % (W, t)
path = sys.argv[1]
tree = etree.parse(path)
body = tree.getroot().find(q('body'))


def text(el):
    return ''.join(t.text or '' for t in el.iter(q('t')))


def set_runs(p, segs):
    """segs: str 또는 [(text, bold)] — pPr만 남기고 런을 새로 만든다."""
    if isinstance(segs, str):
        segs = [(segs, False)]
    for ch in list(p):
        if ch.tag != q('pPr'):
            p.remove(ch)
    for s, bold in segs:
        r = etree.SubElement(p, q('r'))
        if bold:
            rpr = etree.SubElement(r, q('rPr'))
            etree.SubElement(rpr, q('b'))
        t = etree.SubElement(r, q('t'))
        t.text = s
        t.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')


def label(lbl, rest, bold=True):
    return [(lbl, bold), (': ' + rest, False)]


def para(start):
    for p in body.findall(q('p')):
        if text(p).startswith(start):
            return p
    raise KeyError(start)


def fill_list(first_start, items):
    """첫 목록 문단을 기준으로 items 개수만큼 복제/삭제하며 채운다."""
    p = para(first_start)
    pPr = p.find(q('pPr'))
    num = etree.tostring(pPr)
    group = [p]
    nxt = p.getnext()
    while nxt is not None and nxt.tag == q('p') and nxt.find(q('pPr')) is not None \
            and etree.tostring(nxt.find(q('pPr'))) == num:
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


def set_cell(tc, segs):
    ps = tc.findall(q('p'))
    for extra in ps[1:]:
        tc.remove(extra)
    set_runs(ps[0], segs)


def fill_table(tbl, rows, widths=None):
    trs = tbl.findall(q('tr'))
    body_rows = trs[1:]
    while len(body_rows) < len(rows):
        c = copy.deepcopy(body_rows[-1])
        body_rows[-1].addnext(c)
        body_rows.append(c)
    for extra in body_rows[len(rows):]:
        tbl.remove(extra)
    for tr, vals in zip(body_rows, rows):
        for tc, v in zip(tr.findall(q('tc')), vals):
            set_cell(tc, v)
    if widths:
        grid = tbl.find(q('tblGrid'))
        for gc, w in zip(grid.findall(q('gridCol')), widths):
            gc.set(q('w'), str(w))
        for tr in tbl.findall(q('tr')):
            for tc, w in zip(tr.findall(q('tc')), widths):
                tc.find(q('tcPr')).find(q('tcW')).set(q('w'), str(w))


# ---------- 제목 / 안내문 ----------
title = para('팀프로젝트')
first_run = title.find(q('r'))
rpr = copy.deepcopy(first_run.find(q('rPr')))
set_runs(title, '팀프로젝트 제안서')
for r in title.findall(q('r')):
    r.insert(0, copy.deepcopy(rpr))
body.remove(para('대괄호'))
body.remove(para('상태 칸은'))

tbls = body.findall(q('tbl'))

# ---------- 1. 기본 정보 ----------
fill_table(tbls[0], [
    ['프로젝트명', '자세 추정 기반 어깨 거상 동작·몸통 보상 측정 및 변화 기록 시스템'],
    ['팀장', '[이름 / 연락처]'],
    ['팀원', '5조 · 안태주, [이름]'],
    ['수행 기간', '2026학년도 2학기 4주차 ~ 15주차 [YYYY.MM.DD ~ YYYY.MM.DD]'],
    ['제출일', '[YYYY.MM.DD]'],
])

# ---------- 2. 프로젝트 개요 ----------
set_runs(para('한 줄 요약'), label('한 줄 요약',
    '어깨 통증을 장기간 관찰해야 하는 사람을 위해, 핸드폰 카메라 영상에서 자세 추정(YOLO-pose)으로 '
    '어깨 거상 각도와 몸통 기울기·젖혀짐을 측정하고 통증 기록과 함께 날짜별로 비교할 수 있게 하는 프로젝트'))

fill_list('현재 상황', [
    label('현재 상황',
        '어깨 통증은 어깨 자체뿐 아니라 목·몸통 자세 등 여러 요인이 함께 관여하는 경우가 많아, '
        '한 번의 진료나 영상 검사(MRI, CT)만으로 근본 원인을 특정하기 어렵다. 그래서 장기간 관찰하며 '
        '원인 후보를 좁혀 가는 과정이 필요하다.', bold=False),
    label('문제점',
        '이 과정에서 환자가 전달할 수 있는 정보는 통증의 느낌과 기억에 의존한 설명뿐이고, 움직임의 변화를 '
        '같은 기준으로 비교할 객관적 기록이 없다. 어깨 움직임에 몸통 자세가 함께 관여하더라도 그 관계를 보여줄 자료가 없다.',
        bold=False),
    label('필요성',
        '스마트폰 카메라와 자세 추정 기술로 특별한 장비 없이 움직임을 반복 측정할 수 있다. 같은 조건에서 어깨와 '
        '몸통 움직임을 함께 기록하고 통증 기록과 나란히 비교할 수 있다면, 환자와 의료진이 원인 후보를 좁히는 데 '
        '쓸 수 있는 객관적 자료가 된다. 팀원 중 한 명도 자신의 통증과 그 연관 관계를 파악하는 데 약 3년이 걸렸다.',
        bold=False),
])

set_runs(para('기존 사례와의 차별점'), label('기존 사례와의 차별점',
    '각도기 측정은 측정자에 따라 값이 달라지고 한 번에 한 관절만 잴 수 있으며, 마커 기반 3차원 동작분석은 '
    '정확하지만 고가의 전문 장비와 시설이 필요하다. 본 프로젝트는 핸드폰 카메라 하나로 어깨 동작과 몸통 보상을 '
    '동시에 측정하고, 반복 측정으로 구한 최소 감지 변화량(MDC)을 기준으로 날짜 간 차이가 의미 있는 변화인지 '
    '함께 제시한다.'))

# ---------- 3. 목표 및 기대 성과 ----------
set_runs(para('최종 목표'), label('최종 목표',
    '측면에서 촬영한 어깨 들기 동작 영상으로부터 ① 어깨 최대 거상 각도 ② 등(몸통) 기울기 ③ 동작 중 몸통 '
    '젖혀짐을 자동 측정하고, 통증 기록과 함께 날짜별로 비교하는 리포트를 제공한다. 측정의 정확도와 반복성은 '
    '실험으로 검증한다.'))

fill_list('[예: 설문', [
    '정확도: 어깨 최대 거상 각도는 각도기 측정값 대비, 등 기울기·몸통 젖혀짐은 수동 라벨링 정답 대비 평균 절대 오차(MAE) 5° 이내',
    '반복성: 서로 다른 날 2회 이상 측정하여 세 지표의 최소 감지 변화량(MDC) 8° 이내',
    '변화 감지: 바른 자세 / 구부정한 자세 / 몸통을 젖히며 들기 조건 간 지표 차이를 측정하여 MDC와 비교',
    '시스템 성능: 관절점 검출 성공률 95% 이상, 노트북 실시간 처리 15 FPS 이상',
    '개선 실험 2건 이상: 좌표 평활화 적용 전후 반복성 비교, 카메라 각도(0°·15°·30°)별 오차 비교',
])

set_runs(para('최종 결과물'), label('최종 결과물',
    '측정 프로그램(Python, 실시간 시연 포함), 날짜별 비교 리포트(그래프), 측정 데이터(CSV), 결과보고서, 발표 자료'))
set_runs(para('기대 효과'), label('기대 효과',
    '환자는 통증 경과를 말과 기억 대신 수치와 그래프로 전달할 수 있고, 의료진·운동 지도자는 어깨 동작과 몸통 '
    '보상을 함께 보며 원인 후보를 좁히는 참고 자료로 활용할 수 있다. 특별한 장비 없이 같은 조건으로 반복 측정할 수 있다.'))

# ---------- 4. 주요 내용 및 수행 방법 ----------
set_runs(para('대상 및 범위'), label('대상 및 범위',
    '팀원 2명(가능하면 동의한 지인 추가)의 측면 촬영 어깨 굴곡(팔 앞으로 들기) 동작. 포함: 세 지표 측정, '
    '통증 점수(0~10) 기록, 날짜별 비교 리포트. 제외: 통증 원인 진단과 운동 처방, 통증 개선 효과 검증, '
    '실제 환자 대상 측정, 3차원 측정.'))

fill_list('자료 조사', [
    label('자료 조사',
        '어깨 통증 관련 임상지침과 연구(회전근개 건병증 평가, 흉추 자세와 어깨 가동범위의 관계), 각도기를 이용한 '
        '어깨 가동범위 측정법, YOLO-pose 공식 문서', bold=False),
    label('조사·실험',
        '측면 촬영 프로토콜(3초 정지 → 팔 들기 5회, 조건: 바른 자세 / 구부정한 자세 / 몸통을 젖히며 들기)로 '
        '서로 다른 날 2회 이상 촬영. 정확도는 각도기·수동 라벨링과 비교(MAE), 반복성은 표준편차와 MDC, '
        '강건성은 카메라 각도와 평활화 전후 비교로 평가', bold=False),
    label('제작·개발',
        'Python, OpenCV, Ultralytics YOLOv8-pose(COCO 17개 관절점), NumPy·Pandas·Matplotlib, Google Colab(분석), '
        '노트북 로컬 실행(실시간 시연), 핸드폰 카메라(웹캠 앱·USB 연결), GitHub. 처리 흐름: 영상 → 관절점 검출 → '
        '좌표 평활화 → 정지/동작 구간 분리 → 지표 계산 → CSV 저장 → 비교 리포트', bold=False),
])

set_runs(para('진행 절차'), label('진행 절차',
    '주제·지표 확정 → 촬영 프로토콜·관절점 추출 파이프라인 구축 → 지표별 측정 기능 구현 → 본 촬영 및 '
    '정확도·반복성 실험 → 개선 실험과 통합(비교 리포트, 실시간 시연) → 보고서 작성·발표'))

# ---------- 5. 역할 분담 ----------
fill_table(tbls[1], [
    ['[이름]', '팀장 / 팔 동작 측정',
     'YOLO-pose 관절점 추출·평활화, 반복 동작 분리, 어깨 최대 거상 각도 계산, 각도기 정확도 실험, '
     '평활화 개선 실험, 날짜별 비교 리포트',
     '일정 관리, 보고서(기술 적용·어깨 결과)'],
    ['[이름]', '몸통 측정',
     '촬영 환경·프로토콜 표준화, 정지/동작 구간 구분, 등 기울기·몸통 젖혀짐 계산, 정답 라벨링, '
     '카메라 각도 강건성 실험, 실시간 시연 앱',
     '보고서(데이터 구성·몸통 결과·한계)'],
    ['전원', '공동',
     '촬영 세션 진행과 정답값 측정, 반복성(MDC) 분석, 결과표 작성, 발표·시연',
     '발표는 담당 지표별로 분담'],
], widths=[1300, 1800, 4460, 1800])

# ---------- 6. 추진 일정 ----------
fill_table(tbls[2], [
    ['1. 주제 선정·기획', '4~5주차', '주제·측정 지표 확정, 제안서 작성, 데이터 형식(CSV) 합의', '전원', '진행 중'],
    ['2. 자료 조사·기반 구축', '5~7주차',
     '관련 연구·측정법 조사, 촬영 환경 구성, 관절점 추출과 지표 계산 기본 구현, 예비 촬영',
     '팀장: 관절점·거상 각도 / 팀원: 촬영 환경·몸통 지표', '예정'],
    ['3. 실험·제작', '9~12주차',
     '반복 동작 분리, 본 촬영 2회, 정확도·반복성·강건성 실험, 개선 실험',
     '전원 (지표별 분담)', '예정'],
    ['4. 중간 점검', '13주차', '진행 상황 공유, 피드백 반영, 비교 리포트·실시간 시연 통합', '전원', '예정'],
    ['5. 마무리·발표', '14~15주차', '통합 테스트, 결과표 완성, 보고서 작성, 발표·시연 리허설과 최종 제출', '전원', '예정'],
], widths=[1900, 1200, 3560, 1700, 1000])

# ---------- 7. 리스크 ----------
fill_table(tbls[3], [
    ['2D 영상 한계로 카메라 각도·거리에 따라 측정 오차 발생',
     '바닥 표시로 촬영 위치·높이 고정, 카메라 각도별 오차 실험으로 허용 범위를 촬영 가이드로 제시'],
    ['관절점 좌표 흔들림, 팔을 머리 위로 들 때 검출 오류',
     '이동평균 평활화, 신뢰도가 낮은 프레임 제외, 평활화 전후 비교'],
    ['학교 Wi-Fi에서 핸드폰 카메라 연결 실패', 'USB 연결 방식 사용, 녹화 영상으로 시연 백업'],
    ['참여자 수 부족', '팀원 2명의 반복 세션 중심으로 설계, 가능하면 동의한 지인 추가'],
    ['측정 결과를 진단으로 오해할 가능성', '측정·기록 도구로 범위를 명시하고 진단·처방 기능은 제외'],
    ['신체 영상의 개인정보 노출', '팀원·동의자 영상만 사용, 외부 업로드와 생성형 AI 입력 금지'],
    ['2인 팀 일정 지연', 'CSV 형식을 미리 합의해 병렬 개발, 핵심 지표(거상 각도)부터 우선 완성'],
])

# ---------- 8. 참고자료 ----------
fill_list('[저자', [
    'Desmeules 외, 「회전근개 건병증 평가와 재활 임상지침」, [출처], 2025',
    'Kamonseki 외, 「견갑골 움직임 훈련과 표준화된 운동을 비교한 무작위 연구」, [출처], 2023',
    'Kebaetse M, McClure P, Pratt NA, 「Thoracic position effect on shoulder range of motion, strength, and '
    'three-dimensional scapular kinematics」, Archives of Physical Medicine and Rehabilitation, 1999',
    'Ultralytics, Pose Estimation, https://docs.ultralytics.com/tasks/pose/, 2026.10.03 접속',
])

# ---------- 표 행이 페이지 사이에서 잘리지 않게 ----------
for tbl in body.findall(q('tbl')):
    for tr in tbl.findall(q('tr')):
        trPr = tr.find(q('trPr'))
        if trPr is None:
            trPr = etree.Element(q('trPr'))
            tr.insert(0, trPr)
        etree.SubElement(trPr, q('cantSplit'))
# 일정 표는 한 페이지에 통째로 (마지막 행 제외하고 다음 행과 붙이기)
for tr in tbls[2].findall(q('tr'))[:-1]:
    for p in tr.iter(q('p')):
        pPr = p.find(q('pPr'))
        if pPr is None:
            pPr = etree.Element(q('pPr'))
            p.insert(0, pPr)
        pPr.insert(1 if pPr.find(q('pStyle')) is not None else 0, etree.Element(q('keepNext')))

tree.write(path, xml_declaration=True, encoding='UTF-8', standalone=True)
print('done')
