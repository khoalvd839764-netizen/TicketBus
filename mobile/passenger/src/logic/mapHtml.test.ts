import assert from "node:assert/strict";
import test from "node:test";
import { buildMapHtml, escapeHtml, safeJsonForScript } from "./mapHtml";

test("thoat ky tu HTML va chan </script> tu ten dia diem ngoai", () => {
  const xss = 'Chợ </script><script>alert("xss")</script> & <b>test</b>';
  assert.ok(!escapeHtml(xss).includes("<"));
  assert.ok(!escapeHtml(xss).includes("</script>"));
  assert.ok(!safeJsonForScript({ name: xss }).includes("</script>"));

  const html = buildMapHtml({
    center: [10.77, 106.69],
    user: null,
    markers: [{ id: "m1", ref: xss, name: xss, lat: 10.77, lng: 106.69 }],
    leafletCss: ".leaflet{}",
    leafletJs: "window.L=null;",
    pickEnabled: true,
  });

  // Không chứa chuỗi thô </script><script>alert
  assert.ok(!html.includes('</script><script>alert'));
  assert.ok(!html.includes('<b>test</b>'));
  // Đã thoát thành \u003c / &lt;
  assert.ok(html.includes("\\u003c") || html.includes("&lt;"));
  // Không tải Leaflet từ unpkg.com
  assert.ok(!html.includes("unpkg.com"));
  // Ghi nguồn đầy đủ
  assert.ok(html.includes("Overture Maps"));
  assert.ok(html.includes("OpenStreetMap"));
});
