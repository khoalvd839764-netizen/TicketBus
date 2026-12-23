from __future__ import annotations

import base64

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient


def generate_device_keypair() -> tuple[ec.EllipticCurvePrivateKey, bytes, str]:
    """Generate a real ECDSA P-256 keypair returning (priv, der_bytes, b64_spki)."""
    priv = ec.generate_private_key(ec.SECP256R1())
    der = priv.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    return priv, der, base64.b64encode(der).decode("ascii")


def sign_nonce(priv: ec.EllipticCurvePrivateKey, nonce: str) -> str:
    sig = priv.sign(nonce.encode("utf-8"), ec.ECDSA(hashes.SHA256()))
    return base64.b64encode(sig).decode("ascii")


def counter_signed_login(
    client: TestClient,
    username: str,
    password: str,
    priv: ec.EllipticCurvePrivateKey,
    pub_b64: str,
    *,
    device_name: str | None = None,
):
    ch = client.post("/api/v1/counter/devices/challenge", json={"public_key": pub_b64})
    assert ch.status_code == 200, ch.text
    ch_data = ch.json()
    sig = sign_nonce(priv, ch_data["nonce"])
    payload = {
        "username": username,
        "password": password,
        "public_key": pub_b64,
        "challenge_id": ch_data["challenge_id"],
        "signature": sig,
    }
    if device_name:
        payload["device_name"] = device_name
    return client.post("/api/v1/counter/auth/login", json=payload)


def exit_reader_signed_auth(
    client: TestClient,
    priv: ec.EllipticCurvePrivateKey,
    pub_b64: str,
):
    ch = client.post("/api/v1/pos/exit-reader/challenge", json={"public_key": pub_b64})
    assert ch.status_code == 200, ch.text
    ch_data = ch.json()
    sig = sign_nonce(priv, ch_data["nonce"])
    return client.post(
        "/api/v1/pos/exit-reader/auth",
        json={
            "public_key": pub_b64,
            "challenge_id": ch_data["challenge_id"],
            "signature": sig,
        },
    )
