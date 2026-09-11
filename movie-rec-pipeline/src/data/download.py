# src/data/download.py
"""MovieLens ml-32m 数据集下载与解压。

`files.grouplens.org` 的 TLS 证书已于 2026-08-28 过期，标准 PKI 校验无法通过。
本模块用两道独立检查替代过期校验：

1. 握手后比对叶证书的 SHA-256 指纹与 `config.yaml` 中钉住的值；
2. 归档落盘后比对 MD5 与 GroupLens 发布的值。

任一不匹配即中止并删除残留文件。下载支持断点续传，已完成的解压结果会被复用。
"""

from __future__ import annotations

import hashlib
import logging
import socket
import ssl
import zipfile
from pathlib import Path
from typing import Any

import httpx

logger = logging.getLogger(__name__)

_CHUNK_BYTES = 1 << 20
_REQUIRED_FILES = ("ratings.csv", "movies.csv", "links.csv")


class IntegrityError(RuntimeError):
    """证书指纹或归档校验和不匹配。"""


def fetch_leaf_cert_fingerprint(host: str, port: int = 443, timeout: float = 30.0) -> str:
    """建立一次 TLS 握手，返回叶证书的 SHA-256 十六进制指纹。

    校验被显式关闭，因为目标站点的证书已过期；指纹比对在调用方完成。
    """
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE
    with socket.create_connection((host, port), timeout=timeout) as raw:
        with context.wrap_socket(raw, server_hostname=host) as tls:
            der = tls.getpeercert(binary_form=True)
    if der is None:
        raise IntegrityError(f"{host} 未返回证书")
    return hashlib.sha256(der).hexdigest()


def verify_pinned_certificate(config: dict[str, Any]) -> None:
    """比对目标主机当前叶证书指纹与配置中钉住的值。"""
    integrity = config["download_integrity"]
    host = integrity["host"]
    expected = integrity["cert_sha256"].lower()
    actual = fetch_leaf_cert_fingerprint(host).lower()
    if actual != expected:
        raise IntegrityError(
            f"{host} 证书指纹不匹配。\n  期望: {expected}\n  实际: {actual}\n"
            "证书可能已轮换。请人工核对签发方后更新 config.yaml 的 cert_sha256。"
        )
    logger.info("证书指纹匹配: %s", host)


def file_md5(path: Path, chunk_bytes: int = _CHUNK_BYTES) -> str:
    """流式计算文件 MD5。"""
    digest = hashlib.md5()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(chunk_bytes), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _stream_once(
    client: httpx.Client, url: str, partial: Path, expected_bytes: int
) -> int:
    """尝试一次（续传）下载，返回 `partial` 的当前字节数。

    服务器忽略 `Range` 而返回 200 时，从头重写文件，避免把完整响应追加到残片上。
    """
    resume_from = partial.stat().st_size if partial.exists() else 0
    if resume_from >= expected_bytes:
        partial.unlink(missing_ok=True)
        resume_from = 0

    headers = {"Range": f"bytes={resume_from}-"} if resume_from else {}
    with client.stream("GET", url, headers=headers) as response:
        response.raise_for_status()
        if resume_from and response.status_code != httpx.codes.PARTIAL_CONTENT:
            logger.warning("服务器未接受 Range（%d），从头下载", response.status_code)
            resume_from = 0
        mode = "ab" if resume_from else "wb"
        written = resume_from
        with partial.open(mode) as handle:
            for chunk in response.iter_bytes(_CHUNK_BYTES):
                handle.write(chunk)
                written += len(chunk)
            handle.flush()
    return written


def _download_archive(
    url: str, target: Path, expected_bytes: int, timeout: float, max_retries: int
) -> None:
    """带断点续传与重试的流式下载，写入 `target.part` 后原子改名。

    对端在传输中途断开是该站点的常见故障，因此每次失败后按已落盘字节数续传，
    而不是从头重来。
    """
    partial = target.with_suffix(target.suffix + ".part")
    logger.info("下载 %s（共 %d 字节）", url, expected_bytes)

    # verify=False 是必需的（证书已过期），完整性由指纹与 MD5 两道检查保证。
    with httpx.Client(verify=False, timeout=timeout, follow_redirects=True) as client:
        for attempt in range(1, max_retries + 1):
            try:
                written = _stream_once(client, url, partial, expected_bytes)
            except (httpx.HTTPError, OSError) as error:
                have = partial.stat().st_size if partial.exists() else 0
                logger.warning(
                    "第 %d/%d 次下载中断（已获 %d/%d 字节）：%s",
                    attempt, max_retries, have, expected_bytes, error,
                )
                if attempt == max_retries:
                    raise
                continue

            if written == expected_bytes:
                partial.replace(target)
                return
            logger.warning(
                "第 %d/%d 次下载不完整（%d/%d 字节），续传",
                attempt, max_retries, written, expected_bytes,
            )

    raise IntegrityError(
        f"下载重试 {max_retries} 次仍不完整：期望 {expected_bytes} 字节"
    )


def _extract_archive(archive: Path, dest_dir: Path) -> None:
    """解压归档到 `dest_dir` 的父目录，使数据落在 `dest_dir` 下。"""
    with zipfile.ZipFile(archive) as zf:
        names = zf.namelist()
        if any(name.startswith("/") or ".." in Path(name).parts for name in names):
            raise IntegrityError("归档包含越界路径，拒绝解压")
        zf.extractall(dest_dir.parent)


def ensure_dataset(config: dict[str, Any], force: bool = False) -> Path:
    """确保 ml-32m 数据集就位，返回数据目录。

    幂等：三个关键 csv 都存在时直接返回；归档已存在且 MD5 正确时跳过下载。

    Parameters
    ----------
    config : dict
        `load_config()` 的返回值。
    force : bool
        为 True 时忽略已有产物，重新下载并解压。

    Returns
    -------
    Path
        `ml-32m` 数据目录。
    """
    integrity = config["download_integrity"]
    dataset_dir: Path = Path(config["paths"]["movielens_dir"])
    archive = dataset_dir.parent / "ml-32m.zip"
    dataset_dir.parent.mkdir(parents=True, exist_ok=True)

    if not force and all((dataset_dir / name).exists() for name in _REQUIRED_FILES):
        logger.info("数据集已就位: %s", dataset_dir)
        return dataset_dir

    need_download = force or not archive.exists()
    if not need_download:
        logger.info("发现已有归档，校验 MD5")
        if file_md5(archive) != integrity["archive_md5"]:
            logger.warning("已有归档 MD5 不符，重新下载")
            archive.unlink()
            need_download = True

    if need_download:
        verify_pinned_certificate(config)
        _download_archive(
            url=config["paths"]["movielens_url"],
            target=archive,
            expected_bytes=int(integrity["archive_bytes"]),
            timeout=float(config["fetch"]["request_timeout_s"]),
            max_retries=int(config["fetch"]["max_retries"]),
        )
        actual_md5 = file_md5(archive)
        if actual_md5 != integrity["archive_md5"]:
            archive.unlink()
            raise IntegrityError(
                f"归档 MD5 不匹配。\n  期望: {integrity['archive_md5']}\n  实际: {actual_md5}"
            )
        logger.info("归档 MD5 匹配")

    _extract_archive(archive, dataset_dir)
    missing = [name for name in _REQUIRED_FILES if not (dataset_dir / name).exists()]
    if missing:
        raise IntegrityError(f"解压后缺少文件: {missing}")
    logger.info("数据集就绪: %s", dataset_dir)
    return dataset_dir
