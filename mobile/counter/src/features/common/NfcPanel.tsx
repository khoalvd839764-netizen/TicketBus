import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet } from "react-native";
import { useFocusEffect } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Button, GlassPanel, Icon, Txt } from "@ticketbus/ui-mobile";
import { createNfcReader, waitForCard } from "../../lib/nfc";

export const nfcReader = createNfcReader();

/**
 * Ô "chạm thẻ" trên nền trống đồng. Mở màn là chờ thẻ, có hạn và nút hủy; rời màn thì tắt đọc.
 */
export function NfcPanel({
  title,
  hint,
  cardUid,
  disabled = false,
  onCard,
}: {
  title: string;
  hint?: string;
  cardUid?: string;
  disabled?: boolean;
  onCard: (uid: string) => void;
}) {
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const onCardRef = useRef(onCard);
  onCardRef.current = onCard;

  const cancel = useCallback(() => {
    cancelRef.current?.();
    cancelRef.current = null;
    setWaiting(false);
  }, []);

  const start = useCallback(() => {
    cancelRef.current?.();
    setError(null);
    setWaiting(true);
    cancelRef.current = waitForCard(nfcReader, {
      card: (uid) => {
        setWaiting(false);
        onCardRef.current(uid);
      },
      fail: (reason) => {
        setWaiting(false);
        setError(reason === "timeout" ? "Chưa thấy thẻ. Bấm để đọc lại." : "Máy không có NFC hoặc NFC đang tắt.");
      },
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!disabled) start();
      return cancel;
    }, [cancel, disabled, start]),
  );

  return (
    <GlassPanel drum style={styles.panel}>
      <Icon name="nfc" size={44} color={colors.vangDong} />
      <Txt weight="bold" size={22} color={colors.trangNga} align="center">
        {cardUid ? `Đã đọc thẻ ${cardUid}` : title}
      </Txt>
      {hint ? (
        <Txt size={14} color={colors.trangNga} align="center">
          {hint}
        </Txt>
      ) : null}
      {error ? (
        <Txt size={14} color={colors.vangDong} align="center">
          {error}
        </Txt>
      ) : null}
      {waiting ? (
        <>
          <ActivityIndicator color={colors.vangDong} />
          <Button compact variant="onDark" label="Hủy chờ thẻ" onPress={cancel} />
        </>
      ) : (
        <Button compact variant="accent" label={cardUid ? "Đọc thẻ khác" : "Đọc thẻ NFC"} disabled={disabled} onPress={start} />
      )}
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  panel: { minHeight: 260, alignItems: "center", justifyContent: "center", gap: 10, padding: 22 },
});
