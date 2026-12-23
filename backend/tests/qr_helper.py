from __future__ import annotations

import base64
import secrets
import time
import uuid

import cbor2
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from app.core.crypto import QR_PREFIX, base45_encode, sign_device_certificate


def make_real_qr(
    user_id: uuid.UUID | str,
    *,
    issued_at_sec: int | None = None,
    nonce: bytes | None = None,
    device_id: uuid.UUID | None = None,
    priv_key: ec.EllipticCurvePrivateKey | None = None,
    expires_at: int | None = None,
) -> str:
    """Sinh QR động TB1 thật khớp hoàn toàn mobile/passenger và backend."""
    uid = uuid.UUID(str(user_id))
    did = device_id or uuid.uuid4()
    ts = int(time.time()) if issued_at_sec is None else int(issued_at_sec)
    nonce_bytes = nonce if nonce is not None else secrets.token_bytes(8)
    priv = priv_key or ec.generate_private_key(ec.SECP256R1())
    pub_der = priv.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    cert_b64 = sign_device_certificate(
        kind="PASSENGER_PHONE",
        device_id=did,
        subject_id=uid,
        public_key_der=pub_der,
        expires_at=expires_at if expires_at is not None else ts + 365 * 86400,
    )
    cert_bytes = base64.b64decode(cert_b64)
    body = cbor2.dumps([cert_bytes, ts, nonce_bytes])
    body_b64 = base64.b64encode(body)
    r, s = decode_dss_signature(priv.sign(body_b64, ec.ECDSA(hashes.SHA256())))
    sig_rs64 = r.to_bytes(32, "big") + s.to_bytes(32, "big")
    token = cbor2.dumps([cert_bytes, ts, nonce_bytes, sig_rs64])
    return QR_PREFIX + base45_encode(token)
