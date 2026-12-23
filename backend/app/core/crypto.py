from __future__ import annotations

import base64
import hashlib
import os
import secrets
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import cbor2
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature, encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import get_settings

PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _derive_32_byte_key(raw: str, label: str) -> bytes:
    """Rút khóa 32 byte từ biến môi trường (hex hoặc chuỗi bất kỳ)."""
    settings = get_settings()
    source = raw.strip() if raw and raw.strip() else f"{settings.jwt_secret_key}:{label}"
    return hashlib.sha256(source.encode("utf-8")).digest()


def parse_public_key_bytes(public_key_str: str) -> bytes:
    """Nhận PEM hoặc base64 SPKI DER từ client (khớp định dạng Android Keystore / packages/tb-keystore)."""
    text = (public_key_str or "").strip()
    if not text:
        raise ValueError("Thiếu khóa công khai.")
    if "BEGIN PUBLIC KEY" in text:
        key = serialization.load_pem_public_key(text.encode("utf-8"))
    else:
        raw = base64.b64decode(text, validate=True)
        key = serialization.load_der_public_key(raw)
    if not isinstance(key, ec.EllipticCurvePublicKey):
        raise ValueError("Khóa công khai phải là ECDSA P-256.")
    if not isinstance(key.curve, ec.SECP256R1):
        raise ValueError("Đường cong khóa phải là SECP256R1 (P-256).")
    return key.public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )


def hash_public_key(public_key_der: bytes) -> bytes:
    return hashlib.sha256(public_key_der).digest()


def derive_pairing_code(public_key_der: bytes) -> str:
    """Sinh mã 6 ký tự dễ đọc từ SHA-256 của khóa công khai."""
    length = get_settings().pairing_code_length
    digest = hashlib.sha256(public_key_der).digest()
    chars = [PAIRING_ALPHABET[b % len(PAIRING_ALPHABET)] for b in digest[:length]]
    return "".join(chars)


def verify_ecdsa_p256_signature(public_key_der: bytes, payload: str, signature_b64: str) -> bool:
    """Kiểm chữ ký SHA256withECDSA (DER base64) khớp Android Keystore / tb-keystore."""
    try:
        key = serialization.load_der_public_key(public_key_der)
        if not isinstance(key, ec.EllipticCurvePublicKey) or not isinstance(key.curve, ec.SECP256R1):
            return False
        sig_bytes = base64.b64decode(signature_b64.strip(), validate=True)
        key.verify(sig_bytes, payload.encode("utf-8"), ec.ECDSA(hashes.SHA256()))
        return True
    except (InvalidSignature, ValueError, TypeError):
        return False


def generate_hmac_key_b64() -> str:
    return base64.b64encode(secrets.token_bytes(32)).decode("ascii")


def encrypt_secret_key(plaintext_b64: str) -> bytes:
    """Mã hóa khóa HMAC riêng từng máy bằng AES-256-GCM trước khi lưu DB."""
    settings = get_settings()
    aes_key = _derive_32_byte_key(settings.hmac_enc_key, "hmac-enc")
    nonce = os.urandom(12)
    ciphertext = AESGCM(aes_key).encrypt(nonce, plaintext_b64.encode("utf-8"), None)
    return nonce + ciphertext


def decrypt_secret_key(blob: bytes) -> str:
    settings = get_settings()
    aes_key = _derive_32_byte_key(settings.hmac_enc_key, "hmac-enc")
    nonce, ciphertext = blob[:12], blob[12:]
    plaintext = AESGCM(aes_key).decrypt(nonce, ciphertext, None)
    return plaintext.decode("utf-8")


def get_cccd_hash_key_b64() -> str:
    settings = get_settings()
    raw = _derive_32_byte_key(settings.cccd_hash_key, "cccd-hash")
    return base64.b64encode(raw).decode("ascii")


def _load_cert_signing_key() -> ec.EllipticCurvePrivateKey:
    settings = get_settings()
    raw = (settings.device_cert_private_key or "").strip()
    if raw and "BEGIN" in raw:
        key = serialization.load_pem_private_key(raw.encode("utf-8"), password=None)
        if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
            raise RuntimeError("DEVICE_CERT_PRIVATE_KEY phải là ECDSA P-256 PEM.")
        return key
    # Hỗ trợ seed ngẫu nhiên do `tb.sh init` sinh ra
    seed_bytes = _derive_32_byte_key(raw, "device-cert-ecdsa")
    seed_int = int.from_bytes(seed_bytes, "big")
    # Đảm bảo 1 <= seed_int < n (bậc P-256)
    p256_n = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
    private_value = (seed_int % (p256_n - 1)) + 1
    return ec.derive_private_key(private_value, ec.SECP256R1())


# ---------- Chứng chỉ thiết bị (docs/04-functions/dynamic-qr.md) ----------
# CBOR: [phiên bản, loại, device_id, user_id|company_id, khóa nén, hạn, key_id, chữ ký r||s]
CERT_VERSION = 1
CERT_KINDS = {"PASSENGER_PHONE": 1, "POS": 2, "EXIT_READER": 3, "COUNTER": 4, "STAFF_PHONE": 5}
_KIND_NAMES = {code: name for name, code in CERT_KINDS.items()}


@dataclass(frozen=True)
class DeviceCertificate:
    kind: str
    device_id: uuid.UUID
    subject_id: uuid.UUID
    public_key: ec.EllipticCurvePublicKey
    expires_at: int
    key_id: bytes


def _spki_der(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)


def cert_key_id(server_public_key_der: bytes) -> bytes:
    return hashlib.sha256(server_public_key_der).digest()[:8]


def sign_device_certificate(
    *, kind: str, device_id: uuid.UUID, subject_id: uuid.UUID, public_key_der: bytes, expires_at: int
) -> str:
    key = _load_cert_signing_key()
    device_key = serialization.load_der_public_key(public_key_der)
    compressed = device_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.CompressedPoint)
    body = [
        CERT_VERSION,
        CERT_KINDS[kind],
        device_id.bytes,
        subject_id.bytes,
        compressed,
        expires_at,
        cert_key_id(_spki_der(key.public_key())),
    ]
    r, s = decode_dss_signature(key.sign(cbor2.dumps(body), ec.ECDSA(hashes.SHA256())))
    signature = r.to_bytes(32, "big") + s.to_bytes(32, "big")
    return base64.b64encode(cbor2.dumps([*body, signature])).decode("ascii")


def verify_device_certificate(
    certificate_b64: str, server_public_key_der: bytes, *, now: int | None = None
) -> DeviceCertificate:
    """Kiểm chứng chỉ không cần mạng; sai định dạng, chữ ký hoặc hết hạn thì ValueError."""
    try:
        raw = base64.b64decode(certificate_b64, validate=True)
        items = cbor2.loads(raw)
        # So lại bản mã hóa để không chấp nhận byte thừa hay cách mã hóa khác
        if not isinstance(items, list) or len(items) != 8 or cbor2.dumps(items) != raw:
            raise ValueError("Sai định dạng chứng chỉ.")
        version, kind, device_id, subject_id, compressed, expires_at, key_id, signature = items
        if version != CERT_VERSION or key_id != cert_key_id(server_public_key_der) or len(signature) != 64:
            raise ValueError("Sai phiên bản, khóa ký hoặc chữ ký.")
        der_signature = encode_dss_signature(
            int.from_bytes(signature[:32], "big"), int.from_bytes(signature[32:], "big")
        )
        server_key = serialization.load_der_public_key(server_public_key_der)
        server_key.verify(der_signature, cbor2.dumps(items[:7]), ec.ECDSA(hashes.SHA256()))
        cert = DeviceCertificate(
            kind=_KIND_NAMES[kind],
            device_id=uuid.UUID(bytes=device_id),
            subject_id=uuid.UUID(bytes=subject_id),
            public_key=ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), compressed),
            expires_at=int(expires_at),
            key_id=key_id,
        )
    except (InvalidSignature, cbor2.CBORError, TypeError, KeyError, OverflowError) as exc:
        raise ValueError("Chứng chỉ không hợp lệ.") from exc
    if cert.expires_at <= (now if now is not None else int(time.time())):
        raise ValueError("Chứng chỉ đã hết hạn.")
    return cert


def get_cert_public_key_b64() -> str:
    return base64.b64encode(_spki_der(_load_cert_signing_key().public_key())).decode("ascii")


# ---------- Mã QR in cho trẻ em (docs/04-functions/age-verification.md) ----------
# "TBC1:" + Base45(CBOR [phiên bản, child_pass_id, qr_version, "YYYY-MM-DD", key_id, chữ ký r||s])
CHILD_QR_PREFIX = "TBC1:"


@dataclass(frozen=True)
class ChildQrPayload:
    child_pass_id: uuid.UUID
    qr_version: int
    valid_until: str


def sign_child_qr(child_pass_id: uuid.UUID, qr_version: int, valid_until: str) -> str:
    """Ký bằng khóa ký chứng chỉ của server để POS kiểm được khi offline."""
    key = _load_cert_signing_key()
    body = [1, child_pass_id.bytes, qr_version, valid_until, cert_key_id(_spki_der(key.public_key()))]
    r, s = decode_dss_signature(key.sign(cbor2.dumps(body), ec.ECDSA(hashes.SHA256())))
    return CHILD_QR_PREFIX + base45_encode(cbor2.dumps([*body, r.to_bytes(32, "big") + s.to_bytes(32, "big")]))


def verify_child_qr(qr_str: str, server_public_key_der: bytes) -> ChildQrPayload:
    """Chỉ kiểm chữ ký và định dạng; hạn, phiên bản, blacklist do nơi gọi kiểm."""
    if not qr_str or not qr_str.startswith(CHILD_QR_PREFIX):
        raise ValueError("QR_INVALID")
    try:
        items = cbor2.loads(base45_decode(qr_str[len(CHILD_QR_PREFIX) :]))
        version, child_id, qr_version, valid_until, key_id, signature = items
        if version != 1 or key_id != cert_key_id(server_public_key_der) or len(signature) != 64:
            raise ValueError("QR_INVALID")
        der = encode_dss_signature(int.from_bytes(signature[:32], "big"), int.from_bytes(signature[32:], "big"))
        server_key = serialization.load_der_public_key(server_public_key_der)
        server_key.verify(der, cbor2.dumps(items[:5]), ec.ECDSA(hashes.SHA256()))
        return ChildQrPayload(uuid.UUID(bytes=child_id), int(qr_version), str(valid_until))
    except (InvalidSignature, cbor2.CBORError, TypeError, ValueError) as exc:
        raise ValueError("QR_INVALID") from exc


def _exit_sample_text(lat: float, lng: float, accuracy_m: float, measured_at: datetime | str) -> str:
    """lat,lng (6 số lẻ), sai số (1 số lẻ), giờ đo là epoch mili giây: khớp từng byte với app."""
    if isinstance(measured_at, str):
        measured_at = datetime.fromisoformat(measured_at.replace("Z", "+00:00"))
    at = measured_at if measured_at.tzinfo else measured_at.replace(tzinfo=timezone.utc)
    millis = (at - datetime(1970, 1, 1, tzinfo=timezone.utc)) // timedelta(milliseconds=1)
    return f"{float(lat):.6f},{float(lng):.6f},{float(accuracy_m):.1f},{millis}"


def canonical_exit_confirm_bytes(
    *,
    exit_id: uuid.UUID | str,
    scan_on_id: uuid.UUID | str | None,
    lat1: float,
    lng1: float,
    accuracy1_m: float,
    measured_at1: datetime | str,
    lat2: float,
    lng2: float,
    accuracy2_m: float,
    measured_at2: datetime | str,
    is_mocked: bool,
    offline_samples: list[dict] | None = None,
) -> bytes:
    """Chuỗi TBEXIT1 để khách ký xác nhận xuống xe bằng khóa thiết bị (moc-2-3.md)."""
    samples = ";".join(
        _exit_sample_text(s["lat"], s["lng"], s["accuracy_m"], s["measured_at"]) for s in offline_samples or []
    )
    return "|".join(
        [
            f"TBEXIT1:{str(exit_id).lower()}",
            str(scan_on_id).lower() if scan_on_id else "",
            _exit_sample_text(lat1, lng1, accuracy1_m, measured_at1),
            _exit_sample_text(lat2, lng2, accuracy2_m, measured_at2),
            "1" if is_mocked else "0",
            hashlib.sha256(samples.encode("utf-8")).hexdigest(),
        ]
    ).encode("utf-8")


# ---------- Base45 & QR động ký trên thiết bị (docs/04-functions/dynamic-qr.md) ----------
_B45_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:"
_B45_MAP = {ch: idx for idx, ch in enumerate(_B45_ALPHABET)}
QR_PREFIX = "TB1:"


def base45_encode(data: bytes) -> str:
    out: list[str] = []
    for i in range(0, len(data), 2):
        if i + 1 < len(data):
            x = (data[i] << 8) | data[i + 1]
            c = x % 45
            x //= 45
            d = x % 45
            e = x // 45
            out.append(_B45_ALPHABET[c] + _B45_ALPHABET[d] + _B45_ALPHABET[e])
        else:
            x = data[i]
            out.append(_B45_ALPHABET[x % 45] + _B45_ALPHABET[x // 45])
    return "".join(out)


def base45_decode(text: str) -> bytes:
    out = bytearray()
    n = len(text)
    i = 0
    while i < n:
        if i + 2 < n:
            try:
                x = _B45_MAP[text[i]] + _B45_MAP[text[i + 1]] * 45 + _B45_MAP[text[i + 2]] * 2025
            except KeyError as exc:
                raise ValueError("Ký tự Base45 không hợp lệ.") from exc
            if x > 0xFFFF:
                raise ValueError("Giá trị Base45 tràn.")
            out.append((x >> 8) & 0xFF)
            out.append(x & 0xFF)
            i += 3
        elif i + 1 < n:
            try:
                x = _B45_MAP[text[i]] + _B45_MAP[text[i + 1]] * 45
            except KeyError as exc:
                raise ValueError("Ký tự Base45 không hợp lệ.") from exc
            if x > 0xFF:
                raise ValueError("Giá trị Base45 tràn.")
            out.append(x & 0xFF)
            i += 2
        else:
            raise ValueError("Độ dài Base45 không hợp lệ.")
    return bytes(out)


@dataclass(frozen=True)
class DynamicQrPayload:
    cert: DeviceCertificate
    issued_at_sec: int
    nonce_hex: str


def verify_dynamic_qr(
    qr_str: str,
    server_public_key_der: bytes,
    *,
    now_sec: int,
    max_skew_seconds: int = 90,
) -> DynamicQrPayload:
    """Giải mã và xác thực QR động TB1: Base45 + CBOR + chứng chỉ thiết bị + chữ ký ECDSA P-256."""
    if not qr_str or not qr_str.startswith(QR_PREFIX):
        raise ValueError("QR_INVALID")
    try:
        raw = base45_decode(qr_str[len(QR_PREFIX) :])
        items = cbor2.loads(raw)
        if not isinstance(items, list) or len(items) != 4 or cbor2.dumps(items) != raw:
            raise ValueError("QR_INVALID")
        cert_bytes, issued_at_sec, nonce_bytes, sig_rs64 = items
        if (
            not isinstance(cert_bytes, (bytes, bytearray))
            or not isinstance(issued_at_sec, int)
            or isinstance(issued_at_sec, bool)
            or not isinstance(nonce_bytes, (bytes, bytearray))
            or len(nonce_bytes) < 4
            or not isinstance(sig_rs64, (bytes, bytearray))
            or len(sig_rs64) != 64
        ):
            raise ValueError("QR_INVALID")
        cert_b64 = base64.b64encode(bytes(cert_bytes)).decode("ascii")
        # Kiểm chứng chỉ tại thời điểm quét (ref_sec = now_sec)
        cert = verify_device_certificate(cert_b64, server_public_key_der, now=now_sec)
        # Chứng chỉ máy nghiệp vụ cũng do server ký nhưng không được trừ tiền ví
        if cert.kind != "PASSENGER_PHONE":
            raise ValueError("QR_INVALID")
        body = cbor2.dumps([bytes(cert_bytes), issued_at_sec, bytes(nonce_bytes)])
        body_b64 = base64.b64encode(body)
        der_sig = encode_dss_signature(
            int.from_bytes(sig_rs64[:32], "big"),
            int.from_bytes(sig_rs64[32:], "big"),
        )
        cert.public_key.verify(der_sig, body_b64, ec.ECDSA(hashes.SHA256()))
    except (InvalidSignature, cbor2.CBORError, TypeError, ValueError) as exc:
        raise ValueError("QR_INVALID") from exc

    if abs(now_sec - issued_at_sec) > max_skew_seconds:
        raise ValueError("QR_EXPIRED")
    return DynamicQrPayload(cert=cert, issued_at_sec=issued_at_sec, nonce_hex=bytes(nonce_bytes).hex())
