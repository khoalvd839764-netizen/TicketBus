import React from "react";
import { AlertBanner, Button, PageHeader } from "../components";

function Missing({
  title,
  note,
  detail,
  onGoHome,
}: {
  title: string;
  note: string;
  detail: string;
  onGoHome: () => void;
}) {
  return (
    <section className="tb-page" aria-labelledby="missing-title">
      <PageHeader id="missing-title" title={title} subtitle={note} />
      <AlertBanner tone="error">{detail}</AlertBanner>
      <div className="tb-action-bar">
        <Button onClick={onGoHome}>Quay về trang chính của tôi</Button>
      </div>
    </section>
  );
}

export function ForbiddenPage({ onGoHome }: { onGoHome: () => void }) {
  return (
    <Missing
      title="Không có quyền truy cập"
      note="Đường dẫn này không thuộc vai trò hiện tại của bạn."
      detail="Không dữ liệu nào được tải hoặc hiển thị. Nếu bạn cần quyền này, hãy liên hệ Admin."
      onGoHome={onGoHome}
    />
  );
}

export function NotFoundPage({ onGoHome }: { onGoHome: () => void }) {
  return (
    <Missing
      title="Không tìm thấy trang"
      note="Đường dẫn này không tồn tại."
      detail="Kiểm tra lại địa chỉ, hoặc chọn một mục ở menu bên trái."
      onGoHome={onGoHome}
    />
  );
}
