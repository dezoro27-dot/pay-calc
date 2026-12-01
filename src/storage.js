// 저장소: 이 휴대폰 브라우저 안(localStorage)에 저장 → 앱을 껐다 켜도 남아 있음
import { DEFAULT_RULES } from './calc.js';

const KEY = 'paycalc:v1';

export function defaultState() {
  const now = new Date();
  return {
    employees: [],
    records: {}, // { 직원id: { 'YYYY-MM-DD': { actual: [..], scheduled, excused } } }
    overrides: {}, // { 직원id: { 월요일날짜: { days, hours } } }
    settings: {
      minWages: { 2026: 10320 },
      overtimeEnabled: false,
      apiKey: '',
      bizName: '', // 명세서용 사업장 이름
      payMonthOffset: 1, // 지급 시기: 1=다음 달, 0=그 달
      payDay: '', // 지급일(일)
      rules: { ...DEFAULT_RULES },
    },
    ui: { tab: 'calendar', empId: null, year: now.getFullYear(), month: now.getMonth() + 1 },
  };
}

export function loadState() {
  const base = defaultState();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const s = JSON.parse(raw);
    return {
      ...base,
      ...s,
      settings: { ...base.settings, ...s.settings, rules: { ...DEFAULT_RULES, ...(s.settings?.rules || {}) } },
      ui: { ...base.ui, ...s.ui },
    };
  } catch {
    return base;
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
