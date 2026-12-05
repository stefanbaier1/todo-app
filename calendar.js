'use strict';

/* ============================================================
   Kalender – Termine, Geburtstage, Wiederholungen
   Nutzt data, el, $, persist, render … aus app.js
   ============================================================ */

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const REPEAT_LABEL = { weekly: 'jede Woche', monthly: 'jeden Monat', yearly: 'jedes Jahr' };

const cal = { year: new Date().getFullYear(), month: new Date().getMonth(), selected: todayStr() };

function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }

/** Findet ein Termin an diesem Tag statt (inkl. Wiederholungen)? */
function occursOn(ev, day) {
  if (ev.deleted || !ev.date) return false;
  if (day === ev.date) return true;
  if (day < ev.date) return false;
  const a = parseYmd(ev.date), b = parseYmd(day);
  switch (ev.repeat) {
    case 'weekly': return Math.round((b - a) / 86400000) % 7 === 0;
    case 'monthly': return a.getDate() === b.getDate();
    case 'yearly': return a.getDate() === b.getDate() && a.getMonth() === b.getMonth();
    default: return false;
  }
}

function eventsOn(day) {
  const google = typeof googleEventsOn === 'function' ? googleEventsOn(day) : [];
  return [...live(data.events || []).filter((ev) => occursOn(ev, day)), ...google]
    .sort((x, y) => (x.allDay ? '' : x.start || '').localeCompare(y.allDay ? '' : y.start || ''));
}
function tasksDueOn(day) { return live(data.tasks).filter((t) => t.due === day && !t.done); }

function eventLabel(ev, day) {
  if (ev.type === 'geburtstag') {
    const born = parseInt(ev.date.slice(0, 4), 10);
    const age = parseInt(day.slice(0, 4), 10) - born;
    return age > 0 && ev.withYear ? `🎂 ${ev.title} wird ${age}` : `🎂 ${ev.title}`;
  }
  return ev.title;
}
function eventTime(ev) {
  if (ev.allDay || ev.type === 'geburtstag') return 'Ganztägig';
  if (ev.type === 'google' && !ev.start) return 'Ganztägig';
  return ev.end ? `${ev.start}–${ev.end}` : ev.start || 'Ganztägig';
}

function eventItem(ev, day) {
  const open = ev.type === 'google'
    ? () => ev.link && window.open(ev.link, '_blank', 'noopener')
    : () => openEvent(ev.id, day);
  return el('li', { class: `item ev-item ev-${ev.type}`, onclick: open, title: ev.type === 'google' ? 'In Google Kalender öffnen' : null },
    el('div', { class: 'ev-time' }, eventTime(ev)),
    el('div', { class: 'body' },
      el('div', { class: 'title' }, eventLabel(ev, day)),
      el('div', { class: 'meta' },
        ev.type === 'google' ? el('span', { class: 'tag tag-google' }, `Google${ev.calendar ? ' · ' + ev.calendar : ''}`) : null,
        ev.location ? el('span', {}, `📍 ${ev.location}`) : null,
        ev.repeat && ev.repeat !== 'none' ? el('span', {}, `↻ ${REPEAT_LABEL[ev.repeat]}`) : null,
      ),
    ));
}

/* ---------- Monatsansicht ---------- */

function renderCalendar() {
  $('#cal-title').textContent = `${MONTHS[cal.month]} ${cal.year}`;
  const first = new Date(cal.year, cal.month, 1);
  const offset = (first.getDay() + 6) % 7; // Montag = 0
  const start = new Date(cal.year, cal.month, 1 - offset);
  const today = todayStr();
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const day = ymd(d);
    const evs = eventsOn(day);
    const tasks = tasksDueOn(day);
    const cls = ['cal-cell'];
    if (d.getMonth() !== cal.month) cls.push('other');
    if (day === today) cls.push('today');
    if (day === cal.selected) cls.push('selected');
    cells.push(el('button', {
      type: 'button', class: cls.join(' '), 'aria-label': formatDate(day),
      onclick: () => { cal.selected = day; renderCalendar(); },
      ondblclick: () => openEvent(null, day),
    },
    el('span', { class: 'num' }, String(d.getDate())),
    el('div', { class: 'chips-mini' },
      evs.slice(0, 3).map((ev) => el('span', { class: `mini ev-${ev.type}` }, eventLabel(ev, day))),
      evs.length > 3 ? el('span', { class: 'mini more' }, `+${evs.length - 3}`) : null,
      tasks.length ? el('span', { class: 'mini ev-task' }, tasks.length === 1 ? '1 Aufgabe' : `${tasks.length} Aufgaben`) : null,
    )));
  }
  $('#cal-grid').replaceChildren(...cells);
  renderCalendarDay();
}

function renderCalendarDay() {
  const day = cal.selected;
  $('#cal-day-title').textContent = formatDate(day);
  const items = [...eventsOn(day).map((ev) => eventItem(ev, day)), ...tasksDueOn(day).map(taskItem)];
  $('#cal-day-list').replaceChildren(...items);
  $('#cal-day-empty').hidden = items.length > 0;
}

function shiftMonth(n) {
  const d = new Date(cal.year, cal.month + n, 1);
  cal.year = d.getFullYear(); cal.month = d.getMonth();
  renderCalendar();
}
$('#cal-prev').addEventListener('click', () => shiftMonth(-1));
$('#cal-next').addEventListener('click', () => shiftMonth(1));
$('#cal-today').addEventListener('click', () => {
  const d = new Date(); cal.year = d.getFullYear(); cal.month = d.getMonth(); cal.selected = todayStr(); renderCalendar();
});
$('#cal-new').addEventListener('click', () => openEvent(null, cal.selected));
$('#cal-day-add').addEventListener('click', () => openEvent(null, cal.selected));

/* ---------- Startseite: nächste Termine ---------- */

function renderHomeEvents() {
  const today = todayStr();
  const out = [];
  const seen = new Set(); // mehrtägige Termine nur einmal zeigen
  for (let i = 0; i < 14 && out.length < 5; i++) {
    const day = addDays(today, i);
    eventsOn(day).forEach((ev) => {
      const key = ev.type === 'google' ? ev.id : `${ev.id}-${day}`;
      if (!seen.has(key)) { seen.add(key); out.push([ev, day]); }
    });
  }
  $('#home-events').replaceChildren(...out.slice(0, 5).map(([ev, day]) => {
    const li = eventItem(ev, day);
    const when = day === today ? 'Heute' : day === addDays(today, 1) ? 'Morgen' : formatDate(day);
    li.querySelector('.meta').prepend(el('span', { class: 'tag' }, when));
    return li;
  }));
  $('#home-events-empty').hidden = out.length > 0;
}

/* ---------- Termin-Dialog ---------- */

let editingEventId = null;

function syncEventForm() {
  const bday = $('#e-type').value === 'geburtstag';
  $('#e-title-label').textContent = bday ? 'Name' : 'Titel';
  $('#e-allday').closest('label').hidden = bday;
  $('#e-times').hidden = bday || $('#e-allday').checked;
  $('#e-location-wrap').hidden = bday;
  if (bday) $('#e-repeat').value = 'yearly';
}
$('#e-type').addEventListener('change', syncEventForm);
$('#e-allday').addEventListener('change', syncEventForm);

function openEvent(id, day) {
  const ev = id ? data.events.find((x) => x.id === id) : null;
  editingEventId = id;
  $('#e-heading').textContent = ev ? 'Termin bearbeiten' : 'Neuer Termin';
  $('#e-type').value = ev ? ev.type : 'termin';
  $('#e-title').value = ev ? ev.title : '';
  $('#e-date').value = ev ? ev.date : day || todayStr();
  $('#e-repeat').value = ev ? ev.repeat || 'none' : 'none';
  $('#e-allday').checked = ev ? !!ev.allDay : false;
  $('#e-start').value = ev ? ev.start || '' : '';
  $('#e-end').value = ev ? ev.end || '' : '';
  $('#e-location').value = ev ? ev.location || '' : '';
  $('#e-notes').value = ev ? ev.notes || '' : '';
  $('#e-delete').hidden = !ev;
  syncEventForm();
  $('#event-dialog').showModal();
}

$('#event-form').addEventListener('submit', () => {
  const type = $('#e-type').value;
  const values = {
    type,
    title: $('#e-title').value.trim(),
    date: $('#e-date').value,
    repeat: type === 'geburtstag' ? 'yearly' : $('#e-repeat').value,
    allDay: type === 'geburtstag' || $('#e-allday').checked,
    start: $('#e-start').value,
    end: $('#e-end').value,
    location: type === 'geburtstag' ? '' : $('#e-location').value.trim(),
    notes: $('#e-notes').value,
    withYear: type === 'geburtstag',
  };
  if (!values.title || !values.date) return;
  if (editingEventId) {
    Object.assign(data.events.find((x) => x.id === editingEventId), values, { updatedAt: now() });
  } else {
    data.events.push({ id: uid(), ...values, createdAt: now(), updatedAt: now() });
  }
  const d = parseYmd(values.date);
  if (type !== 'geburtstag') { cal.year = d.getFullYear(); cal.month = d.getMonth(); cal.selected = values.date; }
  persist(); render();
});
$('#e-cancel').addEventListener('click', () => $('#event-dialog').close());
$('#e-delete').addEventListener('click', () => {
  if (!confirm('Diesen Termin wirklich löschen? Bei Wiederholungen werden alle gelöscht.')) return;
  const ev = data.events.find((x) => x.id === editingEventId);
  Object.assign(ev, { deleted: true, title: '', notes: '', location: '' });
  touch(ev); persist(); render();
  $('#event-dialog').close();
});

// Kalender ist geladen → einmal neu zeichnen
render();
