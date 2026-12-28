"""Thay tên doanh nghiệp thật bằng tên giả định sau khi nạp dữ liệu mẫu lên máy chủ công khai.

Số liệu mẫu 30 ngày có lệch tiền, khiếu nại, trễ chuyến nên không được gắn với tên công ty thật.
Chạy lại nhiều lần không đổi thêm. Tên đăng nhập, mã số, khóa nội bộ giữ nguyên.
"""
from __future__ import annotations

from sqlalchemy import create_engine, text

from seed_m1 import get_database_url

# Thay chuỗi dài trước để chuỗi ngắn không cắt vụn chuỗi dài
NAMES = (
    ("CTCP Xe khách Sài Gòn (SaigonBus)", "Đơn vị vận tải A (giả định)"),
    ("CTCP Xe khách Phương Trang (FUTA Bus Lines)", "Đơn vị vận tải B (giả định)"),
    ("FUTA Bus Lines", "Đơn vị B"),
    ("Phương Trang", "Đơn vị B"),
    ("SaigonBus", "Đơn vị A"),
    ("FUTA", "DVB"),
)


def main() -> None:
    engine = create_engine(get_database_url(), future=True)
    changed = 0
    with engine.begin() as conn:
        columns = conn.execute(
            text(
                """
                SELECT c.table_name, c.column_name, c.data_type
                FROM information_schema.columns c
                JOIN information_schema.tables t USING (table_schema, table_name)
                WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
                  AND c.data_type IN ('text', 'character varying', 'jsonb')
                  AND c.column_name <> 'username'
                """
            )
        ).all()
        for table, column, kind in columns:
            expr = f'"{column}"::text'
            for i in range(len(NAMES)):
                expr = f"replace({expr}, :old{i}, :new{i})"
            params = {f"old{i}": old for i, (old, _) in enumerate(NAMES)}
            params |= {f"new{i}": new for i, (_, new) in enumerate(NAMES)}
            params["match"] = "|".join(old.replace("(", r"\(").replace(")", r"\)") for old, _ in NAMES)
            cast = "::jsonb" if kind == "jsonb" else ""
            changed += conn.execute(
                text(f'UPDATE "{table}" SET "{column}" = ({expr}){cast} WHERE "{column}"::text ~ :match'),
                params,
            ).rowcount
    print(f"Đã đổi tên doanh nghiệp ở {changed} giá trị.")


if __name__ == "__main__":
    main()
