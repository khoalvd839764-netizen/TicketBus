import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { TopupOrder } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, GlassPanel, QrCode, Txt } from "@ticketbus/ui-mobile";
import { Header, InfoRow, LoadingView, MessageView, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { gatewayName } from "../../logic/history";
import { dayTimeLabel } from "../../logic/time";
import { formatApiError, usePassengerApi } from "../../lib/api";

const POLL_MS = 2000;
const POLL_MAX_MS = 8000;

/** K2 · Chờ kết quả nạp: hỏi lại theo mã lệnh tới khi cổng trả lời. */
export default function TopupOrderRoute() {
  const { orderId, cardId } = useLocalSearchParams<{ orderId: string; cardId?: string }>();
  const router = useRouter();
  const { api, session } = usePassengerApi();
  const [order, setOrder] = useState<TopupOrder | null>(null);
  const [trouble, setTrouble] = useState<string>();
  const [missing, setMissing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const alive = useRef(true);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string>();

  const poll = useCallback(
    async (wait: number) => {
      clearTimeout(timer.current);
      let next = POLL_MS;
      try {
        const res = await api.getTopupOrder(orderId);
        if (!alive.current) return;
        setOrder(res);
        setTrouble(undefined);
        if (res.status !== "PENDING") return;
      } catch (err) {
        if (!alive.current) return;
        const info = formatApiError(err);
        if (info.code === "NOT_FOUND") {
          setMissing(true);
          return;
        }
        // Lỗi thì vẫn hỏi tiếp, giãn dần
        setTrouble(info.isOffline ? "Đang mất mạng, app sẽ tự hỏi lại." : "Chưa hỏi được kết quả, app sẽ tự hỏi lại.");
        next = Math.min(wait * 2, POLL_MAX_MS);
      }
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void poll(next), next);
    },
    [api, orderId],
  );

  useEffect(() => {
    alive.current = true;
    void poll(POLL_MS);
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
    };
  }, [poll]);

  const confirm = async () => {
    setConfirming(true);
    setConfirmError(undefined);
    try {
      const res = await api.confirmTopupOrder(orderId);
      if (!alive.current) return;
      clearTimeout(timer.current);
      setOrder(res);
    } catch (err) {
      if (alive.current) setConfirmError(formatApiError(err).message);
    } finally {
      if (alive.current) setConfirming(false);
    }
  };

  if (!session) return null;

  const goHome = () => {
    if (router.canDismiss()) router.dismissAll();
    else router.replace("/home");
  };

  if (!order) {
    return (
      <SheetScreen header={<Header title="Nạp tiền" />} footer={<Button label="Về trang chủ" variant="outline" onPress={goHome} />}>
        {missing ? (
          <MessageView icon="warn" title="Không tìm thấy giao dịch này" />
        ) : (
          <>
            <LoadingView message={trouble ?? "Đang hỏi kết quả…"} slowMessage="Cổng thanh toán chưa trả kết quả, app vẫn đang hỏi." />
          </>
        )}
      </SheetScreen>
    );
  }

  const name = gatewayName(order.gateway);
  const transfer = order.status === "PENDING" ? order.transfer : undefined;
  const isTransfer = order.gateway === "VIETQR";
  const view = {
    PENDING: { title: "Đang xử lý", inGlass: `Đang chờ ${name} xác nhận`, text: "Không cần nạp lại. Bạn có thể thoát màn này, số dư tự cập nhật khi có kết quả." },
    SUCCEEDED: { title: "Nạp thành công", inGlass: isTransfer ? "Bạn đã xác nhận chuyển khoản" : `${name} đã xác nhận`, text: cardId ? "Tiền đã vào ví của người thân. Nếu đang nợ, nợ được trừ trước." : "Tiền đã vào ví. Nếu đang nợ, nợ được trừ trước." },
    FAILED: { title: "Nạp không thành công", inGlass: `${name} báo thất bại`, text: "Ví không được cộng tiền. Bạn có thể nạp lại." },
  }[order.status];

  if (transfer) {
    return (
      <SheetScreen
        header={<Header title="Chuyển khoản" />}
        footer={
          <>
            <Button label="Tôi đã chuyển tiền" onPress={() => void confirm()} loading={confirming} />
            <Button label="Về trang chủ" variant="outline" onPress={goHome} />
          </>
        }
      >
        <Txt weight="number" size={36} color={colors.xanhXeBuyt} align="center">
          {formatMoney(order.amount)}
        </Txt>
        <View style={styles.qr}>
          <QrCode value={transfer.qr_payload} size={220} accessibilityLabel="Mã VietQR để chuyển khoản" />
        </View>
        <Txt size={14} color={colors.chuPhu} align="center">
          Quét mã bằng app ngân hàng, hoặc chuyển tay theo thông tin dưới đây.
        </Txt>
        <View style={styles.rows}>
          {transfer.bank_name ? <InfoRow label="Ngân hàng" value={transfer.bank_name} /> : null}
          <InfoRow label="Số tài khoản" value={transfer.account_number} />
          {transfer.account_name ? <InfoRow label="Chủ tài khoản" value={transfer.account_name} /> : null}
          <InfoRow label="Nội dung" value={transfer.content} />
        </View>
        <Txt size={14} color={colors.chuPhu} style={styles.trouble}>
          Bản thử nghiệm: ví được cộng ngay khi bạn bấm xác nhận, chưa kiểm tra tiền về.
        </Txt>
        {confirmError ? (
          <Txt weight="medium" size={14} color={colors.tuChoi} style={styles.trouble} accessibilityLiveRegion="polite">
            {confirmError}
          </Txt>
        ) : null}
      </SheetScreen>
    );
  }

  return (
    <SheetScreen
      header={<Header title={view.title} />}
      top={
        <View style={styles.top}>
          <GlassPanel drum radius={60} style={styles.glass}>
            <Txt
              weight="number"
              size={66}
              color={order.status === "FAILED" ? colors.trangNga : colors.vangDong}
              align="center"
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.15}
            >
              {formatMoney(order.amount)}
            </Txt>
            <Txt weight="bold" size={18} color={colors.trangNga} align="center">
              {view.inGlass}
            </Txt>
          </GlassPanel>
        </View>
      }
      footer={
        order.status === "FAILED" ? (
          <>
            <Button label="Nạp lại" onPress={() => router.replace(cardId ? { pathname: "/topup", params: { cardId } } : "/topup")} />
            <Button label="Về trang chủ" variant="outline" onPress={goHome} />
          </>
        ) : (
          <Button label="Về trang chủ" variant={order.status === "SUCCEEDED" ? "primary" : "outline"} onPress={goHome} />
        )
      }
    >
      <Txt>{view.text}</Txt>
      {order.status === "PENDING" && trouble ? (
        <Txt weight="medium" size={14} color={colors.tuChoi} style={styles.trouble} accessibilityLiveRegion="polite">
          {trouble}
        </Txt>
      ) : null}
      <View style={styles.rows}>
        <InfoRow label="Mã giao dịch" value={order.code} />
        <InfoRow label="Gửi lúc" value={dayTimeLabel(order.created_at)} />
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 14, paddingBottom: 14 },
  glass: { minHeight: 300, justifyContent: "center", gap: 6 },
  trouble: { marginTop: 10 },
  qr: { alignItems: "center", paddingVertical: 12 },
  rows: { marginTop: 14 },
});
