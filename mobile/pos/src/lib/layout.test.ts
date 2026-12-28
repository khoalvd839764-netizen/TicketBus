import assert from "node:assert/strict";
import test from "node:test";
import { computeLayout } from "./layout";

test("dien thoai 360x800 khong phai tablet va khong wide", () => {
  assert.deepEqual(computeLayout(360, 800), { tablet: false, wide: false });
});

test("dien thoai xoay ngang 800x360 khong phai tablet va khong wide", () => {
  assert.deepEqual(computeLayout(800, 360), { tablet: false, wide: false });
});

test("may tinh bang doc 777x1164 la tablet nhung khong wide", () => {
  assert.deepEqual(computeLayout(777, 1164), { tablet: true, wide: false });
});

test("may tinh bang ngang 1164x777 la tablet va wide", () => {
  assert.deepEqual(computeLayout(1164, 777), { tablet: true, wide: true });
});

test("canh bang dung 600 va 840", () => {
  assert.deepEqual(computeLayout(840, 600), { tablet: true, wide: true });
  assert.deepEqual(computeLayout(840, 840), { tablet: true, wide: false });
  assert.deepEqual(computeLayout(839, 600), { tablet: true, wide: false });
  assert.deepEqual(computeLayout(840, 599), { tablet: false, wide: true });
});
