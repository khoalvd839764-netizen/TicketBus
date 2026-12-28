import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const src = path.resolve(process.cwd(), "src");
const tokensCss = path.resolve(process.cwd(), "../../packages/tokens/src/tokens.css");

const files = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? files(full) : [full];
  });
const read = (file) => fs.readFileSync(file, "utf8");

test("mọi var(--x) trong src đều được định nghĩa ở tokens.css hoặc index.css", () => {
  const defined = new Set(
    [tokensCss, path.join(src, "index.css")].flatMap((f) =>
      [...read(f).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]),
    ),
  );
  const missing = files(src).flatMap((f) =>
    [...read(f).matchAll(/var\(\s*(--[\w-]+)/g)]
      .filter((m) => !defined.has(m[1]))
      .map((m) => `${path.relative(src, f)}: ${m[1]}`),
  );
  assert.deepEqual(missing, []);
});

test("index.css không định nghĩa biến bí danh của token", () => {
  assert.equal(
    /--[\w-]+\s*:\s*var\(--(mau|nhan|font|cach|bo|vien)-/.test(read(path.join(src, "index.css"))),
    false,
  );
});

test("không gõ thẳng mã màu trong src", () => {
  const stripRolePalettes = (css) => css.replace(/^\s*--(web|it|dv|vk)-[\w-]+\s*:\s*#[0-9a-fA-F]{6};$/gm, "");
  const hits = files(src).filter((f) => {
    const rel = path.relative(src, f);
    const content = rel === "index.css" ? stripRolePalettes(read(f)) : read(f);
    return /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(\s*\d/.test(content);
  });
  assert.deepEqual(
    hits
      .map((f) => path.relative(src, f))
      .filter((f) => f !== "index.css" || /#[0-9a-fA-F]{3}/.test(stripRolePalettes(read(path.join(src, f))))),
    [],
  );
});

test("chỉ remembered.ts dùng localStorage, và không lưu token", () => {
  for (const f of files(src)) {
    if (f.endsWith("remembered.ts")) {
      assert.equal(/access_token|refresh_token/.test(read(f)), false, f);
      continue;
    }
    assert.equal(/\b(localStorage|sessionStorage)\b/.test(read(f)), false, f);
  }
});

test("màn không tự gọi fetch, không nhập thẳng bản giả lập", () => {
  for (const f of files(src)) {
    // api.ts bọc fetch cho client API, không phải màn
    if (!f.endsWith("features/auth/api.ts")) assert.equal(/\bfetch\(/.test(read(f)), false, f);
    assert.equal(/api-client\/src\/mock/.test(read(f)), false, f);
  }
});

test("khóa chính sách ở màn Giá và chính sách đều có trong từ điển dữ liệu", () => {
  const dict = read(path.resolve(process.cwd(), "../../docs/05-database/tu-dien-du-lieu.md"));
  const known = new Set(dict.match(/\| `key` \| text \|.*\| TRANSFER_MINUTES.*\|/)[0].match(/\b[A-Z]+(?:_[A-Z]+)+\b/g));
  const page = read(path.join(src, "pages/FaresPoliciesPage.tsx"));
  const used = [...page.matchAll(/(?:policyMap\.|useState\(\"|value=\")([A-Z]+(?:_[A-Z]+)+)\b/g)]
    .map((m) => m[1])
    .filter((k) => !["MONTH_ROUTE", "MONTH_ALL"].includes(k));
  assert.ok(used.length >= 5);
  assert.deepEqual(used.filter((k) => !known.has(k)), []);
});

test("mọi tham số chính sách trong từ điển dữ liệu đều có tên tiếng Việt", () => {
  const dict = read(path.resolve(process.cwd(), "../../docs/05-database/tu-dien-du-lieu.md"));
  const keys = dict.match(/\| `key` \| text \|.*\| TRANSFER_MINUTES.*\|/)[0].match(/\b[A-Z]+(?:_[A-Z]+)+\b/g);
  const names = read(path.join(src, "features/policies.ts"));
  assert.ok(keys.length >= 40);
  assert.deepEqual(keys.filter((k) => !new RegExp(`^\\s*${k}:`, "m").test(names)), []);
});
