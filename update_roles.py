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


def set_runs(p, s):
    """기존 첫 텍스트 런의 서식(rPr)을 유지한 채 문단 내용을 교체한다."""
    rpr = None
    for r in p.iter(q('r')):
        if r.find(q('t')) is not None and r.find(q('rPr')) is not None:
            rpr = copy.deepcopy(r.find(q('rPr')))
            for b in rpr.findall(q('b')) + rpr.findall(q('bCs')):
                rpr.remove(b)
            break
    for ch in list(p):
        if ch.tag != q('pPr'):
            p.remove(ch)
    r = etree.SubElement(p, q('r'))
    if rpr is not None:
        r.append(rpr)
    t = etree.SubElement(r, q('t'))
    t.text = s
    t.set(XML_SPACE, 'preserve')


def para(start):
    for p in body.iter(q('p')):
        if text(p).startswith(start):
            return p
    raise KeyError(start)


def set_cell(tc, s):
    ps = tc.findall(q('p'))
    for extra in ps[1:]:
        tc.remove(extra)
    set_runs(ps[0], s)


def fill_rows(tbl, rows):
    body_rows = tbl.findall(q('tr'))[1:]
    assert len(body_rows) == len(rows), (len(body_rows), len(rows))
    for tr, vals in zip(body_rows, rows):
        for tc, v in zip(tr.findall(q('tc')), vals):
            if v is not None:
                set_cell(tc, v)


tbls = body.findall(q('tbl'))

# ---------- 5. 역할 분담 (이름 칸은 비워 둔 상태 유지: None) ----------
fill_rows(tbls[1], [
    [None, '팔 지표 담당',
     '어깨 최대 거상 각도 모듈(거상 각도 계산·반복 동작 구분), 본인 촬영 데이터 수집(서로 다른 날 2회 이상), '
     '핸드폰 기울기 측정 앱으로 정답값 측정, 거상 각도 정확도·반복성(MAE·MDC) 분석, '
     '개선 실험 1(평활화 창 크기 비교), 날짜별 비교 리포트',
     '보고서: 기술 적용·어깨 결과·개선 실험 1'],
    [None, '몸통 지표 담당',
     '등 기울기·몸통 젖혀짐 모듈(몸통 기울기 계산·정지/동작 구간 구분), 본인 촬영 데이터 수집(서로 다른 날 2회 이상), '
     '정답 라벨링 도구 제작과 수동 라벨링, 몸통 지표 정확도·반복성(MAE·MDC) 분석, '
     '개선 실험 2(카메라 각도별 비교), 실시간 시연 프로그램',
     '보고서: 데이터 구성·몸통 결과·개선 실험 2·한계'],
    ['전원', '공동',
     '킥오프: 공통 코드(관절점 추출·각도·평가 함수), CSV 형식·각도 기준(README), 촬영 프로토콜, 샘플 데이터 확정 / '
     '통합: 실시간 시연에 두 지표 연결, 두 사람 데이터 교차 분석, 결과표 통합, 발표',
     '팀장: 일정 관리·주간 회의록·최종 취합. 발표는 담당 지표별로 분담'],
])

# ---------- 6. 추진 일정 ----------
fill_rows(tbls[2], [
    ['1. 주제 선정·킥오프', '4~5주차',
     '주제·지표 확정, 제안서 작성, 공통 코드·CSV 형식·각도 기준·촬영 프로토콜·샘플 데이터 확정',
     '전원 (온라인 가능)', None],
    ['2. 개별 기능 구현', '6~7주차',
     '팔: 거상 각도·반복 동작 구분 / 몸통: 몸통 기울기·구간 구분, 라벨링 도구 / 각자 예비 촬영',
     '지표별 각자', None],
    ['3. 개별 실험', '9~12주차',
     '각자 본인 촬영(서로 다른 날 2회 이상), 정답값 측정, 정확도·반복성 분석, 개선 실험 '
     '(선택: 10주차 전후 공동 촬영 1회로 라벨링 차이 확인)',
     '지표별 각자', None],
    ['4. 중간 점검·통합', '13주차',
     '진행 상황 공유·피드백 반영, 실시간 시연 프로그램에 두 지표 연결, 녹화 영상으로 통합 동작 확인, 날짜별 비교 리포트',
     '전원', None],
    ['5. 마무리·발표', '14~15주차',
     '두 사람 데이터 교차 분석, 결과표 통합, 보고서 작성, 시연 리허설, 발표·최종 제출',
     '전원', None],
])

# ---------- 7. 리스크: 협업 방식 변경 반영 ----------
for tr in tbls[3].findall(q('tr')):
    tcs = tr.findall(q('tc'))
    if text(tcs[0]).startswith('2인 팀 일정 지연'):
        set_cell(tcs[0], '원격 협업 시 서로의 작업을 기다리느라 생기는 일정 지연')
        set_cell(tcs[1], '킥오프에서 공통 코드·데이터 형식을 확정해 각자 독립 개발, 지표별로 촬영부터 분석까지 각자 완결, '
                          '주 1회 온라인 회의와 GitHub Issue로 진행 공유')
        break
else:
    raise KeyError('risk row')

# ---------- 정답값 측정 방식 변경(각도기 → 혼자 측정 가능한 기울기 앱) 반영 ----------
set_runs(para('정확도: 어깨'),
         '정확도: 어깨 최대 거상 각도는 핸드폰 기울기 측정 앱 측정값(바른 자세 조건) 대비, 등 기울기·몸통 젖혀짐은 '
         '수동 라벨링 정답 대비 평균 절대 오차(MAE) 5° 이내')

p = para('조사·실험')
label_run_text = '조사·실험'
set_runs(p, '조사·실험: 측면 촬영 프로토콜(3초 정지 → 팔 들기 5회, 조건: 바른 자세 / 구부정한 자세 / 몸통을 젖히며 들기)에 '
            '따라 팀원이 각자 본인을 서로 다른 날 2회 이상 촬영. 정확도는 핸드폰 기울기 측정 앱·수동 라벨링과 비교(MAE), '
            '반복성은 표준편차와 MDC, 강건성은 카메라 각도와 평활화 전후 비교로 평가')

tree.write(path, xml_declaration=True, encoding='UTF-8', standalone=True)
print('done')
