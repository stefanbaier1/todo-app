'use strict';

/* ============================================================
   Meine To-dos – Aufgaben, Verlauf, Notizbuch, GitHub-Sync
   Daten liegen lokal (localStorage) und optional als data.json
   in einem privaten GitHub-Repository.
   ============================================================ */

const STORE_KEY = 'todo.data.v1';
const SYNC_KEY = 'todo.sync.v1';
const UI_KEY = 'todo.ui.v1';
const DEFAULT_CATEGORIES = ['Privat', 'Arbeit', 'Einkauf'];
const PRIORITY_RANK = { hoch: 0, mittel: 1, niedrig: 2 };
const PRIORITY_LABEL = { hoch: 'Hoch', mittel: 'Mittel', niedrig: 'Niedrig' };

const $ = (sel) => document.querySelector(sel);
const now = () => new Date().toISOString();
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

/* ---------- Daten ---------- */

function emptyData() {
  return { version: 1, settings: {}, tasks: [], notes: [], events: [], categories: DEFAULT_CATEGORIES.map((name) => ({ id: name, name, updatedAt: '1970-01-01T00:00:00.000Z' })) };
}

function loadData() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY));
    if (d && Array.isArray(d.tasks)) return { ...emptyData(), ...d };
  } catch (_) { /* ignore */ }
  return emptyData();
}

let data = loadData();
let ui = Object.assign({ view: 'home', category: null, sort: 'due', showDone: false }, JSON.parse(localStorage.getItem(UI_KEY) || '{}'));

function persist({ sync = true } = {}) {
  localStorage.setItem(STORE_KEY, JSON.stringify(data));
  if (sync) scheduleSync();
}
function saveUi() { localStorage.setItem(UI_KEY, JSON.stringify(ui)); }

const live = (arr) => arr.filter((x) => !x.deleted);

function touch(item) { item.updatedAt = now(); return item; }

function categoryNames() {
  const set = new Set(live(data.categories).map((c) => c.name));
  live(data.tasks).forEach((t) => t.category && set.add(t.category));
  return [...set].sort((a, b) => a.localeCompare(b, 'de'));
}

function ensureCategory(name) {
  if (!name) return;
  const existing = data.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    if (existing.deleted) { existing.deleted = false; touch(existing); }
    return;
  }
  data.categories.push({ id: uid(), name, updatedAt: now() });
}

/* ---------- Datum ---------- */

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
}
function formatDateTime(iso) {
  return iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '';
}
function localDayKey(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ---------- Ansichten ---------- */

const VIEW_TITLES = { home: 'Start', calendar: 'Kalender', tasks: 'Aufgaben', history: 'Verlauf', notes: 'Notizbuch', settings: 'Einstellungen' };

function showView(view) {
  ui.view = view; saveUi();
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $('#view-title').textContent = VIEW_TITLES[view];
  render();
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.append(c);
  return node;
}

function render() {
  renderChips();
  if (ui.view === 'home') renderHome();
  if (ui.view === 'home' && typeof renderHomeEvents === 'function') renderHomeEvents();
  if (ui.view === 'calendar' && typeof renderCalendar === 'function') renderCalendar();
  if (ui.view === 'tasks') renderTasks();
  if (ui.view === 'history') renderHistory();
  if (ui.view === 'notes') renderNotes();
  if (ui.view === 'settings') renderSettings();
  const dl = $('#cat-datalist');
  dl.replaceChildren(...categoryNames().map((n) => el('option', { value: n })));
}

function renderChips() {
  const wrap = $('#category-chips');
  const names = categoryNames();
  if (ui.category && !names.includes(ui.category)) ui.category = null;
  const chip = (label, value) => el('button', {
    type: 'button',
    class: 'chip' + (ui.category === value ? ' active' : ''),
    onclick: () => { ui.category = value; saveUi(); render(); },
  }, label);
  wrap.replaceChildren(chip('Alle', null), ...names.map((n) => chip(n, n)));
}

function dueInfo(task) {
  if (!task.due) return null;
  const t = todayStr();
  if (!task.done && task.due < t) return el('span', { class: 'overdue' }, `Überfällig · ${formatDate(task.due)}`);
  if (!task.done && task.due === t) return el('span', { class: 'today' }, 'Heute fällig');
  return el('span', {}, `Fällig ${formatDate(task.due)}`);
}

function sortTasks(list) {
  const byDue = (a, b) => (a.due || '9999') .localeCompare(b.due || '9999');
  const byPrio = (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  const byCreated = (a, b) => b.createdAt.localeCompare(a.createdAt);
  const cmp = { due: [byDue, byPrio], priority: [byPrio, byDue], created: [byCreated] }[ui.sort];
  return list.sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    for (const f of cmp) { const r = f(a, b); if (r) return r; }
    return 0;
  });
}

function taskItem(task) {
  const noteLine = task.notes ? task.notes.split('\n').find((l) => l.trim()) : '';
  return el('li', {
    class: `item p-${task.priority}` + (task.done ? ' done' : ''),
    onclick: () => openTask(task.id),
  },
  el('button', {
    type: 'button', class: 'check', 'aria-label': task.done ? 'Als offen markieren' : 'Als erledigt markieren',
    onclick: (e) => { e.stopPropagation(); toggleDone(task.id); },
  }, task.done ? '✓' : ''),
  el('div', { class: 'body' },
    el('div', { class: 'title' }, task.title),
    el('div', { class: 'meta' },
      el('span', {}, PRIORITY_LABEL[task.priority]),
      task.category ? el('span', { class: 'tag' }, task.category) : null,
      dueInfo(task),
      task.done && task.doneAt ? el('span', {}, `Erledigt ${formatDateTime(task.doneAt)}`) : null,
    ),
    noteLine ? el('div', { class: 'preview' }, noteLine) : null,
  ));
}

function renderTasks() {
  $('#sort-select').value = ui.sort;
  $('#show-done').checked = ui.showDone;
  let list = live(data.tasks);
  if (ui.category) list = list.filter((t) => t.category === ui.category);
  if (!ui.showDone) list = list.filter((t) => !t.done);
  sortTasks(list);
  $('#task-list').replaceChildren(...list.map(taskItem));
  $('#task-empty').hidden = list.length > 0;
}

function renderHome() {
  const d = new Date();
  const h = d.getHours();
  $('#home-greeting').textContent = h < 11 ? 'Guten Morgen!' : h < 18 ? 'Hallo!' : 'Guten Abend!';
  $('#home-date').textContent = d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const t = todayStr();
  const open = live(data.tasks).filter((x) => !x.done);
  const overdue = open.filter((x) => x.due && x.due < t);
  const today = open.filter((x) => x.due === t);
  const doneToday = live(data.tasks).filter((x) => x.done && x.doneAt && localDayKey(x.doneAt) === t);
  $('#stat-overdue').textContent = overdue.length;
  $('#stat-today').textContent = today.length;
  $('#stat-open').textContent = open.length;
  $('#stat-done').textContent = doneToday.length;
  document.querySelector('.stat-overdue').classList.toggle('alert', overdue.length > 0);

  // Jetzt wichtig: überfällig, heute fällig, dann hohe Priorität – höchstens 6
  const focus = [...overdue, ...today, ...open.filter((x) => x.priority === 'hoch')];
  const seen = new Set();
  const top = focus.filter((x) => !seen.has(x.id) && seen.add(x.id)).slice(0, 6);
  $('#home-focus').replaceChildren(...top.map(taskItem));
  $('#home-focus-empty').hidden = top.length > 0;

  const notes = live(data.notes).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3);
  $('#home-notes').replaceChildren(...notes.map(noteItem));
  $('#home-notes-empty').hidden = notes.length > 0;
}

function noteItem(n) {
  const first = (n.body || '').split('\n').find((l) => l.trim()) || '';
  return el('li', { class: 'item', onclick: () => openNote(n.id) },
    el('div', { class: 'body' },
      el('div', { class: 'title' }, n.title),
      el('div', { class: 'meta' }, el('span', {}, `Geändert ${formatDateTime(n.updatedAt)}`)),
      first ? el('div', { class: 'preview' }, first) : null,
    ));
}

function renderHistory() {
  const done = live(data.tasks).filter((t) => t.done && t.doneAt).sort((a, b) => b.doneAt.localeCompare(a.doneAt));
  const groups = new Map();
  done.forEach((t) => {
    const k = localDayKey(t.doneAt);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  });
  $('#history-list').replaceChildren(...[...groups].map(([day, tasks]) =>
    el('div', { class: 'history-day' },
      el('h3', {}, `${formatDate(day)} · ${tasks.length} erledigt`),
      el('ul', { class: 'list' }, tasks.map(taskItem)),
    )));
  $('#history-empty').hidden = done.length > 0;
}

function renderNotes() {
  const notes = live(data.notes).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  $('#note-list').replaceChildren(...notes.map(noteItem));
  $('#note-empty').hidden = notes.length > 0;
}

function renderSettings() {
  const s = getSyncConfig();
  $('#gh-owner').value = s.owner || '';
  $('#gh-repo').value = s.repo || 'todo-daten';
  $('#gh-token').value = s.token ? '••••••••' : '';
  $('#cat-manage').replaceChildren(...live(data.categories)
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
    .map((c) => el('button', {
      type: 'button', class: 'chip', title: 'Kategorie entfernen',
      onclick: () => {
        if (!confirm(`Kategorie „${c.name}“ aus den Vorschlägen entfernen? Aufgaben behalten ihre Kategorie.`)) return;
        c.deleted = true; touch(c); persist(); render();
      },
    }, c.name, el('span', { class: 'x' }, '×'))));
}

/* ---------- Aktionen: Aufgaben ---------- */

function addTask(title) {
  const t = {
    id: uid(), title: title.trim(), notes: '', due: '', priority: 'mittel',
    category: ui.category || '', done: false, doneAt: null, createdAt: now(), updatedAt: now(),
  };
  data.tasks.push(t);
  persist(); render();
}

function toggleDone(id) {
  const t = data.tasks.find((x) => x.id === id);
  t.done = !t.done;
  t.doneAt = t.done ? now() : null;
  touch(t); persist(); render();
}

let editingTaskId = null;
function openTask(id) {
  const t = data.tasks.find((x) => x.id === id);
  editingTaskId = id;
  $('#t-title').value = t.title;
  $('#t-due').value = t.due || '';
  $('#t-priority').value = t.priority;
  $('#t-category').value = t.category || '';
  $('#t-notes').value = t.notes || '';
  $('#t-meta').textContent = `Erstellt ${formatDateTime(t.createdAt)} · Geändert ${formatDateTime(t.updatedAt)}` +
    (t.doneAt ? ` · Erledigt ${formatDateTime(t.doneAt)}` : '');
  $('#task-dialog').showModal();
}

$('#task-form').addEventListener('submit', () => {
  const t = data.tasks.find((x) => x.id === editingTaskId);
  if (!t) return;
  t.title = $('#t-title').value.trim() || t.title;
  t.due = $('#t-due').value;
  t.priority = $('#t-priority').value;
  t.category = $('#t-category').value.trim();
  t.notes = $('#t-notes').value;
  ensureCategory(t.category);
  touch(t); persist(); render();
});
$('#t-cancel').addEventListener('click', () => $('#task-dialog').close());
$('#t-delete').addEventListener('click', () => {
  if (!confirm('Diese Aufgabe wirklich löschen?')) return;
  const t = data.tasks.find((x) => x.id === editingTaskId);
  Object.assign(t, { deleted: true, title: '', notes: '' });
  touch(t); persist(); render();
  $('#task-dialog').close();
});

/* ---------- Aktionen: Notizen ---------- */

let editingNoteId = null;
function openNote(id) {
  const n = id ? data.notes.find((x) => x.id === id) : null;
  editingNoteId = id;
  $('#n-title').value = n ? n.title : '';
  $('#n-body').value = n ? n.body : '';
  $('#n-meta').textContent = n ? `Erstellt ${formatDateTime(n.createdAt)} · Geändert ${formatDateTime(n.updatedAt)}` : '';
  $('#n-delete').hidden = !n;
  $('#note-dialog').showModal();
}
$('#new-note').addEventListener('click', () => openNote(null));
$('#note-form').addEventListener('submit', () => {
  const title = $('#n-title').value.trim();
  const body = $('#n-body').value;
  if (editingNoteId) {
    const n = data.notes.find((x) => x.id === editingNoteId);
    n.title = title; n.body = body; touch(n);
  } else {
    data.notes.push({ id: uid(), title, body, createdAt: now(), updatedAt: now() });
  }
  persist(); render();
});
$('#n-cancel').addEventListener('click', () => $('#note-dialog').close());
$('#n-delete').addEventListener('click', () => {
  if (!confirm('Diese Notiz wirklich löschen?')) return;
  const n = data.notes.find((x) => x.id === editingNoteId);
  Object.assign(n, { deleted: true, title: '', body: '' });
  touch(n); persist(); render();
  $('#note-dialog').close();
});

/* ---------- Allgemeine Bedienung ---------- */

$('#quick-add').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#quick-title').value;
  if (!v.trim()) return;
  addTask(v);
  $('#quick-title').value = '';
});
$('#sort-select').addEventListener('change', (e) => { ui.sort = e.target.value; saveUi(); render(); });
$('#show-done').addEventListener('change', (e) => { ui.showDone = e.target.checked; saveUi(); render(); });
$('#home-add').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#home-title').value;
  if (!v.trim()) return;
  addTask(v);
  $('#home-title').value = '';
});
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => showView(b.dataset.goto)));
document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

$('#cat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#cat-input').value.trim();
  if (!name) return;
  ensureCategory(name);
  $('#cat-input').value = '';
  persist(); render();
});

$('#export-btn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `todo-sicherung-${todayStr()}.json` });
  document.body.append(a); a.click(); a.remove();
});
$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const incoming = JSON.parse(await file.text());
    if (!Array.isArray(incoming.tasks)) throw new Error('Keine gültige Sicherung');
    data = mergeData(data, incoming);
    persist(); render();
    alert('Sicherung importiert und zusammengeführt.');
  } catch (err) {
    alert('Import fehlgeschlagen: ' + err.message);
  }
  e.target.value = '';
});

/* ---------- Zusammenführen (für Sync & Import) ---------- */

function mergeList(a = [], b = []) {
  const map = new Map();
  for (const item of [...a, ...b]) {
    const cur = map.get(item.id);
    if (!cur || (item.updatedAt || '') > (cur.updatedAt || '')) map.set(item.id, item);
  }
  return [...map.values()];
}
function mergeData(a, b) {
  const sa = a.settings || {}, sb = b.settings || {};
  return {
    version: 1,
    settings: (sb.updatedAt || '') > (sa.updatedAt || '') ? sb : sa,
    tasks: mergeList(a.tasks, b.tasks),
    notes: mergeList(a.notes, b.notes),
    events: mergeList(a.events, b.events),
    categories: mergeList(a.categories, b.categories),
  };
}

/* ---------- GitHub-Sync ---------- */

function getSyncConfig() {
  try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch (_) { return {}; }
}
function setSyncConfig(cfg) { localStorage.setItem(SYNC_KEY, JSON.stringify(cfg)); }
function syncConfigured() { const s = getSyncConfig(); return !!(s.owner && s.repo && s.token); }

function setSyncState(state, label, detail) {
  $('#sync-dot').className = 'sync-dot ' + (state || '');
  $('#sync-label').textContent = label;
  if (detail !== undefined) $('#sync-status').textContent = detail;
}

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

async function gh(path, opts = {}) {
  const { token } = getSyncConfig();
  const res = await fetch(`https://api.github.com${path}`, {
    ...opts,
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  return res;
}

let syncTimer = null;
let syncing = false;
let syncAgain = false;

function scheduleSync(delay = 1500) {
  if (!syncConfigured()) return;
  setSyncState('busy', 'Ungespeichert');
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, delay);
}

async function syncNow() {
  if (!syncConfigured()) { setSyncState('', 'Lokal', 'Nicht verbunden – Daten liegen nur auf diesem Gerät.'); return; }
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  setSyncState('busy', 'Sync …');
  const { owner, repo } = getSyncConfig();
  const path = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/data.json`;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await gh(path);
      let remote = null, sha;
      if (res.ok) {
        const json = await res.json();
        sha = json.sha;
        remote = JSON.parse(b64decode(json.content));
      } else if (res.status !== 404) {
        throw new Error(await explain(res));
      }
      const merged = remote ? mergeData(data, remote) : mergeData(data, emptyData());
      data = merged;
      persist({ sync: false });
      render();

      const mergedStr = JSON.stringify(merged, null, 1);
      if (remote && JSON.stringify(remote, null, 1) === mergedStr) break; // nichts Neues hochzuladen

      const put = await gh(path, {
        method: 'PUT',
        body: JSON.stringify({ message: `Sync ${new Date().toISOString()}`, content: b64encode(mergedStr), ...(sha ? { sha } : {}) }),
      });
      if (put.ok) break;
      if ((put.status === 409 || put.status === 422) && attempt < 2) continue; // jemand anders war schneller → neu holen
      throw new Error(await explain(put));
    }
    const t = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    setSyncState('ok', 'Synchron', `Zuletzt synchronisiert um ${t}.`);
  } catch (err) {
    setSyncState('err', 'Fehler', 'Synchronisierung fehlgeschlagen: ' + err.message);
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; syncNow(); }
  }
}

async function explain(res) {
  if (res.status === 401) return 'Zugangsschlüssel ungültig oder abgelaufen.';
  if (res.status === 403) return 'Keine Berechtigung – hat der Schlüssel Lese- und Schreibrecht auf „Contents“ für dieses Repository?';
  if (res.status === 404) return 'Repository nicht gefunden – Benutzername und Repository-Name prüfen.';
  let msg = '';
  try { msg = (await res.json()).message; } catch (_) { /* ignore */ }
  return `GitHub antwortet mit ${res.status}${msg ? ': ' + msg : ''}`;
}

$('#sync-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const prev = getSyncConfig();
  const tokenInput = $('#gh-token').value.trim();
  const cfg = {
    owner: $('#gh-owner').value.trim(),
    repo: $('#gh-repo').value.trim(),
    token: tokenInput && !/^•+$/.test(tokenInput) ? tokenInput : prev.token,
  };
  if (!cfg.owner || !cfg.repo || !cfg.token) { $('#sync-status').textContent = 'Bitte alle drei Felder ausfüllen.'; return; }
  setSyncConfig(cfg);
  renderSettings();
  syncNow();
});
$('#sync-disconnect').addEventListener('click', () => {
  if (!confirm('Verbindung zu GitHub auf diesem Gerät trennen? Deine Daten bleiben lokal und auf GitHub erhalten.')) return;
  localStorage.removeItem(SYNC_KEY);
  renderSettings();
  setSyncState('', 'Lokal', 'Nicht verbunden – Daten liegen nur auf diesem Gerät.');
});
$('#sync-btn').addEventListener('click', () => (syncConfigured() ? syncNow() : showView('settings')));

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
window.addEventListener('online', () => syncNow());

/* ---------- Start ---------- */

showView('home'); // die App startet immer auf der Startseite
syncNow();

const isLocalPreview = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  if (isLocalPreview) {
    // In der lokalen Vorschau keinen Cache, damit Änderungen sofort sichtbar sind.
    navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
  } else {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
