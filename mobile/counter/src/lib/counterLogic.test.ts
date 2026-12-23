import assert from "node:assert/strict";
import test from "node:test";
import { calculateCardReturnPayout, isMoneyActionEnabled, LOOKUP_REASON_LABELS } from "./counterLogic";

test("tra the: uu tien coc truoc, gioi han theo han muc, phan du giu lai trong vi", () => {
  const res = calculateCardReturnPayout({
    depositAmount: 20_000,
    walletBalance: 280_000,
    debtBalance: 0,
    cardDamaged: false,
    shiftCash: 350_000,
    refundLimit: 200_000,
  });
  assert.equal(res.allowed, true);
  assert.equal(res.depositRefunded, 20_000);
  assert.equal(res.balanceRefunded, 180_000);
  assert.equal(res.totalPaidOut, 200_000);
  assert.equal(res.keptInWallet, 100_000);
});

test("tra the: quy ca khong du tien coc thi chan chua nhan the", () => {
  const res = calculateCardReturnPayout({
    depositAmount: 20_000,
    walletBalance: 50_000,
    debtBalance: 0,
    cardDamaged: false,
    shiftCash: 10_000,
    refundLimit: 200_000,
  });
  assert.equal(res.allowed, false);
  assert.equal(res.totalPaidOut, 0);
  assert.match(res.blockedReason ?? "", /không đủ/);
});

test("mat mang khoa moi nut dinh toi tien", () => {
  assert.equal(isMoneyActionEnabled(false, true), false);
  assert.equal(isMoneyActionEnabled(true, false), false);
  assert.equal(isMoneyActionEnabled(true, true), true);
  assert.equal(LOOKUP_REASON_LABELS.COMPLAINT, "Khiếu nại");
});
