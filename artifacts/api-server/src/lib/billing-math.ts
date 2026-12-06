/**
 * Pure date, billing, period-chain, and certificate eligibility calculations.
 * Kept dependency-free so it can be unit-tested directly with `node --test`.
 */

export function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function normalizeDateInput(val: Date | string): string {
  if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  return toDateStr(val instanceof Date ? val : new Date(val));
}

export function addMonthsSafe(baseDate: Date, months: number): Date {
  const originalDay = baseDate.getDate();
  const result = new Date(baseDate.getFullYear(), baseDate.getMonth() + months, 1);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(originalDay, lastDay));
  return result;
}

export function calcAge(birthDate: string, now: Date = new Date()): number {
  const [y, m, d] = birthDate.split("-").map(Number);
  let age = now.getFullYear() - y;
  const dm = now.getMonth() + 1 - m;
  if (dm < 0 || (dm === 0 && now.getDate() < d)) age--;
  return age;
}

export function calcMonthsSince(startDate: string, now: Date = new Date()): number {
  const [y, m] = startDate.split("-").map(Number);
  return (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
}

export function isWeekday(dateStr: string): boolean {
  const d = new Date(dateStr + "T00:00:00");
  const day = d.getDay();
  return day !== 0 && day !== 6;
}

export interface StudentBalanceInput {
  monthlyFee: number;
  weeklyDays?: number | null;
  openingBalance?: number;
  totalPaid: number;
  presentDays: number;
}

export interface StudentBalanceResult {
  avgDaysPerMonth: number;
  dailyRate: number;
  totalOwed: number;
  balance: number;
  netDebt: number;
  netCredit: number;
}

export function computeStudentBalance(input: StudentBalanceInput): StudentBalanceResult {
  const avgDaysPerMonth = (input.weeklyDays ?? 5) === 3 ? 12 : 20;
  const dailyRate = input.monthlyFee > 0 ? input.monthlyFee / avgDaysPerMonth : 0;
  const totalOwed = Math.round(input.presentDays * dailyRate);
  const balance = Math.round((input.openingBalance ?? 0) + input.totalPaid - totalOwed);
  return {
    avgDaysPerMonth,
    dailyRate,
    totalOwed,
    balance,
    netDebt: balance < 0 ? Math.abs(balance) : 0,
    netCredit: balance > 0 ? balance : 0,
  };
}

export function computePeriodChainStep(input: {
  baseFee: number;
  prevDebt: number;
  prevCredit: number;
  paidAmount: number;
  periodStatus: string;
}) {
  const required = Math.max(0, input.baseFee + input.prevDebt - input.prevCredit);
  const surplusCredit = Math.max(0, input.prevCredit - input.prevDebt - input.baseFee);
  const debt = Math.max(0, required - input.paidAmount);
  const credit = Math.max(0, input.paidAmount - required) + surplusCredit;

  let paymentStatus: string;
  if (credit > 0) paymentStatus = "Ortiqcha to'langan";
  else if (debt === 0) paymentStatus = "To'langan";
  else if (input.paidAmount > 0 && input.paidAmount < required) paymentStatus = "Qisman to'langan";
  else if (input.periodStatus === "Yakunlangan" && debt > 0) paymentStatus = "Qarzdor";
  else paymentStatus = "To'lanmagan";

  return { required, debt, credit, paymentStatus };
}

export function determineCertificateEligibility(
  birthDate: string,
  startDate: string,
  attendanceDays: number,
  now: Date = new Date(),
): { certificateType: "diploma" | "certificate" | null; reason: string; age: number; months: number } {
  const age = calcAge(birthDate, now);
  const months = calcMonthsSince(startDate, now);
  const days = attendanceDays;

  if (months >= 3 && days >= 60) {
    if (age > 14) {
      return { certificateType: "diploma", reason: "14 yoshdan yuqori, 60+ kun davomad, 3+ oy — Diplom", age, months };
    }
    return { certificateType: "certificate", reason: "14 yosh yoki kichik, 60+ kun davomad, 3+ oy — Sertifikat", age, months };
  }
  if (months >= 2 && days >= 40) {
    return { certificateType: "certificate", reason: `2+ oy va ${days} kun davomad — Sertifikat`, age, months };
  }
  return { certificateType: null, reason: `Davomad yetarli emas (${days} kun, ${months} oy)`, age, months };
}

export function isPeriodLocked(dateStr: string, lockDays = 30, now: Date = new Date()): boolean {
  if (lockDays <= 0) return false;
  const entry = new Date(dateStr + "T00:00:00");
  if (Number.isNaN(entry.getTime())) return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.floor((today.getTime() - entry.getTime()) / 86400000);
  return diffDays > lockDays;
}

const PAYMENT_TYPE_UZ: Record<string, string> = {
  cash: "Naqd",
  card: "Karta",
  click: "Click",
  payme: "Payme",
  bank: "Bank o'tkazma",
};

export function formatPaymentTypeUz(type: string): string {
  return PAYMENT_TYPE_UZ[type] ?? type;
}
