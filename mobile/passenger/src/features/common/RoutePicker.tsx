import React, { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import type { RouteSummary } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { RouteBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import { filterRoutes } from "../../logic/routes";

/** Ít tuyến thì vuốt là đủ, không cần ô tìm. */
const SEARCH_FROM = 12;

/** Dải chọn tuyến theo số tuyến, có ô tìm khi nhiều tuyến. */
export function RoutePicker({ routes, value, onChange }: { routes: RouteSummary[]; value: string | null; onChange: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => filterRoutes(routes, query, value), [routes, query, value]);
  const chosen = routes.find((r) => r.id === value);
  return (
    <View style={styles.wrap}>
      {routes.length > SEARCH_FROM ? (
        <TextInput value={query} onChangeText={setQuery} placeholder="Tìm số tuyến hoặc tên bến" accessibilityLabel="Tìm tuyến" />
      ) : null}
      <FlatList
        horizontal
        data={shown}
        keyExtractor={(r) => r.id}
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        renderItem={({ item: r }) => (
          <Pressable
            onPress={() => onChange(r.id)}
            accessibilityRole="radio"
            accessibilityLabel={`Tuyến ${r.ref}, ${r.name}`}
            accessibilityState={{ checked: r.id === value }}
            style={[styles.item, r.id === value && styles.on]}
          >
            <RouteBadge refCode={r.ref} />
          </Pressable>
        )}
        ListEmptyComponent={<Txt size={14} color={colors.chuPhu}>Không có tuyến nào khớp.</Txt>}
      />
      {/* Nhiều mạng xe buýt có số tuyến trùng nhau, nên luôn ghi tên tuyến đang chọn */}
      {chosen ? <Txt size={14} color={colors.chuPhu}>{chosen.name}</Txt> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { gap: 8 },
  item: { padding: 3, borderWidth: 2, borderColor: "transparent", borderRadius: radii.input },
  on: { borderColor: colors.vangDong },
});
