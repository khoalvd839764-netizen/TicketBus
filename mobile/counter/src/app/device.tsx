import React, { useEffect, useRef } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { ApiError } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Txt } from "@ticketbus/ui-mobile";
import { CounterAuthShell } from "../features/common/CounterAuthShell";
import { useCounterApi } from "../lib/counterApi";
import { formatDeviceName, formatPairingCode } from "../lib/counterLogic";

/** U6 (sai đơn vị), U7 (chờ duyệt kèm mã, tự hỏi lại), U8 (không được duyệt). */
export default function CounterDeviceScreen() {
  const router = useRouter();
  const { api, deviceState, setDeviceState, buildProof, applyLoginSuccess } = useCounterApi();
  const pollingRef = useRef(false);

  useEffect(() => {
    if (!deviceState || deviceState.kind !== "PENDING") return;
    const intervalMs = Math.max(3, deviceState.pollAfterSeconds) * 1000;
    const timer = setInterval(async () => {
      if (pollingRef.current) return;
      pollingRef.current = true;
      try {
        const proof = await buildProof();
        const res = await api.counterLogin({
          username: deviceState.username,
          password: deviceState.password,
          ...proof,
          device_name: "Máy quầy",
        });
        if (res.device_status === "ACTIVE" && res.access_token) {
          await applyLoginSuccess(res);
          router.replace("/open-shift");
        } else if (res.device_status === "PENDING" && res.pairing_code) {
          setDeviceState({ ...deviceState, pairingCode: res.pairing_code });
        }
      } catch (err) {
        if (err instanceof ApiError && err.problem.code === "DEVICE_REJECTED") {
          setDeviceState({ kind: "REJECTED", reason: err.problem.reason as string | undefined });
        }
      } finally {
        pollingRef.current = false;
      }
    }, intervalMs);

    return () => clearInterval(timer);
  }, [api, applyLoginSuccess, buildProof, deviceState, router, setDeviceState]);

  const backToLogin = () => {
    setDeviceState(null);
    router.replace("/");
  };

  if (deviceState?.kind === "COMPANY_MISMATCH") {
    return (
      <CounterAuthShell deviceLabel={formatDeviceName(deviceState.deviceCompanyName)}>
        <View style={{ gap: 8 }}>
          <Txt weight="bold" size={30} color={colors.muc}>
            {deviceState.deviceCompanyName ? `Máy này của ${deviceState.deviceCompanyName}` : "Sai đơn vị vận tải"}
          </Txt>
          <Txt size={15} color={colors.chuPhu}>
            Tài khoản {deviceState.username ?? "này"} thuộc {deviceState.userCompanyName ?? "đơn vị khác"} nên không mở
            được quầy này.
          </Txt>
        </View>
        <Alert
          title="Bạn vừa chuyển đơn vị? Đơn vị cũ phải cho nghỉ, rồi IT đơn vị mới thêm bạn vào."
        />
        <Button label="Quay lại đăng nhập" onPress={backToLogin} />
      </CounterAuthShell>
    );
  }

  if (deviceState?.kind === "REJECTED") {
    return (
      <CounterAuthShell deviceLabel="Máy mới">
        <View style={{ gap: 8 }}>
          <Txt weight="bold" size={30} color={colors.muc}>
            Máy này không được duyệt
          </Txt>
          <Txt size={15} color={colors.chuPhu}>
            Lý do: {deviceState.reason || "Liên hệ IT đơn vị để biết thêm chi tiết."}
          </Txt>
        </View>
        <Alert title="Có nhầm lẫn thì liên hệ IT đơn vị để duyệt lại." />
        <Button label="Quay lại đăng nhập" onPress={backToLogin} />
      </CounterAuthShell>
    );
  }

  if (deviceState?.kind === "PENDING") {
    return (
      <CounterAuthShell deviceLabel="Máy mới">
        <View style={{ gap: 8 }}>
          <Txt weight="bold" size={30} color={colors.muc}>
            Nhờ IT đơn vị duyệt máy này
          </Txt>
          <Txt size={15} color={colors.chuPhu}>
            {deviceState.username}, máy quầy. Được duyệt thì app tự vào ca, không phải bấm gì.
          </Txt>
        </View>
        <Txt weight="number" size={48} color={colors.muc}>
          {formatPairingCode(deviceState.pairingCode) || "------"}
        </Txt>
        <Alert title="IT đối chiếu mã này với máy thật trước khi duyệt." />
        <Button label="Đăng xuất" onPress={backToLogin} />
      </CounterAuthShell>
    );
  }

  return (
    <CounterAuthShell deviceLabel="Máy quầy">
      <Txt weight="bold" size={28} color={colors.muc}>
        Không có thông tin thiết bị chờ duyệt
      </Txt>
      <Button label="Quay lại đăng nhập" onPress={backToLogin} />
    </CounterAuthShell>
  );
}
