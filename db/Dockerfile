FROM python:3.12.16-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app/db

RUN addgroup --system ticketbus && adduser --system --ingroup ticketbus ticketbus

COPY db/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt && rm -f /tmp/requirements.txt

COPY --chown=ticketbus:ticketbus db/ /app/db/
# Để test database kiểm được script nạp dữ liệu
COPY --chown=ticketbus:ticketbus data/etl/*.py /app/data/etl/
COPY --chown=ticketbus:ticketbus data/processed/seed_routes.json /app/data/processed/seed_routes.json
COPY --chown=ticketbus:ticketbus data/processed/route_shapes.json /app/data/processed/route_shapes.json

USER ticketbus

CMD ["alembic", "upgrade", "head"]
