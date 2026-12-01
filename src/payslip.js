// 급여명세서 만들기: 내용 정리(buildPayslip) → JPG 그림 / 엑셀 파일
// buildPayslip 은 화면과 상관없는 순수 함수라 테스트에서 바로 확인할 수 있습니다.
import { daysInMonth, dayActualHours, dayScheduledHours, fromKey, monthKey } from './calc.js';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const fmtWon = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const fmtH = (n) => `${Number((Math.round(n * 100) / 100).toFixed(2))}시간`;
const md = (key) => {
  const d = fromKey(key);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DOW[d.getUTCDay()]})`;
};
const ymd = (y, m, d) => `${y}년 ${m}월 ${d}일`;

/** 지급일: 설정의 "그 달/다음 달" + "n일" (그 달에 없는 날이면 말일) */
export function payDateText(year, month, settings) {
  const day = Number(settings?.payDay);
  if (!day) return '';
  let y = year;
  let m = month + (Number(settings.payMonthOffset ?? 1) ? 1 : 0);
  if (m > 12) { m = 1; y++; }
  return ymd(y, m, Math.min(day, daysInMonth(y, m)));
}

/**
 * 명세서 내용 정리
 * @param emp     직원 { name, idInfo, hourlyWage }
 * @param result  calcMonth 결과
 * @param records 직원 근무기록 (일별 표용)
 */
export function buildPayslip({ emp, result: r, records = {}, settings = {}, year, month, issuedOn = '' }) {
  const wage = Number(emp.hourlyWage) || 0;
  const items = [
    { name: '기본급', method: `실제 근무 ${fmtH(r.monthActualHours)} × 시급 ${fmtWon(wage)}`, amount: r.basePay },
    { name: '주휴수당', method: `주휴 ${fmtH(r.holidayHours)} × 시급 ${fmtWon(wage)}`, amount: r.holidayPay },
  ];
  if (r.overtimeEnabled) {
    const rate = Math.round((settings.rules?.overtimeRate ?? 0.5) * 100);
    items.push({ name: '연장근로 가산수당', method: `연장 ${fmtH(r.overtimeHours)} × 시급 ${fmtWon(wage)} × ${rate}%`, amount: r.overtimePay });
  }

  const last = daysInMonth(year, month);
  const days = [];
  for (let d = 1; d <= last; d++) {
    const key = `${monthKey(year, month)}-${String(d).padStart(2, '0')}`;
    const rec = records[key];
    days.push({
      date: key,
      dow: DOW[fromKey(key).getUTCDay()],
      actual: dayActualHours(rec),
      scheduled: dayScheduledHours(rec),
      excused: !!rec?.excused,
    });
  }

  const srcLabel = { default: '기본 설정', schedule: '스케줄 합계', override: '직접 수정' };
  return {
    title: '임금명세서',
    period: `${year}년 ${month}월분`,
    bizName: settings.bizName || '',
    empName: emp.name,
    idInfo: emp.idInfo || '',
    payPeriod: `${ymd(year, month, 1)} ~ ${ymd(year, month, last)}`,
    payDate: payDateText(year, month, settings),
    issuedOn,
    wage,
    items,
    total: r.total,
    work: {
      days: r.monthWorkDays,
      hours: r.monthActualHours,
      overtimeHours: r.overtimeHours,
      holidayHours: r.holidayHours,
    },
    weeks: r.weeks.map((w) => ({
      start: w.mondayKey,
      end: w.sundayKey,
      label: `${md(w.mondayKey)} ~ ${md(w.sundayKey)}`,
      scheduledDays: w.scheduledDays,
      scheduledHours: w.scheduledHours,
      source: srcLabel[w.source],
      attendedDays: w.attendedDays,
      actualHours: w.actualHours,
      eligible: w.eligible,
      perfect: w.perfectAttendance,
      holidayHours: w.holidayHours,
      holidayPay: w.holidayPay,
      overtimeHours: w.overtimeHours,
    })),
    days,
    notes: [
      '4대보험·소득세를 공제하기 전 금액(세전)입니다.',
      '주(월~일)가 월 경계에 걸리면 그 주의 월요일이 속한 달에 포함합니다.',
      '본 계산은 참고용이며 실제 급여 지급 전 노무사 확인이 필요합니다.',
    ],
  };
}

export const payslipFileName = (p, ext) => `급여명세서_${p.empName}_${p.period.replace(/\s/g, '')}.${ext}`.replace(/[\\/:*?"<>|]/g, '');

// ---------- JPG ----------

const C = { ink: '#1f2623', sub: '#66706b', line: '#d5dbd8', head: '#eef4f1', brand: '#2f6f5e', bad: '#b3261e' };
const FONT = "-apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif";

/** 명세서를 그린 canvas 를 돌려줌 (가로 900, 2배 해상도) */
export function drawPayslip(p) {
  const W = 900;
  const S = 2;
  const PAD = 44;
  const IN = W - PAD * 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * S;
  canvas.height = 4000 * S;
  const ctx = canvas.getContext('2d');
  ctx.scale(S, S);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, 4000);
  ctx.textBaseline = 'middle';

  const font = (size, bold = false) => (ctx.font = `${bold ? '700' : '400'} ${size}px ${FONT}`);
  const text = (t, x, y, { size = 15, bold = false, color = C.ink, align = 'left', max } = {}) => {
    font(size, bold);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    let s = String(t);
    if (max) while (s.length > 1 && ctx.measureText(s).width > max) s = s.slice(0, -2) + '…';
    ctx.fillText(s, x, y);
  };
  const rect = (x, y, w, h, fill) => {
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
  };
  /** 표 한 줄: cols = [{w, t, align, bold, color}] */
  const row = (y, h, cols, fill) => {
    let x = PAD;
    for (const c of cols) {
      rect(x, y, c.w, h, fill || c.fill);
      const tx = c.align === 'right' ? x + c.w - 12 : c.align === 'center' ? x + c.w / 2 : x + 12;
      text(c.t, tx, y + h / 2, { size: c.size || 15, bold: c.bold || !!fill, color: c.color, align: c.align || 'left', max: c.w - 20 });
      x += c.w;
    }
    return y + h;
  };
  const section = (y, t) => {
    text(t, PAD, y + 14, { size: 17, bold: true, color: C.brand });
    return y + 34;
  };

  let y = PAD;
  text(p.title, W / 2, y + 20, { size: 34, bold: true, align: 'center' });
  text(p.period, W / 2, y + 60, { size: 17, color: C.sub, align: 'center' });
  y += 96;

  // 기본 정보
  const half = IN / 2;
  const lw = 130;
  const info = [
    [['사업장', p.bizName || '—'], ['성명', p.empName]],
    [['지급기간', p.payPeriod], ['지급일', p.payDate || '—']],
  ];
  if (p.idInfo) info.push([['생년월일·사원번호', p.idInfo], ['시급', fmtWon(p.wage)]]);
  else info.push([['시급', fmtWon(p.wage)], ['발행일', p.issuedOn || '—']]);
  for (const line of info) {
    const cols = [];
    for (const [k, v] of line) cols.push({ w: lw, t: k, fill: C.head, bold: true, size: 14 }, { w: half - lw, t: v, size: 15 });
    y = row(y, 44, cols);
  }
  y += 26;

  // 지급 내역
  y = section(y, '지급 내역');
  const cw = [170, IN - 170 - 190, 190];
  y = row(y, 40, [{ w: cw[0], t: '항목' }, { w: cw[1], t: '계산 방법' }, { w: cw[2], t: '금액', align: 'right' }], C.head);
  for (const it of p.items) {
    y = row(y, 46, [{ w: cw[0], t: it.name }, { w: cw[1], t: it.method, color: C.sub, size: 14 }, { w: cw[2], t: fmtWon(it.amount), align: 'right' }]);
  }
  y = row(y, 46, [{ w: cw[0], t: '공제' }, { w: cw[1], t: '4대보험·소득세 계산하지 않음', color: C.sub, size: 14 }, { w: cw[2], t: '—', align: 'right', color: C.sub }]);
  rect(PAD, y, IN, 62, '#f7faf8');
  text('지급 총액 (세전)', PAD + 14, y + 31, { size: 17, bold: true });
  text(fmtWon(p.total), PAD + IN - 14, y + 31, { size: 26, bold: true, color: C.brand, align: 'right' });
  y += 62 + 26;

  // 근로 내역
  y = section(y, '근로 내역');
  const q = IN / 4;
  const work = [['근로일수', `${p.work.days}일`], ['총 근로시간', fmtH(p.work.hours)], ['연장근로시간', fmtH(p.work.overtimeHours)], ['주휴시간', fmtH(p.work.holidayHours)]];
  y = row(y, 38, work.map(([k]) => ({ w: q, t: k, align: 'center', size: 14 })), C.head);
  y = row(y, 46, work.map(([, v]) => ({ w: q, t: v, align: 'center', bold: true })));
  y += 26;

  // 주별 주휴 내역
  y = section(y, '주별 주휴 내역');
  const ww = [230, 150, 150, 120, IN - 650];
  y = row(y, 38, [{ w: ww[0], t: '기간(월~일)' }, { w: ww[1], t: '소정근로', align: 'center' }, { w: ww[2], t: '실제 근무', align: 'center' }, { w: ww[3], t: '개근', align: 'center' }, { w: ww[4], t: '주휴수당', align: 'right' }], C.head);
  for (const w of p.weeks) {
    const status = !w.eligible ? '15시간 미만' : w.perfect ? '개근' : '결근';
    y = row(y, 42, [
      { w: ww[0], t: w.label, size: 14 },
      { w: ww[1], t: `${w.scheduledDays}일 ${fmtH(w.scheduledHours)}`, align: 'center', size: 14 },
      { w: ww[2], t: `${w.attendedDays}일 ${fmtH(w.actualHours)}`, align: 'center', size: 14 },
      { w: ww[3], t: status, align: 'center', size: 14, color: w.perfect && w.eligible ? C.brand : C.bad },
      { w: ww[4], t: fmtWon(w.holidayPay), align: 'right', size: 14 },
    ]);
  }
  if (!p.weeks.length) y = row(y, 42, [{ w: IN, t: '이 달에 시작하는 주가 없습니다', align: 'center', color: C.sub }]);
  y += 24;

  for (const n of p.notes) {
    text(`· ${n}`, PAD, y + 10, { size: 13, color: C.sub, max: IN });
    y += 24;
  }
  y += PAD - 10;

  // 그린 높이만큼 잘라내기
  const out = document.createElement('canvas');
  out.width = W * S;
  out.height = Math.ceil(y * S);
  out.getContext('2d').drawImage(canvas, 0, 0);
  return out;
}

export function payslipJpgBlob(p) {
  const canvas = drawPayslip(p);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
}

// ---------- 엑셀 ----------

const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
const won = (v) => ({ t: 'n', v: Math.round(v), z: '#,##0' });
const hours = (v) => ({ t: 'n', v: Math.round(v * 100) / 100, z: '0.0#' });

export async function payslipXlsxBlob(p) {
  const XLSX = await import(XLSX_URL);
  const wb = XLSX.utils.book_new();

  const summary = [
    [p.title],
    [p.period],
    [],
    ['사업장', p.bizName],
    ['성명', p.empName],
    ['생년월일·사원번호', p.idInfo],
    ['지급기간', p.payPeriod],
    ['지급일', p.payDate],
    ['시급', won(p.wage)],
    [],
    ['항목', '계산 방법', '금액'],
    ...p.items.map((it) => [it.name, it.method, won(it.amount)]),
    ['공제', '4대보험·소득세 계산하지 않음', ''],
    ['지급 총액(세전)', '', won(p.total)],
    [],
    ['근로일수(일)', p.work.days],
    ['총 근로시간', hours(p.work.hours)],
    ['연장근로시간', hours(p.work.overtimeHours)],
    ['주휴시간', hours(p.work.holidayHours)],
    [],
    ...p.notes.map((n) => [n]),
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(summary);
  ws1['!cols'] = [{ wch: 18 }, { wch: 42 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, ws1, '급여명세서');

  const weeks = [
    ['주 시작(월)', '주 끝(일)', '소정근로일수', '소정근로시간', '소정 기준', '실제 근무일수', '실제 근무시간', '개근', '주휴시간', '주휴수당', '연장근로시간'],
    ...p.weeks.map((w) => [
      w.start, w.end, w.scheduledDays, hours(w.scheduledHours), w.source, w.attendedDays, hours(w.actualHours),
      !w.eligible ? '15시간 미만' : w.perfect ? '개근' : '결근', hours(w.holidayHours), won(w.holidayPay), hours(w.overtimeHours),
    ]),
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(weeks);
  ws2['!cols'] = [12, 12, 12, 12, 12, 12, 12, 12, 10, 12, 12].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, ws2, '주별내역');

  const days = [
    ['날짜', '요일', '실제 근무시간', '근무 예정시간', '결근 인정'],
    ...p.days.map((d) => [d.date, d.dow, hours(d.actual), d.scheduled == null ? '' : hours(d.scheduled), d.excused ? 'O' : '']),
  ];
  const ws3 = XLSX.utils.aoa_to_sheet(days);
  ws3['!cols'] = [12, 6, 14, 14, 10].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, ws3, '일별근무');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- 저장 (휴대폰은 공유 창 → 사진 저장·카톡 보내기, 컴퓨터는 다운로드) ----------

export async function saveBlob(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
  if (mobile && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return 'downloaded';
}
