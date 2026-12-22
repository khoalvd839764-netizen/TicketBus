from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

PROBLEM_CONTENT_TYPE = "application/problem+json"


class ProblemException(Exception):
    def __init__(
        self,
        *,
        status: int,
        code: str,
        title: str,
        detail: str,
        type_uri: str | None = None,
        extensions: dict[str, object] | None = None,
    ) -> None:
        super().__init__(detail)
        self.status = status
        self.code = code
        self.title = title
        self.detail = detail
        self.type_uri = type_uri or f"https://ticketbus.local/problems/{code.lower()}"
        # Trường mở rộng RFC 9457 (vd reason, device_company_name)
        self.extensions = extensions or {}

    def to_body(self) -> dict[str, object]:
        return {
            "type": self.type_uri,
            "title": self.title,
            "status": self.status,
            "detail": self.detail,
            "code": self.code,
            **self.extensions,
        }


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ProblemException)
    async def handle_problem(_request: Request, exc: ProblemException) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status,
            content=exc.to_body(),
            media_type=PROBLEM_CONTENT_TYPE,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation(_request: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "type": "https://ticketbus.local/problems/validation_error",
                "title": "Dữ liệu không hợp lệ",
                "status": 422,
                "detail": str(exc.errors()),
                "code": "VALIDATION_ERROR",
            },
            media_type=PROBLEM_CONTENT_TYPE,
        )
