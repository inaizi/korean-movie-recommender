# src/data/wikidata_client.py
"""按 IMDb ID 分批查询 Wikidata 韩语电影元数据，支持缓存、重试和超时二分。"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import math
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from decimal import Decimal, InvalidOperation
from http import HTTPStatus
from pathlib import Path
from typing import Any
from urllib.parse import unquote

import httpx

logger = logging.getLogger(__name__)

_CACHE_KEY_LENGTH = 16
_IMDB_PATTERN = re.compile(r"tt[0-9]+")
_QUERY = """SELECT ?imdb ?item ?koLabel ?koArticle ?duration ?pubdate
       (GROUP_CONCAT(DISTINCT ?dirLabel; separator="|") AS ?directors)
       (GROUP_CONCAT(DISTINCT ?castLabel; separator="|") AS ?cast)
WHERE {
  VALUES ?imdb { __IMDB_VALUES__ }
  ?item wdt:P345 ?imdb .
  OPTIONAL { ?item rdfs:label ?koLabel . FILTER(LANG(?koLabel) = "ko") }
  OPTIONAL { ?koArticle schema:about ?item ; schema:isPartOf <https://ko.wikipedia.org/> . }
  OPTIONAL { ?item wdt:P2047 ?duration . }
  OPTIONAL { ?item wdt:P577 ?pubdate . }
  OPTIONAL { ?item wdt:P57 ?dir . ?dir rdfs:label ?dirLabel . FILTER(LANG(?dirLabel) = "ko") }
  OPTIONAL { ?item wdt:P161 ?castM . ?castM rdfs:label ?castLabel . FILTER(LANG(?castLabel) = "ko") }
}
GROUP BY ?imdb ?item ?koLabel ?koArticle ?duration ?pubdate
"""

_Bindings = list[dict[str, Any]]


@dataclass(frozen=True)
class WikidataRecord:
    """一部电影的 Wikidata 元数据；缺失字段保留为 None 或空元组。"""

    imdb_id: str
    wikidata_id: str | None
    ko_title: str | None
    ko_article: str | None
    runtime_minutes: int | None
    release_year: int | None
    directors: tuple[str, ...]
    cast: tuple[str, ...]


def _validate_inputs(imdb_ids: Sequence[str], settings: dict[str, Any]) -> None:
    """校验 IMDb ID 和抓取配置。"""
    if isinstance(imdb_ids, (str, bytes)) or any(
        not isinstance(imdb_id, str) or not _IMDB_PATTERN.fullmatch(imdb_id)
        for imdb_id in imdb_ids
    ):
        raise ValueError("imdb_ids 必须是由 tt 加数字组成的 IMDb ID 序列")
    positive_keys = ("wikidata_batch_size", "wikidata_max_concurrency")
    for key in (*positive_keys, "max_retries", "max_directors", "max_cast"):
        value = settings[key]
        minimum = 1 if key in positive_keys else 0
        if type(value) is not int or value < minimum:
            raise ValueError(f"fetch.{key} 必须是大于等于 {minimum} 的整数")
    for key in ("request_timeout_s", "retry_backoff_base_s"):
        value = settings[key]
        if (isinstance(value, bool) or not isinstance(value, (int, float))
                or not math.isfinite(value) or value <= 0):
            raise ValueError(f"fetch.{key} 必须是有限正数")
    for key in ("wikidata_endpoint", "user_agent"):
        if not isinstance(settings[key], str) or not settings[key].strip():
            raise ValueError(f"fetch.{key} 必须是非空字符串")


def _extract_bindings(payload: Any) -> _Bindings:
    """校验 SPARQL JSON 的结果结构和绑定值。"""
    if not isinstance(payload, dict) or not isinstance(payload.get("results"), dict):
        raise ValueError("Wikidata 响应缺少 results 对象")
    bindings = payload["results"].get("bindings")
    if not isinstance(bindings, list):
        raise ValueError("Wikidata 响应缺少 bindings 数组")
    for binding in bindings:
        if not isinstance(binding, dict) or "imdb" not in binding:
            raise ValueError("Wikidata 结果行缺少 IMDb ID")
        if any(not isinstance(value, dict) or not isinstance(value.get("value"), str)
               for value in binding.values()):
            raise ValueError("Wikidata 绑定值必须是字符串")
        if not _IMDB_PATTERN.fullmatch(binding["imdb"]["value"]):
            raise ValueError("Wikidata 结果包含无效 IMDb ID")
    return bindings


def _read_cache(cache_path: Path) -> _Bindings | None:
    """读取并校验已有批次缓存。"""
    if not cache_path.exists():
        return None
    try:
        with cache_path.open("r", encoding="utf-8") as handle:
            bindings = _extract_bindings(json.load(handle))
    except (OSError, ValueError) as error:
        logger.warning("Wikidata 缓存不可读，重新请求 %s: %s", cache_path.name, error)
        return None
    logger.info("Wikidata 缓存命中: %s（%d 行，无网络请求）", cache_path.name, len(bindings))
    return bindings


def _write_cache(cache_path: Path, bindings: _Bindings) -> None:
    """以 UTF-8 写入批次结果，并原子替换缓存文件。"""
    partial = cache_path.with_suffix(".json.part")
    try:
        with partial.open("w", encoding="utf-8") as handle:
            json.dump({"results": {"bindings": bindings}}, handle, ensure_ascii=False)
        partial.replace(cache_path)
    except OSError as error:
        logger.warning("Wikidata 缓存写入失败 %s: %s", cache_path.name, error)
        raise


def _value(binding: dict[str, Any], key: str) -> str | None:
    """取绑定中的非空字符串。"""
    return binding.get(key, {}).get("value", "").strip() or None


def _parse_number(value: str | None, *, year: bool = False) -> int | None:
    """把分钟数或 ISO 日期年份转换为整数。"""
    if value is None:
        return None
    try:
        if year:
            match = re.match(r"^([+-]?[0-9]+)-[0-9]+-[0-9]+(?:T|$)", value)
            if match is None:
                raise ValueError("不是 ISO 日期")
            return int(match.group(1))
        number = Decimal(value)
        if not number.is_finite() or number < 0:
            raise ValueError("分钟数必须是有限非负数")
        return int(number)
    except (ValueError, InvalidOperation, OverflowError) as error:
        logger.warning("Wikidata %s解析失败 %r: %s", "年份" if year else "时长", value, error)
        return None


def _names(value: str | None) -> tuple[str, ...]:
    """拆分并去重韩语人名，保留首次出现的顺序。"""
    return tuple(dict.fromkeys(name.strip() for name in (value or "").split("|")
                               if name.strip()))


def _record_from_binding(binding: dict[str, Any]) -> WikidataRecord:
    """把一行 SPARQL 结果转换为电影记录。"""
    item = _value(binding, "item")
    article = _value(binding, "koArticle")
    return WikidataRecord(
        imdb_id=binding["imdb"]["value"],
        wikidata_id=item.rsplit("/", 1)[-1] if item else None,
        ko_title=_value(binding, "koLabel"),
        ko_article=unquote(article).rsplit("/", 1)[-1].replace("_", " ") if article else None,
        runtime_minutes=_parse_number(_value(binding, "duration")),
        release_year=_parse_number(_value(binding, "pubdate"), year=True),
        directors=_names(_value(binding, "directors")),
        cast=_names(_value(binding, "cast")),
    )


def _merge_record(
    existing: WikidataRecord, incoming: WikidataRecord, settings: dict[str, Any],
) -> WikidataRecord:
    """合并非空字段、最早年份和去重后的导演及演员。"""
    years = tuple(year for year in (existing.release_year, incoming.release_year)
                  if year is not None)
    return replace(
        existing,
        wikidata_id=existing.wikidata_id or incoming.wikidata_id,
        ko_title=existing.ko_title or incoming.ko_title,
        ko_article=existing.ko_article or incoming.ko_article,
        runtime_minutes=(existing.runtime_minutes if existing.runtime_minutes is not None
                         else incoming.runtime_minutes),
        release_year=min(years) if years else None,
        directors=tuple(dict.fromkeys(existing.directors + incoming.directors))[
            :settings["max_directors"]],
        cast=tuple(dict.fromkeys(existing.cast + incoming.cast))[:settings["max_cast"]],
    )


def _parse_records(
    bindings: _Bindings, imdb_ids: Sequence[str], settings: dict[str, Any],
) -> dict[str, WikidataRecord]:
    """按 IMDb ID 合并结果，保留缺少韩语标签的记录。"""
    requested = frozenset(imdb_ids)
    records: dict[str, WikidataRecord] = {}
    for binding in bindings:
        if binding["imdb"]["value"] not in requested:
            continue
        incoming = _record_from_binding(binding)
        existing = records.get(incoming.imdb_id, incoming)
        records = {**records, incoming.imdb_id: _merge_record(existing, incoming, settings)}
    return records


@dataclass(frozen=True)
class _BatchFetcher:
    """共享 HTTP 客户端、并发信号量和批次缓存目录。"""

    client: httpx.AsyncClient
    semaphore: asyncio.Semaphore
    settings: dict[str, Any]
    cache_dir: Path

    async def fetch(self, imdb_ids: Sequence[str]) -> tuple[_Bindings, bool]:
        """获取批次绑定及完整状态，仅缓存完整结果。"""
        batch_key = hashlib.sha1("".join(sorted(imdb_ids)).encode("utf-8")).hexdigest()[
            :_CACHE_KEY_LENGTH]
        cache_path = self.cache_dir / f"{batch_key}.json"
        cached = _read_cache(cache_path)
        if cached is not None:
            return cached, True
        bindings, complete = await self._request(imdb_ids, batch_key)
        if complete:
            _write_cache(cache_path, bindings)
        return bindings, complete

    async def _request(self, imdb_ids: Sequence[str], batch_key: str) -> tuple[_Bindings, bool]:
        """执行 GET 请求、指数退避和 WDQS 超时二分。"""
        query = _QUERY.replace("__IMDB_VALUES__", " ".join(json.dumps(imdb) for imdb in imdb_ids))
        for attempt in range(self.settings["max_retries"] + 1):
            try:
                async with self.semaphore:
                    logger.info("Wikidata GET 批次 %s（%d 个 ID，第 %d 次请求）",
                                batch_key, len(imdb_ids), attempt + 1)
                    response = await self.client.get(
                        self.settings["wikidata_endpoint"], params={"query": query, "format": "json"},
                        headers={"User-Agent": self.settings["user_agent"],
                                 "Accept": "application/sparql-results+json"},
                        timeout=self.settings["request_timeout_s"],
                    )
                if (response.status_code == HTTPStatus.INTERNAL_SERVER_ERROR
                        and "TimeoutException" in response.text and len(imdb_ids) > 1):
                    logger.warning("Wikidata 批次 %s 超时，二分 %d 个 ID", batch_key, len(imdb_ids))
                    await asyncio.sleep(self.settings["retry_backoff_base_s"] ** attempt)
                    return await self._split(imdb_ids)
                response.raise_for_status()
                return _extract_bindings(response.json()), True
            except httpx.HTTPStatusError as error:
                status = error.response.status_code
                if status != HTTPStatus.TOO_MANY_REQUESTS and not error.response.is_server_error:
                    logger.warning("放弃 Wikidata 批次 %s（%d 个 ID）: HTTP %d",
                                   batch_key, len(imdb_ids), status)
                    return [], False
                reason = f"HTTP {status}"
            except (httpx.RequestError, ValueError) as error:
                reason = f"{type(error).__name__}: {error}"
            if attempt == self.settings["max_retries"]:
                logger.warning("放弃 Wikidata 批次 %s（%d 个 ID）: %s", batch_key, len(imdb_ids), reason)
                return [], False
            delay = self.settings["retry_backoff_base_s"] ** attempt
            logger.warning("Wikidata 批次 %s 请求失败: %s；%s 秒后重试", batch_key, reason, delay)
            await asyncio.sleep(delay)
        raise RuntimeError("Wikidata 重试配置无效")

    async def _split(self, imdb_ids: Sequence[str]) -> tuple[_Bindings, bool]:
        """递归抓取两个子批，保留成功子批的缓存。"""
        midpoint = len(imdb_ids) // 2
        async with asyncio.TaskGroup() as group:
            left = group.create_task(self.fetch(imdb_ids[:midpoint]))
            right = group.create_task(self.fetch(imdb_ids[midpoint:]))
        results = (left.result(), right.result())
        return ([binding for bindings, _ in results for binding in bindings],
                all(complete for _, complete in results))


async def _collect_batches(
    fetcher: _BatchFetcher, batches: Sequence[Sequence[str]],
    progress: Callable[[int, int], None] | None,
) -> dict[str, WikidataRecord]:
    """收集原始批次结果，逐批记录进度并调用回调。"""
    records: dict[str, WikidataRecord] = {}
    imdb_ids = tuple(imdb_id for batch in batches for imdb_id in batch)
    async with asyncio.TaskGroup() as group:
        tasks = tuple(group.create_task(fetcher.fetch(batch)) for batch in batches)
        for completed, task in enumerate(asyncio.as_completed(tasks), start=1):
            bindings, _ = await task
            records = {**records, **_parse_records(bindings, imdb_ids, fetcher.settings)}
            logger.info("Wikidata 进度 %d/%d 批，累计命中 %d 部", completed, len(batches), len(records))
            if progress is not None:
                progress(completed, len(batches))
    return records


async def fetch_wikidata_records(
    imdb_ids: Sequence[str],
    config: dict[str, Any],
    *,
    progress: Callable[[int, int], None] | None = None,
) -> dict[str, WikidataRecord]:
    """按 IMDb ID 批量取 Wikidata 韩语元数据，返回 {imdb_id: record}。

    Parameters
    ----------
    imdb_ids : Sequence[str]
        IMDb ID 序列；重复 ID 合并处理。
    config : dict[str, Any]
        `load_config()` 的返回值，包含 paths 和 fetch 配置。
    progress : Callable[[int, int], None], optional
        每完成一个原始批次调用，参数为已完成批数和总批数，含缓存及失败批次。

    Returns
    -------
    dict[str, WikidataRecord]
        查询命中的电影记录；缺少韩语标签的记录仍保留。

    Notes
    -----
    首次请求后最多重试 max_retries 次，退避指数 attempt 从零开始。
    WDQS TimeoutException 触发二分，子批单独重试；进度总数不随二分变化。
    失败请求不缓存；完整的空结果可缓存。回调异常和缓存写入异常向调用方传播。
    """
    settings = config["fetch"]
    _validate_inputs(imdb_ids, settings)
    unique_ids = tuple(dict.fromkeys(imdb_ids))
    batch_size = settings["wikidata_batch_size"]
    batches = tuple(unique_ids[start:start + batch_size] for start in range(0, len(unique_ids), batch_size))
    if not batches:
        return {}
    cache_dir = Path(config["paths"]["cache_dir"]) / "wikidata"
    cache_dir.mkdir(parents=True, exist_ok=True)
    async with httpx.AsyncClient() as client:
        fetcher = _BatchFetcher(client, asyncio.Semaphore(settings["wikidata_max_concurrency"]), settings, cache_dir)
        return await _collect_batches(fetcher, batches, progress)
