from __future__ import annotations

import uuid
from collections.abc import Iterable

from app.core.errors import ProblemException
from app.core.security import CENTER_SCOPES, DataScope, RoleGrant

ALLOWED_DUAL_ROLES = {"CREW", "CASHIER"}


def not_found(entity: str = "Bản ghi") -> ProblemException:
    """Chống rò dữ liệu giữa các đơn vị: truy cập chéo đơn vị luôn trả 404."""
    return ProblemException(
        status=404,
        code="NOT_FOUND",
        title="Không tìm thấy",
        detail=f"{entity} không tồn tại.",
    )


def forbid_self_action(actor_id: uuid.UUID, target_id: uuid.UUID, action_label: str) -> None:
    if actor_id == target_id:
        raise ProblemException(
            status=403,
            code="SELF_ACTION_FORBIDDEN",
            title="Không được tự thao tác",
            detail=f"Không được tự {action_label} trên tài khoản của chính mình.",
        )


def forbid_self_approval(creator_id: uuid.UUID | None, approver_id: uuid.UUID) -> None:
    if creator_id is not None and creator_id == approver_id:
        raise ProblemException(
            status=403,
            code="SELF_APPROVAL_FORBIDDEN",
            title="Cần người thứ hai xác nhận",
            detail="Người xác nhận phải khác người tạo.",
        )


def assert_company_access(scope: DataScope, target_company_id: uuid.UUID | None, entity: str = "Bản ghi") -> None:
    """Vai trò phạm vi đơn vị truy cập đơn vị khác -> trả 404 (không trả 403)."""
    if scope.global_access:
        return
    if scope.company_id is None or target_company_id != scope.company_id:
        raise not_found(entity)


def validate_role_combination(roles: Iterable[RoleGrant]) -> list[RoleGrant]:
    role_list = list(dict.fromkeys(roles))
    if not role_list:
        raise ProblemException(
            status=400,
            code="ROLES_REQUIRED",
            title="Thiếu vai trò",
            detail="Phải gán ít nhất một vai trò.",
        )
    staff_roles = {r.role for r in role_list if r.role != "PASSENGER"}
    if len(staff_roles) > 1 and not staff_roles.issubset(ALLOWED_DUAL_ROLES):
        raise ProblemException(
            status=400,
            code="INVALID_ROLE_COMBINATION",
            title="Tổ hợp vai trò không hợp lệ",
            detail="Chỉ được phép kiêm vai trò CREW và CASHIER.",
        )
    for r in role_list:
        if r.role == "MANAGER" and r.scope not in {"COMPANY", *CENTER_SCOPES}:
            raise ProblemException(
                status=400,
                code="INVALID_MANAGER_SCOPE",
                title="Thiếu phạm vi quản lý",
                detail="Vai trò MANAGER bắt buộc có phạm vi COMPANY, CENTER_OPS hoặc CENTER_CARE.",
            )
        if r.role != "MANAGER" and r.scope is not None:
            raise ProblemException(
                status=400,
                code="INVALID_ROLE_SCOPE",
                title="Phạm vi không hợp lệ",
                detail="Chỉ vai trò MANAGER mới có scope.",
            )
    manager_scopes = {r.scope for r in role_list if r.role == "MANAGER"}
    if "COMPANY" in manager_scopes and len(manager_scopes) > 1:
        raise ProblemException(
            status=400,
            code="INVALID_ROLE_COMBINATION",
            title="Tổ hợp vai trò không hợp lệ",
            detail="Quản lý đơn vị không kiêm Quản lý Trung tâm.",
        )
    return role_list


def ensure_min_active_admins(active_admin_count: int) -> None:
    if active_admin_count < 1:
        raise ProblemException(
            status=409,
            code="MIN_ACTIVE_ADMINS",
            title="Vi phạm số Admin tối thiểu",
            detail="Hệ thống phải luôn còn ít nhất 1 tài khoản ADMIN đang hoạt động.",
        )
