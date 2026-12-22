import React from "react";
import { Button } from "./Button";

export type StateKind = "loading" | "empty" | "error" | "offline" | "session-expired";

export function StateView({
  kind,
  title,
  message,
  onRetry,
  onRelogin,
}: {
  kind: StateKind;
  title?: string;
  message?: string;
  onRetry?: () => void;
  onRelogin?: () => void;
}) {
  const defaults = {
    loading: { title: "Đang tải dữ liệu...", message: "Vui lòng chờ trong giây lát." },
    empty: { title: "Chưa có dữ liệu", message: "Không có bản ghi nào phù hợp." },
    error: {
      title: "Không tải được dữ liệu",
      message: "Máy chủ đang gặp sự cố. Vui lòng thử lại sau.",
    },
    offline: {
      title: "Mất kết nối mạng",
      message: "Không kết nối được tới máy chủ. Kiểm tra mạng rồi thử lại.",
    },
    "session-expired": {
      title: "Phiên làm việc đã hết",
      message: "Vui lòng đăng nhập lại để tiếp tục.",
    },
  }[kind];

  return (
    <div
      className="tb-state-box"
      role={kind === "error" || kind === "offline" ? "alert" : "status"}
    >
      <h2>{title ?? defaults.title}</h2>
      <p>{message ?? defaults.message}</p>
      {kind === "session-expired" && onRelogin ? (
        <Button onClick={onRelogin}>Đăng nhập lại</Button>
      ) : null}
      {(kind === "error" || kind === "offline") && onRetry ? (
        <Button variant="secondary" onClick={onRetry}>
          Thử lại
        </Button>
      ) : null}
    </div>
  );
}

export function errorToStateKind(err: unknown): "error" | "offline" | "session-expired" {
  const problem = (err as { problem?: { code?: string; status?: number } } | null)?.problem;
  if (problem?.code === "NETWORK_ERROR" || problem?.code === "TIMEOUT_ERROR") return "offline";
  return problem?.status === 401 ? "session-expired" : "error";
}
