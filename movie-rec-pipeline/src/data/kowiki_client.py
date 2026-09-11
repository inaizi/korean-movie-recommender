# src/data/kowiki_client.py
"""批量获取韩语维基百科简介与海报 URL，并下载、验证和缓存 JPEG 海报。"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from http import HTTPStatus
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx
from PIL import Image

logger = logging.getLogger(__name__)

_CACHE_KEY_LENGTH = 16
_BACKOFF_MULTIPLIER = 2
_IMAGE_ERRORS = (OSError, ValueError, SyntaxError, Image.DecompressionBombError)


@dataclass(frozen=True)
class KowikiPage:
    """以调用方原始条目名标识的韩语维基百科页面。"""

    requested_title: str
    resolved_title: str | None
    extract: str
    thumbnail_url: str | None
    missing: bool


@dataclass(frozen=True)
class PosterResult:
    """单张海报的本地路径、尺寸或失败原因。"""

    key: str
    path: Path | None
    width: int | None
    height: int | None
    error: str | None


def _validate_titles(article_titles: Sequence[str]) -> tuple[str, ...]:
    """校验条目名并按输入顺序去重。"""
    if isinstance(article_titles, (str, bytes)):
        raise ValueError("article_titles 必须是条目名序列")
    if any(not isinstance(title, str) or not title.strip()
           or "|" in title or "\x00" in title for title in article_titles):
        raise ValueError("条目名必须是非空字符串，且不含竖线或空字符")
    return tuple(dict.fromkeys(article_titles))


def _validate_jobs(jobs: Sequence[tuple[str, str]]) -> tuple[tuple[str, str], ...]:
    """校验海报文件标识、HTTP URL 和重复标识。"""
    for key, url in jobs:
        if (not isinstance(key, str) or not key.strip() or key in (".", "..")
                or any(character in key for character in ("/", "\\", "\x00"))):
            raise ValueError("海报 key 必须是非空文件名，且不含路径分隔符")
        try:
            address = httpx.URL(url) if isinstance(url, str) else None
        except httpx.InvalidURL as error:
            raise ValueError(f"海报 {key} 的 URL 无效") from error
        if address is None or address.scheme not in ("http", "https") or not address.host:
            raise ValueError(f"海报 {key} 必须使用有效的 HTTP 或 HTTPS URL")
    unique_jobs = tuple(dict.fromkeys(jobs))
    if len(dict(unique_jobs)) != len(unique_jobs):
        raise ValueError("同一个海报 key 不能对应不同 URL")
    return unique_jobs


def _query_params(batch: Sequence[str], fetch: dict[str, Any]) -> dict[str, str]:
    """构造简介和包含非自由图片的缩略图查询。"""
    return {
        "action": "query",
        "format": "json",
        "formatversion": "2",
        "prop": "extracts|pageimages",
        "exintro": "1",
        "explaintext": "1",
        "exsentences": str(fetch["overview_sentences"]),
        "pithumbsize": str(fetch["poster_thumb_width"]),
        "pilicense": "any",
        "redirects": "1",
        "titles": "|".join(batch),
    }


def _retry_after_seconds(error: Exception) -> float:
    """从 429/503 响应的 `Retry-After` 头取等待秒数，缺失或不可解析时返回 0。

    维基媒体在限流时会给出该头，遵守它比单纯指数退避更快解除限流。
    """
    if not isinstance(error, httpx.HTTPStatusError):
        return 0.0
    raw = error.response.headers.get("Retry-After")
    if raw is None:
        return 0.0
    try:
        return max(0.0, float(raw.strip()))
    except ValueError:
        parsed = parsedate_to_datetime(raw)
        if parsed is None:
            return 0.0
        return max(0.0, (parsed - datetime.now(timezone.utc)).total_seconds())


async def _request(
    client: httpx.AsyncClient, url: str, fetch: dict[str, Any],
    *, params: dict[str, str] | None = None,
) -> httpx.Response:
    """GET 请求；网络错误、429 和 5xx 按指数退避重试。"""
    max_retries = int(fetch["max_retries"])
    if max_retries < 0:
        raise ValueError("max_retries 不能为负数")
    for attempt in range(max_retries + 1):
        try:
            response = await client.get(url, params=params)
            response.raise_for_status()
            return response
        except (httpx.RequestError, httpx.HTTPStatusError) as error:
            if isinstance(error, httpx.HTTPStatusError):
                status = error.response.status_code
                retryable = (status == HTTPStatus.TOO_MANY_REQUESTS
                             or error.response.is_server_error)
                if not retryable:
                    raise
            if attempt == max_retries:
                raise
            delay = float(fetch["retry_backoff_base_s"]) * _BACKOFF_MULTIPLIER ** attempt
            delay = max(delay, _retry_after_seconds(error))
            logger.warning("请求失败 %s；%.2f 秒后重试 (%d/%d): %s",
                           url, delay, attempt + 1, max_retries, error)
            await asyncio.sleep(delay)
    raise RuntimeError("请求未完成")


def _resolve_title(title: str, aliases: dict[str, str]) -> str:
    """沿规范化和重定向映射取得最终条目名。"""
    visited: frozenset[str] = frozenset()
    while title in aliases and aliases[title] != title:
        if title in visited:
            raise ValueError(f"条目重定向形成循环: {title}")
        visited = visited | {title}
        title = aliases[title]
    return title


def _parse_pages(payload: Any, batch: Sequence[str]) -> dict[str, KowikiPage]:
    """解析 formatversion=2 的页面列表及条目名映射。"""
    if not isinstance(payload, dict) or "error" in payload:
        raise ValueError(f"维基百科 API 响应错误: {payload}")
    query = payload.get("query")
    if not isinstance(query, dict) or not isinstance(query.get("pages"), list):
        raise ValueError("维基百科响应缺少 query.pages 列表")
    mappings = [entry for field in ("normalized", "redirects")
                for entry in query.get(field, [])]
    if any(not isinstance(entry, dict) or not isinstance(entry.get("from"), str)
           or not isinstance(entry.get("to"), str) for entry in mappings):
        raise ValueError("条目名映射格式错误")
    aliases = {entry["from"]: entry["to"] for entry in mappings}
    if any(not isinstance(page, dict) or not isinstance(page.get("title"), str)
           for page in query["pages"]):
        raise ValueError("维基百科页面缺少有效 title")
    pages_by_title = {page["title"]: page for page in query["pages"]}
    interwiki = {
        entry.get("title")
        for entry in query.get("interwiki", [])
        if isinstance(entry, dict)
    }
    return {
        title: _page_result(
            title, _resolve_title(title, aliases), pages_by_title, interwiki
        )
        for title in batch
    }


def _page_result(
    requested: str, resolved: str, pages: dict[str, dict[str, Any]],
    interwiki: set[str] | None = None,
) -> KowikiPage:
    """生成原始条目名对应的页面结果。

    Notes
    -----
    形如 `S: 제목` 的条目名会被 MediaWiki 解析成 interwiki 前缀（`s:` 指向
    维基文库），这类条目不出现在 `query.pages` 而落在 `query.interwiki`，
    按"条目不存在"处理。其余找不到的条目同样按不存在处理并记 WARNING，
    避免单个异常条目名中断整批抓取。
    """
    if resolved not in pages:
        if interwiki and (resolved in interwiki or requested in interwiki):
            logger.warning("条目名被解析为 interwiki 链接，跳过: %s", requested)
        else:
            logger.warning("维基百科响应遗漏条目: %s -> %s", requested, resolved)
        return KowikiPage(requested, None, "", None, True)
    page = pages[resolved]
    if page.get("invalid"):
        raise ValueError(f"无效条目 {requested}: {page.get('invalidreason', '')}")
    missing = page.get("missing") is True
    extract = page.get("extract") or ""
    thumbnail = page.get("thumbnail") or {}
    if not isinstance(extract, str) or not isinstance(thumbnail, dict):
        raise ValueError(f"条目内容格式错误: {requested}")
    source = thumbnail.get("source") or None
    if source is not None and not isinstance(source, str):
        raise ValueError(f"海报 URL 格式错误: {requested}")
    return KowikiPage(requested, resolved, "" if missing else extract,
                      None if missing else source, missing)


def _remove_file(path: Path) -> None:
    """删除缓存或下载残留文件并记录清理失败。"""
    try:
        path.unlink(missing_ok=True)
    except OSError as error:
        logger.warning("删除文件失败 %s: %s", path, error)


def _write_cache(path: Path, payload: dict[str, Any]) -> None:
    """将单批 JSON 写入独立中间文件并原子替换。"""
    partial = path.with_name(f".{path.name}.{uuid4().hex}.part")
    try:
        partial.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        partial.replace(path)
    finally:
        _remove_file(partial)


async def _fetch_batch(
    batch: Sequence[str], client: httpx.AsyncClient, cache_dir: Path,
    fetch: dict[str, Any],
) -> dict[str, KowikiPage]:
    """读取批次缓存或请求页面，并缓存完整 API 响应。"""
    params = _query_params(batch, fetch)
    identity = json.dumps({"endpoint": fetch["kowiki_endpoint"], "params": params},
                          ensure_ascii=False, sort_keys=True).encode("utf-8")
    batch_key = hashlib.sha1(identity).hexdigest()[:_CACHE_KEY_LENGTH]
    cache_path = cache_dir / f"{batch_key}.json"
    if cache_path.exists():
        try:
            pages = _parse_pages(json.loads(cache_path.read_text(encoding="utf-8")), batch)
            logger.info("韩维缓存命中 %s（%d 个条目）", batch_key, len(batch))
            return pages
        except (OSError, ValueError, TypeError) as error:
            logger.warning("韩维缓存无效 %s，重新请求: %s", cache_path, error)
            _remove_file(cache_path)
    response = await _request(client, str(fetch["kowiki_endpoint"]), fetch, params=params)
    payload = response.json()
    pages = _parse_pages(payload, batch)
    _write_cache(cache_path, payload)
    return pages


def _report_progress(
    label: str, completed: int, total: int, progress: Callable[[int, int], None] | None,
) -> None:
    """记录已完成条目数并调用进度回调。"""
    logger.info("%s进度: %d/%d", label, completed, total)
    if progress is not None:
        progress(completed, total)


async def fetch_kowiki_pages(
    article_titles: Sequence[str], config: dict[str, Any], *,
    progress: Callable[[int, int], None] | None = None,
) -> dict[str, KowikiPage]:
    """按条目名批量取简介与海报 URL，返回原始条目名对应的页面。

    Parameters
    ----------
    article_titles : Sequence[str]
        韩语维基百科条目名。
    config : dict[str, Any]
        `load_config()` 返回的配置。
    progress : Callable[[int, int], None], optional
        接收已完成和总条目数，均按去重后的条目计算。

    Returns
    -------
    dict[str, KowikiPage]
        以请求原名为键的页面，缺失简介为空字符串。

    Notes
    -----
    批次按查询参数及端点的 SHA-1 前 16 位缓存。初次请求失败后最多
    重试 max_retries 次。批次失败会记录日志并抛出异常；已成功的缓存保留。
    """
    titles = _validate_titles(article_titles)
    if not titles:
        _report_progress("韩维", 0, 0, progress)
        return {}
    fetch = config["fetch"]
    batch_size = int(fetch["kowiki_batch_size"])
    concurrency = int(fetch["kowiki_max_concurrency"])
    if batch_size <= 0 or concurrency <= 0:
        raise ValueError("韩维批大小和并发数必须大于零")
    cache_dir = Path(config["paths"]["cache_dir"]) / "kowiki"
    cache_dir.mkdir(parents=True, exist_ok=True)
    semaphore = asyncio.Semaphore(concurrency)
    async with httpx.AsyncClient(headers={"User-Agent": fetch["user_agent"]},
                                 timeout=fetch["request_timeout_s"], follow_redirects=True) as client:
        return await _fetch_all(titles, batch_size, client, cache_dir, fetch, semaphore, progress)


async def _fetch_all(
    titles: Sequence[str], batch_size: int, client: httpx.AsyncClient,
    cache_dir: Path, fetch: dict[str, Any], semaphore: asyncio.Semaphore,
    progress: Callable[[int, int], None] | None,
) -> dict[str, KowikiPage]:
    """并发执行批次并按请求顺序汇总。"""
    completed = 0

    async def run_batch(batch: Sequence[str]) -> dict[str, KowikiPage]:
        nonlocal completed
        async with semaphore:
            try:
                pages = await _fetch_batch(batch, client, cache_dir, fetch)
            except (httpx.HTTPError, OSError, ValueError, TypeError) as error:
                logger.warning("韩维批次失败 %s: %s", batch, error)
                raise
            completed += len(batch)
            _report_progress("韩维", completed, len(titles), progress)
            return pages

    batches = await asyncio.gather(*(run_batch(titles[start:start + batch_size])
                                    for start in range(0, len(titles), batch_size)),
                                   return_exceptions=True)
    for batch in batches:
        if isinstance(batch, BaseException):
            raise batch
    return {title: page for batch in batches for title, page in batch.items()}


def _image_size(path: Path) -> tuple[int, int]:
    """验证图片可解码且宽高为正，返回尺寸。"""
    with Image.open(path) as image:
        width, height = image.size
        image.verify()
    if width <= 0 or height <= 0:
        raise ValueError("图片宽高必须大于零")
    with Image.open(path) as image:
        image.load()
    return width, height


def _save_jpeg(content: bytes, target: Path, quality: int) -> tuple[int, int]:
    """将源图片转成 RGB JPEG，验证落盘文件后原子替换。"""
    partial = target.with_name(f".{target.name}.{uuid4().hex}.part")
    try:
        with Image.open(io.BytesIO(content)) as source:
            source.verify()
        with Image.open(io.BytesIO(content)) as source:
            with source.convert("RGB") as converted:
                converted.save(partial, format="JPEG", quality=quality)
        dimensions = _image_size(partial)
        partial.replace(target)
        return dimensions
    finally:
        _remove_file(partial)


async def _download_poster(
    key: str, url: str, dest_dir: Path, client: httpx.AsyncClient, fetch: dict[str, Any],
    pace: Callable[[], Awaitable[None]] | None = None,
) -> PosterResult:
    """复用已验证的海报，或下载转换后返回尺寸及错误。

    `pace` 只在确定要发起网络请求时才 await，命中本地缓存的海报不占用节流配额。
    """
    target = dest_dir / f"{key}.jpg"
    if target.exists():
        try:
            width, height = await asyncio.to_thread(_image_size, target)
            logger.info("海报已验证，跳过下载: %s", target)
            return PosterResult(key, target, width, height, None)
        except _IMAGE_ERRORS as error:
            logger.warning("已有海报无效 %s，重新下载: %s", target, error)
            _remove_file(target)
    try:
        if pace is not None:
            await pace()
        response = await _request(client, url, fetch)
        width, height = await asyncio.to_thread(
            _save_jpeg, response.content, target, int(fetch["poster_jpeg_quality"])
        )
        return PosterResult(key, target, width, height, None)
    except (httpx.HTTPError, *_IMAGE_ERRORS) as error:
        _remove_file(target)
        message = f"{type(error).__name__}: {error}"
        logger.warning("海报下载失败 %s (%s): %s", key, url, message)
        return PosterResult(key, None, None, None, message)


async def download_posters(
    jobs: Sequence[tuple[str, str]], dest_dir: Path, config: dict[str, Any], *,
    progress: Callable[[int, int], None] | None = None,
) -> dict[str, PosterResult]:
    """并发下载海报到 dest_dir/{key}.jpg，返回每个标识对应的结果。

    Parameters
    ----------
    jobs : Sequence[tuple[str, str]]
        文件标识与海报 HTTP URL 的配对序列。
    dest_dir : Path
        海报输出目录。
    config : dict[str, Any]
        `load_config()` 返回的配置。
    progress : Callable[[int, int], None], optional
        接收已完成和总任务数，失败也计入完成数，完全相同的任务去重。

    Returns
    -------
    dict[str, PosterResult]
        以 key 为键；失败时路径和宽高为 None，error 包含原因。

    Notes
    -----
    已存在且通过解码、尺寸校验的图片跳过下载。新海报以 RGB JPEG、
    quality=88 保存并验证。429、5xx 和网络错误使用配置的指数退避重试。
    """
    unique_jobs = _validate_jobs(jobs)
    if not unique_jobs:
        _report_progress("海报", 0, 0, progress)
        return {}
    fetch = config["fetch"]
    concurrency = int(fetch["poster_max_concurrency"])
    if concurrency <= 0:
        raise ValueError("海报并发数必须大于零")
    dest_dir = Path(dest_dir)
    dest_dir.mkdir(parents=True, exist_ok=True)
    semaphore = asyncio.Semaphore(concurrency)
    async with httpx.AsyncClient(headers={"User-Agent": fetch["user_agent"]},
                                 timeout=fetch["request_timeout_s"], follow_redirects=True) as client:
        return await _download_all(unique_jobs, dest_dir, client, fetch, semaphore, progress)


async def _download_all(
    jobs: Sequence[tuple[str, str]], dest_dir: Path, client: httpx.AsyncClient,
    fetch: dict[str, Any], semaphore: asyncio.Semaphore,
    progress: Callable[[int, int], None] | None,
) -> dict[str, PosterResult]:
    """在信号量与最小请求间隔约束下执行海报任务并汇报完成数。

    `upload.wikimedia.org` 对匿名批量下载限流严格，仅靠并发上限仍会持续触发 429。
    这里额外用一把锁把相邻两次请求的起始时刻拉开 `poster_request_delay_s` 秒，
    使请求速率稳定在阈值之下，而不是反复撞限流再靠退避恢复。
    """
    completed = 0
    min_interval = float(fetch["poster_request_delay_s"])
    pace_lock = asyncio.Lock()
    next_slot = 0.0

    async def acquire_slot() -> None:
        nonlocal next_slot
        async with pace_lock:
            now = asyncio.get_running_loop().time()
            wait_for = max(0.0, next_slot - now)
            next_slot = max(now, next_slot) + min_interval
        if wait_for > 0:
            await asyncio.sleep(wait_for)

    async def run_job(key: str, url: str) -> PosterResult:
        nonlocal completed
        async with semaphore:
            result = await _download_poster(
                key, url, dest_dir, client, fetch, pace=acquire_slot
            )
            completed += 1
            _report_progress("海报", completed, len(jobs), progress)
            return result

    results = await asyncio.gather(*(run_job(key, url) for key, url in jobs))
    return {result.key: result for result in results}
