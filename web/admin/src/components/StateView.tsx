import React from "react";
import { Button } from "./Button";
import { Loading } from "./Loading";

export type StateKind = "loading" | "empty" | "error" | "offline" | "session-expired" | "not-found";

export function StateView({
  kind,
  title,
  message,
  onRetry,
  onRelogin,
  onGoHome,
}: {
  kind: StateKind;
  title?: string;
  message?: string;
  onRetry?: () => void;
  onRelogin?: () => void;
  onGoHome?: () => void;
}) {
  if (kind === "loading") return <Loading />;
  const defaults = {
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
    "not-found": {
      title: "Không tìm thấy trang (404)",
      message: "Bản ghi không tồn tại hoặc không thuộc phạm vi đơn vị của bạn.",
    },
  }[kind];

  return (
    <div
      className="tb-state-box"
      role={kind === "error" || kind === "offline" || kind === "not-found" ? "alert" : "status"}
    >
      <h2>{title ?? defaults.title}</h2>
      <p>{message ?? defaults.message}</p>
      {kind === "session-expired" && onRelogin ? (
        <Button onClick={onRelogin}>Đăng nhập lại</Button>
      ) : null}
      {kind === "not-found" && onGoHome ? (
        <Button onClick={onGoHome}>Quay về trang chính của tôi</Button>
      ) : null}
      {(kind === "error" || kind === "offline") && onRetry ? (
        <Button variant="secondary" onClick={onRetry}>
          Thử lại
        </Button>
      ) : null}
    </div>
  );
}

export function errorToStateKind(err: unknown): "error" | "offline" | "session-expired" | "not-found" {
  const problem = (err as { problem?: { code?: string; status?: number } } | null)?.problem;
  if (problem?.code === "NETWORK_ERROR" || problem?.code === "TIMEOUT_ERROR") return "offline";
  if (problem?.status === 401) return "session-expired";
  if (problem?.status === 404) return "not-found";
  return "error";
}
