import React, { useEffect, useState } from "react";
import { AlertBanner, Button, Icon, Modal } from "../../components";
import { fetchAppDownloads, type AppBuild } from "./api";

const APPS = [
  { id: "passenger", name: "App Hành khách", note: "Mua vé, nạp ví, tìm đường" },
  { id: "pos", name: "App Soát vé (POS)", note: "Máy cầm tay trên xe, đầu đọc cửa ra" },
  { id: "counter", name: "App Quầy vé", note: "Bán thẻ, nạp tiền tại quầy" },
  { id: "staff", name: "App Nhân viên", note: "Lịch làm, xin nghỉ, lương" },
  {
    id: "passenger-x86",
    name: "App Hành khách (x86)",
    note: "Chỉ cho máy ảo như LDPlayer, không cài lên điện thoại",
  },
];

const megabytes = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;

/** Nút mở hộp tải APK của 4 app. Danh sách file do scripts/apk.sh tạo. */
export function AppDownloads() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" size="lg" fullWidth onClick={() => setOpen(true)}>
        <Icon name="phone" /> Tải app Android
      </Button>
      {open ? <AppDownloadsModal onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function AppDownloadsModal({ onClose }: { onClose: () => void }) {
  const [builds, setBuilds] = useState<AppBuild[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchAppDownloads().then(
      (list) => alive && setBuilds(list),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Modal
      title="Tải app Android"
      description="Mở trang này trên điện thoại rồi bấm Tải. Khi cài, cho phép cài ứng dụng từ trình duyệt."
      onClose={onClose}
    >
      {failed ? (
        <AlertBanner tone="error">
          Không lấy được danh sách app. Đóng rồi mở lại để thử lại.
        </AlertBanner>
      ) : null}
      <ul className="tb-app-list">
        {APPS.map((app) => {
          const build = builds?.find((b) => b.id === app.id);
          return (
            <li key={app.id}>
              <div>
                <strong>{app.name}</strong>
                <span>{app.note}</span>
                {build ? (
                  <span>
                    Bản {build.version} · {megabytes(build.size)}
                  </span>
                ) : null}
              </div>
              {build ? (
                <a
                  className="tb-btn tb-btn--primary"
                  href={`/downloads/${build.file}`}
                  download
                  aria-label={`Tải ${app.name}`}
                >
                  Tải
                </a>
              ) : (
                <span className="tb-muted">
                  {builds ? "Chưa có bản cài" : failed ? "" : "Đang kiểm tra..."}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="tb-modal-actions">
        <Button variant="secondary" onClick={onClose}>
          Đóng
        </Button>
      </div>
    </Modal>
  );
}
