import React from "react";
import { StyleSheet, View } from "react-native";
import { badges, colors, radii } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";
import type { GuideFix, GuideStep } from "../../logic/guide";
import { pickupPlace, pickupText } from "../../logic/pickup";
import type { usePickup } from "./usePickup";

const HINT = {
  NO_GPS: "Bật vị trí để báo xe tới đón.",
  WEAK: "GPS đang yếu. Ra chỗ thoáng để báo xe tới đón.",
  FAR: "Tới gần trạm rồi bạn báo được cho xe tới đón.",
} as const;

/** Nút báo xe đón ở bước chờ xe, và tình trạng sau khi báo. */
export function PickupCard({ pickup, step, fix, signedIn, onSignIn }: {
  pickup: ReturnType<typeof usePickup>;
  step: Extract<GuideStep, { kind: "BOARD" }>;
  fix: GuideFix | null;
  signedIn: boolean;
  onSignIn: () => void;
}) {
  if (!signedIn) return <Button variant="outline" label="Đăng nhập để báo xe đón" onPress={onSignIn} />;
  if (pickup.active) {
    const text = pickupText(pickup.active, pickup.lost);
    const tone = badges[text.tone === "ok" ? "tot" : "cho"];
    const others = pickup.active.routes.slice(1);
    return (
      <View style={[styles.card, { backgroundColor: tone.bg }]} accessibilityLiveRegion="polite">
        <Txt weight="bold" size={16} color={tone.fg}>{text.title}</Txt>
        <Txt size={14}>{text.note}</Txt>
        {others.length ? <Txt size={14}>Các tuyến cũng đi được: {others.join(", ")}.</Txt> : null}
        <Button compact variant="outline" label="Hủy báo xe" onPress={pickup.cancel} />
      </View>
    );
  }
  const place = pickupPlace(fix, step.target);
  return (
    <View style={styles.gap}>
      {pickup.message ? <Txt size={14} color={colors.tuChoi}>{pickup.message}</Txt> : null}
      {place === "AT_STOP" ? (
        <Button label={pickup.busy ? "Đang báo xe…" : "Báo xe tới đón tôi ở đây"} disabled={pickup.busy} onPress={() => void pickup.ask()} />
      ) : (
        <Txt size={14} color={colors.chuPhu}>{HINT[place]}</Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 6, padding: 14, borderRadius: radii.input },
  gap: { gap: 6 },
});
