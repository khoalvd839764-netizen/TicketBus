"""Kiểm thử ranh giới 6 module (NFR-MNT-01) và cơ chế mặc định từ chối khi khởi động."""
from __future__ import annotations

import ast
from pathlib import Path

import pytest
from fastapi import APIRouter, FastAPI

from app.core.security import verify_default_deny_routes

# Theo docs/00-architecture/README.md
ALLOWED_DEPS: dict[str, set[str]] = {
    "identity": set(),
    "route_crowding": {"identity"},
    "fare_wallet": {"identity", "route_crowding"},
    "scheduling": {"identity", "route_crowding"},
    "pos_ops": {"identity", "route_crowding", "fare_wallet", "scheduling"},
    "reporting": {"identity", "route_crowding", "fare_wallet", "scheduling", "pos_ops"},
}

MODULES_DIR = Path(__file__).resolve().parents[1] / "app" / "modules"


def _imported_modules(py_file: Path) -> set[str]:
    tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
    found: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                found.add(alias.name)
        elif isinstance(node, ast.ImportFrom) and node.module:
            found.add(node.module)
    return found


def test_module_dependency_boundaries_nfr16():
    violations: list[str] = []
    for mod_name, allowed in ALLOWED_DEPS.items():
        mod_dir = MODULES_DIR / mod_name
        if not mod_dir.exists():
            continue
        for py_file in mod_dir.rglob("*.py"):
            for imp in _imported_modules(py_file):
                if imp.startswith("app.modules."):
                    parts = imp.split(".")
                    if len(parts) >= 3:
                        target = parts[2]
                        if target != mod_name and target not in allowed:
                            violations.append(f"{py_file}: {mod_name} -> {target} (cấm theo NFR-MNT-01)")
                # Tầng domain không được import FastAPI hay SQLAlchemy
                if "domain" in py_file.parts and (
                    imp.startswith("fastapi") or imp.startswith("sqlalchemy")
                ):
                    violations.append(f"{py_file}: tầng domain không được import {imp}")
    assert not violations, "\n".join(violations)


def test_default_deny_blocks_startup_for_undeclared_route():
    bad_app = FastAPI()
    router = APIRouter(prefix="/api/v1")

    @router.get("/unprotected")
    def unprotected():
        return {"leak": True}

    bad_app.include_router(router)
    with pytest.raises(RuntimeError, match="mặc định từ chối"):
        verify_default_deny_routes(bad_app)
