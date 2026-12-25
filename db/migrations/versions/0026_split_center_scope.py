"""Tách Quản lý Trung tâm thành hai phạm vi: Khai thác và Vé và khách hàng."""

from alembic import op

revision = "0026_split_center_scope"
down_revision = "0025_incidents"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE user_roles DROP CONSTRAINT ck_user_roles_scope;
        ALTER TABLE user_roles DROP CONSTRAINT user_roles_pkey;
        -- Một người giữ được cả hai phạm vi; vai trò không có phạm vi vẫn chỉ một dòng
        ALTER TABLE user_roles
            ADD CONSTRAINT uq_user_roles_user_role_scope UNIQUE NULLS NOT DISTINCT (user_id, role, scope);

        UPDATE user_roles SET scope = 'CENTER_OPS' WHERE role = 'MANAGER' AND scope = 'CENTER';
        INSERT INTO user_roles (user_id, role, scope)
            SELECT user_id, role, 'CENTER_CARE' FROM user_roles WHERE scope = 'CENTER_OPS';

        ALTER TABLE user_roles ADD CONSTRAINT ck_user_roles_scope CHECK (
            (role = 'MANAGER' AND scope IS NOT NULL AND scope IN ('COMPANY', 'CENTER_OPS', 'CENTER_CARE'))
            OR (role <> 'MANAGER' AND scope IS NULL)
        );
        """
    )


def downgrade() -> None:
    # Mô hình cũ chỉ có một phạm vi Trung tâm: người đang giữ một nửa sẽ nhận lại toàn quyền
    op.execute(
        """
        ALTER TABLE user_roles DROP CONSTRAINT ck_user_roles_scope;
        DELETE FROM user_roles c
            WHERE c.scope = 'CENTER_CARE'
              AND EXISTS (SELECT 1 FROM user_roles o WHERE o.user_id = c.user_id AND o.scope = 'CENTER_OPS');
        UPDATE user_roles SET scope = 'CENTER' WHERE scope IN ('CENTER_OPS', 'CENTER_CARE');
        ALTER TABLE user_roles DROP CONSTRAINT uq_user_roles_user_role_scope;
        ALTER TABLE user_roles ADD CONSTRAINT user_roles_pkey PRIMARY KEY (user_id, role);
        ALTER TABLE user_roles ADD CONSTRAINT ck_user_roles_scope CHECK (
            (role = 'MANAGER' AND scope IN ('COMPANY', 'CENTER'))
            OR (role <> 'MANAGER' AND scope IS NULL)
        );
        """
    )
