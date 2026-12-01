import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateWeek,
  calcMonth,
  weeklyHolidayHours,
  mondayOf,
  mondaysInMonth,
  dayActualHours,
  weeklyOvertimeHours,
  minWageForYear,
} from '../src/calc.js';
import { buildPayslip, payDateText, payslipFileName } from '../src/payslip.js';

// 2026-12-07 은 월요일
const MON = '2026-12-07';
const day = (i) => `2026-12-${String(7 + i).padStart(2, '0')}`;

function weekRecords(hoursPerDay, workedDays) {
  const r = {};
  for (let i = 0; i < workedDays; i++) r[day(i)] = { actual: [hoursPerDay] };
  return r;
}

// ---- 요구사항의 계산 검증 예시 4개 ----

test('예시1: 시급 1만원, 주 5일×8시간(40시간) 개근 → 주휴 8시간, 80,000원', () => {
  const employee = { hourlyWage: 10000, weeklyDays: 5, weeklyHours: 40 };
  const w = evaluateWeek({ mondayKey: MON, employee, records: weekRecords(8, 5) });
  assert.equal(w.perfectAttendance, true);
  assert.equal(w.holidayHours, 8);
  assert.equal(w.holidayPay, 80000);
});

test('예시2: 시급 1만원, 주 3일×4시간(12시간) → 15시간 미만이라 0원', () => {
  const employee = { hourlyWage: 10000, weeklyDays: 3, weeklyHours: 12 };
  const w = evaluateWeek({ mondayKey: MON, employee, records: weekRecords(4, 3) });
  assert.equal(w.eligible, false);
  assert.equal(w.holidayHours, 0);
  assert.equal(w.holidayPay, 0);
});

test('예시3: 시급 1만원, 주 5일×4시간(20시간) 개근 → 주휴 4시간, 40,000원', () => {
  const employee = { hourlyWage: 10000, weeklyDays: 5, weeklyHours: 20 };
  const w = evaluateWeek({ mondayKey: MON, employee, records: weekRecords(4, 5) });
  assert.equal(w.holidayHours, 4);
  assert.equal(w.holidayPay, 40000);
});

test('예시4: 시급 1만원, 주 5일×4시간(20시간) 1일 결근 → 0원', () => {
  const employee = { hourlyWage: 10000, weeklyDays: 5, weeklyHours: 20 };
  const w = evaluateWeek({ mondayKey: MON, employee, records: weekRecords(4, 4) });
  assert.equal(w.perfectAttendance, false);
  assert.equal(w.holidayPay, 0);
});

// ---- 추가 확인 ----

test('결근 인정 체크한 날은 개근으로 본다', () => {
  const employee = { hourlyWage: 10000, weeklyDays: 5, weeklyHours: 20 };
  const records = weekRecords(4, 4);
  records[day(4)] = { actual: [], excused: true };
  const w = evaluateWeek({ mondayKey: MON, employee, records });
  assert.equal(w.perfectAttendance, true);
  assert.equal(w.holidayPay, 40000);
});

test('스케줄(예정 시간)이 있으면 예정된 날 기준으로 개근 판단, 소정근로도 예정 합계', () => {
  const employee = { hourlyWage: 10000, weeklyDays: 5, weeklyHours: 40 };
  const records = {};
  // 월·수·금 6시간 예정 = 18시간
  [0, 2, 4].forEach((i) => (records[day(i)] = { scheduled: 6, actual: [6] }));
  // 예정에 없던 화요일에 근무해도 무관
  records[day(1)] = { actual: [2] };
  let w = evaluateWeek({ mondayKey: MON, employee, records });
  assert.equal(w.source, 'schedule');
  assert.equal(w.scheduledHours, 18);
  assert.equal(w.perfectAttendance, true);
  assert.equal(w.holidayHours, 18 / 40 * 8);
  assert.equal(w.holidayPay, 36000);

  // 예정된 금요일 결근 → 0원
  records[day(4)] = { scheduled: 6, actual: [] };
  w = evaluateWeek({ mondayKey: MON, employee, records });
  assert.equal(w.perfectAttendance, false);
  assert.deepEqual(w.missedKeys, [day(4)]);
  assert.equal(w.holidayPay, 0);
});

test('주별 수정값이 있으면 그 값을 소정근로로 쓴다', () => {
  const employee = { hourlyWage: 10000, weeklyDays: 5, weeklyHours: 40 };
  const w = evaluateWeek({ mondayKey: MON, employee, records: weekRecords(5, 3), override: { days: 3, hours: 15 } });
  assert.equal(w.scheduledHours, 15);
  assert.equal(w.holidayHours, 3);
  assert.equal(w.holidayPay, 30000);
});

test('주휴시간 공식: 40시간 이상은 8시간 한도', () => {
  assert.equal(weeklyHolidayHours(52), 8);
  assert.equal(weeklyHolidayHours(40), 8);
  assert.equal(weeklyHolidayHours(15), 3);
  assert.equal(weeklyHolidayHours(14.5), 0);
});

test('하루 여러 번 근무는 합산, 0.5시간 단위 허용, 미입력은 0', () => {
  assert.equal(dayActualHours({ actual: [3.5, 2] }), 5.5);
  assert.equal(dayActualHours(undefined), 0);
});

test('주 기준은 월~일, 월 경계 주는 월요일이 속한 달', () => {
  assert.equal(mondayOf('2026-12-06'), '2026-11-30'); // 일요일 → 그 주 월요일
  assert.equal(mondayOf('2026-12-07'), '2026-12-07');
  // 2026년 11월: 11/30(월) 주는 11월 소속 → 12월 첫 주는 12/7
  assert.deepEqual(mondaysInMonth(2026, 12), ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
  assert.ok(mondaysInMonth(2026, 11).includes('2026-11-30'));
});

test('월 급여: 기본급 + 주휴수당, 가산수당은 기본 꺼짐', () => {
  const employee = { hourlyWage: 10000, weeklyDays: 5, weeklyHours: 40 };
  const records = {};
  // 12월 1~31일 평일 매일 9시간
  for (let d = 1; d <= 31; d++) {
    const k = `2026-12-${String(d).padStart(2, '0')}`;
    const dow = new Date(Date.UTC(2026, 11, d)).getUTCDay();
    if (dow >= 1 && dow <= 5) records[k] = { actual: [9] };
  }
  // 12/28 주의 금요일은 다음 달 1/1 → 그 주 개근 판단엔 포함되지만 12월 기본급엔 안 들어감
  records['2027-01-01'] = { actual: [9] };
  const off = calcMonth({ year: 2026, month: 12, employee, records });
  // 12월 평일 23일 × 9시간 = 207시간
  assert.equal(off.monthActualHours, 207);
  assert.equal(off.monthWorkDays, 23); // 1/1은 12월 근무일수에 안 들어감
  assert.equal(off.basePay, 2070000);
  // 12/7, 14, 21, 28 네 주 모두 개근 → 8시간 × 4주
  assert.equal(off.holidayPay, 320000);
  assert.equal(off.overtimePay, 0);
  assert.equal(off.total, 2390000);

  const on = calcMonth({ year: 2026, month: 12, employee, records, overtimeEnabled: true });
  // 네 주 모두 하루 1시간씩 5일 연장 = 20시간 × 5,000원
  // (12/28 주는 12/28~31 4일만 12월이지만 주 전체(1/1까지) 기준으로 계산: 5일)
  assert.equal(on.overtimeHours, 20);
  assert.equal(on.overtimePay, 100000);
  assert.equal(on.total, 2490000);
});

test('연장근로: 1일 8시간 초과와 주 40시간 초과를 중복 없이', () => {
  assert.equal(weeklyOvertimeHours([10, 8, 8, 8, 8, 0, 0]), 2); // 하루 2시간 초과, 나머지 40
  assert.equal(weeklyOvertimeHours([8, 8, 8, 8, 8, 6, 0]), 6); // 주 46시간
  assert.equal(weeklyOvertimeHours([4, 4, 4, 0, 0, 0, 0]), 0);
});

test('급여명세서 내용 정리: 항목·총액·지급일', () => {
  const employee = { name: '김민지', hourlyWage: 10000, weeklyDays: 5, weeklyHours: 20 };
  const records = {};
  for (let i = 0; i < 5; i++) records[day(i)] = { actual: [4] };
  const result = calcMonth({ year: 2026, month: 12, employee, records });
  const p = buildPayslip({ emp: employee, result, records, settings: { bizName: '에밀리플라워', payDay: 10, payMonthOffset: 1 }, year: 2026, month: 12 });
  assert.equal(p.total, 240000);
  assert.deepEqual(p.items.map((i) => i.amount), [200000, 40000]); // 가산수당 꺼짐 → 항목 없음
  assert.equal(p.payDate, '2027년 1월 10일');
  assert.equal(p.payPeriod, '2026년 12월 1일 ~ 2026년 12월 31일');
  assert.equal(p.work.days, 5);
  assert.equal(p.days.length, 31);
  assert.equal(p.weeks.length, 4);
  assert.equal(payslipFileName(p, 'jpg'), '급여명세서_김민지_2026년12월분.jpg');

  const on = calcMonth({ year: 2026, month: 12, employee, records, overtimeEnabled: true });
  assert.equal(buildPayslip({ emp: employee, result: on, records, year: 2026, month: 12 }).items.length, 3);
});

test('지급일: 그 달에 없는 날이면 말일, 설정 없으면 빈칸', () => {
  assert.equal(payDateText(2027, 1, { payDay: 31, payMonthOffset: 1 }), '2027년 2월 28일');
  assert.equal(payDateText(2026, 12, { payDay: 25, payMonthOffset: 0 }), '2026년 12월 25일');
  assert.equal(payDateText(2026, 12, {}), '');
});

test('연도별 최저임금 찾기', () => {
  const t = { 2026: 10320, 2027: 10700 };
  assert.equal(minWageForYear(t, 2026), 10320);
  assert.equal(minWageForYear(t, 2028), 10700);
  assert.equal(minWageForYear(t, 2025), null);
});
