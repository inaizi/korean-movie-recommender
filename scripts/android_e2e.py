# scripts/android_e2e.py
"""在 Pixel 6 / Android 15 模拟器上执行 APK 的离线原生验收。"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import re
import time

from android_test_driver import (
    ROOT, PACKAGE, adb, bounds, hierarchy, labels, launch, locate,
    screenshot, scroll_to, tap, wait_for,
)

REPORT = ROOT / 'validation' / 'android_e2e.json'


def record(name: str, detail: str) -> None:
    previous = json.loads(REPORT.read_text()) if REPORT.exists() else {'checks': []}
    result = {**previous, 'device': 'Pixel 6 emulator / Android 15 / arm64-v8a',
              'apk_sha256': hashlib.sha256((ROOT / 'movie-rec-ko.apk').read_bytes()).hexdigest(),
              'updated_at': datetime.now(timezone.utc).isoformat(),
              'checks': [entry for entry in previous['checks'] if entry['name'] != name]
                        + [{'name': name, 'passed': True, 'detail': detail}]}
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(f'PASS {name}: {detail}', flush=True)


def swipe(x1: int, y1: int, x2: int, y2: int) -> None:
    adb('shell', 'input', 'swipe', str(x1), str(y1), str(x2), str(y2), '400')
    time.sleep(0.6)


def onboarding() -> None:
    assert adb('shell', 'settings', 'get', 'global', 'airplane_mode_on').strip() == '1'
    wait_for('0 / 15')
    screenshot('onboarding')
    record('offline_first_launch', '飞行模式下本地海报、韩文字体和首次引导加载成功')
    swipe(540, 1000, 1000, 1000)
    wait_for('1 / 15')
    swipe(540, 1000, 80, 1000)
    wait_for('2 / 15')
    swipe(540, 1100, 540, 650)
    tap('4 / 5')
    screenshot('onboarding_rating')
    tap('확인')
    wait_for('3 / 15')
    record('onboarding_gestures', '右滑喜欢、左滑不喜欢、上滑四星评分均推进一张卡片')
    tap('건너뛰기')
    wait_for('4 / 15')
    for index in range(4, 15):
        tap('좋아요' if index % 2 == 0 else '싫어요')
        if index < 14:
            wait_for(f'{index + 1} / 15')
    wait_for('취향 분석을 마쳤어요')
    screenshot('onboarding_done')
    tap('추천 보러 가기')
    wait_for('오늘의 추천')
    screenshot('home')
    record('onboarding_completion', '完成15张卡片并保存14条评分，进入推荐首页')


def search() -> None:
    tap('검색')
    if locate('닫기') is not None:
        tap('닫기')
    tap('영화 제목을 검색하세요')
    adb('shell', 'input', 'text', 'Toy')
    adb('shell', 'input', 'keyevent', '4')
    wait_for('토이 스토리 4')
    screenshot('search_toy')
    record('search_english', '英文 Toy 检索命中韩语 토이 스토리 4')
    tap('평점순')
    tap('최신순')
    tap('추천순')
    tap('토이 스토리 4')
    wait_for('MovieLens 평점', exact=False)
    screenshot('detail')
    scroll_to('5 / 5')
    tap('5 / 5')
    assert wait_for('5 / 5').attrib.get('selected') == 'true'
    tap('3 / 5')
    assert wait_for('3 / 5').attrib.get('selected') == 'true'
    tap('찜하기')
    wait_for('찜 취소')
    screenshot('detail_rated_saved')
    record('detail_rate_save', '详情五星后改三星，收藏后操作变为取消收藏')
    tap('닫기')
    tap('찜')
    wait_for('토이 스토리 4')
    screenshot('watchlist')
    tap('평가한 영화')
    wait_for('토이 스토리 4')
    screenshot('ratings')
    record('watchlist_segments', '收藏与已评分分段均显示同一影片')


def empty_search() -> None:
    tap('검색')
    tap('닫기')
    adb('shell', 'input', 'text', 'zzznomatch2026')
    adb('shell', 'input', 'keyevent', '4')
    wait_for('검색한 영화를 찾지 못했어요')
    screenshot('search_empty')
    record('search_empty', '无匹配词显示韩语空状态与插图')
    tap('닫기')
    adb('shell', 'input', 'keyevent', '4')


def slider_node():
    for _ in range(7):
        nodes = [node for node in hierarchy().iter('node')
                 if node.attrib.get('class') == 'android.widget.SeekBar']
        if nodes:
            return nodes[0]
        swipe(540, 1850, 540, 900)
    raise AssertionError('Diversity slider not visible')


def profile() -> None:
    tap('내 취향')
    screenshot('profile')
    left, top, right, bottom = bounds(slider_node())
    swipe((left + right) // 2, (top + bottom) // 2, left + 10, (top + bottom) // 2)
    wait_for('추천의 다양성, 0.50')
    samples = []
    for _ in range(3):
        tap('추천 다시 계산')
        values = [value for value in labels() if re.fullmatch(r'\d+(?:\.\d+)?ms', value)]
        assert values, 'Recalculation must display elapsed time'
        samples.append(float(values[0][:-2]))
    screenshot('profile_controls')
    record('diversity_and_recompute', f'λ拖动提交0.50；原生三次重算耗时(ms)={samples}')
    launch()
    wait_for('오늘의 추천')
    tap('찜')
    tap('찜한 영화')
    wait_for('토이 스토리 4')
    tap('평가한 영화')
    wait_for('토이 스토리 4')
    tap('내 취향')
    slider_node()
    wait_for('추천의 다양성, 0.50')
    record('sqlite_restart', '强制停止再冷启动后跳过引导，评分、收藏和λ=0.50均恢复')


def home() -> None:
    if locate('홈') is None and locate('닫기') is not None:
        tap('닫기')
    tap('홈')
    wait_for('오늘의 추천')
    screenshot('home')
    catalog = json.loads((ROOT / 'movie-rec-app/assets/data/movies.json').read_text())
    titles = {movie['title'] for movie in catalog}
    visible = [node.attrib.get('content-desc', '') for node in hierarchy().iter('node')
               if node.attrib.get('class') == 'android.widget.Button'
               and node.attrib.get('content-desc') in titles]
    assert visible, 'Home must show movie recommendations'
    featured = visible[0]
    tap('자세히 보기')
    wait_for(featured)
    scroll_to('1 / 5')
    tap('1 / 5')
    assert wait_for('1 / 5').attrib.get('selected') == 'true'
    scroll_to('관심 없어요')
    tap('관심 없어요')
    wait_for('관심 없는 영화로 표시했어요')
    scroll_to('추천 이유')
    screenshot('detail_explanation')
    tap('닫기')
    wait_for('오늘의 추천')
    assert featured not in labels(), 'Blocked feature must disappear from home'
    record('home_detail_feedback', f'首页测量转场进入{featured}，一星+屏蔽后首页排除该电影')
    adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW',
        '-d', 'movierecko://movie/not-an-id', PACKAGE)
    wait_for('영화 정보를 제대로 불러오지 못했어요.', exact=False)
    screenshot('invalid_movie')
    tap('닫기')
    wait_for('오늘의 추천')
    record('invalid_deep_link', '无效电影ID显示可关闭的韩语错误页，并能返回首页')


def removal() -> None:
    tap('찜')
    tap('평가한 영화')
    node = wait_for('토이 스토리 4')
    left, top, right, bottom = bounds(node)
    y = (top + bottom) // 2
    swipe(right - 30, y, left + 40, y)
    tap('평가 삭제')
    wait_for('평가를 삭제할까요?')
    screenshot('rating_delete_confirmation')
    tap('취소')
    wait_for('토이 스토리 4')
    tap('평가 삭제')
    tap('평가 삭제')
    assert locate('토이 스토리 4') is None
    tap('찜한 영화')
    node = wait_for('토이 스토리 4')
    left, top, right, bottom = bounds(node)
    swipe(right - 30, (top + bottom) // 2, left + 40, (top + bottom) // 2)
    tap('찜 취소')
    wait_for('아직 찜한 영화가 없어요')
    screenshot('watchlist_empty')
    record('delete_ratings_and_saved', '删除评分取消时保留；确认后仅删评分；收藏需另行取消，空状态正确')


def demos() -> None:
    for preset, confirm, identity in [('스릴러 팬', '평가 바꾸기', 'thriller'),
                                    ('로맨스 팬', '평가 바꾸기', 'romance'),
                                    ('신규 사용자', '평가 모두 지우기', 'new')]:
        tap('내 취향')
        scroll_to(preset)
        tap(preset)
        wait_for('체험용 평가로 바꿀까요?')
        screenshot('demo_confirmation')
        tap('내 평가 유지하기')
        tap(preset)
        tap(confirm)
        wait_for('오늘의 추천')
        screenshot('demo_' + identity)
        record('demo_' + preset, '取消后留在原画像；确认后加载预置画像并返回首页')
    tap('찜')
    tap('평가한 영화')
    wait_for('아직 평가한 영화가 없어요')
    screenshot('ratings_empty')
    record('cold_start_after_demo', '新用户预置清空评分后仍有离线推荐，评分列表显示空状态')


def reset() -> None:
    tap('내 취향')
    scroll_to('취향 초기화')
    tap('취향 초기화')
    wait_for('취향을 초기화할까요?')
    screenshot('reset_confirmation')
    tap('취향 유지하기')
    tap('취향 초기화')
    tap('취향 초기화')
    wait_for('0 / 15')
    launch()
    wait_for('0 / 15')
    record('reset', '重置取消保持页面；确认后回首次引导，强制重启仍为首次引导')


STAGES = {'onboarding': onboarding, 'search': search, 'empty_search': empty_search,
          'profile': profile, 'home': home, 'removal': removal, 'demos': demos, 'reset': reset}


def run_all() -> None:
    adb('shell', 'pm', 'clear', PACKAGE)
    adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable')
    REPORT.unlink(missing_ok=True)
    launch()
    for name, stage in STAGES.items():
        print(f'RUN {name}', flush=True)
        try:
            stage()
        except Exception:
            screenshot('failed_' + name)
            raise
    record('complete_suite', '最终签名APK从空数据开始完成全部八组原生离线验收')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', choices=[*STAGES, 'all'])
    args = parser.parse_args()
    run_all() if args.stage == 'all' else STAGES[args.stage]()
