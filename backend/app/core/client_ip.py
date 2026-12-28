from __future__ import annotations

import ipaddress
from typing import Iterable

from fastapi import Request

from app.core.config import get_settings

IPNetwork = ipaddress.IPv4Network | ipaddress.IPv6Network
IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address


def _parse_networks(raw: str) -> tuple[IPNetwork, ...]:
    nets: list[IPNetwork] = []
    for part in raw.split(","):
        s = part.strip()
        if not s:
            continue
        try:
            nets.append(ipaddress.ip_network(s, strict=False))
        except ValueError:
            continue
    return tuple(nets)


def _parse_ip(raw: str | None) -> IPAddress | None:
    if not raw:
        return None
    s = raw.strip()
    if not s:
        return None
    try:
        return ipaddress.ip_address(s)
    except ValueError:
        return None


def _is_trusted(ip: IPAddress, networks: Iterable[IPNetwork]) -> bool:
    return any(ip in net for net in networks)


def extract_client_ip(request: Request | None, *, trusted_cidrs: str | None = None) -> str | None:
    """Lấy IP thật của client khi đi qua nginx, không tin header do client tự đặt.

    - Nếu kết nối TCP trực tiếp (`request.client.host`) không nằm trong `trusted_cidrs`:
      bỏ qua toàn bộ X-Real-IP / X-Forwarded-For, trả IP trực tiếp (hoặc None nếu không phải IP).
    - Nếu đến từ proxy tin cậy (nginx):
      1) X-Real-IP do nginx ghi đè bằng `$remote_addr` -> dùng nếu là IP công khai/không tin cậy.
      2) Nếu X-Real-IP vẫn là proxy tin cậy (vd có Caddy/LB đứng trước nginx), duyệt
         X-Forwarded-For từ PHẢI sang TRÁI, bỏ qua các hop tin cậy để tránh giả mạo ở đầu chuỗi.
      3) Nếu mọi hop đều thuộc mạng nội bộ/tin cậy (vd test qua Docker bridge), trả X-Real-IP hoặc IP peer.
    """
    if request is None or request.client is None:
        return None
    peer = _parse_ip(request.client.host)
    if peer is None:
        return None

    raw_cidrs = get_settings().trusted_proxy_cidrs if trusted_cidrs is None else trusted_cidrs
    trusted = _parse_networks(raw_cidrs)
    if not trusted or not _is_trusted(peer, trusted):
        return str(peer)

    real_ip = _parse_ip(request.headers.get("x-real-ip"))
    if real_ip is not None and not _is_trusted(real_ip, trusted):
        return str(real_ip)

    xff = request.headers.get("x-forwarded-for") or ""
    if xff:
        for part in reversed(xff.split(",")):
            hop = _parse_ip(part)
            if hop is None:
                break
            if not _is_trusted(hop, trusted):
                return str(hop)

    return str(real_ip or peer)
