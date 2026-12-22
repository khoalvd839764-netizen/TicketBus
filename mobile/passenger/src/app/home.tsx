import React, { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PassengerHome } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Banner, comingSoon, ErrorView, LoadingView, TabBar } from "../features/common/ui";
import { HomeScreen, type HomeAction, type HomeData } from "../features/home/HomeScreen";
import { formatMoney } from "../features/home/money";
import { dayTimeLabel } from "../logic/time";
import { formatApiError, usePassengerApi } from "../lib/api";
import { loadHomeCache, saveHomeCache } from "../lib/storage";

/** Phần cần gọi thêm cho cảnh báo J1, J2; thiếu thì bỏ câu đó, không đoán. */
interface Extra {
  minTopup?: number;
  refundsEarlyExit?: boolean;
}

/** H1 · Trang chủ, kèm J1 số dư thấp và J2 đang nợ. */
export default function HomeRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, session } = usePassengerApi();
  const userId = session?.user_id;
  const [home, setHome] = useState<PassengerHome | null>(null);
  const [extra, setExtra] = useState<Extra>({});
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<{ message: string; isOffline: boolean } | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await api.getPassengerHome();
      setHome(res);
      setError(null);
      void saveHomeCache(userId, res);
      if (res.debt) {
        const opt = await api.getTopupOptions().catch(() => null);
        setExtra({ minTopup: opt?.min_amount });
      } else if (res.low_balance) {
        const route = await api.getPublicRoute(res.low_balance.route.id).catch(() => null);
        setExtra({ refundsEarlyExit: route?.fare_mode === "STOP_COUNT" });
      }
    } catch (err) {
      setError(formatApiError(err));
      const cached = await loadHomeCache<PassengerHome>(userId);
      if (cached) setHome((prev) => prev ?? cached);
    }
  }, [api, userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  if (!session) return null;

  if (!home) {
    return (
      <View style={[styles.fallback, { paddingTop: insets.top }]}>
        {error ? (
          <ErrorView message={error.message} isOffline={error.isOffline} onRetry={() => void load()} onDark />
        ) : (
          <LoadingView message="Đang tải số dư…" onDark />
        )}
        <TabBar active="home" />
      </View>
    );
  }

  const { debt, low_balance: low } = home;
  const name = home.full_name?.trim().split(/\s+/).pop() || "bạn";
  const data: HomeData = {
    name,
    balance: home.balance,
    dayCap: home.daily_cap ? { spent: home.today_spent, limit: home.daily_cap } : undefined,
    frequentRoutes: home.frequent_routes.map((r) => r.ref),
    alert: debt ? "debt" : low ? "low" : undefined,
    note: debt && extra.minTopup ? `Nạp ít nhất ${formatMoney(extra.minTopup)} một lần` : undefined,
  };

  let banner: React.ReactNode = null;
  if (error) {
    banner = (
      <Banner
        tone="dark"
        title={error.isOffline ? "Không có mạng" : "Chưa cập nhật được"}
        message="Số dư đang hiện là của lần tải trước."
      />
    );
  }
  if (debt) {
    banner = (
      <>
        {banner}
        <Banner
          tone="chan"
          title={`Đang nợ ${formatMoney(debt.amount)}, chưa đi xe được`}
          message={
            debt.latest
              ? `Tuyến ${debt.latest.route.ref}, ${dayTimeLabel(debt.latest.scanned_at).replace("Hôm", "hôm")}. Xe mất mạng nên tiền tính sau.`
              : "Nạp tiền để trả nợ rồi đi tiếp."
          }
        />
      </>
    );
  } else if (low) {
    banner = (
      <>
        {banner}
        <Banner
          tone="nhac"
          title={`Chưa đủ đi tuyến ${low.route.ref}`}
          message={`Cần ít nhất ${formatMoney(low.required)} khi lên xe.${extra.refundsEarlyExit ? " Xuống sớm được hoàn lại." : ""}`}
        />
      </>
    );
  }

  const onAction = (action: HomeAction) => {
    if (action === "topUp") router.push("/topup");
    else if (action === "wallet") router.push("/wallet");
    else if (action === "debtTrip") {
      // Không có lượt gây nợ thì mở lịch sử chuyến
      router.push(debt?.latest ? `/trips/${debt.latest.scan_id}` : "/trips");
    } else comingSoon();
  };

  return <HomeScreen data={data} banner={banner} refreshing={refreshing} onRefresh={() => void refresh()} onAction={onAction} />;
}

const styles = StyleSheet.create({
  fallback: { flex: 1, backgroundColor: colors.xanhXeBuyt, justifyContent: "center" },
});
