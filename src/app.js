// 화면 코드 (계산은 calc.js, 저장은 storage.js, 캡처 읽기는 ocr.js)
import {
  calcMonth,
  daysInMonth,
  dayActualHours,
  dayScheduledHours,
  fromKey,
  minWageForYear,
  monthKey,
  toKey,
} from './calc.js';
import { loadState, saveState } from './storage.js';
import { buildPayslip, payslipFileName, payslipJpgBlob, payslipXlsxBlob, saveBlob } from './payslip.js';

let state = loadState();
const $ = (sel) => document.querySelector(sel);
const main = $('#main');

const TITLES = { calendar: '근무 달력', upload: '스케줄 캡처', summary: '월별 급여', settings: '직원·설정' };
const DOW = ['월', '화', '수', '목', '금', '토', '일'];
const DOW_SUN0 = ['일', '월', '화', '수', '목', '금', '토'];

// ---------- 공통 도우미 ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const hrs = (n) => `${Number((Math.round(n * 100) / 100).toFixed(2)).toString()}시간`;
const half = (n) => Math.round((Number(n) || 0) * 2) / 2;
const uid = () => Math.random().toString(36).slice(2, 10);
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const md = (key) => {
  const d = fromKey(key);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DOW_SUN0[d.getUTCDay()]})`;
};

function persist() {
  if (!saveState(state)) toast('저장 공간이 부족해 저장하지 못했습니다');
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 2200);
}
function currentEmp() {
  return state.employees.find((e) => e.id === state.ui.empId) || state.employees[0] || null;
}
function empRecords(emp) {
  if (!state.records[emp.id]) state.records[emp.id] = {};
  return state.records[emp.id];
}
function empOverrides(emp) {
  if (!state.overrides[emp.id]) state.overrides[emp.id] = {};
  return state.overrides[emp.id];
}
function shiftMonth(delta) {
  let { year, month } = state.ui;
  month += delta;
  if (month < 1) { month = 12; year--; }
  if (month > 12) { month = 1; year++; }
  state.ui.year = year;
  state.ui.month = month;
  persist();
  render();
}
function monthNav() {
  return `<div class="monthnav">
    <button class="icon-btn" data-action="prev" aria-label="이전 달">‹</button>
    <strong>${state.ui.year}년 ${state.ui.month}월</strong>
    <button class="icon-btn" data-action="next" aria-label="다음 달">›</button>
  </div>`;
}
function needEmployee() {
  return `<div class="card stack">
    <h2>먼저 직원을 등록해주세요</h2>
    <p class="muted">직원 이름, 시급, 1주 소정근로일수·시간을 넣으면 달력 입력과 급여 계산을 시작할 수 있어요.</p>
    <button class="btn block" data-action="go-settings">직원 등록하러 가기</button>
  </div>`;
}

// ---------- 화면 그리기 ----------
function render() {
  const emp = currentEmp();
  if (emp) state.ui.empId = emp.id;
  $('#title').textContent = TITLES[state.ui.tab];
  const sel = $('#empSelect');
  sel.innerHTML = state.employees.length
    ? state.employees.map((e) => `<option value="${e.id}" ${e.id === state.ui.empId ? 'selected' : ''}>${esc(e.name)}</option>`).join('')
    : '<option>직원 없음</option>';
  sel.disabled = !state.employees.length;
  sel.hidden = state.ui.tab === 'settings';
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.ui.tab));

  const view = { calendar: renderCalendar, upload: renderUpload, summary: renderSummary, settings: renderSettings }[state.ui.tab];
  main.innerHTML = view();
}

// ===== 1. 달력 =====
function renderCalendar() {
  const emp = currentEmp();
  if (!emp) return needEmployee();
  const recs = empRecords(emp);
  const { year, month } = state.ui;
  const first = fromKey(`${monthKey(year, month)}-01`);
  const lead = (first.getUTCDay() + 6) % 7; // 월요일 시작
  const total = daysInMonth(year, month);
  const today = todayKey();
  let monthHours = 0;

  let cells = DOW.map((d, i) => `<div class="dow ${i === 5 ? 'sat' : i === 6 ? 'sun' : ''}">${d}</div>`).join('');
  for (let i = 0; i < lead; i++) cells += '<div class="day empty"></div>';
  for (let d = 1; d <= total; d++) {
    const key = `${monthKey(year, month)}-${String(d).padStart(2, '0')}`;
    const rec = recs[key];
    const act = dayActualHours(rec);
    const sch = dayScheduledHours(rec);
    monthHours += act;
    const col = (lead + d - 1) % 7;
    const missed = sch > 0 && act === 0 && !rec?.excused && key < today;
    cells += `<button class="day ${col === 5 ? 'sat' : col === 6 ? 'sun' : ''} ${key === today ? 'today' : ''} ${missed ? 'missed' : ''}" data-action="open-day" data-key="${key}">
      <span class="num">${d}</span>
      ${act ? `<span class="hrs">${act}h</span>` : ''}
      ${sch != null ? `<span class="sch">예정 ${sch}h</span>` : ''}
      ${rec?.excused ? '<span class="exc">결근인정</span>' : ''}
    </button>`;
  }

  return `<div class="card">
    ${monthNav()}
    <div class="cal">${cells}</div>
    <div class="row" style="margin-top:12px">
      <span class="muted">이번 달 실제 근무</span><strong>${hrs(monthHours)}</strong>
    </div>
  </div>
  <p class="muted small">날짜를 누르면 근무시간을 입력해요. 굵은 숫자는 실제 근무, “예정”은 스케줄(소정근로) 시간입니다. 예정된 날 근무가 없으면 주황색으로 보여요.</p>`;
}

function openDay(key) {
  const emp = currentEmp();
  const rec = { ...(empRecords(emp)[key] || {}) }; // 저장 전까지는 복사본만 수정
  const segs = rec.actual?.length ? [...rec.actual] : [''];
  const sheet = $('#sheet');
  const segRow = (v, i) => `<div class="seg">
      <button class="icon-btn" data-step="-0.5" data-i="${i}" aria-label="0.5시간 빼기">−</button>
      <input type="number" inputmode="decimal" step="0.5" min="0" max="24" value="${v}" data-seg="${i}" placeholder="0" aria-label="근무시간" />
      <button class="icon-btn" data-step="0.5" data-i="${i}" aria-label="0.5시간 더하기">+</button>
      <button class="icon-btn" data-remove="${i}" aria-label="이 근무 삭제">🗑</button>
    </div>`;
  const draw = () => {
    sheet.innerHTML = `<div class="panel stack" role="dialog" aria-label="${md(key)} 근무 입력">
      <div class="row"><h2 style="margin:0">${md(key)} · ${esc(emp.name)}</h2><button class="icon-btn" data-close aria-label="닫기">✕</button></div>
      <div>
        <div class="muted small" style="margin-bottom:6px">실제 근무시간 (0.5시간 단위, 하루 여러 번이면 추가 → 합산)</div>
        <div class="stack" id="segs">${segs.map(segRow).join('')}</div>
        <button class="btn ghost block" data-add style="margin-top:8px">+ 근무 추가</button>
      </div>
      <label class="field"><span>근무 예정 시간 (스케줄표 기준, 소정근로) — 비우면 기본 설정 사용</span>
        <input type="number" inputmode="decimal" step="0.5" min="0" max="24" id="sched" value="${rec.scheduled ?? ''}" placeholder="예: 4" /></label>
      <label class="check"><input type="checkbox" id="excused" ${rec.excused ? 'checked' : ''} />
        <span>결근 인정<br><span class="muted small">법정 사유(연차·출산휴가·업무상 부상 등)로 쉬어도 개근으로 처리합니다.</span></span></label>
      <div class="grid2">
        <button class="btn danger" data-clear>이 날 지우기</button>
        <button class="btn" data-save>저장</button>
      </div>
    </div>`;
  };
  const readSegs = () => {
    sheet.querySelectorAll('[data-seg]').forEach((inp) => (segs[Number(inp.dataset.seg)] = inp.value));
    // 다시 그려도 입력 중인 예정 시간·결근 인정 값이 남도록
    rec.scheduled = $('#sched')?.value ?? rec.scheduled;
    rec.excused = $('#excused')?.checked ?? rec.excused;
  };
  draw();
  sheet.hidden = false;

  sheet.onclick = (ev) => {
    const t = ev.target.closest('button') || ev.target;
    if (ev.target === sheet || t.hasAttribute?.('data-close')) return closeSheet();
    if (t.dataset?.step) {
      readSegs();
      const i = Number(t.dataset.i);
      segs[i] = Math.min(24, Math.max(0, half(segs[i]) + Number(t.dataset.step)));
      return draw();
    }
    if (t.dataset?.remove != null) {
      readSegs();
      segs.splice(Number(t.dataset.remove), 1);
      if (!segs.length) segs.push('');
      return draw();
    }
    if (t.hasAttribute?.('data-add')) {
      readSegs();
      segs.push('');
      return draw();
    }
    if (t.hasAttribute?.('data-clear')) {
      delete empRecords(emp)[key];
      persist();
      closeSheet();
      render();
      return toast('지웠습니다');
    }
    if (t.hasAttribute?.('data-save')) {
      readSegs();
      const actual = segs.map(half).filter((h) => h > 0);
      if (actual.reduce((a, b) => a + b, 0) > 24) return toast('하루 합계가 24시간을 넘어요');
      const schedRaw = $('#sched').value.trim();
      const scheduled = schedRaw === '' ? null : Math.min(24, Math.max(0, half(schedRaw)));
      const excused = $('#excused').checked;
      if (!actual.length && scheduled == null && !excused) delete empRecords(emp)[key];
      else empRecords(emp)[key] = { actual, scheduled, excused };
      persist();
      closeSheet();
      render();
      toast('저장했습니다');
    }
  };
}
function closeSheet() {
  const sheet = $('#sheet');
  sheet.hidden = true;
  sheet.innerHTML = '';
  sheet.onclick = null;
}

// ===== 2. 스케줄 캡처 업로드 =====
const upload = { file: null, previewUrl: '', rows: [], notes: '', busy: false, error: '', alsoActual: true };

function renderUpload() {
  const emp = currentEmp();
  if (!emp) return needEmployee();
  const hasKey = !!state.settings.apiKey;
  const rowsHtml = upload.rows
    .map(
      (r, i) => `<tr>
        <td><input type="date" value="${r.date}" data-row="${i}" data-field="date" /></td>
        <td class="muted small">${r.start && r.end ? `${esc(r.start)}~${esc(r.end)}` : ''}</td>
        <td style="width:84px"><input type="number" inputmode="decimal" step="0.5" min="0" max="24" value="${r.hours}" data-row="${i}" data-field="hours" /></td>
        <td style="width:44px"><button class="icon-btn" data-action="row-del" data-i="${i}" aria-label="행 삭제">🗑</button></td>
      </tr>`,
    )
    .join('');

  return `<div class="card stack">
    <h2>${esc(emp.name)} · 스케줄표 읽기</h2>
    ${hasKey ? '' : '<div class="notice warn">캡처를 읽으려면 설정 화면에서 Claude API 키를 먼저 넣어주세요. <button class="btn ghost" data-action="go-settings" style="margin-top:8px">설정으로 가기</button></div>'}
    <label class="field"><span>기준 월 (표에 연·월이 없을 때 사용)</span>
      <input type="month" id="upMonth" value="${monthKey(state.ui.year, state.ui.month)}" /></label>
    <label class="field"><span>스케줄표 사진·캡처</span>
      <input type="file" id="upFile" accept="image/*" /></label>
    ${upload.previewUrl ? `<img class="preview" src="${upload.previewUrl}" alt="올린 스케줄표" />` : ''}
    <button class="btn block" data-action="read" ${!upload.file || !hasKey || upload.busy ? 'disabled' : ''}>${upload.busy ? '읽는 중… (10~30초)' : 'AI로 읽기'}</button>
    ${upload.error ? `<div class="notice warn">${esc(upload.error)}</div>` : ''}
  </div>
  ${
    upload.rows.length || upload.notes
      ? `<div class="card stack">
    <h2>읽은 결과 확인·수정</h2>
    ${upload.notes ? `<div class="notice">${esc(upload.notes)}</div>` : ''}
    <p class="muted small">틀린 날짜·시간은 고쳐주세요. 같은 날짜가 여러 줄이면 합산됩니다.</p>
    <table class="list"><thead><tr><th>날짜</th><th>시각</th><th>시간</th><th></th></tr></thead><tbody>${rowsHtml}</tbody></table>
    <button class="btn ghost block" data-action="row-add">+ 행 추가</button>
    <label class="check"><input type="checkbox" id="alsoActual" ${upload.alsoActual ? 'checked' : ''} />
      <span>실제 근무시간에도 같은 시간으로 넣기<br><span class="muted small">끄면 “근무 예정(소정근로)”으로만 저장하고 실제 근무는 달력에서 따로 입력해요.</span></span></label>
    <p class="muted small">저장하면 표에 있는 날짜의 기존 입력을 덮어씁니다.</p>
    <button class="btn block" data-action="save-upload">달력에 저장</button>
  </div>`
      : ''
  }`;
}

function readUploadRows() {
  main.querySelectorAll('[data-row]').forEach((inp) => {
    const r = upload.rows[Number(inp.dataset.row)];
    if (r) r[inp.dataset.field] = inp.dataset.field === 'hours' ? inp.value : inp.value;
  });
  const cb = $('#alsoActual');
  if (cb) upload.alsoActual = cb.checked;
}

async function runRead() {
  const emp = currentEmp();
  const [y, m] = ($('#upMonth').value || monthKey(state.ui.year, state.ui.month)).split('-').map(Number);
  upload.busy = true;
  upload.error = '';
  render();
  try {
    const { readSchedule } = await import('./ocr.js');
    const out = await readSchedule({ apiKey: state.settings.apiKey, file: upload.file, employeeName: emp.name, year: y, month: m });
    upload.rows = out.entries.sort((a, b) => a.date.localeCompare(b.date));
    upload.notes = out.notes || (out.entries.length ? '' : '이 직원의 근무 일정을 찾지 못했습니다. 직원 이름이 표와 같은지 확인해주세요.');
  } catch (err) {
    upload.error = err?.message?.includes('Failed to fetch') || err?.message?.includes('import')
      ? 'AI 읽기 기능을 불러오지 못했습니다. 인터넷 연결을 확인해주세요.'
      : err.message || String(err);
  } finally {
    upload.busy = false;
    render();
  }
}

function saveUpload() {
  readUploadRows();
  const emp = currentEmp();
  const recs = empRecords(emp);
  const byDate = {};
  for (const r of upload.rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    const h = Math.min(24, Math.max(0, half(r.hours)));
    (byDate[r.date] ||= []).push(h);
  }
  const dates = Object.keys(byDate);
  if (!dates.length) return toast('저장할 행이 없어요');
  for (const d of dates) {
    const total = half(byDate[d].reduce((a, b) => a + b, 0));
    const prev = recs[d] || {};
    recs[d] = {
      actual: upload.alsoActual ? byDate[d].filter((h) => h > 0) : prev.actual || [],
      scheduled: total,
      excused: !!prev.excused,
    };
  }
  persist();
  const [y, m] = dates.sort()[0].split('-').map(Number);
  state.ui.year = y;
  state.ui.month = m;
  state.ui.tab = 'calendar';
  Object.assign(upload, { file: null, previewUrl: '', rows: [], notes: '', error: '' });
  persist();
  render();
  toast(`${dates.length}일 저장했습니다`);
}

// ===== 3. 월별 급여 요약 =====
const editingWeek = { key: null };

function renderSummary() {
  const emp = currentEmp();
  if (!emp) return needEmployee();
  const { year, month } = state.ui;
  const { rules, overtimeEnabled, minWages } = state.settings;
  const r = calcMonth({ year, month, employee: emp, records: empRecords(emp), overrides: empOverrides(emp), rules, overtimeEnabled });
  const minWage = minWageForYear(minWages, year);
  const srcLabel = { default: '기본 설정', schedule: '스케줄 합계', override: '직접 수정' };

  const weeks = r.weeks
    .map((w) => {
      const editing = editingWeek.key === w.mondayKey;
      const ov = empOverrides(emp)[w.mondayKey];
      return `<div class="week">
        <div class="row" style="margin-bottom:6px">
          <strong>${md(w.mondayKey)} ~ ${md(w.sundayKey)}</strong>
          ${!w.eligible ? '<span class="badge bad">15시간 미만</span>' : w.perfectAttendance ? '<span class="badge">개근</span>' : '<span class="badge bad">결근 있음</span>'}
        </div>
        <div class="kv">
          <span>소정근로 <span class="muted small">(${srcLabel[w.source]})</span></span><span class="v">${w.scheduledDays}일 · ${hrs(w.scheduledHours)}</span>
          <span>실제 근무</span><span class="v">${w.attendedDays}일 · ${hrs(w.actualHours)}</span>
          ${w.missedKeys.length ? `<span class="muted small">결근한 예정일</span><span class="v muted small">${w.missedKeys.map(md).join(', ')}</span>` : ''}
          <span>주휴시간</span><span class="v">${hrs(w.holidayHours)}</span>
          <span>주휴수당</span><span class="v"><strong>${won(w.holidayPay)}</strong></span>
          ${overtimeEnabled ? `<span>연장근로</span><span class="v">${hrs(w.overtimeHours)}</span>` : ''}
        </div>
        ${
          editing
            ? `<div class="stack" style="margin-top:10px">
            <div class="grid2">
              <label class="field"><span>소정근로일수</span><input type="number" inputmode="numeric" min="0" max="7" step="1" id="ovDays" value="${ov?.days ?? w.scheduledDays}" /></label>
              <label class="field"><span>소정근로시간</span><input type="number" inputmode="decimal" min="0" step="0.5" id="ovHours" value="${ov?.hours ?? w.scheduledHours}" /></label>
            </div>
            <div class="grid2">
              <button class="btn ghost" data-action="ov-cancel">${ov ? '수정 해제' : '취소'}</button>
              <button class="btn" data-action="ov-save" data-key="${w.mondayKey}">이 주만 적용</button>
            </div>
          </div>`
            : `<button class="btn ghost" style="margin-top:8px;min-height:38px;padding:6px 12px" data-action="ov-edit" data-key="${w.mondayKey}">이 주 소정근로 수정</button>`
        }
      </div>`;
    })
    .join('');

  return `<div class="card">
    ${monthNav()}
    <div class="notice small">주(월~일)가 월 경계에 걸리면 그 주의 월요일이 속한 달에 포함합니다. 기본급은 그 달 1일~말일 실제 근무시간으로 계산해요.</div>
    ${minWage && Number(emp.hourlyWage) < minWage ? `<div class="notice warn small" style="margin-top:8px">시급 ${won(emp.hourlyWage)}이 ${year}년 최저임금(${won(minWage)})보다 낮습니다.</div>` : ''}
  </div>
  <div class="card">
    <h2>${esc(emp.name)} · ${month}월 급여 (세전)</h2>
    <div class="total">${won(r.total)}</div>
    <div class="kv" style="margin-top:12px">
      <span>실제 근무시간 합계</span><span class="v">${hrs(r.monthActualHours)}</span>
      <span>기본급 <span class="muted small">(${hrs(r.monthActualHours)} × ${won(emp.hourlyWage)})</span></span><span class="v">${won(r.basePay)}</span>
      <span>주휴수당 <span class="muted small">(${r.weeks.length}개 주 합계 · 주휴 ${hrs(r.holidayHours)})</span></span><span class="v">${won(r.holidayPay)}</span>
      <span>가산수당 ${overtimeEnabled ? `<span class="muted small">(${hrs(r.overtimeHours)} × 50%)</span>` : '<span class="muted small">(꺼짐)</span>'}</span><span class="v">${won(r.overtimePay)}</span>
    </div>
    <label class="check" style="margin-top:10px"><input type="checkbox" data-action="toggle-ot" ${overtimeEnabled ? 'checked' : ''} />
      <span>가산수당 계산 켜기<br><span class="muted small">1일 8시간 또는 1주 40시간 초과분에 시급의 50%를 더합니다. 상시 5인 미만 사업장은 법상 의무가 아닙니다.</span></span></label>
    <p class="muted small">4대보험·소득세는 빼지 않은 세전 금액입니다.</p>
    <div class="grid2" style="margin-top:12px">
      <button class="btn" data-action="slip-jpg">📄 명세서 JPG</button>
      <button class="btn ghost" data-action="slip-xlsx">📊 엑셀 받기</button>
    </div>
    ${state.settings.bizName ? '' : '<p class="muted small" style="margin-top:8px">설정에서 사업장 이름·지급일을 넣으면 명세서에 함께 나와요.</p>'}
  </div>
  <div class="card">
    <h2>주별 내역</h2>
    ${weeks || '<p class="muted">이 달에 시작하는 주가 없습니다.</p>'}
  </div>`;
}

// ----- 급여명세서 JPG·엑셀 -----
function currentPayslip() {
  const emp = currentEmp();
  const { year, month } = state.ui;
  const { rules, overtimeEnabled } = state.settings;
  const records = empRecords(emp);
  const result = calcMonth({ year, month, employee: emp, records, overrides: empOverrides(emp), rules, overtimeEnabled });
  return buildPayslip({ emp, result, records, settings: state.settings, year, month, issuedOn: todayKey() });
}

async function openPayslipJpg() {
  const p = currentPayslip();
  const blob = await payslipJpgBlob(p);
  const url = URL.createObjectURL(blob);
  const name = payslipFileName(p, 'jpg');
  const sheet = $('#sheet');
  sheet.innerHTML = `<div class="panel stack" role="dialog" aria-label="급여명세서 미리보기">
    <div class="row"><h2 style="margin:0">급여명세서 미리보기</h2><button class="icon-btn" data-close aria-label="닫기">✕</button></div>
    <img src="${url}" alt="${esc(p.empName)} ${esc(p.period)} 급여명세서" style="width:100%;border:1px solid var(--line);border-radius:8px" />
    <button class="btn block" data-save-jpg>저장·보내기</button>
    <p class="muted small">휴대폰에서는 공유 창이 열려요. “이미지 저장”을 누르면 사진첩에, 카카오톡을 고르면 바로 보낼 수 있어요.</p>
  </div>`;
  sheet.hidden = false;
  sheet.onclick = async (ev) => {
    const t = ev.target.closest('button') || ev.target;
    if (ev.target === sheet || t.hasAttribute?.('data-close')) {
      URL.revokeObjectURL(url);
      return closeSheet();
    }
    if (t.hasAttribute?.('data-save-jpg')) {
      const r = await saveBlob(blob, name);
      if (r === 'downloaded') toast('명세서를 저장했습니다');
    }
  };
}

async function downloadPayslipXlsx(btn) {
  const p = currentPayslip();
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = '만드는 중…';
  try {
    const blob = await payslipXlsxBlob(p);
    const r = await saveBlob(blob, payslipFileName(p, 'xlsx'));
    if (r === 'downloaded') toast('엑셀 파일을 저장했습니다');
  } catch {
    toast('엑셀을 만들지 못했어요. 인터넷 연결을 확인해주세요');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

// ===== 4. 직원 관리·설정 =====
const empForm = { editingId: null };

function renderSettings() {
  const s = state.settings;
  const editing = state.employees.find((e) => e.id === empForm.editingId);
  const f = editing || { name: '', hourlyWage: minWageForYear(s.minWages, new Date().getFullYear()) || '', weeklyDays: 5, weeklyHours: 20 };
  const empList = state.employees
    .map(
      (e) => `<div class="row" style="padding:10px 0;border-bottom:1px solid var(--line)">
        <div><strong>${esc(e.name)}</strong><div class="muted small">시급 ${won(e.hourlyWage)} · 주 ${e.weeklyDays}일 ${e.weeklyHours}시간</div></div>
        <button class="btn ghost" style="min-height:38px;padding:6px 12px" data-action="emp-edit" data-id="${e.id}">수정</button>
      </div>`,
    )
    .join('');
  const wageRows = Object.keys(s.minWages)
    .sort()
    .map(
      (y) => `<div class="seg" style="margin-bottom:6px">
        <input type="number" value="${y}" data-mw-year="${y}" aria-label="연도" style="max-width:96px" />
        <input type="number" value="${s.minWages[y]}" data-mw-val="${y}" aria-label="최저시급" />
        <button class="icon-btn" data-action="mw-del" data-year="${y}" aria-label="삭제">🗑</button>
      </div>`,
    )
    .join('');
  const r = s.rules;

  return `<div class="card">
    <h2>직원</h2>
    ${empList || '<p class="muted">등록된 직원이 없습니다.</p>'}
  </div>
  <div class="card stack">
    <h2>${editing ? '직원 정보 수정' : '직원 추가'}</h2>
    <label class="field"><span>이름 (스케줄표에 적힌 이름과 같게)</span><input type="text" id="fName" value="${esc(f.name)}" placeholder="예: 김민지" /></label>
    <label class="field"><span>시급 (원)</span><input type="number" inputmode="numeric" id="fWage" value="${f.hourlyWage}" /></label>
    <label class="field"><span>생년월일 또는 사원번호 (선택, 명세서에 표시)</span><input type="text" id="fIdInfo" value="${esc(f.idInfo || '')}" placeholder="예: 1998-03-15" /></label>
    <div class="grid2">
      <label class="field"><span>1주 소정근로일수</span><input type="number" inputmode="numeric" min="0" max="7" id="fDays" value="${f.weeklyDays}" /></label>
      <label class="field"><span>1주 소정근로시간</span><input type="number" inputmode="decimal" min="0" step="0.5" id="fHours" value="${f.weeklyHours}" /></label>
    </div>
    <p class="muted small">스케줄이 바뀐 주는 급여 화면에서 그 주만 고칠 수 있고, 캡처로 예정 시간을 넣으면 그 주는 자동으로 예정 합계를 씁니다.</p>
    <div class="grid2">
      ${editing ? '<button class="btn danger" data-action="emp-del">직원 삭제</button>' : '<span></span>'}
      <button class="btn" data-action="emp-save">${editing ? '수정 저장' : '추가'}</button>
    </div>
    ${editing ? '<button class="btn ghost block" data-action="emp-cancel">취소</button>' : ''}
  </div>
  <div class="card stack">
    <h2>연도별 최저임금 (시급)</h2>
    ${wageRows}
    <div class="grid2">
      <button class="btn ghost" data-action="mw-add">+ 연도 추가</button>
      <button class="btn" data-action="mw-save">저장</button>
    </div>
    <p class="muted small">매년 고시되는 금액으로 직접 바꿔주세요. 시급이 최저임금보다 낮으면 급여 화면에 경고가 떠요.</p>
  </div>
  <div class="card stack">
    <h2>급여명세서 정보</h2>
    <label class="field"><span>사업장 이름</span><input type="text" id="bizName" value="${esc(s.bizName || '')}" placeholder="예: 에밀리플라워" /></label>
    <div class="grid2">
      <label class="field"><span>지급 시기</span><select class="input" id="payMonthOffset">
        <option value="1" ${Number(s.payMonthOffset ?? 1) ? 'selected' : ''}>다음 달</option>
        <option value="0" ${Number(s.payMonthOffset ?? 1) ? '' : 'selected'}>그 달</option>
      </select></label>
      <label class="field"><span>지급일 (일)</span><input type="number" inputmode="numeric" min="1" max="31" id="payDay" value="${s.payDay || ''}" placeholder="예: 10" /></label>
    </div>
    <button class="btn block" data-action="slipinfo-save">저장</button>
  </div>
  <div class="card stack">
    <h2>캡처 읽기 (Claude API 키)</h2>
    <label class="field"><span>API 키</span><input type="password" id="apiKey" value="${esc(s.apiKey)}" placeholder="sk-ant-..." autocomplete="off" /></label>
    <button class="btn block" data-action="key-save">키 저장</button>
    <p class="muted small">키는 이 휴대폰 브라우저에만 저장되고, 스케줄표 사진을 읽을 때 Anthropic에만 보냅니다. 다른 사람과 같이 쓰는 기기라면 넣지 마세요.</p>
  </div>
  <div class="card stack">
    <details>
      <summary>계산 기준값 (법이 바뀌면 수정)</summary>
      <div class="stack" style="margin-top:10px">
        <div class="grid2">
          <label class="field"><span>주휴 대상 최소 주 시간</span><input type="number" step="0.5" id="rMin" value="${r.minWeeklyHoursForHoliday}" /></label>
          <label class="field"><span>주 기준시간</span><input type="number" step="0.5" id="rFull" value="${r.fullWeekHours}" /></label>
          <label class="field"><span>주휴시간 한도</span><input type="number" step="0.5" id="rMax" value="${r.maxHolidayHours}" /></label>
          <label class="field"><span>1일 연장 기준시간</span><input type="number" step="0.5" id="rDaily" value="${r.dailyOvertimeHours}" /></label>
          <label class="field"><span>가산율 (0.5 = 50%)</span><input type="number" step="0.05" id="rRate" value="${r.overtimeRate}" /></label>
        </div>
        <button class="btn" data-action="rules-save">기준값 저장</button>
      </div>
    </details>
  </div>
  <div class="card stack">
    <h2>백업</h2>
    <p class="muted small">입력한 내용은 이 휴대폰 브라우저에 저장됩니다. 브라우저 기록을 지우면 사라질 수 있으니 가끔 백업 파일을 받아두세요.</p>
    <div class="grid2">
      <button class="btn ghost" data-action="export">백업 받기</button>
      <label class="btn ghost" style="text-align:center;display:flex;align-items:center;justify-content:center">불러오기<input type="file" id="importFile" accept="application/json,.json" hidden /></label>
    </div>
  </div>`;
}

function saveEmployee() {
  const name = $('#fName').value.trim();
  const hourlyWage = Math.round(Number($('#fWage').value));
  const weeklyDays = Math.round(Number($('#fDays').value));
  const weeklyHours = half($('#fHours').value);
  const idInfo = $('#fIdInfo').value.trim();
  if (!name) return toast('이름을 넣어주세요');
  if (!(hourlyWage > 0)) return toast('시급을 넣어주세요');
  if (weeklyDays < 0 || weeklyDays > 7) return toast('소정근로일수는 0~7일');
  if (empForm.editingId) {
    Object.assign(state.employees.find((e) => e.id === empForm.editingId), { name, hourlyWage, weeklyDays, weeklyHours, idInfo });
    toast('수정했습니다');
  } else {
    const e = { id: uid(), name, hourlyWage, weeklyDays, weeklyHours, idInfo };
    state.employees.push(e);
    state.ui.empId = e.id;
    toast(`${name} 님을 추가했습니다`);
  }
  empForm.editingId = null;
  persist();
  render();
}

function exportBackup() {
  const blob = new Blob([JSON.stringify({ ...state, settings: { ...state.settings, apiKey: '' } }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `급여계산-백업-${todayKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.employees) || typeof data.records !== 'object') throw new Error();
    if (!confirm('지금 입력된 내용을 백업 파일 내용으로 바꿀까요?')) return;
    const apiKey = state.settings.apiKey;
    localStorage.setItem('paycalc:v1', JSON.stringify(data));
    state = loadState();
    state.settings.apiKey = apiKey;
    persist();
    render();
    toast('불러왔습니다');
  } catch {
    toast('백업 파일이 아닙니다');
  }
}

// ---------- 이벤트 ----------
document.querySelector('.tabbar').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-tab]');
  if (!b) return;
  state.ui.tab = b.dataset.tab;
  persist();
  render();
  window.scrollTo(0, 0);
});

$('#empSelect').addEventListener('change', (ev) => {
  state.ui.empId = ev.target.value;
  editingWeek.key = null;
  persist();
  render();
});

main.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-action]');
  if (!t) return;
  const a = t.dataset.action;
  const emp = currentEmp();
  switch (a) {
    case 'prev': return shiftMonth(-1);
    case 'next': return shiftMonth(1);
    case 'go-settings': state.ui.tab = 'settings'; persist(); return render();
    case 'open-day': return openDay(t.dataset.key);
    case 'read': return runRead();
    case 'row-add': readUploadRows(); upload.rows.push({ date: upload.rows.at(-1)?.date || `${monthKey(state.ui.year, state.ui.month)}-01`, start: '', end: '', hours: 0 }); return render();
    case 'row-del': readUploadRows(); upload.rows.splice(Number(t.dataset.i), 1); return render();
    case 'save-upload': return saveUpload();
    case 'toggle-ot': state.settings.overtimeEnabled = t.checked; persist(); return render();
    case 'ov-edit': editingWeek.key = t.dataset.key; return render();
    case 'ov-cancel': if (editingWeek.key) delete empOverrides(emp)[editingWeek.key]; editingWeek.key = null; persist(); return render();
    case 'ov-save': {
      const days = Math.round(Number($('#ovDays').value));
      const hours = half($('#ovHours').value);
      if (days < 0 || days > 7) return toast('소정근로일수는 0~7일');
      empOverrides(emp)[t.dataset.key] = { days, hours };
      editingWeek.key = null;
      persist();
      render();
      return toast('이 주에 적용했습니다');
    }
    case 'emp-edit': empForm.editingId = t.dataset.id; render(); return window.scrollTo(0, document.body.scrollHeight / 4);
    case 'emp-cancel': empForm.editingId = null; return render();
    case 'emp-save': return saveEmployee();
    case 'emp-del': {
      const e = state.employees.find((x) => x.id === empForm.editingId);
      if (!e || !confirm(`${e.name} 님과 입력한 근무기록을 모두 삭제할까요? 되돌릴 수 없습니다.`)) return;
      state.employees = state.employees.filter((x) => x.id !== e.id);
      delete state.records[e.id];
      delete state.overrides[e.id];
      empForm.editingId = null;
      state.ui.empId = state.employees[0]?.id || null;
      persist();
      render();
      return toast('삭제했습니다');
    }
    case 'mw-add': {
      const ys = Object.keys(state.settings.minWages).map(Number);
      const next = ys.length ? Math.max(...ys) + 1 : new Date().getFullYear();
      state.settings.minWages[next] = state.settings.minWages[next - 1] || 0;
      persist();
      return render();
    }
    case 'mw-del': delete state.settings.minWages[t.dataset.year]; persist(); return render();
    case 'mw-save': {
      const table = {};
      main.querySelectorAll('[data-mw-year]').forEach((inp) => {
        const y = Math.round(Number(inp.value));
        const v = Math.round(Number(main.querySelector(`[data-mw-val="${inp.dataset.mwYear}"]`).value));
        if (y > 2000 && v > 0) table[y] = v;
      });
      state.settings.minWages = table;
      persist();
      render();
      return toast('최저임금을 저장했습니다');
    }
    case 'key-save': state.settings.apiKey = $('#apiKey').value.trim(); persist(); render(); return toast('API 키를 저장했습니다');
    case 'rules-save': {
      const n = (id) => Number($(id).value);
      const rules = { minWeeklyHoursForHoliday: n('#rMin'), fullWeekHours: n('#rFull'), maxHolidayHours: n('#rMax'), dailyOvertimeHours: n('#rDaily'), overtimeRate: n('#rRate') };
      if (Object.values(rules).some((v) => !Number.isFinite(v) || v < 0) || rules.fullWeekHours <= 0) return toast('숫자를 확인해주세요');
      state.settings.rules = rules;
      persist();
      return toast('기준값을 저장했습니다');
    }
    case 'export': return exportBackup();
    case 'slip-jpg': return openPayslipJpg();
    case 'slip-xlsx': return downloadPayslipXlsx(t);
    case 'slipinfo-save': {
      const day = Math.round(Number($('#payDay').value));
      if ($('#payDay').value && (day < 1 || day > 31)) return toast('지급일은 1~31일');
      state.settings.bizName = $('#bizName').value.trim();
      state.settings.payMonthOffset = Number($('#payMonthOffset').value);
      state.settings.payDay = $('#payDay').value ? day : '';
      persist();
      return toast('명세서 정보를 저장했습니다');
    }
  }
});

main.addEventListener('change', (ev) => {
  if (ev.target.id === 'upFile') {
    const file = ev.target.files?.[0];
    if (upload.previewUrl) URL.revokeObjectURL(upload.previewUrl);
    Object.assign(upload, { file: file || null, previewUrl: file ? URL.createObjectURL(file) : '', rows: [], notes: '', error: '' });
    render();
  }
  if (ev.target.id === 'importFile' && ev.target.files?.[0]) importBackup(ev.target.files[0]);
});

render();
