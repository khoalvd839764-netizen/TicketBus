import React from "react";
import { Pressable, ScrollView, StyleSheet } from "react-native";
import type { RouteSummary } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { RouteBadge } from "@ticketbus/ui-mobile";

/** Dải chọn tuyến theo số tuyến. */
export function RoutePicker({ routes, value, onChange }: { routes: RouteSummary[]; value: string | null; onChange: (id: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {routes.map((r) => (
        <Pressable
          key={r.id}
          onPress={() => onChange(r.id)}
          accessibilityRole="radio"
          accessibilityLabel={`Tuyến ${r.ref}, ${r.name}`}
          accessibilityState={{ checked: r.id === value }}
          style={[styles.item, r.id === value && styles.on]}
        >
          <RouteBadge refCode={r.ref} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 8 },
  item: { padding: 3, borderWidth: 2, borderColor: "transparent", borderRadius: radii.input },
  on: { borderColor: colors.vangDong },
});
