import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { colors, radii } from "@ticketbus/tokens";
import { Txt } from "@ticketbus/ui-mobile";
import { clock, OTP_LENGTH, RESEND_COOLDOWN_SEC, sanitizeOtp, secondsUntil } from "../../logic/otp";

/**
 * Sáu ô số (G2, G4). Một ô nhập trong suốt phủ lên cả hàng, nên tự chuyển ô,
 * xóa lùi, dán mã và gợi ý mã từ SMS đều do bàn phím lo.
 */
export function OtpForm({
  phone,
  code,
  onChange,
  error,
  devOtp,
  sentAt,
  expiresIn,
  blocked,
  resending,
  onResend,
}: {
  phone: string;
  code: string;
  onChange: (code: string) => void;
  error?: string;
  devOtp?: string;
  sentAt: number;
  expiresIn: number;
  /** Mã đang giữ không dùng được nữa: cho gửi lại ngay. */
  blocked?: boolean;
  resending?: boolean;
  onResend: () => void;
}) {
  const input = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [sentAt]);

  const expired = secondsUntil(sentAt, expiresIn, now) === 0;
  const wait = blocked || expired ? 0 : secondsUntil(sentAt, RESEND_COOLDOWN_SEC, now);
  const message = error ?? (expired ? "Mã đã hết hạn. Hãy gửi lại mã mới." : undefined);
  const cursor = Math.min(code.length, OTP_LENGTH - 1);

  return (
    <View>
      <Txt>Đã gửi mã {OTP_LENGTH} số đến {phone}</Txt>
      <View style={styles.row}>
        {Array.from({ length: OTP_LENGTH }, (_, i) => (
          <View key={i} style={[styles.box, focused && i === cursor && styles.boxActive, !!message && styles.boxError]}>
            <Txt weight="number" size={32} maxFontSizeMultiplier={1.2}>
              {code[i] ?? ""}
            </Txt>
          </View>
        ))}
        <TextInput
          ref={input}
          value={code}
          onChangeText={(v) => onChange(sanitizeOtp(v))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          keyboardType="number-pad"
          autoComplete="sms-otp"
          textContentType="oneTimeCode"
          autoFocus
          caretHidden
          selection={{ start: code.length, end: code.length }}
          selectionColor="transparent"
          underlineColorAndroid="transparent"
          accessibilityLabel="Mã xác nhận"
          style={styles.hidden}
        />
      </View>
      {message ? (
        <Txt weight="medium" size={14} color={colors.tuChoi} accessibilityLiveRegion="polite" style={styles.line}>
          {message}
        </Txt>
      ) : null}
      {wait > 0 ? (
        <Txt size={15} color={colors.chuPhu} style={styles.line}>
          Gửi lại mã sau {clock(wait)}
        </Txt>
      ) : (
        <Pressable onPress={onResend} disabled={resending} accessibilityRole="button" style={styles.resend}>
          <Txt weight="bold" size={15} color={colors.xanhXeBuyt}>
            {resending ? "Đang gửi lại…" : "Gửi lại mã"}
          </Txt>
        </Pressable>
      )}
      {devOtp ? (
        <Txt size={14} color={colors.chuPhu} style={styles.line}>
          Mã thử (bản chưa gửi SMS): {devOtp}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8, marginTop: 14 },
  box: {
    flex: 1,
    minHeight: 64,
    paddingVertical: 8,
    borderRadius: radii.input,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  boxActive: { borderColor: colors.xanhXeBuyt, borderWidth: 2.5 },
  boxError: { borderColor: colors.tuChoi },
  hidden: { ...StyleSheet.absoluteFillObject, color: "transparent", backgroundColor: "transparent" },
  line: { marginTop: 14 },
  resend: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start", marginTop: 6 },
});
