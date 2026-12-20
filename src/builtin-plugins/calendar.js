// ==FgsPlugin==
// @name        Календарь
// @version     3.1
// @description Календарь в стиле Apple Calendar на отдельной вкладке: день, неделя и месяц, свои события, даты и задачи из заметки, Google Календарь, импорт и экспорт .ics.
// @author      FgSNotes
// ==/FgsPlugin==
// В заметке ищутся даты ГГГГ-ММ-ДД: задача «- [ ] 2026-10-20 Отчёт» появится в календаре красным цветом.
// Двойной щелчок по дню или по времени создаёт событие, щелчок по событию открывает его.

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const CALENDARS = [
    { id: 'note', name: 'Из заметки', color: '#ee7067', readonly: true },
    { id: 'my', name: 'Мои события', color: '#4098f1' },
    { id: 'import', name: 'Импортированные', color: '#30ad78' }
];
const HOUR = 52;          // px per hour in the day and week views

const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = text => { const [y, m, d] = text.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const weekStart = d => addDays(d, -((d.getDay() + 6) % 7));
const minutes = t => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const hhmm = mins => `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sameDay = (a, b) => iso(a) === iso(b);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// A wall-clock time in a named zone, as a moment.
function zoned(y, mo, d, h, mi, zone) {
    const guess = Date.UTC(y, mo - 1, d, h, mi);
    try {
        const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess));
        const part = name => +parts.find(p => p.type === name).value;
        return new Date(guess - (Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute')) - guess));
    } catch { return new Date(y, mo - 1, d, h, mi); }
}

// --- .ics ------------------------------------------------------------------------------------------------------------------------
function parseIcs(text) {
    const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
    const events = [];
    const moved = [];          // single occurrences of a series that were cancelled
    let cur = null;
    const when = (value, params) => {
        const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value);
        if (!m) return null;
        if (!m[4]) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: '' };
        const zone = /;TZID=([^;:]+)/.exec(params || '');
        const d = m[7] ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])) : zone ? zoned(+m[1], +m[2], +m[3], +m[4], +m[5], zone[1].replace(/"/g, '')) : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
        return { date: iso(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
    };
    for (const line of lines) {
        if (line === 'BEGIN:VEVENT') cur = { rrule: '', exdates: [] };
        else if (line === 'END:VEVENT') { if (cur && cur.date && cur.status !== 'CANCELLED') events.push(cur); else if (cur && cur.recurrence) moved.push(cur); cur = null; }
        else if (cur) {
            const m = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/.exec(line);
            if (!m) continue;
            const [, name, params, value] = m;
            if (name === 'SUMMARY') cur.title = value.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/gi, ' ');
            else if (name === 'DESCRIPTION') cur.notes = value.replace(/\\n/gi, '\n').replace(/\\,/g, ',');
            else if (name === 'RRULE') cur.rrule = value;
            else if (name === 'UID') cur.uid = value;
            else if (name === 'STATUS') cur.status = value;
            else if (name === 'EXDATE') { for (const part of value.split(',')) { const w = when(part, params); if (w) cur.exdates.push(w.date); } }
            else if (name === 'RECURRENCE-ID') { const w = when(value, params); if (w) cur.recurrence = w.date; }
            else if (name === 'DTSTART') { const w = when(value, params); if (w) { cur.date = w.date; cur.start = w.time; cur.allDay = !w.time; } }
            else if (name === 'DTEND') { const w = when(value, params); if (w) { cur.endDate = w.date; cur.end = w.time; } }
        }
    }
    // An occurrence changed or cancelled on its own replaces that date of the series.
    for (const single of [...events, ...moved]) {
        if (!single.recurrence) continue;
        const series = events.find(e => e.uid === single.uid && e.rrule);
        if (series) series.exdates.push(single.recurrence);
    }
    return events.map(e => {
        const out = { id: uid(), title: e.title || 'Без названия', date: e.date, allDay: !!e.allDay, start: e.start || '', end: e.end || '', notes: e.notes || '', calendar: 'import', rrule: e.rrule, exdates: e.exdates };
        // all-day DTEND is exclusive in iCalendar
        if (e.endDate && e.allDay) { const last = iso(addDays(fromIso(e.endDate), -1)); if (last > e.date) out.endDate = last; }
        else if (e.endDate && e.endDate > e.date) out.endDate = e.endDate;
        return out;
    });
}
// Repeating rules become separate events, from a year ago to three years ahead: a series started long ago still shows up today.
const JS_DAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
// The occurrence dates of one rule, passed to emit(date) in order until it returns false.
function occurrences(e, rule, emit) {
    const start = fromIso(e.date), every = Math.max(1, parseInt(rule.INTERVAL, 10) || 1);
    const days = rule.BYDAY ? rule.BYDAY.split(',').map(part => /^(-?\d)?([A-Z]{2})$/.exec(part)).filter(Boolean) : [];
    for (let n = 0; n < 20000; n++) {
        let batch;
        if (rule.FREQ === 'DAILY') batch = [addDays(start, n * every)];
        else if (rule.FREQ === 'WEEKLY') {
            const week = addDays(weekStart(start), n * every * 7);
            batch = days.length ? days.map(m => addDays(week, (JS_DAY[m[2]] + 6) % 7)).sort((a, b) => a - b) : [addDays(start, n * every * 7)];
        } else if (rule.FREQ === 'MONTHLY' && days.length && days[0][1]) {
            // "the second Tuesday", "the last Friday"
            const y = start.getFullYear(), m = start.getMonth() + n * every, wanted = JS_DAY[days[0][2]], order = Number(days[0][1]);
            let d;
            if (order > 0) { const first = new Date(y, m, 1); d = new Date(y, m, 1 + (wanted - first.getDay() + 7) % 7 + (order - 1) * 7); if (d.getMonth() !== first.getMonth()) d = null; }
            else { const last = new Date(y, m + 1, 0); d = new Date(y, m + 1, (wanted - last.getDay() - 7) % 7 + 1 + (order + 1) * 7 - 1); }
            batch = d ? [d] : [];
        } else {
            // A monthly or yearly date that does not exist that time (the 31st, 29 February) is skipped.
            const d = rule.FREQ === 'MONTHLY' ? new Date(start.getFullYear(), start.getMonth() + n * every, start.getDate()) : new Date(start.getFullYear() + n * every, start.getMonth(), start.getDate());
            batch = d.getDate() === start.getDate() ? [d] : [];
        }
        for (const d of batch) if (d >= start && emit(d) === false) return;
    }
}
function expand(events) {
    const out = [];
    const from = addDays(new Date(), -400), limit = addDays(new Date(), 365 * 3);
    for (const e of events) {
        const rule = Object.fromEntries((e.rrule || '').split(';').map(p => p.split('=')));
        if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(rule.FREQ)) { out.push(e); continue; }
        const count = parseInt(rule.COUNT, 10) || Infinity;
        const until = rule.UNTIL ? fromIso(`${rule.UNTIL.slice(0, 4)}-${rule.UNTIL.slice(4, 6)}-${rule.UNTIL.slice(6, 8)}`) : limit;
        const skip = new Set(e.exdates || []), first = fromIso(e.date);
        let n = 0;
        occurrences(e, rule, d => {
            if (n >= count || d > until || d > limit) return false;
            const key = iso(d);
            if (d >= from && !skip.has(key)) {
                const shift = Math.round((d - first) / 864e5);
                out.push(n ? { ...e, id: e.id + '#' + n, date: key, endDate: e.endDate ? iso(addDays(fromIso(e.endDate), shift)) : '' } : e);
            }
            n++;
            return true;
        });
    }
    return out;
}
function toIcs(events) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const text = s => String(s || '').replace(/[,;\\]/g, m => '\\' + m).replace(/\n/g, '\\n');
    const body = events.map(e => {
        const day = e.date.replace(/-/g, '');
        const dtstart = e.allDay ? `DTSTART;VALUE=DATE:${day}` : `DTSTART:${day}T${(e.start || '09:00').replace(':', '')}00`;
        const endDay = (e.endDate || e.date).replace(/-/g, '');
        const dtend = e.allDay ? `DTEND;VALUE=DATE:${iso(addDays(fromIso(e.endDate || e.date), 1)).replace(/-/g, '')}` : `DTEND:${endDay}T${(e.end || e.start || '10:00').replace(':', '')}00`;
        return ['BEGIN:VEVENT', `UID:${e.id}@fgsnotes`, `DTSTAMP:${stamp}`, dtstart, dtend, `SUMMARY:${text(e.title)}`, ...(e.notes ? [`DESCRIPTION:${text(e.notes)}`] : []), 'END:VEVENT'].join('\r\n');
    });
    return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//FgSNotes//Calendar//RU\r\n${body.join('\r\n')}\r\nEND:VCALENDAR\r\n`;
}

// --- events from the note --------------------------------------------------------------------------------------------------
function noteEvents() {
    const note = fgs.documents().find(d => d.active);
    const out = [];
    (note ? note.content : '').split('\n').forEach((line, index) => {
        const m = /(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(line);
        if (!m || isNaN(fromIso(m[1]))) return;
        const task = /^\s*[-*]\s+\[( |x)\]/i.exec(line);
        const title = line.replace(/^\s*[-*]\s+(\[[ xX]\]\s*)?/, '').replace(m[0], '').replace(/^[\s:–—-]+/, '').trim() || m[1];
        out.push({ id: 'note-' + index, title, date: m[1], allDay: !m[2], start: m[2] || '', end: '', calendar: 'note', task: !!task, done: !!task && task[1] !== ' ', line: index });
    });
    return out;
}

// --- Google Calendar -------------------------------------------------------------------------------------------------------------
// Two ways in. A signed-in account (desktop) reads and writes events. The secret iCal address works on every device, read-only.
const google = window.electron && window.electron.google;
const isGoogle = id => String(id).startsWith('g:');
const ICS_CALENDAR = 'ics-google';
async function fetchIcs(address) {
    if (window.electron) return window.electron.fetchCalendarIcs(address);
    const http = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
    if (!http) throw new Error('В браузере подключение недоступно');
    const response = await http.request({ url: address, method: 'GET', responseType: 'text', connectTimeout: 15000, readTimeout: 30000 });
    if (response.status !== 200) throw new Error('HTTP ' + response.status);
    return response.data;
}
const validIcsAddress = address => /^https:\/\/calendar\.google\.com\/calendar\/ical\/.+\.ics$/.test(address);
const message = error => String((error && error.message) || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

fgs.addStyle(`
.plugin-view:has(.cal) { overflow: hidden; border-radius: var(--pane-radius); background: var(--tab-fill); }
.plugin-view-body:has(> .cal) { position: relative; flex: 1; }
.cal {
    --cal-line: color-mix(in srgb, var(--text-color) 9%, transparent);
    --cal-tint: color-mix(in srgb, var(--accent-color) 10%, transparent);
    --cal-red: var(--danger-color);
    position: absolute; inset: 0; container: calendar / size; isolation: isolate;
    display: flex; flex-direction: column; font-size: 13px; font-variant-numeric: tabular-nums;
    color: var(--text-color); user-select: none; -webkit-user-select: none;
}
.cal :where(button) { border: 0; padding: 0; gap: 5px; background: transparent; color: inherit; font: inherit; border-radius: 9px; }
.cal button:focus-visible { outline: 2px solid var(--accent-color); outline-offset: -2px; }
.cal :where(button):hover { background-color: var(--fill); }
.cal button:active:enabled { background-color: var(--fill-hover); }
.cal [data-a="prev"] .icon, .cal [data-a="mprev"] .icon { transform: rotate(180deg); }
.cal-bar { flex: none; display: grid; grid-template-columns: 1fr auto 1fr; gap: 14px; align-items: center; padding: 19px 22px 18px 24px; }
.cal-title { min-width: 0; font-size: clamp(20px, 2.4cqw, 28px); letter-spacing: -.035em; font-weight: 400; color: var(--text-muted); line-height: 1.17; }
.cal-title b { font-weight: 650; color: var(--text-color); }
.cal-commands, .cal-actions, .cal-nav, .cal-seg { display: flex; align-items: center; }
.cal-commands, .cal-actions { justify-self: end; gap: 9px; }
.cal-nav, .cal-seg, .cal-round { position: relative; border-radius: 40px; }
.cal-seg { padding: 3px; background: var(--lg-track, var(--fill)); }
.cal-seg button { position: relative; height: 30px; border-radius: 20px; min-width: 68px; padding: 0 11px; color: var(--text-muted); font-weight: 500; }
.cal-seg button.on { isolation: isolate; color: var(--text-color); font-weight: 600; }
/* The glass canvas includes room for its shadow. Keep that extra area out of
   scroll measurements without clipping the shadow, the label or the focus ring. */
.cal-seg .cal-lens { position: absolute; inset: 0; z-index: -1; border-radius: inherit; pointer-events: none; contain: layout; }
.cal-seg button.on .cal-lens { background: var(--lg-sheen, none), var(--lg-selected, var(--thumb)); box-shadow: var(--lg-edge, var(--shadow-thumb)), 0 1px 5px rgb(0 0 0 / .12); }
.cal-seg.is-dragging .cal-lens { visibility: hidden; }
.cal-nav, .cal-round { background: var(--lg-sheen, none), var(--lg-control, var(--fill)); box-shadow: var(--lg-edge, none); }
.cal-nav { padding: 2px; contain: layout; }
.cal-nav button { height: 32px; min-width: 32px; border-radius: 18px; }
.cal-nav .today-btn { padding: 0 6px; font-weight: 500; }
.cal-round { width: 36px; height: 36px; }
.cal-round .icon { width: 19px; height: 19px; stroke-width: 1.45; }
.cal-plus { color: var(--accent-text); background: var(--lg-sheen, none), var(--accent-color); }
.cal-plus:is(:hover, :active:enabled), .cal-sheet button.primary:hover { background-color: color-mix(in srgb, var(--accent-color) 88%, var(--text-color)); }
.cal-main { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) clamp(236px, 22cqw, 310px); padding: 0 18px 18px; gap: 18px; }
.cal-view, .cal-side { min-height: 0; min-width: 0; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; }
/* The selected date, its appointments and the calendar filters share one inspector. */
.cal-side { display: flex; flex-direction: column; gap: 20px; padding: 18px; border-radius: 18px; background: color-mix(in srgb, var(--text-color) 4%, transparent); }
.cal-side h4 { margin: 0 0 8px; color: var(--text-muted); font-weight: 550; font-size: 12px; }
.cal-date { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
.cal-date div { min-width: 0; flex: 1; }
.cal-date strong { display: block; font-size: 21px; letter-spacing: -.03em; font-weight: 630; }
.cal-date span { display: block; color: var(--text-muted); font-size: 12px; margin-bottom: 3px; }
.cal-date button { width: 30px; height: 30px; border-radius: 50%; color: var(--link-color); background: var(--cal-tint); }
.cal-empty { color: var(--text-muted); font-size: 13px; line-height: 1.5; padding: 4px 0; }
.cal-up, .cal-list { display: grid; gap: 3px; }
.cal-up button, .cal-check { min-width: 0; justify-content: flex-start; gap: 10px; padding: 7px; margin: 0 -7px; text-align: left; }
.cal-up button::before { content: ''; width: 3px; border-radius: 4px; background: var(--c); align-self: stretch; flex: none; }
.cal-up span { overflow-wrap: anywhere; font-weight: 540; line-height: 1.4; }
.cal-up small { display: block; font-weight: 400; color: var(--text-muted); font-size: 12px; margin-top: 2px; }
.cal-up .done span { text-decoration: line-through; color: var(--text-muted); }
.cal-sources { margin-top: auto; padding-top: 16px; border-top: 1px solid var(--cal-line); }
.cal-check i { flex: none; display: grid; place-items: center; width: 16px; height: 16px; border-radius: 5px; background: var(--c); color: #fff; }
.cal-check .icon { width: 13px; height: 13px; stroke-width: 2; }
.cal-check span { min-width: 0; overflow-wrap: anywhere; }
.cal-check.off i { background: transparent; box-shadow: inset 0 0 0 1.5px var(--c); }
.cal-check.off .icon { visibility: hidden; }
.cal-check.off { color: var(--text-muted); }
.cal-mini-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; font-weight: 600; }
.cal-mini-head button { width: 26px; height: 26px; color: var(--text-muted); }
.cal-mini-head span::first-letter { text-transform: uppercase; }
.cal-mini { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px 0; text-align: center; font-size: 12px; }
.cal-mini span.dow { color: var(--text-muted); font-size: 11px; padding: 2px 0; }
.cal-mini button { width: 26px; height: 26px; justify-self: center; border-radius: 50%; position: relative; }
.cal-mini button.out { opacity: .48; }
.cal-mini button.dot::after { content: ''; position: absolute; bottom: 1px; width: 3px; height: 3px; border-radius: 50%; background: currentColor; }
/* Month */
.cal-month { display: grid; grid-template-rows: 32px minmax(0, 1fr); height: 100%; }
.cal-dows, .cal-weeks { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.cal-dows div { padding: 6px 0 0 14px; color: var(--text-muted); font-size: 12px; font-weight: 550; }
.cal-weeks { grid-template-rows: repeat(var(--rows), minmax(74px, 1fr)); }
.cal-cell {
    position: relative; container: date / size; cursor: pointer; min-width: 0; overflow: hidden;
    display: flex; flex-direction: column; gap: 3px; padding: 5px; border-top: 1px solid var(--cal-line);
}
.cal-cell:not(:nth-child(7n+1)) { border-left: 1px solid var(--cal-line); }
.cal-cell:nth-child(7n+6), .cal-cell:nth-child(7n) { background: color-mix(in srgb, var(--text-color) 2.5%, transparent); }
.cal-cell .num, .cal-head .n { flex: none; min-width: 28px; height: 28px; padding: 0 5px; display: grid; place-items: center; border-radius: 18px; font-size: 14px; font-weight: 500; }
.cal-cell .num { align-self: flex-start; background-color: transparent; }
.cal-cell.out .num { color: var(--text-faint); }
.cal-cell:hover { background: var(--fill); }
.cal-cell.sel { background: var(--cal-tint); }
.cal-cell.sel .num, .cal-mini .sel, .cal-head .sel .n { background: var(--accent-color); color: var(--accent-text); font-weight: 650; }
.cal-cell.today:not(.sel) .num, .cal-mini .today:not(.sel), .cal-head .today:not(.sel) .n { box-shadow: inset 0 0 0 1.5px var(--accent-color); color: var(--link-color); }
.cal-ev {
    flex: none; justify-content: flex-start; padding: 0 6px; height: 21px; border-radius: 6px; text-align: left;
    font-size: 12px; font-weight: 500; width: 100%; min-width: 0; background: color-mix(in srgb, var(--c) 14%, transparent);
}
.cal-ev .t, .cal-block b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cal-ev .tm { color: var(--text-muted); margin-left: auto; font-size: 11px; }
.cal-ev .d { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--c); }
.cal-ev.allday { background: color-mix(in srgb, var(--c) 22%, transparent); color: color-mix(in srgb, var(--c) 45%, var(--text-color)); }
.cal-ev.done .t { text-decoration: line-through; opacity: .65; }
.cal-ev:hover { background: color-mix(in srgb, var(--c) 26%, transparent); }
.cal-more { position: absolute; right: 7px; top: 12px; color: var(--text-muted); font-size: 11px; }
.cal-more::after { content: attr(data-third); }
.cal-dots { display: none; justify-content: center; gap: 3px; }
.cal-dots i { background: var(--c); width: 5px; height: 5px; border-radius: 50%; }
@container date (max-width: 113px) { .cal-cell .tm { display: none; } }
@container date (max-height: 100px) {
    .cal-cell .cal-ev:nth-of-type(4) { display: none; }
    .cal-more::after { content: attr(data-second); }
}
@container date (max-height: 76px) {
    .cal-cell .cal-ev:nth-of-type(3) { display: none; }
    .cal-more::after { content: attr(data-first); }
}
@container date (max-width: 75px) or (max-height: 53px) {
    .cal-cell :is(.cal-ev, .cal-more) { display: none; }
    .cal-dots { display: flex; justify-content: flex-start; margin-left: 7px; }
}
/* Day / week */
.cal-head, .cal-allday, .cal-grid { display: grid; grid-template-columns: 64px repeat(var(--n), minmax(0, 1fr)); }
.cal-sticky { position: sticky; top: 0; z-index: 3; background: var(--card-bg); }
.cal-head .col { display: flex; gap: 5px; padding: 4px 0 8px; align-items: center; min-width: 0; }
.cal-head .w { color: var(--text-muted); font-size: 12px; }
.cal-head .today .w { color: var(--link-color); }
.cal-allday { border-block: 1px solid var(--cal-line); max-height: 27cqh; overflow-y: auto; }
.cal-allday .lbl { padding-top: 8px; color: var(--text-muted); font-size: 11px; }
.cal-allday .col { min-width: 0; border-left: 1px solid var(--cal-line); padding: 4px; display: grid; gap: 2px; align-content: start; min-height: 32px; }
.cal-grid { position: relative; }
.cal-hours > div { height: ${HOUR}px; position: relative; }
.cal-hours span { position: absolute; top: -7px; right: 12px; font-size: 11px; color: var(--text-muted); }
.cal-hours > div:first-child span { display: none; }
.cal-day { position: relative; border-left: 1px solid var(--cal-line); background-image: linear-gradient(to bottom, var(--cal-line) 1px, transparent 1px); background-size: 100% ${HOUR}px; }
.cal-day.today { background-color: color-mix(in srgb, var(--accent-color) 4%, transparent); }
.cal-block { position: absolute; display: block; padding: 3px 7px; border-radius: 7px; background: color-mix(in srgb, var(--c) 18%, var(--card-bg)); color: color-mix(in srgb, var(--c) 48%, var(--text-color)); box-shadow: inset 3px 0 var(--c); text-align: left; overflow: hidden; font-size: 12px; line-height: 1.45; }
.cal-block b { display: block; font-weight: 600; }
.cal-block span { font-size: 11px; white-space: nowrap; }
.cal-block:hover { background: color-mix(in srgb, var(--c) 32%, var(--card-bg)); }
.cal-block.done b { text-decoration: line-through; }
.cal-now { position: absolute; left: 0; right: 0; height: 0; border-top: 1px solid var(--cal-red); z-index: 1; pointer-events: none; }
.cal-now::before { content: ''; position: absolute; left: -4px; top: -5px; width: 9px; height: 9px; border-radius: 50%; background: var(--cal-red); }
/* Sheets and menus */
.cal-veil { position: absolute; inset: 0; z-index: 10; display: grid; place-items: center; padding: 10px; background: var(--overlay); }
[data-liquid-glass]:not([data-liquid-glass="off"]) .cal-veil { backdrop-filter: blur(5px); }
.cal-sheet {
    width: min(420px, 100%); max-height: 100%; padding: 20px; overflow: auto; overscroll-behavior: contain;
    border-radius: 22px; background: var(--card-bg); box-shadow: var(--shadow-float);
    display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; user-select: text;
}
.cal-sheet :is(input:not([type="checkbox"]), select, textarea) {
    min-width: 0; width: 100%; padding: 8px 10px; border: 0; border-radius: 10px;
    background: var(--fill); color: inherit; font: inherit; line-height: 1.4;
}
.cal-sheet :is(input, select, textarea):focus-visible { outline: 2px solid var(--accent-color); }
.cal-sheet textarea { min-height: 74px; resize: vertical; }
.cal-sheet .title, .cal-sheet input.title { background: transparent; padding: 7px 10px; font-size: 20px; font-weight: 600; letter-spacing: -.025em; }
.cal-sheet .row { display: flex; align-items: center; gap: 8px; }
.cal-sheet .row label { color: var(--text-muted); width: 82px; flex: none; }
.cal-sheet .row input[type="date"] { flex: 1.3; }
.cal-sheet .row input[type="time"] { flex: 1; }
.cal-sheet .setting-toggle { margin-inline-start: auto; }
.cal-sheet .acts { display: flex; gap: 6px; justify-content: flex-end; align-items: center; flex-wrap: wrap; }
.cal-sheet .acts .spacer { flex: 1; }
.cal-sheet button { min-height: 34px; padding: 0 14px; border-radius: 19px; background: var(--fill); font-weight: 500; }
.cal-sheet button:hover { background: var(--fill-hover); }
.cal-sheet button:has(.icon) { width: 34px; padding: 0; }
.cal-sheet button.primary { background: var(--accent-color); color: var(--accent-text); }
.cal-sheet button.danger { color: var(--cal-red); }
.cal-sheet h5 { margin: 6px 0 0; font-size: 13px; font-weight: 600; }
.cal-sheet p { margin: 0; color: var(--text-muted); font-size: 12px; line-height: 1.45; }
.cal-menu { max-height: calc(100% - 70px); overflow: auto; position: absolute; z-index: 9; right: 20px; top: 61px; max-width: calc(100% - 32px); padding: 6px; border-radius: 16px; background: var(--raised); box-shadow: var(--shadow-float); display: grid; }
.cal-menu button { min-height: 35px; padding: 5px 10px; justify-content: flex-start; gap: 10px; text-align: left; }
.cal-menu .icon { color: var(--text-muted); }
.cal-menu button:hover { background: var(--fill); }
:where([data-touch-shell]) .workspace:has(.cal) .sidebar-toolbar { display: none; }
@container calendar (max-width: 950px) {
    .cal-main { grid-template-columns: minmax(0, 1fr) 220px; gap: 10px; padding: 0 12px 12px; }
    .cal-side { padding: 14px; }
    .cal-bar { grid-template-columns: 1fr auto auto; padding: 15px 14px; gap: 10px; }
    .cal-seg button { min-width: 55px; }
    .cal-menu { top: 56px; right: 14px; }
}
@container calendar (max-width: 820px) {
    .cal-bar { grid-template-columns: minmax(0, 1fr) auto; gap: 12px; }
    .cal-title { font-size: clamp(17px, 5cqw, 23px); }
    .cal-commands { display: contents; }
    .cal-actions { grid-area: 1 / 2; justify-self: end; }
    .cal-nav { justify-self: end; }
    .cal-seg { justify-self: start; }
}
@container calendar (max-width: 669px) {
    .cal-main { display: flex; flex-direction: column; overflow: auto; }
    .cal-main.month .cal-view { flex: none; }
    .cal-main.month .cal-side { flex: none; overflow: visible; }
    .cal-view { flex: 1; }
    .cal-main:not(.month) .cal-side { flex: none; max-height: 34cqh; }
    .cal-main:not(.month) .cal-side > :not(.cal-sources) { display: none; }
    .cal-main:not(.month) .cal-sources { border: 0; padding: 0; }
    .cal-main:not(.month) .cal-sources h4 { display: none; }
    .cal-main:not(.month) .cal-list { display: flex; flex-wrap: wrap; gap: 0 18px; }
    .cal-main:not(.month) .cal-side { padding-block: 4px; }
    .cal-month { height: auto; }
    .cal-weeks { grid-template-rows: repeat(var(--rows), clamp(46px, min(10.5cqw, 9.5cqh), 64px)); }
    .cal-dows div { text-align: center; padding-left: 0; }
    .cal-cell, .cal-cell:not(:nth-child(7n+1)) { border: 0; border-radius: 12px; align-items: center; padding: 2px 0; gap: 2px; }
    .cal-cell:nth-child(n) { background: transparent; }
    .cal-cell:hover { background: var(--fill); }
    .cal-cell .num { align-self: center; min-width: 32px; height: 32px; font-size: 15px; }
    .cal-cell :is(.cal-ev, .cal-more) { display: none; }
    .cal-cell .cal-dots { display: flex; margin: 0; }
    .cal-head .col { flex-direction: column; gap: 1px; }
    .cal-head, .cal-allday, .cal-grid { grid-template-columns: 46px repeat(var(--n), minmax(0, 1fr)); }
    .cal-hours span { right: 5px; }
    .cal-allday .lbl { font-size: 10px; }
    .cal-main.week .cal-block { padding: 3px; font-size: 11px; }
    .cal-main.week .cal-block span { display: none; }
}
@container calendar (max-width: 525px) {
    .cal-bar { gap: 12px 4px; padding: 13px 10px; }
    .cal-main { padding: 0 8px 8px; }
    .cal-nav button { min-width: 29px; }
    .cal-nav .today-btn { padding: 0 3px; }
    .cal-seg button { min-width: 0; padding: 0 9px; font-size: 12px; }
    .cal-sheet { padding: 14px; }
    .cal-sheet .row { gap: 5px; }
    .cal-sheet .row label { width: 66px; }
    .cal-sheet .row input { padding-inline: 5px; }
    .cal-sheet button { padding: 0 10px; }
    .cal-menu { top: 54px; }
}
@container calendar (max-width: 355px) {
    .cal-seg button { padding-inline: 5px; }
    .cal-nav .today-btn { font-size: 12px; }
    .cal-sheet .row:has(input[type="time"]) { flex-wrap: wrap; }
    .cal-sheet .row:has(input[type="time"]) label { width: 100%; }
}

`);

const open = () => {
    let dispose;
    const tab = fgs.openTab({
        key: 'calendar', title: 'Календарь', icon: 'calendar',
        render(root, handle) { dispose = build(root, handle); },
        onClose() { dispose?.(); }
    });
    if (tab && !tab.created) tab.element.nbRefresh?.();
};

function build(root, tab) {
    let view = fgs.storage.get('view', 'month');
    let cursor = new Date();
    let selected = iso(new Date());
    let stored = fgs.storage.get('events', []);
    let hidden = new Set(fgs.storage.get('hidden', []));
    let events = [];
    let closeMenu, closeEventSheet, releaseGlass;

    let remote = [], remoteCalendars = [], lastFetch = 0, fetching = null;
    const allCalendars = () => [...CALENDARS, ...remoteCalendars];
    const calendarOf = id => allCalendars().find(c => c.id === id) || CALENDARS[1];
    const save = () => { fgs.storage.set('events', stored); };
    function collect() {
        events = [...noteEvents(), ...expand(stored), ...expand(remote)].filter(e => !hidden.has(e.calendar));
    }
    // Remote events are kept in memory: a year of them could crowd the notes out of the app's storage.
    function refreshRemote(force) {
        if (fetching) return fetching;
        if (!force && Date.now() - lastFetch < 5 * 60000) return Promise.resolve();
        fetching = (async () => {
            const nextEvents = [], nextCalendars = [];
            const address = fgs.storage.get('icsUrl', '');
            if (address) {
                nextCalendars.push({ id: ICS_CALENDAR, name: 'Google (по ссылке)', color: '#4285f4', readonly: true });
                nextEvents.push(...parseIcs(await fetchIcs(address)).map(e => ({ ...e, calendar: ICS_CALENDAR, remote: true })));
            }
            if (google && (await google.status()).connected) {
                const timeMin = addDays(new Date(), -365).toISOString(), timeMax = addDays(new Date(), 365 * 2).toISOString();
                const list = await google.calendars();
                for (const c of list) nextCalendars.push({ id: 'g:' + c.id, gid: c.id, name: c.name, color: c.color, readonly: !c.writable });
                const fetched = await Promise.all(list.map(c => google.events({ calendarId: c.id, timeMin, timeMax })));
                for (const part of fetched) nextEvents.push(...part);
            }
            remote = nextEvents;
            remoteCalendars = nextCalendars;
            lastFetch = Date.now();
        })().catch(error => { fgs.notify('Google Календарь: ' + message(error)); }).finally(() => { fetching = null; redraw(); });
        return fetching;
    }
    // An open event sheet must not be wiped by a background redraw.
    const redraw = () => { if (root.isConnected && root.offsetParent && !root.querySelector('.cal-veil, .cal-menu')) draw(); };
    const eventsOn = key => events.filter(e => e.date <= key && key <= (e.endDate || e.date))
        .sort((a, b) => (b.allDay - a.allDay) || (a.start || '').localeCompare(b.start || '') || a.title.localeCompare(b.title));

    // --- pieces ---
    function titleText() {
        if (view === 'month') return `<b>${MONTHS[cursor.getMonth()][0].toUpperCase() + MONTHS[cursor.getMonth()].slice(1)}</b> ${cursor.getFullYear()}`;
        if (view === 'day') return `<b>${cursor.getDate()} ${MONTHS_OF[cursor.getMonth()]}</b> ${cursor.getFullYear()}`;
        const s = weekStart(cursor), e = addDays(s, 6);
        return s.getMonth() === e.getMonth() ? `<b>${s.getDate()}–${e.getDate()} ${MONTHS_OF[e.getMonth()]}</b> ${e.getFullYear()}` : `<b>${s.getDate()} ${MONTHS_OF[s.getMonth()].slice(0, 3)} – ${e.getDate()} ${MONTHS_OF[e.getMonth()].slice(0, 3)}</b> ${e.getFullYear()}`;
    }
    function miniMonth() {
        const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1), start = weekStart(first), today = iso(new Date());
        let html = `<div class="cal-mini-head"><span>${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}</span><span><button data-a="mprev" aria-label="Предыдущий месяц">${icon('chevron')}</button><button data-a="mnext" aria-label="Следующий месяц">${icon('chevron')}</button></span></div><div class="cal-mini">${WEEKDAYS.map(d => `<span class="dow">${d}</span>`).join('')}`;
        for (let i = 0; i < 42; i++) {
            const d = addDays(start, i), key = iso(d);
            html += `<button data-day="${key}" class="${d.getMonth() !== cursor.getMonth() ? 'out ' : ''}${key === today ? 'today ' : ''}${key === selected ? 'sel ' : ''}${eventsOn(key).length ? 'dot' : ''}">${d.getDate()}</button>`;
        }
        return html + '</div>';
    }
    function agenda() {
        const date = fromIso(selected);
        const weekday = date.toLocaleDateString('ru-RU', { weekday: 'long' });
        const day = weekday[0].toUpperCase() + weekday.slice(1);
        const heading = selected === iso(new Date()) ? 'Сегодня, ' + weekday : day;
        const row = (e, when) => `<button data-open="${esc(e.id)}" class="${e.done ? 'done' : ''}" style="--c:${esc(calendarOf(e.calendar).color)}">
            <span>${esc(e.title)}<small>${esc(when)}</small></span></button>`;
        const list = eventsOn(selected).map(e => row(e, e.allDay || !e.start ? 'Весь день' : e.start + (e.end ? ' – ' + e.end : '')));
        const upcoming = [];
        for (let i = 1; i <= 14 && upcoming.length < 4; i++) {
            const d = addDays(date, i), key = iso(d);
            for (const e of eventsOn(key)) {
                if (e.date !== key) continue;
                upcoming.push(row(e, d.getDate() + ' ' + MONTHS_OF[d.getMonth()] + (e.allDay || !e.start ? '' : ', ' + e.start)));
                if (upcoming.length === 4) break;
            }
        }
        return `<section class="cal-agenda">
            <div class="cal-date"><div><span>${heading}</span><strong>${date.getDate()} ${MONTHS_OF[date.getMonth()]}</strong></div>
                ${view === 'day' ? '' : `<button data-a="open-day" title="Открыть день" aria-label="Открыть день">${icon('chevron')}</button>`}
            </div>
            <div class="cal-up">${list.join('') || '<div class="cal-empty">Нет событий</div>'}</div>
            ${upcoming.length ? `<h4 style="margin-top:20px">Ближайшие события</h4><div class="cal-up">${upcoming.join('')}</div>` : ''}
        </section>`;
    }
    function evPill(e) {
        const c = esc(calendarOf(e.calendar).color);
        const timed = !e.allDay && e.start;
        return `<button class="cal-ev ${e.allDay ? 'allday' : ''} ${e.done ? 'done' : ''}" style="--c:${c}" data-open="${esc(e.id)}" title="${esc(e.title)}">${e.allDay ? '' : '<span class="d"></span>'}<span class="t">${e.task ? (e.done ? '☑ ' : '☐ ') : ''}${esc(e.title)}</span>${timed ? `<span class="tm">${e.start}</span>` : ''}</button>`;
    }

    // --- views ---
    function monthView() {
        const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1), start = weekStart(first), today = iso(new Date());
        const rows = Math.ceil(((first.getDay() + 6) % 7 + new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()) / 7);
        let cells = '';
        for (let i = 0; i < rows * 7; i++) {
            const d = addDays(start, i), key = iso(d), list = eventsOn(key);
            const shown = list.slice(0, 3);
            const more = n => list.length > n ? '+' + (list.length - n) : '';
            const dots = shown.map(e => `<i style="--c:${esc(calendarOf(e.calendar).color)}"></i>`).join('');
            const label = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
            cells += `<div class="cal-cell ${d.getMonth() !== cursor.getMonth() ? 'out' : ''} ${key === today ? 'today' : ''} ${key === selected ? 'sel' : ''}" data-cell="${key}">
                <button class="num" aria-label="${label}" aria-pressed="${key === selected}">${d.getDate()}</button>
                <div class="cal-dots" aria-hidden="true">${dots}</div>${shown.map(evPill).join('')}
                ${list.length > 1 ? `<span class="cal-more" data-first="${more(1)}" data-second="${more(2)}" data-third="${more(3)}"></span>` : ''}
            </div>`;
        }
        return `<div class="cal-month"><div class="cal-dows">${WEEKDAYS.map(d => `<div>${d}</div>`).join('')}</div><div class="cal-weeks" style="--rows:${rows}">${cells}</div></div>`;
    }
    function packed(list) {
        // Overlapping timed events share the width of the day.
        const items = list.map(e => ({ e, from: minutes(e.start), to: Math.max(minutes(e.start) + 30, e.end && e.end > e.start ? minutes(e.end) : minutes(e.start) + 60) })).sort((a, b) => a.from - b.from);
        const cols = [];
        for (const it of items) {
            let c = cols.findIndex(end => end <= it.from);
            if (c < 0) { c = cols.length; cols.push(0); }
            cols[c] = it.to; it.col = c;
        }
        for (const it of items) it.cols = Math.max(...items.filter(o => o.from < it.to && o.to > it.from).map(o => o.col)) + 1;
        return items;
    }
    function timeGrid(days) {
        const today = iso(new Date());
        const head = `<div class="cal-head" style="--n:${days.length}"><div></div>${days.map(d => `<button class="col ${iso(d) === today ? 'today' : ''} ${iso(d) === selected ? 'sel' : ''}" data-day="${iso(d)}"><span class="w">${WEEKDAYS[(d.getDay() + 6) % 7]}</span><span class="n">${d.getDate()}</span></button>`).join('')}</div>`;
        const allday = `<div class="cal-allday" style="--n:${days.length}"><div class="lbl">весь день</div>${days.map(d => `<div class="col" data-cell="${iso(d)}">${eventsOn(iso(d)).filter(e => e.allDay || !e.start).map(evPill).join('')}</div>`).join('')}</div>`;
        const hours = `<div class="cal-hours">${Array.from({ length: 24 }, (_, h) => `<div><span>${pad(h)}:00</span></div>`).join('')}</div>`;
        const cols = days.map(d => {
            const key = iso(d);
            const blocks = packed(eventsOn(key).filter(e => !e.allDay && e.start)).map(({ e, from, to, col, cols }) => {
                const c = esc(calendarOf(e.calendar).color);
                return `<button class="cal-block ${e.done ? 'done' : ''}" style="--c:${c};top:${from / 60 * HOUR}px;height:${Math.max(22, (to - from) / 60 * HOUR - 2)}px;left:calc(${col / cols * 100}% + 2px);right:calc(${(cols - col - 1) / cols * 100}% + 3px)" data-open="${esc(e.id)}"><b>${esc(e.title)}</b><span>${e.start}${e.end ? '–' + e.end : ''}</span></button>`;
            }).join('');
            const now = new Date();
            return `<div class="cal-day ${key === today ? 'today' : ''}" data-slot="${key}" style="height:${24 * HOUR}px">${blocks}${key === today ? `<div class="cal-now" style="top:${(now.getHours() * 60 + now.getMinutes()) / 60 * HOUR}px"></div>` : ''}</div>`;
        }).join('');
        return `<div class="cal-sticky">${head}${allday}</div><div class="cal-grid" style="--n:${days.length}">${hours}${cols}</div>`;
    }

    // --- event sheet ---
    function sheet(initial) {
        closeEventSheet?.();
        const e = { title: '', date: selected, endDate: '', allDay: false, start: '09:00', end: '10:00', calendar: 'my', notes: '', ...initial };
        const isNew = !e.id;
        const readonly = calendarOf(e.calendar).readonly && !isNew;
        const veil = document.createElement('div');
        veil.className = 'cal-veil';
        veil.innerHTML = `<div class="cal-sheet" role="dialog" aria-label="Событие">
            <input type="text" class="title" aria-label="Название события" placeholder="Новое событие" value="${esc(e.title)}">
            <div class="row"><label for="cs-cal">Календарь</label><select id="cs-cal">${allCalendars().filter(c => !c.readonly || c.id === e.calendar).map(c => `<option value="${esc(c.id)}" ${c.id === e.calendar ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
            <div class="row"><label for="cs-all">Весь день</label><span class="setting-toggle"><input type="checkbox" role="switch" id="cs-all" ${e.allDay ? 'checked' : ''}><span class="setting-toggle-track" aria-hidden="true"></span></span></div>
            <div class="row"><label for="cs-date">Начало</label><input type="date" id="cs-date" value="${e.date}"><input type="time" id="cs-start" aria-label="Время начала" value="${e.start || '09:00'}"></div>
            <div class="row"><label for="cs-end-date">Конец</label><input type="date" id="cs-end-date" value="${e.endDate || e.date}"><input type="time" id="cs-end" aria-label="Время окончания" value="${e.end || '10:00'}"></div>
            <textarea id="cs-notes" aria-label="Заметки" placeholder="Заметки">${esc(e.notes || '')}</textarea>
            <div class="acts">${isNew || readonly ? '' : `<button type="button" class="danger" data-s="del" title="Удалить" aria-label="Удалить">${icon('trash')}</button>`}<button type="button" data-s="insert" title="Вставить дату в заметку" aria-label="Вставить дату в заметку">${icon('compose')}</button><span class="spacer"></span><button type="button" data-s="cancel">${readonly ? 'Закрыть' : 'Отмена'}</button>${readonly ? '' : '<button type="button" class="primary" data-s="save">Сохранить</button>'}</div></div>`;
        root.querySelector('.cal').append(veil);
        const q = s => veil.querySelector(s);
        if (readonly) veil.querySelectorAll('input, select, textarea').forEach(field => { field.disabled = true; });
        const sync = () => { q('#cs-start').hidden = q('#cs-end').hidden = q('#cs-all').checked; };
        q('#cs-all').addEventListener('change', sync); sync();
        setTimeout(() => q('.title').focus(), 0);
        const releaseSwitch = window.FgsGlassControls?.bindControls(veil);
        const close = () => {
            releaseSwitch?.();
            veil.remove();
            if (closeEventSheet === close) closeEventSheet = null;
        };
        closeEventSheet = close;
        veil.addEventListener('mousedown', ev => { if (ev.target === veil) close(); });
        veil.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } else if (ev.key === 'Enter' && ev.target.matches('input') && q('[data-s="save"]')) q('[data-s="save"]').click(); });
        // Saving or deleting on Google takes a moment and can fail; the sheet stays open until it has worked.
        const remotely = async work => {
            veil.querySelectorAll('button').forEach(button => { button.disabled = true; });
            try { await work(); await refreshRemote(true); close(); draw(); }
            catch (error) { fgs.notify('Google Календарь: ' + message(error)); veil.querySelectorAll('button').forEach(button => { button.disabled = false; }); }
        };
        const gidOf = id => calendarOf(id).gid;
        veil.addEventListener('click', ev => {
            const b = ev.target.closest('[data-s]');
            if (!b) return;
            if (b.dataset.s === 'cancel') close();
            else if (b.dataset.s === 'del' && isGoogle(e.calendar)) remotely(() => google.remove({ calendarId: gidOf(e.calendar), eventId: e.gid }));
            else if (b.dataset.s === 'del') { stored = stored.filter(s => s.id !== e.id); save(); close(); draw(); }
            else if (b.dataset.s === 'insert') { tab.backToNote(); fgs.editor.insert(q('#cs-date').value); close(); }
            else {
                const next = { ...e, title: q('.title').value.trim() || 'Новое событие', calendar: q('#cs-cal').value, allDay: q('#cs-all').checked, date: q('#cs-date').value || e.date, start: q('#cs-start').value, end: q('#cs-end').value, notes: q('#cs-notes').value, endDate: q('#cs-end-date').value };
                if (next.endDate <= next.date) next.endDate = '';
                if (!next.allDay && next.endDate && next.endDate === next.date) next.endDate = '';
                selected = next.date; cursor = fromIso(next.date);
                const wasGoogle = !isNew && isGoogle(e.calendar);
                if (isGoogle(next.calendar)) {
                    remotely(async () => {
                        const same = wasGoogle && e.calendar === next.calendar;
                        await google.save({ calendarId: gidOf(next.calendar), eventId: same ? e.gid : '', event: next });
                        if (wasGoogle && !same) await google.remove({ calendarId: gidOf(e.calendar), eventId: e.gid });
                        if (!isNew && !wasGoogle) { stored = stored.filter(s => s.id !== e.id); save(); }
                    });
                    return;
                }
                if (wasGoogle) {           // moved from Google to a local calendar
                    remotely(async () => {
                        await google.remove({ calendarId: gidOf(e.calendar), eventId: e.gid });
                        const { gid, remote: _, ...local } = next;
                        stored = [...stored, { ...local, id: uid() }];
                        save();
                    });
                    return;
                }
                stored = isNew ? [...stored, { ...next, id: uid() }] : stored.map(s => (s.id === e.id ? next : s));
                save(); close(); draw();
            }
        });
    }
    function openEvent(id) {
        const found = events.find(e => e.id === id);
        if (!found) return;
        if (found.calendar === 'note') {
            tab.backToNote();
            setTimeout(() => { const area = document.getElementById('markdown-editor'); const offset = area.value.split('\n').slice(0, found.line).join('\n').length + (found.line ? 1 : 0); area.focus(); area.setSelectionRange(offset, offset); }, 60);
            return;
        }
        if (found.remote) return sheet(found);
        const base = id.includes('#') ? id.split('#')[0] : id;
        sheet(stored.find(s => s.id === base) || found);
    }

    // --- connecting Google ---
    async function googleSheet() {
        const state = google ? await google.status() : null;
        const address = fgs.storage.get('icsUrl', '');
        const veil = document.createElement('div');
        veil.className = 'cal-veil';
        const account = !google ? '' : state.connected
            ? `<h5>Аккаунт Google</h5><p>Вход выполнен. События можно смотреть, создавать, менять и удалять.</p><div class="acts"><button type="button" data-g="disconnect">Выйти</button></div>`
            : `<h5>Аккаунт Google</h5><p>Чтение и запись событий. Нужен OAuth-клиент типа «Приложение для компьютера» из Google Cloud Console с включённым Google Calendar API.</p>
               <input type="text" id="cg-id" placeholder="Client ID" autocomplete="off" spellcheck="false" value="${esc(state.clientId)}"><input type="password" id="cg-secret" placeholder="Client secret" autocomplete="off">
               <div class="acts"><button type="button" class="primary" data-g="connect">Войти через Google</button></div>`;
        veil.innerHTML = `<div class="cal-sheet" role="dialog" aria-label="Google Календарь"><div class="title">Google Календарь</div>${account}
            <h5>Секретная ссылка</h5><p>Работает и на телефоне, только чтение. Google Календарь в браузере → настройки календаря → «Интеграция календаря» → «Секретный адрес в формате iCal».</p>
            <input type="text" id="cg-ics" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autocomplete="off" spellcheck="false" value="${esc(address)}">
            <div class="acts"><span class="spacer"></span><button type="button" data-g="close">Закрыть</button><button type="button" class="primary" data-g="ics">Сохранить ссылку</button></div></div>`;
        root.querySelector('.cal').append(veil);
        const q = s => veil.querySelector(s);
        const done = async () => { veil.remove(); await refreshRemote(true); draw(); };
        veil.addEventListener('mousedown', ev => { if (ev.target === veil) veil.remove(); });
        veil.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.stopPropagation(); veil.remove(); } });
        veil.addEventListener('click', async ev => {
            const b = ev.target.closest('[data-g]');
            if (!b) return;
            const act = b.dataset.g;
            if (act === 'close') return veil.remove();
            if (act === 'ics') {
                const next = q('#cg-ics').value.trim().replace(/^webcal:/, 'https:');
                if (next && !validIcsAddress(next)) { fgs.notify('Нужна секретная ссылка Google в формате iCal, она заканчивается на .ics'); return; }
                fgs.storage.set('icsUrl', next);
                return done();
            }
            if (act === 'disconnect') { await google.disconnect(); return done(); }
            b.disabled = true;
            b.textContent = 'Ждём вход в браузере…';
            try { await google.connect({ clientId: q('#cg-id').value, clientSecret: q('#cg-secret').value }); await done(); }
            catch (error) { fgs.notify('Вход в Google: ' + message(error)); b.disabled = false; b.textContent = 'Войти через Google'; }
        });
    }

    // --- drawing ---
    function draw() {
        collect();
        const dragging = root.querySelector('.cal-seg.is-dragging');
        const scrolled = root.querySelector('.cal-main:not(.month) .cal-view')?.scrollTop;
        const mainScroll = root.querySelector('.cal-main.month')?.scrollTop;
        const sideScroll = root.querySelector('.cal-side')?.scrollTop;
        closeEventSheet?.();
        releaseGlass?.();
        root.innerHTML = `<div class="cal">
            <header class="cal-bar">
                <div class="cal-title">${titleText()}</div>
                <div class="cal-seg" data-scrub role="group" aria-label="Вид">${[['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц']].map(([id, name]) =>
                    `<button data-calview="${id}" aria-pressed="${view === id}" class="${view === id ? 'on' : ''}"><span class="cal-lens" aria-hidden="true"></span>${name}</button>`).join('')}</div>
                <div class="cal-commands">
                    <div class="cal-nav">
                        <button data-a="prev" aria-label="Назад">${icon('chevron')}</button>
                        <button class="today-btn" data-a="today">Сегодня</button>
                        <button data-a="next" aria-label="Вперёд">${icon('chevron')}</button>
                    </div>
                    <div class="cal-actions">
                        <button class="cal-round" data-a="menu" aria-label="Ещё" aria-expanded="false" title="Google Календарь, импорт и экспорт">${icon('more')}</button>
                        <button class="cal-round cal-plus" data-a="new" aria-label="Новое событие" title="Новое событие">${icon('plus')}</button>
                    </div>
                </div>
            </header>
            <div class="cal-main ${view}">
                <div class="cal-view">${view === 'month' ? monthView() : view === 'week' ? timeGrid(Array.from({ length: 7 }, (_, i) => addDays(weekStart(cursor), i))) : timeGrid([cursor])}</div>
                <aside class="cal-side">
                    ${view !== 'month' ? `<div>${miniMonth()}</div>` : ''}
                    ${agenda()}
                    <section class="cal-sources"><h4>Календари</h4><div class="cal-list">
                        ${allCalendars().map(c => `<button type="button" class="cal-check ${hidden.has(c.id) ? 'off' : ''}" aria-pressed="${!hidden.has(c.id)}" style="--c:${esc(c.color)}" data-cal="${esc(c.id)}"><i>${icon('check')}</i><span>${esc(c.name)}</span></button>`).join('')}
                    </div></section>
                </aside>
            </div></div>`;
        // Keep the lifted selector attached through the switch to a new calendar grid.
        if (dragging) {
            for (const button of dragging.querySelectorAll('[data-calview]')) {
                const on = button.dataset.calview === view;
                button.setAttribute('aria-pressed', String(on));
                button.classList.toggle('on', on);
            }
            root.querySelector('.cal-seg').replaceWith(dragging);
        }
        releaseGlass = window.FgsGlassControls?.bindSurfaces(root.querySelectorAll('.cal-nav, .cal-seg .on .cal-lens, .cal-round[data-a="menu"]'));
        const scroller = root.querySelector('.cal-view');
        if (view !== 'month') scroller.scrollTop = scrolled ?? Math.max(0, (new Date().getHours() - 2) * HOUR);
        else if (mainScroll) root.querySelector('.cal-main').scrollTop = mainScroll;
        if (sideScroll) root.querySelector('.cal-side').scrollTop = sideScroll;
    }

    const step = dir => {
        if (view === 'month') cursor = new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1);
        else cursor = addDays(cursor, dir * (view === 'week' ? 7 : 1));
        selected = iso(cursor); draw();
    };
    root.addEventListener('click', async event => {
        const t = event.target;
        let el;
        if ((el = t.closest('[data-open]'))) return openEvent(el.dataset.open);
        if ((el = t.closest('[data-calview]'))) { view = el.dataset.calview; cursor = fromIso(selected); fgs.storage.set('view', view); return draw(); }
        if ((el = t.closest('[data-cal]'))) { event.preventDefault(); hidden.has(el.dataset.cal) ? hidden.delete(el.dataset.cal) : hidden.add(el.dataset.cal); fgs.storage.set('hidden', [...hidden]); return draw(); }
        if ((el = t.closest('[data-day]'))) { selected = el.dataset.day; cursor = fromIso(selected); return draw(); }
        if ((el = t.closest('[data-cell]'))) {
            if (selected === el.dataset.cell) return;
            selected = el.dataset.cell;
            // Keep the cell under the pointer for the second half of a double click.
            root.querySelectorAll('.cal-cell.sel').forEach(cell => {
                cell.classList.remove('sel');
                cell.querySelector('.num').setAttribute('aria-pressed', 'false');
            });
            if (el.classList.contains('cal-cell')) {
                el.classList.add('sel');
                el.querySelector('.num').setAttribute('aria-pressed', 'true');
            }
            root.querySelector('.cal-agenda').outerHTML = agenda();
            root.querySelector('.cal-side').scrollTop = 0;
            return;
        }
        if ((el = t.closest('[data-a]'))) {
            const a = el.dataset.a;
            if (closeMenu) return closeMenu();
            if (a === 'prev') step(-1); else if (a === 'next') step(1);
            else if (a === 'today') { cursor = new Date(); selected = iso(cursor); draw(); }
            else if (a === 'mprev') { cursor = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1); selected = iso(cursor); draw(); }
            else if (a === 'mnext') { cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1); selected = iso(cursor); draw(); }
            else if (a === 'open-day') root.querySelector('[data-calview=day]').click();
            else if (a === 'new') sheet({ date: selected });
            else if (a === 'menu') {
                const menu = document.createElement('div');
                menu.className = 'cal-menu';
                menu.innerHTML = `<button data-m="google">${icon('calendar')}Google Календарь…</button>
                    <button data-m="import">${icon('folder')}Импортировать .ics…</button>
                    <button data-m="export">${icon('download')}Экспортировать мои события (.ics)</button>
                    <button data-m="insert">${icon('compose')}Вставить выбранную дату в заметку</button>`;
                root.querySelector('.cal').append(menu);
                el.setAttribute('aria-expanded', 'true');
                const onOutside = ev => { if (!menu.contains(ev.target) && !el.contains(ev.target)) closeMenu(); };
                const onEscape = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); closeMenu(); el.focus(); } };
                closeMenu = () => {
                    menu.remove();
                    el.setAttribute('aria-expanded', 'false');
                    document.removeEventListener('pointerdown', onOutside);
                    document.removeEventListener('keydown', onEscape, true);
                    closeMenu = null;
                };
                document.addEventListener('pointerdown', onOutside);
                document.addEventListener('keydown', onEscape, true);
                menu.firstElementChild.focus();
            }
            return;
        }
        if ((el = t.closest('[data-m]'))) {
            closeMenu();
            if (el.dataset.m === 'google') googleSheet();
            else if (el.dataset.m === 'import') {
                const file = await fgs.pickFile({ accept: '.ics,text/calendar' });
                if (!file) return;
                const imported = parseIcs(file.data);
                stored = [...stored.filter(s => s.calendar !== 'import'), ...imported.slice(0, 5000)];
                save(); fgs.notify(`Импортировано событий: ${imported.length}`); draw();
            } else if (el.dataset.m === 'export') {
                const mine = stored.filter(s => s.calendar !== 'import');
                if (!mine.length) { fgs.notify('Своих событий пока нет'); return; }
                fgs.download('fgsnotes-calendar.ics', toIcs(mine), 'text/calendar;charset=utf-8');
            } else { tab.backToNote(); fgs.editor.insert(selected); }
        }
    });
    root.addEventListener('dblclick', event => {
        if (event.target.closest('[data-open]') || event.target.closest('.cal-veil')) return;
        const cell = event.target.closest('[data-cell]');
        if (cell) { selected = cell.dataset.cell; return sheet({ date: selected, allDay: true }); }
        const slot = event.target.closest('[data-slot]');
        if (slot) {
            const rect = slot.getBoundingClientRect(), mins = Math.floor((event.clientY - rect.top) / HOUR * 4) * 15;
            sheet({ date: slot.dataset.slot, start: hhmm(mins), end: hhmm(mins + 60) });
        }
    });
    // keep the red "now" line and the note's dates current
    const timer = setInterval(redraw, 60000);
    tab.element.nbRefresh = redraw;
    tab.element.addEventListener('plugin-view-show', () => { redraw(); refreshRemote(); });
    draw();
    refreshRemote();
    return () => { clearInterval(timer); closeMenu?.(); closeEventSheet?.(); releaseGlass?.(); };
}

fgs.addButton({ title: 'Календарь', icon: 'calendar', run: open });
