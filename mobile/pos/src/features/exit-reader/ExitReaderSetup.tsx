import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ApiError } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, TextInput, Txt } from "@ticketbus/ui-mobile";

export interface VehicleOption {
  plate: string;
  has_exit_reader?: boolean;
}

/** P1: IT chuẩn bị máy làm đầu đọc cửa ra và gắn vào xe của đơn vị. */
export function ExitReaderSetup({
  onBind,
  onCancel,
}: {
  onBind: (params: { username: string; password: string; vehiclePlate?: string; deviceName: string }) => Promise<VehicleOption[] | void>;
  onCancel?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [deviceName, setDeviceName] = useState("Đầu đọc cửa sau");
  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const [selectedPlate, setSelectedPlate] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (busy) return;
    if (!username.trim() || !password) {
      setError("Nhập đầy đủ tài khoản IT đơn vị và mật khẩu.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const list = await onBind({
        username: username.trim(),
        password,
        vehiclePlate: selectedPlate || undefined,
        deviceName: deviceName.trim() || "Đầu đọc cửa sau",
      });
      if (Array.isArray(list) && list.length > 0) {
        setVehicles(list);
        const firstFree = list.find((v) => !v.has_exit_reader);
        setSelectedPlate(firstFree?.plate ?? list[0].plate);
      }
    } catch (err) {
      if (err instanceof ApiError && err.problem.code === "VEHICLE_REQUIRED") {
        const list = (err.problem as unknown as { vehicles?: VehicleOption[] }).vehicles ?? [];
        setVehicles(list);
        const firstFree = list.find((v) => !v.has_exit_reader);
        if (firstFree) setSelectedPlate(firstFree.plate);
        setError("Chọn xe để gắn đầu đọc cửa ra.");
      } else if (err instanceof ApiError) {
        setError(err.problem.detail || err.problem.title);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Không gắn được đầu đọc cửa ra.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 20) }]}>
        <Txt weight="bold" size={26} color={colors.trangNga}>
          Đặt làm đầu đọc cửa ra
        </Txt>
        <Txt size={14} color={colors.trangNga} style={{ opacity: 0.85 }}>
          Máy sẽ chỉ nhận quẹt xuống, không bán vé, không soát vé lên.
        </Txt>
      </View>

      <ScrollView
        style={styles.sheet}
        contentContainerStyle={[styles.body, { paddingBottom: Math.max(insets.bottom, 24) }]}
        keyboardShouldPersistTaps="handled"
      >
        {error ? <Alert tone="chan" title="Lưu ý" message={error} /> : null}

        {vehicles.length === 0 ? (
          <View style={{ gap: 12 }}>
            <TextInput
              label="Tài khoản IT đơn vị"
              value={username}
              onChangeText={(v) => {
                setUsername(v);
                setError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextInput
              label="Mật khẩu"
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setError(null);
              }}
              secureTextEntry
            />
            <TextInput
              label="Tên máy đầu đọc"
              value={deviceName}
              onChangeText={setDeviceName}
            />
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Txt weight="semibold" size={14} color={colors.chuPhu}>
              Chọn xe
            </Txt>
            {vehicles.map((v) => {
              const active = selectedPlate === v.plate;
              return (
                <Pressable
                  key={v.plate}
                  disabled={Boolean(v.has_exit_reader)}
                  style={[
                    styles.vehicleCard,
                    active && styles.vehicleCardActive,
                    v.has_exit_reader && styles.vehicleCardDisabled,
                  ]}
                  onPress={() => setSelectedPlate(v.plate)}
                >
                  <Txt weight="number" size={18} color={colors.muc}>
                    {v.plate}
                  </Txt>
                  <Txt size={13} color={colors.chuPhu}>
                    {v.has_exit_reader ? "Đã có máy" : "Chưa có máy"}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        )}

        <View style={{ gap: 10, paddingTop: 8 }}>
          <Button
            label={
              vehicles.length > 0 && selectedPlate
                ? `Gắn vào xe ${selectedPlate}`
                : "Tiếp tục chọn xe"
            }
            loading={busy}
            disabled={busy || (vehicles.length > 0 && !selectedPlate)}
            onPress={() => void handleSubmit()}
          />
          {onCancel ? (
            <Button variant="outline" label="Quay lại" disabled={busy} onPress={onCancel} />
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  header: { paddingHorizontal: 22, paddingBottom: 20, gap: 6 },
  sheet: {
    flex: 1,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
  },
  body: { padding: 22, gap: 16, flexGrow: 1, justifyContent: "space-between" },
  vehicleCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
  vehicleCardActive: {
    borderColor: colors.xanhXeBuyt,
    backgroundColor: colors.khoiNen,
  },
  vehicleCardDisabled: { opacity: 0.5 },
});
