# scripts/record_android_demo.py
"""录制测试模拟器上最终 APK 的完整验收；会清空该模拟器中本 App 的数据。"""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

from android_test_driver import ADB, PACKAGE, ROOT, SERIAL, adb

VIDEO = ROOT / 'movie-rec-demo.mp4'
REMOTE_VIDEO = '/sdcard/movie-rec-demo.mp4'
VALIDATION = ROOT / 'validation'
STAGE_TITLES = {
    'onboarding': '首次启动与引导手势',
    'search': '搜索、排序、详情评分与收藏',
    'empty_search': '搜索空状态',
    'profile': '画像、推荐多样性与重启恢复',
    'home': '首页反馈、归因与无效链接',
    'removal': '删除确认、取消与收藏独立性',
    'demos': '三种演示画像与冷启动推荐',
    'reset': '重置取消、确认与再次启动',
}


def check_device() -> str:
    if not SERIAL.startswith('emulator-'):
        raise RuntimeError('Only the dedicated test emulator may be cleared.')
    avd = adb('emu', 'avd', 'name').splitlines()[0]
    if avd != 'movie_rec_test':
        raise RuntimeError(f'Expected movie_rec_test emulator, received {avd}.')
    manifest = json.loads((VALIDATION / 'build.json').read_text())
    installed = adb('shell', 'pm', 'path', PACKAGE).strip().removeprefix('package:')
    digest = hashlib.sha256(adb('exec-out', 'cat', installed, binary=True)).hexdigest()
    if digest != manifest['sha256']:
        raise RuntimeError('Installed APK differs from the reviewed deliverable.')
    return digest


def run_acceptance(started: float) -> list[dict]:
    chapters = []
    command = [sys.executable, str(ROOT / 'scripts/android_e2e.py'), 'all']
    with (VALIDATION / 'android_e2e.log').open('w') as log:
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                              text=True, cwd=ROOT) as process:
            for line in process.stdout:
                log.write(line)
                log.flush()
                print(line, end='', flush=True)
                if line.startswith('RUN '):
                    stage = line.strip().split(' ', 1)[1]
                    chapters = [*chapters, {'stage': stage, 'title': STAGE_TITLES[stage],
                                           'seconds': round(time.monotonic() - started, 2)}]
            if process.wait() != 0:
                raise RuntimeError('Recorded native acceptance failed; inspect android_e2e.log.')
    return chapters


def capture(raw_video: Path) -> list[dict]:
    command = [ADB, '-s', SERIAL, 'shell', 'screenrecord', '--time-limit', '0',
               '--size', '1080x2400', '--bit-rate', '6000000', REMOTE_VIDEO]
    with raw_video.with_suffix('.log').open('w') as log:
        process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT)
        started = time.monotonic()
        time.sleep(1)
        if process.poll() is not None:
            raise RuntimeError('Android screenrecord failed to start.')
        pid = adb('shell', 'pidof', 'screenrecord').strip()
        if re.fullmatch(r'\d+', pid) is None:
            process.terminate()
            raise RuntimeError('Expected exactly one screenrecord process.')
        try:
            chapters = run_acceptance(started)
            time.sleep(2)
        finally:
            adb('shell', 'kill', '-2', pid)
            process.wait(timeout=30)
            adb('pull', REMOTE_VIDEO, str(raw_video))
            adb('shell', 'rm', '-f', REMOTE_VIDEO)
    return chapters


def write_evidence(chapters: list[dict], apk_sha256: str) -> None:
    report = json.loads((VALIDATION / 'android_e2e.json').read_text())
    if len(report['checks']) != 18 or not all(check['passed'] for check in report['checks']):
        raise RuntimeError('Expected all 18 acceptance checks to pass.')
    if report['apk_sha256'] != apk_sha256:
        raise RuntimeError('Acceptance report belongs to a different APK.')
    command = ['ffprobe', '-v', 'error', '-show_entries',
               'stream=codec_name,width,height:format=duration,size', '-of', 'json', str(VIDEO)]
    media = json.loads(subprocess.check_output(command))
    evidence = {'recorded_at': datetime.now(timezone.utc).isoformat(),
                'video': VIDEO.name, 'apk_sha256': apk_sha256,
                'video_sha256': hashlib.sha256(VIDEO.read_bytes()).hexdigest(),
                'device': report['device'], 'airplane_mode': True,
                'speed': 1, 'continuous': True, 'audio': False,
                'checks_passed': len(report['checks']), 'media': media, 'chapters': chapters}
    (VALIDATION / 'recording.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + '\n')


def main() -> None:
    apk_sha256 = check_device()
    adb('shell', 'settings', 'put', 'system', 'show_touches', '1')
    with tempfile.TemporaryDirectory(prefix='movie-rec-recording-') as temporary:
        raw_video = Path(temporary) / 'capture.mp4'
        chapters = capture(raw_video)
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(raw_video),
                        '-c', 'copy', '-movflags', '+faststart', str(VIDEO)], check=True)
    write_evidence(chapters, apk_sha256)
    print(f'Recorded and verified: {VIDEO}', flush=True)


if __name__ == '__main__':
    main()
