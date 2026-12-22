import React from "react";
import { Redirect } from "expo-router";
import { ToastAndroid } from "react-native";
import { homeSample } from "../dev/homeSample";
import { HomeScreen } from "../features/home/HomeScreen";

/** H1 · Trang chủ. Hiện chỉ là bản xem giao diện với số liệu mẫu; FE02 nối đăng nhập và API. */
export default function HomeRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  const notReady = () => ToastAndroid.show("Màn này chưa làm.", ToastAndroid.SHORT);
  return <HomeScreen data={homeSample} onAction={notReady} onTab={(key) => key !== "home" && notReady()} />;
}
