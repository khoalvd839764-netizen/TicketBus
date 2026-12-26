// Android chặn http:// ở bản release. Bản demo gọi gateway trong mạng LAN không có HTTPS,
// nên chỉ mở khi địa chỉ backend lúc prebuild là http://; dùng https:// thì vẫn chặn.
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = function withLanHttp(config) {
  const allow = (process.env.EXPO_PUBLIC_API_BASE_URL || "").startsWith("http://");
  return withAndroidManifest(config, (cfg) => {
    cfg.modResults.manifest.application[0].$["android:usesCleartextTraffic"] = String(allow);
    return cfg;
  });
};
