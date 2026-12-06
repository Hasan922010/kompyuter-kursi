import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  addMonthsSafe,
  calcAge,
  computePeriodChainStep,
  computeStudentBalance,
  determineCertificateEligibility,
  formatPaymentTypeUz,
  isPeriodLocked,
  isWeekday,
  normalizeDateInput,
  toDateStr,
} from "./billing-math.ts";

describe("date helpers", () => {
  it("formats local dates without UTC shift", () => {
    const d = new Date(2026, 4, 1); // May 1, 2026 local midnight
    assert.equal(toDateStr(d), "2026-05-01");
    assert.equal(normalizeDateInput("2026-05-01"), "2026-05-01");
  });

  it("clamps month overflow in addMonthsSafe", () => {
    const jan31 = new Date(2026, 0, 31);
    assert.equal(toDateStr(addMonthsSafe(jan31, 1)), "2026-02-28");
    assert.equal(toDateStr(addMonthsSafe(jan31, 2)), "2026-03-31");
  });

  it("identifies weekdays vs weekends", () => {
    assert.equal(isWeekday("2026-05-01"), true); // Friday
    assert.equal(isWeekday("2026-05-02"), false); // Saturday
    assert.equal(isWeekday("2026-05-03"), false); // Sunday
  });
});

describe("billing balance and credit chain", () => {
  it("computes student debt and credit with openingBalance and weeklyDays", () => {
    const res = computeStudentBalance({
      monthlyFee: 600000,
      weeklyDays: 5,
      openingBalance: -50000,
      totalPaid: 300000,
      presentDays: 10, // 10 * 30,000 = 300,000 owed
    });
    assert.equal(res.dailyRate, 30000);
    assert.equal(res.balance, -50000);
    assert.equal(res.netDebt, 50000);
    assert.equal(res.netCredit, 0);

    const threeDay = computeStudentBalance({
      monthlyFee: 600000,
      weeklyDays: 3,
      openingBalance: 0,
      totalPaid: 700000,
      presentDays: 12, // 12 * 50,000 = 600,000 owed
    });
    assert.equal(threeDay.netDebt, 0);
    assert.equal(threeDay.netCredit, 100000);
  });

  it("carries surplus credit and debt across periods", () => {
    const m1 = computePeriodChainStep({
      baseFee: 500000,
      prevDebt: 0,
      prevCredit: 700000,
      paidAmount: 0,
      periodStatus: "Aktiv",
    });
    assert.equal(m1.required, 0);
    assert.equal(m1.debt, 0);
    assert.equal(m1.credit, 200000);
    assert.equal(m1.paymentStatus, "Ortiqcha to'langan");

    const m2 = computePeriodChainStep({
      baseFee: 500000,
      prevDebt: m1.debt,
      prevCredit: m1.credit,
      paidAmount: 100000,
      periodStatus: "Yakunlangan",
    });
    assert.equal(m2.required, 300000);
    assert.equal(m2.debt, 200000);
    assert.equal(m2.credit, 0);
    assert.equal(m2.paymentStatus, "Qisman to'langan");
  });
});

describe("certificate eligibility", () => {
  const now = new Date(2026, 4, 15); // 2026-05-15

  it("awards diploma for age > 14 with 3+ months and 60+ days", () => {
    const r = determineCertificateEligibility("2010-01-01", "2026-02-01", 60, now);
    assert.equal(calcAge("2010-01-01", now), 16);
    assert.equal(r.certificateType, "diploma");
  });

  it("awards certificate for age <= 14 even with 60+ days", () => {
    const r = determineCertificateEligibility("2012-06-01", "2026-02-01", 65, now);
    assert.equal(r.certificateType, "certificate");
  });

  it("awards certificate for 2+ months and 40+ days, null below threshold", () => {
    assert.equal(determineCertificateEligibility("2005-01-01", "2026-03-01", 40, now).certificateType, "certificate");
    assert.equal(determineCertificateEligibility("2005-01-01", "2026-03-01", 39, now).certificateType, null);
  });
});

describe("accounting lock and payment labels", () => {
  const now = new Date(2026, 4, 31); // 2026-05-31

  it("locks records older than lockDays and allows recent ones", () => {
    assert.equal(isPeriodLocked("2026-05-15", 30, now), false);
    assert.equal(isPeriodLocked("2026-05-01", 30, now), false);
    assert.equal(isPeriodLocked("2026-04-30", 30, now), true);
    assert.equal(isPeriodLocked("2025-01-01", 0, now), false);
  });

  it("maps Click and Payme accurately instead of Bank", () => {
    assert.equal(formatPaymentTypeUz("cash"), "Naqd");
    assert.equal(formatPaymentTypeUz("card"), "Karta");
    assert.equal(formatPaymentTypeUz("click"), "Click");
    assert.equal(formatPaymentTypeUz("payme"), "Payme");
    assert.equal(formatPaymentTypeUz("bank"), "Bank o'tkazma");
  });
});
