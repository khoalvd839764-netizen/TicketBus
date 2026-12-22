// Sinh src/icons.generated.ts từ docs/07-ui-ux/icon (xuất từ Figma).
// Chạy lại khi Figma đổi icon: npm --workspace=packages/ui-mobile run icons
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "../../../docs/07-ui-ux/icon");
const files = readdirSync(source).filter((f) => f.endsWith(".svg")).sort();
const rows = files.map((f) => {
  const xml = readFileSync(join(source, f), "utf8").replace(/\s*\n\s*/g, "").trim();
  return `  ${JSON.stringify(f.replace(".svg", ""))}: ${JSON.stringify(xml)},`;
});
writeFileSync(
  join(here, "../src/icons.generated.ts"),
  `// Sinh tự động bằng scripts/build-icons.mjs, không sửa tay.\nexport const iconXml = {\n${rows.join("\n")}\n} as const;\n\nexport type IconName = keyof typeof iconXml;\n`,
);
console.log(`${files.length} icon`);
