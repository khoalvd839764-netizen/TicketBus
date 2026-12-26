import React, { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ActiveTrip, PassengerHome } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { useWaitedLong } from "@ticketbus/ui-mobile";
import { Banner, ErrorView, TabBar } from "../features/common/ui";
import { HomeScreen, type HomeAction, type HomeData } from "../features/home/HomeScreen";
import { formatMoney } from "../features/home/money";
import { concessionBenefit, concessionName, concessionTerm, currentPass, ekycAlert, passSummary } from "../logic/account";
import { describeTrip } from "../logic/history";
import { pickParams } from "../logic/exit";
import { dayLabel, dayTimeLabel, timeOf } from "../logic/time";
import { formatApiError, usePassengerApi } from "../lib/api";
import { saveParams } from "../lib/exitStore";
import { withCache } from "../lib/fileStore";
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
  const [activeTrip, setActiveTrip] = useState<ActiveTrip | null>(null);
  const [more, setMore] = useState<Pick<HomeData, "pass" | "priority" | "recentTrips" | "unread" | "browseRoutes">>({});
  const [identity, setIdentity] = useState<ReturnType<typeof ekycAlert>>(null);
  /** Lần đi gần nhất theo số tuyến, cho mục "Tuyến của bạn". */
  const [lastRide, setLastRide] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<{ message: string; isOffline: boolean } | null>(null);

  const slow = useWaitedLong(!home && !error);

  /** Phần phụ của Trang chủ: lỗi mục nào thì bỏ mục đó, không chặn số dư. */
  const loadMore = useCallback(async () => {
    // Danh sách hồ sơ lỗi thì coi như không có hồ sơ chờ, thẻ vẫn mở được màn để xem
    Promise.all([api.getPassengerMe(), api.listConcessionApplications().then((r) => r.items, () => [])]).then(
      ([me, apps]) => {
        const c = me.concession;
        setIdentity(ekycAlert(me));
        const pending = apps.some((a) => a.status === "SUBMITTED");
        setMore((prev) => ({
          ...prev,
          unread: me.unread_notifications,
          priority: c
            ? { title: concessionName(c.kind), note: `${concessionBenefit(c.kind, me.concession_rules)}, ${concessionTerm(c.until)}` }
            : {
                title: "Đối tượng ưu tiên",
                note: pending ? "Hồ sơ HSSV đang chờ duyệt" : `HSSV, người từ ${me.concession_rules.elderly_min_age} tuổi: đăng ký ưu đãi`,
              },
        }));
      },
      () => undefined,
    );
    api.listPassengerTrips({ limit: 20 }).then(
      (res) => {
        const last: Record<string, string> = {};
        for (const trip of res.items) {
          last[trip.route.ref] ??= `Đi gần nhất: ${dayLabel(trip.boarded_at).replace("Hôm", "hôm")}, ${describeTrip(trip).amount}`;
        }
        setLastRide(last);
        setMore((prev) => ({
          ...prev,
          recentTrips: res.items.slice(0, 3).map((trip) => {
            const d = describeTrip(trip);
            return { id: trip.id, title: `Tuyến ${trip.route.ref}, ${dayTimeLabel(trip.boarded_at)}`, note: d.note ?? d.title, amount: d.amount };
          }),
        }));
      },
      () => undefined,
    );
    api.listPublicRoutes().then(
      (res) =>
        setMore((prev) => ({
          ...prev,
          browseRoutes: res.items.slice(0, 10).map((r) => ({ id: r.id, ref: r.ref, name: r.name, fare: r.listed_fare, byStops: r.fare_mode === "STOP_COUNT" })),
        })),
      () => undefined,
    );
    try {
      const pass = currentPass((await api.listPassengerPasses()).items);
      const routeId = pass?.kind === "MONTH_ROUTE" ? pass.route_ids[0] : undefined;
      const ref = routeId ? await api.getPublicRoute(routeId).then((r) => r.ref, () => undefined) : undefined;
      setMore((prev) => ({ ...prev, pass: pass ? { routeRef: ref, ...passSummary(pass, ref, Date.now()) } : undefined }));
    } catch {
      // Không có mạng thì giữ thẻ vé đang hiện
    }
  }, [api]);

  const load = useCallback(async () => {
    if (!userId) return;
    // Lưu lại để lúc xuống xe mất mạng vẫn mở được màn xác nhận
    withCache(`active_trip_${userId}`, () => api.getActiveTrip()).then(
      (r) => {
        setActiveTrip(r.data.active_trip);
        if (r.data.active_trip) void saveParams(userId, pickParams(r.data.active_trip));
      },
      () => setActiveTrip(null),
    );
    void loadMore();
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
  }, [api, userId, loadMore]);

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

  const onAction = (action: HomeAction) => {
    if (action === "topUp") router.push("/topup");
    else if (action === "wallet") router.push("/wallet");
    else if (action === "exit") router.push("/exit-confirm");
    else if (action === "qr") router.push("/qr");
    else if (action === "buyPass") router.push("/passes");
    else if (action === "pass") router.push("/passes?view=mine");
    else if (action === "previewFare") router.push("/routes/fare-preview");
    else if (action === "debtTrip") {
      // Không có lượt gây nợ thì mở lịch sử chuyến
      const latest = home?.debt?.latest;
      router.push(latest ? `/trips/${latest.scan_id}` : "/trips");
    } else if (action === "search") router.push("/routes/journey");
    else if (action === "routes") router.push("/routes");
    else if (action === "priority") router.push("/concession");
    else if (action === "trips") router.push("/trips");
    else if (action === "notifications") router.push("/notifications");
    else if (action.startsWith("trip:")) router.push(`/trips/${action.slice(5)}`);
    else if (action.startsWith("route:")) router.push(`/routes/${action.slice(6)}`);
  };

  if (!home && !error) {
    return (
      <HomeScreen
        loading
        data={{ name: "bạn", balance: 0, frequentRoutes: [], note: slow ? "Mạng đang chậm, vẫn đang tải số dư." : undefined }}
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        onAction={onAction}
      />
    );
  }

  if (!home) {
    return (
      <View style={[styles.fallback, { paddingTop: insets.top }]}>
        <ErrorView message={error?.message ?? ""} isOffline={error?.isOffline ?? false} onRetry={() => void load()} onDark />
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
    frequentRoutes: home.frequent_routes.map((r) => ({ ...r, note: lastRide[r.ref] })),
    alert: debt ? "debt" : low ? "low" : undefined,
    activeTrip: activeTrip?.exit_methods.length
      ? {
          routeRef: activeTrip.route.ref,
          boarded: activeTrip.board_stop
            ? `Lên tại ${activeTrip.board_stop.name} lúc ${timeOf(activeTrip.boarded_at)}`
            : `Lên xe lúc ${timeOf(activeTrip.boarded_at)}`,
          paid: `Đã thu ${formatMoney(activeTrip.fare_charged)}`,
          app: activeTrip.exit_methods.includes("APP"),
          reader: activeTrip.exit_methods.includes("READER"),
        }
      : undefined,
    note: debt && extra.minTopup ? `Nạp ít nhất ${formatMoney(extra.minTopup)} một lần` : undefined,
    ...more,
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

  if (identity) {
    banner = (
      <>
        {banner}
        <Banner tone="chan" title={identity.title} message={identity.message} onPress={() => router.push("/ekyc")} />
      </>
    );
  }

  return <HomeScreen data={data} banner={banner} refreshing={refreshing} onRefresh={() => void refresh()} onAction={onAction} />;
}

const styles = StyleSheet.create({
  fallback: { flex: 1, backgroundColor: colors.xanhXeBuyt, justifyContent: "center" },
});
