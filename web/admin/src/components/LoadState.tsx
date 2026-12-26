import React from "react";
import { useAuth } from "../features/auth/AuthContext";
import { errorText } from "../features/errors";
import { NotFoundPage } from "../pages/MissingPages";
import { Button } from "./Button";
import { errorToStateKind, StateView } from "./StateView";

/** Màn lỗi của một lần tải: câu tiếng Việt, nút thử lại hoặc đăng nhập lại. */
export function LoadError({
  error,
  onRetry,
  message,
}: {
  error: unknown;
  onRetry: () => void;
  message?: string;
}) {
  const { forceSessionExpired } = useAuth();
  const kind = errorToStateKind(error);
  if (kind === "not-found") {
    return (
      <NotFoundPage
        onGoHome={() => {
          window.history.pushState({}, "", "/");
          window.dispatchEvent(new PopStateEvent("popstate"));
        }}
      />
    );
  }
  return (
    <StateView
      kind={kind}
      message={
        message ??
        (kind === "offline"
          ? undefined
          : errorText(error, "Máy chủ đang gặp sự cố. Vui lòng thử lại sau."))
      }
      onRetry={onRetry}
      onRelogin={forceSessionExpired}
    />
  );
}

/** Đang tải, lỗi, rỗng, hoặc nội dung; kèm nút tải thêm khi server còn trang sau. */
export function ListState({
  list,
  emptyTitle,
  children,
}: {
  list: {
    items: unknown[];
    loading: boolean;
    loadingMore: boolean;
    error: unknown;
    nextCursor: string | null;
    reload: () => unknown;
    loadMore: () => unknown;
  };
  emptyTitle?: string;
  children: React.ReactNode;
}) {
  if (list.loading) return <StateView kind="loading" />;
  if (list.error && !list.items.length)
    return <LoadError error={list.error} onRetry={() => void list.reload()} />;
  if (!list.items.length) return <StateView kind="empty" title={emptyTitle} />;
  return (
    <>
      {children}
      {list.error ? <LoadError error={list.error} onRetry={() => void list.loadMore()} /> : null}
      {list.nextCursor && !list.error ? (
        <div className="tb-load-more">
          <Button
            variant="secondary"
            disabled={list.loadingMore}
            onClick={() => void list.loadMore()}
          >
            {list.loadingMore ? "Đang tải..." : "Tải thêm"}
          </Button>
        </div>
      ) : null}
    </>
  );
}
