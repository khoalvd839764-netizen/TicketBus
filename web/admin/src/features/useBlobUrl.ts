import { useEffect, useState } from "react";
import { errorText } from "./errors";

/** Ảnh tải qua API có token thành Blob URL, thu hồi khi đổi hoặc đóng. `load` phải ổn định (useCallback). */
export function useBlobUrl(load: (() => Promise<Blob>) | null, fallback: string) {
  const [state, setState] = useState<{ source: unknown; url: string | null; error: string | null }>({
    source: null,
    url: null,
    error: null,
  });

  useEffect(() => {
    if (!load) return;
    let active = true;
    let url: string | null = null;
    load().then(
      (blob) => {
        if (!active) return;
        url = URL.createObjectURL(blob);
        setState({ source: load, url, error: null });
      },
      (err) => {
        if (active) setState({ source: load, url: null, error: errorText(err, fallback) });
      },
    );
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [load, fallback]);

  // Đang đổi ảnh thì không hiện ảnh của hồ sơ trước
  return state.source === load ? state : { source: load, url: null, error: null };
}
