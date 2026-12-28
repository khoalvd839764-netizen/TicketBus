import { Easing, type Animated } from "react-native";

/**
 * Chuyển tab: màn cũ tan hết rồi màn mới mới hiện, kèm trượt nhẹ.
 * Không cho hai màn mờ chồng lên nhau vì nền trong suốt làm chữ bị nhòe.
 */
export const TAB_TRANSITION = {
  transitionSpec: {
    animation: "timing" as const,
    config: { duration: 220, easing: Easing.inOut(Easing.quad) },
  },
  sceneStyleInterpolator: ({ current }: { current: { progress: Animated.Value } }) => ({
    sceneStyle: {
      opacity: current.progress.interpolate({ inputRange: [-1, -0.5, 0, 0.5, 1], outputRange: [0, 0, 1, 0, 0] }),
      transform: [{ translateX: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [-22, 0, 22] }) }],
    },
  }),
};
