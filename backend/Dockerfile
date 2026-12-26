FROM python:3.12.16-slim-trixie AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN addgroup --system ticketbus && adduser --system --ingroup ticketbus ticketbus \
    && mkdir -p /app/uploads && chown -R ticketbus:ticketbus /app/uploads

COPY backend/pyproject.toml /app/pyproject.toml
RUN pip install --no-cache-dir .

EXPOSE 8000

# Đúng một tiến trình (workers=1) vì có bộ hẹn giờ chạy trong backend (docs/09-deployment/docker.md)
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]

# Bản để code và chạy test: thêm pytest, ruff và thư mục test
FROM base AS test
RUN pip install --no-cache-dir ".[dev]"
COPY --chown=ticketbus:ticketbus backend/app /app/app
COPY --chown=ticketbus:ticketbus backend/tests /app/tests
USER ticketbus

# Bản chạy thật: mặc định khi build không chỉ định target
FROM base AS runtime
COPY --chown=ticketbus:ticketbus backend/app /app/app
USER ticketbus
