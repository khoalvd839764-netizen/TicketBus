import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { ApiError } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";
import { DevTools } from "../features/common/DevTools";
import { DrumMessage, Shell, useBack } from "../features/common/ui";
import { errorCode, formatPosError, usePosApi } from "../lib/api";
import { groupPairingCode } from "../lib/format";

/** A5 sai đơn vị, A6 chờ duyệt (tự hỏi lại), A7 không được duyệt. */
export default function DeviceRoute() {
  const router = useRouter();
  const { api, session, deviceStatus, setDeviceStatus, setNotice, buildDeviceProof, applyActiveLogin } = usePosApi();
  const [pollError, setPollError] = useState<string | null>(null);
  const pending = deviceStatus?.kind === "PENDING" ? deviceStatus.pending : null;

  const back = () => {
    setDeviceStatus(null);
    router.replace("/");
  };
  useBack(() => {
    back();
    return true;
  });

  // Hỏi lại sau đúng khoảng server cho, lần sau chỉ hẹn khi lần trước đã xong.
  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      try {
        const res = await api.claimPosEnrollment(pending.enrollment_id, await buildDeviceProof());
        if (stopped) return;
        setPollError(null);
        if (res.device_status === "ACTIVE") return void applyActiveLogin(res);
      } catch (err) {
        if (stopped) return;
        if (errorCode(err) === "DEVICE_REJECTED") {
          return setDeviceStatus({ kind: "REJECTED", reason: (err as ApiError).problem.reason });
        }
        if (errorCode(err) === "ENROLLMENT_EXPIRED") {
          setNotice("Yêu cầu duyệt máy đã hết hạn. Đăng nhập lại để gửi yêu cầu mới.");
          return back();
        }
        setPollError(formatPosError(err));
      }
      timer = setTimeout(() => void ask(), pending.poll_after_seconds * 1000);
    };
    timer = setTimeout(() => void ask(), pending.poll_after_seconds * 1000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [pending?.enrollment_id]);

  if (session) return <Redirect href="/" />;
  if (!deviceStatus) return <Redirect href="/" />;

  return (
    <View style={{ flex: 1 }}>
      <Shell
        title={deviceStatus.kind === "COMPANY_MISMATCH" ? "Sai đơn vị" : "Máy mới"}
        aside={
          deviceStatus.kind === "PENDING" ? (
            <DrumMessage
              code={groupPairingCode(deviceStatus.pending.pairing_code)}
              title="Nhờ IT đơn vị duyệt máy này"
              message={`${deviceStatus.pending.user_name}, máy soát vé. Được duyệt thì app tự vào ca.`}
            />
          ) : deviceStatus.kind === "REJECTED" ? (
            <DrumMessage
              title="Máy này không được duyệt"
              message={`${deviceStatus.reason ? `Lý do: ${deviceStatus.reason.replace(/^./, (c) => c.toLowerCase())}\n` : ""}Liên hệ IT đơn vị nếu có nhầm lẫn.`}
            />
          ) : (
            <DrumMessage
              title={`Máy này của ${deviceStatus.deviceCompanyName ?? "đơn vị khác"}`}
              message={`Tài khoản của bạn thuộc ${deviceStatus.userCompanyName ?? "đơn vị khác"}. Hãy lấy máy POS của đơn vị mình.`}
            />
          )
        }
        footer={
          <Button
            variant={deviceStatus.kind === "COMPANY_MISMATCH" ? "accent" : "onDark"}
            label={deviceStatus.kind === "COMPANY_MISMATCH" ? "Quay lại đăng nhập" : "Đăng xuất"}
            onPress={back}
          />
        }
      >
        {pollError ? (
          <Txt color={colors.vangDong} align="center" style={{ padding: 16 }}>
            {pollError} App vẫn tự hỏi lại.
          </Txt>
        ) : null}
      </Shell>
      <DevTools scope="device" />
    </View>
  );
}
