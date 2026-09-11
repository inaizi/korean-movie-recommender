# scripts/build_proposal_docx.py
"""韩语提案书 제안서.docx 生成脚本。

按客户提供的表单版式产出：标题 제안서 + 五行两列表格
（제안명 / 개요 / 목적 및 구현 계획 / 기대효과 및 활용 사례 / 참고 자료）。

字体统一 맑은 고딕（Malgun Gothic），ascii 与 eastAsia 双设并移除 theme 属性。
"""

from pathlib import Path

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

FONT_LATIN = "Arial"
FONT_HANGUL = "맑은 고딕"
LABEL_SHADE = "EDEDED"

OUT_PATH = Path(__file__).resolve().parent.parent / "제안서.docx"


def set_run_font(run, size_pt: float, bold: bool = False) -> None:
    """设置 run 字体并移除 theme 属性（陷阱 3、7）。"""
    run.font.size = Pt(size_pt)
    run.font.bold = bold
    run.font.color.rgb = RGBColor(0, 0, 0)
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    rFonts.set(qn("w:ascii"), FONT_LATIN)
    rFonts.set(qn("w:hAnsi"), FONT_LATIN)
    rFonts.set(qn("w:eastAsia"), FONT_HANGUL)
    for attr in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme"):
        if rFonts.get(qn(attr)) is not None:
            del rFonts.attrib[qn(attr)]


def set_spacing(paragraph, line: int = 288, before_pt: float = 0, after_pt: float = 2) -> None:
    """XML 层强制写行距，避免继承固定行距（陷阱 8.5）。line=288 twips 约 1.2 倍。"""
    pPr = paragraph._element.get_or_add_pPr()
    spacing = pPr.find(qn("w:spacing"))
    if spacing is None:
        spacing = OxmlElement("w:spacing")
        pPr.append(spacing)
    spacing.set(qn("w:line"), str(line))
    spacing.set(qn("w:lineRule"), "auto")
    spacing.set(qn("w:before"), str(int(before_pt * 20)))
    spacing.set(qn("w:after"), str(int(after_pt * 20)))


def set_cell_borders(cell, sz: str = "6") -> None:
    """四边单线边框（陷阱 10）。"""
    tcPr = cell._element.get_or_add_tcPr()
    borders = OxmlElement("w:tcBorders")
    for edge in ("top", "left", "bottom", "right"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), sz)
        el.set(qn("w:color"), "000000")
        el.set(qn("w:space"), "0")
        borders.append(el)
    tcPr.append(borders)


def shade_cell(cell, fill: str) -> None:
    tcPr = cell._element.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tcPr.append(shd)


def clear_cell(cell) -> None:
    """清空单元格首段的空 run，避免遗留无字体的空 run。"""
    cell.text = ""
    par = cell.paragraphs[0]
    for run in list(par.runs):
        par._element.remove(run._element)


def write_lines(cell, lines, size_pt: float = 10.0) -> None:
    """把行列表写进单元格。以 '·' 开头的行加悬挂缩进，以 '[' 开头的行加粗。"""
    clear_cell(cell)
    first = True
    for line in lines:
        paragraph = cell.paragraphs[0] if first else cell.add_paragraph()
        first = False
        paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
        pf = paragraph.paragraph_format
        pf.first_line_indent = Pt(0)
        if line.startswith("·"):
            pf.left_indent = Cm(0.4)
            set_spacing(paragraph, line=276, after_pt=1)
        elif line.startswith("["):
            set_spacing(paragraph, line=276, before_pt=4, after_pt=2)
        else:
            set_spacing(paragraph, line=288, after_pt=3)
        if not line:
            set_run_font(paragraph.add_run(""), size_pt)
            continue
        set_run_font(paragraph.add_run(line), size_pt, bold=line.startswith("["))


ROWS = [
    (
        "제안명",
        ["온디바이스 하이브리드 추천 알고리즘 기반 한국어 영화 추천 앱"],
    ),
    (
        "개요",
        [
            "서버 없이 스마트폰 단말에서 추천 연산이 모두 수행되는 한국어 영화 추천 앱이다. "
            "MovieLens의 3,200만 건 평점 데이터로 개발 단계에서 한 번 모델을 학습시키고, "
            "그 결과물(영화 간 유사도 이웃표, 잠재 요인 행렬, 콘텐츠 특징 벡터)과 "
            "800편의 한국어 메타데이터 및 포스터를 앱에 내장한다.",
            "사용자는 첫 실행 시 포스터 카드를 좌우로 넘기며 15편에 대한 선호를 표시하고, "
            "이 결과로 초기 취향 프로파일이 만들어진다. 이후 홈 화면에서 개인화된 추천을 받으며, "
            "영화를 평가하거나 찜할 때마다 프로파일이 갱신되어 추천 목록과 추천 근거가 즉시 바뀐다.",
            "네트워크 연결, 추천 서버, 외부 API 키가 모두 필요 없으며 기내 모드에서도 전 기능이 동작한다. "
            "Expo(React Native)로 개발하고 Android APK로 배포한다.",
        ],
    ),
    (
        "목적 및 구현 계획",
        [
            "[목적]",
            "· 서버 인프라 없이 단말 연산만으로 실시간 개인화 추천이 가능함을 보인다.",
            "· 신규 사용자의 콜드스타트 문제를 온보딩 스와이프와 가중치 동적 전환으로 해결한다.",
            "· 추천 결과에 근거를 함께 제시하여 추천 과정을 사용자가 이해할 수 있게 한다.",
            "[핵심 내용]",
            "추천 점수는 네 가지 스코어러의 가중 합으로 계산한다.",
            "score(i) = α·CF(i) + β·SVD(i) + γ·Content(i) + δ·Pop(i)",
            "· CF — 아이템 기반 협업 필터링. 역사용자빈도(IUF) 가중 코사인 유사도로 영화당 상위 50개 "
            "이웃을 사전 계산하고, 사용자가 평가한 영화들의 이웃 유사도를 누적해 점수를 낸다.",
            "· SVD — 평점 행렬의 절단 특이값 분해(k=32). 아이템 잠재 벡터만 내장하고 사용자 벡터는 단말에서 실시간 폴드인한다.",
            "· Content — 장르, 연대, 감독 및 배우, 줄거리 TF-IDF를 합친 64차원 콘텐츠 벡터와의 코사인 유사도.",
            "· Pop — 베이지안 평균 평점.",
            "가중치는 상호작용 횟수 n에 따라 자동 전환된다(t = min(n/20, 1)). 평가 이력이 없을 때는 "
            "콘텐츠와 인기도가 추천을 주도하고, 20회 이상 평가하면 협업 필터링과 잠재 요인이 주도한다.",
            "추천 목록은 MMR(Maximal Marginal Relevance) 재정렬로 다양성을 확보하며, "
            "네 스코어러 중 기여도가 가장 큰 항목을 찾아 한국어 추천 근거 문장을 생성한다.",
            "[구현 계획]",
            "· 1단계 데이터 파이프라인 — MovieLens ml-32m 확보, Wikidata SPARQL과 한국어 위키백과 API로 "
            "800편의 한국어 제목, 줄거리, 포스터를 수집한다.",
            "· 2단계 모델 학습 및 오프라인 평가 — 인기도, CF, SVD, 하이브리드 네 가지 구성을 "
            "Precision@10, Recall@10, NDCG@10, Coverage, Novelty로 비교한다.",
            "· 3단계 앱 골격 — Expo SDK 57 기반 디자인 시스템, 한국어 문안 계층, 라우팅을 구축한다.",
            "· 4단계 온디바이스 추천 엔진과 화면 6종 구현 — 단일 추천 연산 30ms 이내를 목표로 한다.",
            "· 5단계 보완 소재 제작 및 검수.",
            "· 6단계 EAS Build로 Android APK 패키징.",
        ],
    ),
    (
        "기대효과 및 활용 사례",
        [
            "[기대효과]",
            "· 운영 비용 — 추천 서버가 없으므로 사용자 수와 무관하게 서버 비용이 발생하지 않는다.",
            "· 프라이버시 — 평점 이력이 단말을 벗어나지 않으므로 개인 취향 데이터가 외부로 전송되지 않는다.",
            "· 응답 속도 — 네트워크 왕복이 없어 평가 직후 추천이 즉시 갱신된다. 목표 지연 시간은 30ms 이내이다.",
            "· 가용성 — 기내 모드, 지하철, 해외 로밍 등 네트워크가 불안정한 환경에서도 동일하게 동작한다.",
            "· 설명 가능성 — 추천 근거 문장과 알고리즘 가중치를 화면에 노출하여 추천 과정을 확인할 수 있다.",
            "[활용 사례]",
            "· 도서, 음악, 전시, 강좌 등 항목 수가 수천 개 규모인 다른 추천 도메인으로 구조를 그대로 이식할 수 있다.",
            "· 추천 시스템 교육용 교보재 — 협업 필터링, 행렬 분해, 콘텐츠 기반, 다양성 재정렬을 한 화면에서 비교할 수 있다.",
            "· 네트워크 인프라가 취약한 지역을 대상으로 하는 오프라인 우선 서비스.",
            "· 개인정보 규제가 엄격한 환경에서의 온디바이스 개인화 참고 구현.",
        ],
    ),
    (
        "참고 자료",
        [
            "[알고리즘]",
            "· Sarwar, B., Karypis, G., Konstan, J., Riedl, J. (2001). Item-based collaborative filtering "
            "recommendation algorithms. WWW '01, 285-295. — 아이템 기반 협업 필터링",
            "· Breese, J., Heckerman, D., Kadie, C. (1998). Empirical analysis of predictive algorithms for "
            "collaborative filtering. UAI '98, 43-52. — 역사용자빈도(IUF) 가중",
            "· Koren, Y., Bell, R., Volinsky, C. (2009). Matrix factorization techniques for recommender "
            "systems. Computer, 42(8), 30-37. — 잠재 요인 모델",
            "· Carbonell, J., Goldstein, J. (1998). The use of MMR, diversity-based reranking for reordering "
            "documents and producing summaries. SIGIR '98, 335-336. — 다양성 재정렬",
            "[데이터]",
            "· Harper, F. M., Konstan, J. A. (2015). The MovieLens Datasets: History and Context. "
            "ACM Transactions on Interactive Intelligent Systems, 5(4), Article 19.",
            "· MovieLens ml-32m — GroupLens Research, University of Minnesota.",
            "· Wikidata SPARQL Query Service, 한국어 위키백과 MediaWiki API (CC BY-SA 4.0).",
            "[기술]",
            "· Expo SDK 57 (React Native) — Expo Go 개발 환경, EAS Build를 통한 Android APK 배포.",
            "· React Native Reanimated — 제스처 기반 카드 스와이프 및 공유 요소 화면 전환 애니메이션.",
        ],
    ),
]


def build() -> Path:
    doc = Document()

    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.0)
    section.bottom_margin = Cm(2.0)
    section.left_margin = Cm(2.2)
    section.right_margin = Cm(2.2)

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title.paragraph_format.first_line_indent = Pt(0)
    set_spacing(title, line=240, before_pt=0, after_pt=14)
    title_run = title.add_run("제 안 서")
    set_run_font(title_run, 18, bold=True)
    title_run.font.underline = True

    table = doc.add_table(rows=len(ROWS), cols=2)
    table.autofit = False
    for row_idx, (label, lines) in enumerate(ROWS):
        label_cell, body_cell = table.rows[row_idx].cells
        label_cell.width = Cm(3.4)
        body_cell.width = Cm(13.2)

        for cell in (label_cell, body_cell):
            set_cell_borders(cell)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER

        shade_cell(label_cell, LABEL_SHADE)
        clear_cell(label_cell)
        label_par = label_cell.paragraphs[0]
        label_par.alignment = WD_ALIGN_PARAGRAPH.CENTER
        label_par.paragraph_format.first_line_indent = Pt(0)
        set_spacing(label_par, line=240, after_pt=0)
        set_run_font(label_par.add_run(label), 10.5, bold=True)

        body_cell.vertical_alignment = WD_ALIGN_VERTICAL.TOP
        write_lines(body_cell, lines)

    doc.save(OUT_PATH)
    return OUT_PATH


if __name__ == "__main__":
    print(build())
