#!/bin/bash
# Tạo database và ba tài khoản (docs/05-database/README.md). Chỉ chạy khi volume còn trống.
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username postgres --dbname postgres \
  -v db="$DB_NAME" -v migrate_pw="$DB_MIGRATE_PASSWORD" \
  -v app_pw="$DB_APP_PASSWORD" -v report_pw="$DB_REPORT_PASSWORD" <<'SQL'
CREATE ROLE tb_migrate LOGIN PASSWORD :'migrate_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE tb_app     LOGIN PASSWORD :'app_pw'     NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE tb_report  LOGIN PASSWORD :'report_pw'  NOSUPERUSER NOCREATEDB NOCREATEROLE;

CREATE DATABASE :"db" OWNER tb_migrate;
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO tb_app, tb_report;

\connect :"db"
-- Bảng do tb_migrate tạo và sở hữu; quyền từng bảng cấp trong migration
ALTER SCHEMA public OWNER TO tb_migrate;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO tb_app, tb_report;
-- Hàm mới mặc định ai cũng gọi được; bỏ mặc định đó
ALTER DEFAULT PRIVILEGES FOR ROLE tb_migrate REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
-- Lớp chặn thêm; quyền thật vẫn do GRANT quyết định
ALTER ROLE tb_report SET default_transaction_read_only = on;
SQL
