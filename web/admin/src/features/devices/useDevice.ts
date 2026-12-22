import { useCallback } from "react";
import { ApiError, type AdminDevice, type DeviceStatus } from "@ticketbus/api-client";
import { useAuth } from "../auth/AuthContext";
import { useResource } from "../list/useResource";

/** Hợp đồng không có GET một máy: lật các trang danh sách tới khi gặp. */
export function useDevice(deviceId: string, status?: DeviceStatus) {
  const { api } = useAuth();
  return useResource<AdminDevice>(
    useCallback(async () => {
      let cursor: string | undefined;
      do {
        const page = await api.listAdminDevices({ status, limit: 100, cursor });
        const found = page.items.find((d) => d.id === deviceId);
        if (found) return found;
        cursor = page.next_cursor ?? undefined;
      } while (cursor);
      throw new ApiError({
        type: "about:blank",
        title: "Not Found",
        status: 404,
        detail: "Không tìm thấy máy.",
        code: "NOT_FOUND",
      });
    }, [api, deviceId, status]),
  );
}
