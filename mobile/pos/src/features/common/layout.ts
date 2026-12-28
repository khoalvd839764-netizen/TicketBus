import { useWindowDimensions } from "react-native";
import { computeLayout, type LayoutInfo } from "../../lib/layout";

export { computeLayout, type LayoutInfo };

export function useLayout(): LayoutInfo {
  const { width, height } = useWindowDimensions();
  return computeLayout(width, height);
}
