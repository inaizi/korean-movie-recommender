# scripts/android_test_driver.py
"""Android 原生验收驱动：通过可访问树定位，保存真实截图和操作证据。"""
from __future__ import annotations

import os
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
ADB = os.environ.get('ADB', str(Path.home() / 'Library/Android/sdk/platform-tools/adb'))
SERIAL = os.environ.get('ANDROID_SERIAL', 'emulator-5554')
PACKAGE = 'com.moviereco.ko'
OUTPUT = ROOT / 'validation' / 'screenshots'


def adb(*args: str, binary: bool = False):
    command = [ADB, '-s', SERIAL, *args]
    read_only = args[0] == 'exec-out' or args[:3] == ('shell', 'uiautomator', 'dump')
    for attempt in range(3 if read_only else 1):
        try:
            result = subprocess.run(command, check=True, capture_output=True, timeout=45)
            if read_only and not result.stdout:
                raise subprocess.CalledProcessError(255, command, stderr=result.stderr)
            return result.stdout if binary else result.stdout.decode('utf-8', errors='replace')
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if not read_only or attempt == 2:
                raise
            time.sleep(1)


def hierarchy() -> ET.Element:
    adb('shell', 'uiautomator', 'dump', '/sdcard/movie-rec-window.xml')
    return ET.fromstring(adb('exec-out', 'cat', '/sdcard/movie-rec-window.xml'))


def labels(tree: ET.Element | None = None) -> list[str]:
    current = hierarchy() if tree is None else tree
    return [node.attrib[key] for node in current.iter('node')
            for key in ['text', 'content-desc'] if node.attrib.get(key)]


def locate(label: str, tree: ET.Element | None = None, exact: bool = True) -> ET.Element | None:
    current = hierarchy() if tree is None else tree
    fallback = None
    for node in current.iter('node'):
        values = [node.attrib.get('text', ''), node.attrib.get('content-desc', '')]
        matched = label in values if exact else any(label in value for value in values)
        if matched:
            if node.attrib.get('clickable') == 'true':
                return node
            if fallback is None:
                fallback = node
    return fallback


def wait_for(label: str, exact: bool = True, attempts: int = 8) -> ET.Element:
    for _ in range(attempts):
        tree = hierarchy()
        node = locate(label, tree, exact)
        if node is not None:
            return node
        time.sleep(0.5)
    raise AssertionError(f'Not visible: {label}; actual labels={labels(tree)}')


def bounds(node: ET.Element) -> tuple[int, int, int, int]:
    values = re.findall(r'\d+', node.attrib['bounds'])
    return tuple(map(int, values))


def tap(label: str, exact: bool = True) -> None:
    node = wait_for(label, exact)
    center_y = (bounds(node)[1] + bounds(node)[3]) // 2
    covered = center_y < 300 or center_y >= 2190
    if covered and label not in {'홈', '검색', '찜', '내 취향', '닫기'}:
        scroll_to(label)
        node = wait_for(label, exact)
    left, top, right, bottom = bounds(node)
    adb('shell', 'input', 'tap', str((left + right) // 2), str((top + bottom) // 2))
    time.sleep(0.3)


def scroll_to(label: str, attempts: int = 7) -> None:
    for _ in range(attempts):
        node = locate(label)
        if node is not None and bounds(node)[1] >= 300 and bounds(node)[3] < 2150:
            return
        if node is not None and bounds(node)[1] < 300:
            adb('shell', 'input', 'swipe', '540', '700', '540', '1150', '600')
        else:
            adb('shell', 'input', 'swipe', '540', '1850', '540', '1000', '600')
        time.sleep(0.3)
    raise AssertionError(f'Scroll could not find {label}')


def screenshot(name: str) -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / f'{name}.png').write_bytes(adb('exec-out', 'screencap', '-p', binary=True))
    tree = hierarchy()
    (OUTPUT / f'{name}.xml').write_text(ET.tostring(tree, encoding='unicode'))


def launch() -> str:
    adb('shell', 'am', 'force-stop', PACKAGE)
    return adb('shell', 'am', 'start', '-W', '-n', f'{PACKAGE}/.MainActivity')


if __name__ == '__main__':
    print('\n'.join(labels()))
