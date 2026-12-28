// Khóa dọc cho điện thoại (cạnh ngắn < 600dp), cho phép xoay tự do trên máy tính bảng.
const { withMainActivity } = require("expo/config-plugins");

const MARKER = "smallestScreenWidthDp < 600";
const SNIPPET = [
  "    requestedOrientation =",
  "      if (resources.configuration.smallestScreenWidthDp < 600) {",
  "        android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT",
  "      } else {",
  "        android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER",
  "      }",
].join("\n");

module.exports = function withTabletRotation(config) {
  return withMainActivity(config, (cfg) => {
    const src = cfg.modResults.contents;
    if (src.includes(MARKER)) return cfg;
    const next = src.replace(/(super\.onCreate\([^\n]*\))/, `$1\n${SNIPPET}`);
    cfg.modResults.contents = next;
    return cfg;
  });
};
