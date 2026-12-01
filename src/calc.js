// 급여 계산 로직 (화면 코드와 분리된 순수 함수 모음)
// 브라우저와 Node(테스트) 양쪽에서 그대로 쓸 수 있도록 외부 의존성이 없습니다.
//
// 데이터 모양
//   records: { 'YYYY-MM-DD': { actual: [시간, 시간...], scheduled: 숫자|null, excused: true|false } }
//     - actual    : 실제 근무시간 (하루 여러 번 근무하면 여러 개, 합산)
//     - scheduled : 스케줄표상 근무 예정 시간 (소정근로). 없으면 null
//     - excused   : "결근 인정" 체크 (법정 사유 결근 등 → 개근으로 처리)
//   employee: { hourlyWage, weeklyDays, weeklyHours }  (설정 화면 기본값)
//   overrides: { '월요일날짜': { days, hours } }        (특정 주만 소정근로 수정)
//   rules: DEFAULT_RULES 와 같은 모양 (설정값)

export const DEFAULT_RULES = {
  minWeeklyHoursForHoliday: 15, // 주휴수당 대상 최소 1주 소정근로시간
  fullWeekHours: 40, // 주 40시간 (주휴시간 비례 기준, 주 연장 기준)
  maxHolidayHours: 8, // 주휴시간 한도
  dailyOvertimeHours: 8, // 1일 8시간 초과 → 연장
  overtimeRate: 0.5, // 가산율 50%
};

// ---------- 날짜 도우미 (시간대 문제를 피하려고 UTC로만 계산) ----------

export function toKey(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(key, n) {
  const dt = fromKey(key);
  dt.setUTCDate(dt.getUTCDate() + n);
  return toKey(dt);
}

/** 그 날짜가 속한 주의 월요일 (주 기준: 월~일) */
export function mondayOf(key) {
  const dow = fromKey(key).getUTCDay(); // 0=일 ... 6=토
  const back = dow === 0 ? 6 : dow - 1;
  return addDays(key, -back);
}

export function weekDays(mondayKey) {
  return Array.from({ length: 7 }, (_, i) => addDays(mondayKey, i));
}

/** month 는 1~12 */
export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** 월요일이 그 달에 속한 주들의 월요일 목록 (주가 월 경계에 걸리면 월요일이 속한 달에 포함) */
export function mondaysInMonth(year, month) {
  const first = `${monthKey(year, month)}-01`;
  let mon = mondayOf(first);
  if (!mon.startsWith(monthKey(year, month))) mon = addDays(mon, 7);
  const out = [];
  while (mon.startsWith(monthKey(year, month))) {
    out.push(mon);
    mon = addDays(mon, 7);
  }
  return out;
}

// ---------- 하루 단위 ----------

const sum = (arr) => arr.reduce((a, b) => a + b, 0);

/** 하루 실제 근무시간 합계 (여러 번 근무하면 합산, 입력 없으면 0) */
export function dayActualHours(rec) {
  if (!rec || !Array.isArray(rec.actual)) return 0;
  return sum(rec.actual.map((h) => Number(h) || 0));
}

export function dayScheduledHours(rec) {
  if (!rec || rec.scheduled == null || rec.scheduled === '') return null;
  const n = Number(rec.scheduled);
  return Number.isFinite(n) ? n : null;
}

// ---------- 주휴 ----------

/** 주휴시간: 40시간 이상이면 8시간(한도), 미만이면 (소정근로시간 ÷ 40) × 8. 15시간 미만이면 0 */
export function weeklyHolidayHours(weeklyScheduledHours, rules = DEFAULT_RULES) {
  const h = Number(weeklyScheduledHours) || 0;
  if (h < rules.minWeeklyHoursForHoliday) return 0;
  if (h >= rules.fullWeekHours) return rules.maxHolidayHours;
  return (h / rules.fullWeekHours) * rules.maxHolidayHours;
}

/** 주휴수당 = 주휴시간 × 시급 (개근하지 않았으면 0) */
export function weeklyHolidayPay({ weeklyScheduledHours, perfectAttendance, hourlyWage }, rules = DEFAULT_RULES) {
  if (!perfectAttendance) return 0;
  return Math.round(weeklyHolidayHours(weeklyScheduledHours, rules) * (Number(hourlyWage) || 0));
}

/** 연장근로 시간 (1일 8시간 초과분 + 그것을 뺀 나머지 중 주 40시간 초과분, 중복 없이) */
export function weeklyOvertimeHours(dailyHours, rules = DEFAULT_RULES) {
  const dailyExcess = sum(dailyHours.map((h) => Math.max(0, h - rules.dailyOvertimeHours)));
  const total = sum(dailyHours);
  const weeklyExcess = Math.max(0, total - dailyExcess - rules.fullWeekHours);
  return dailyExcess + weeklyExcess;
}

/**
 * 한 주(월~일) 평가
 * 소정근로 결정 순서: ① 그 주를 직접 수정한 값 → ② 스케줄(예정 시간)이 입력된 날들의 합 → ③ 직원 기본 설정값
 * 개근 판단:
 *   - 날짜별 예정 시간이 있으면: 예정된 날마다 실제 근무가 있거나 "결근 인정"이어야 개근
 *   - 없으면: 실제 근무한 날 + 결근 인정한 날 ≥ 1주 소정근로일수 이면 개근
 */
export function evaluateWeek({ mondayKey, employee, records = {}, override = null, rules = DEFAULT_RULES }) {
  const days = weekDays(mondayKey);
  const recs = days.map((k) => records[k]);
  const dailyActual = recs.map(dayActualHours);
  const dailySched = recs.map(dayScheduledHours);

  const schedKeys = days.filter((_, i) => (dailySched[i] ?? 0) > 0);
  let scheduledHours;
  let scheduledDays;
  let source;
  if (override && (override.hours != null || override.days != null)) {
    scheduledHours = Number(override.hours ?? employee.weeklyHours) || 0;
    scheduledDays = Number(override.days ?? employee.weeklyDays) || 0;
    source = 'override';
  } else if (schedKeys.length > 0) {
    scheduledHours = sum(dailySched.map((h) => h ?? 0));
    scheduledDays = schedKeys.length;
    source = 'schedule';
  } else {
    scheduledHours = Number(employee.weeklyHours) || 0;
    scheduledDays = Number(employee.weeklyDays) || 0;
    source = 'default';
  }

  const attendedKeys = days.filter((k, i) => dailyActual[i] > 0 || recs[i]?.excused);
  let perfectAttendance;
  let missedKeys = [];
  if (schedKeys.length > 0 && source !== 'override') {
    missedKeys = schedKeys.filter((k) => !attendedKeys.includes(k));
    perfectAttendance = missedKeys.length === 0;
  } else {
    perfectAttendance = scheduledDays > 0 && attendedKeys.length >= scheduledDays;
  }

  const holidayHours = perfectAttendance ? weeklyHolidayHours(scheduledHours, rules) : 0;
  const holidayPay = weeklyHolidayPay(
    { weeklyScheduledHours: scheduledHours, perfectAttendance, hourlyWage: employee.hourlyWage },
    rules,
  );

  return {
    mondayKey,
    sundayKey: days[6],
    scheduledHours,
    scheduledDays,
    source,
    actualHours: sum(dailyActual),
    attendedDays: attendedKeys.length,
    missedKeys,
    perfectAttendance,
    eligible: scheduledHours >= rules.minWeeklyHoursForHoliday,
    holidayHours,
    holidayPay,
    overtimeHours: weeklyOvertimeHours(dailyActual, rules),
  };
}

/**
 * 월 급여(세전)
 *   기본급   = 그 달(1일~말일) 실제 근무시간 합계 × 시급
 *   주휴수당 = 월요일이 그 달에 속한 주들의 주휴수당 합계
 *   가산수당 = (켠 경우) 같은 주들의 연장근로 시간 × 시급 × 50%
 */
export function calcMonth({ year, month, employee, records = {}, overrides = {}, rules = DEFAULT_RULES, overtimeEnabled = false }) {
  const wage = Number(employee.hourlyWage) || 0;
  const prefix = monthKey(year, month);
  let monthActualHours = 0;
  let monthWorkDays = 0;
  for (let d = 1; d <= daysInMonth(year, month); d++) {
    const h = dayActualHours(records[`${prefix}-${String(d).padStart(2, '0')}`]);
    monthActualHours += h;
    if (h > 0) monthWorkDays++;
  }

  const weeks = mondaysInMonth(year, month).map((mon) =>
    evaluateWeek({ mondayKey: mon, employee, records, override: overrides[mon] || null, rules }),
  );

  const basePay = Math.round(monthActualHours * wage);
  const holidayPay = sum(weeks.map((w) => w.holidayPay));
  const overtimeHours = sum(weeks.map((w) => w.overtimeHours));
  const overtimePay = overtimeEnabled ? Math.round(overtimeHours * wage * rules.overtimeRate) : 0;

  return {
    year,
    month,
    weeks,
    monthActualHours,
    monthWorkDays,
    basePay,
    holidayHours: sum(weeks.map((w) => w.holidayHours)),
    holidayPay,
    overtimeHours,
    overtimePay,
    overtimeEnabled,
    total: basePay + holidayPay + overtimePay,
  };
}

/** 그 해 최저임금 (설정의 연도별 표에서 찾고, 없으면 가장 가까운 이전 연도 값) */
export function minWageForYear(minWages, year) {
  const years = Object.keys(minWages || {}).map(Number).filter((y) => y <= year).sort((a, b) => b - a);
  return years.length ? Number(minWages[years[0]]) : null;
}
