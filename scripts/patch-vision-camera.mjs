// Thư viện camera bản Android luôn phân tích mã ở 640x480, bỏ qua `format` của app, nên QR nhỏ trên CCCD và
// QR vé dày rất khó đọc. Bản vá cho bộ quét mã dùng đúng độ phân giải của `format`. Chạy lại nhiều lần không sao.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(
  root,
  "node_modules/react-native-vision-camera/android/src/main/java/com/mrousavy/camera/core/CameraSession+Configuration.kt",
);
const MARK = "// TicketBus: quet ma theo do phan giai cua format";
const BEFORE = "    val analyzer = ImageAnalysis.Builder().build()\n    val pipeline = CodeScannerPipeline(";
const AFTER = `    ${MARK}
    val analyzer = ImageAnalysis.Builder().also { analysis ->
      if (format != null) {
        val resolutionSelector = ResolutionSelector.Builder()
          .forSize(format.videoSize)
          .setAllowedResolutionMode(ResolutionSelector.PREFER_CAPTURE_RATE_OVER_HIGHER_RESOLUTION)
          .build()
        analysis.setResolutionSelector(resolutionSelector)
      }
    }.build()
    val pipeline = CodeScannerPipeline(`;

const source = fs.readFileSync(file, "utf8");
if (!source.includes(MARK)) {
  if (source.split(BEFORE).length !== 2) {
    console.error("Không vá được react-native-vision-camera: mã nguồn đã đổi. Xem scripts/patch-vision-camera.mjs.");
    process.exit(1);
  }
  fs.writeFileSync(file, source.replace(BEFORE, AFTER));
  console.log("Đã vá react-native-vision-camera.");
}
