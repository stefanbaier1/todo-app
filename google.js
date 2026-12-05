'use strict';

/* ============================================================
   Google Kalender (nur lesen)
   Anmeldung über Google Identity Services, Termine über die
   Google Calendar API. Die Client-ID ist nicht geheim und wird
   mit den Daten synchronisiert; das Zugriffs-Token bleibt nur
   kurz in diesem Browser-Tab.
   ============================================================ */

const GCAL_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
const GCAL_CACHE = 'todo.gcal.events.v1';
const GCAL_TOKEN = 'todo.gcal.token.v1';
const GCAL_FLAG = 'todo.gcal.connected.v1';

const gcal = {
  events: JSON.parse(localStorage.getItem(GCAL_CACHE) || '{"items":[],"loadedAt":null}'),
  tokenClient: null,
  loading: false,
};

function gcalClientId() { return (data.settings && data.settings.googleClientId) || ''; }
function gcalToken() {
  try {
    const t = JSON.parse(sessionStorage.getItem(GCAL_TOKEN));
    return t && t.expires > Date.now() + 60000 ? t.token : null;
  } catch (_) { return null; }
}
function gcalConnected() { return localStorage.getItem(GCAL_FLAG) === '1'; }

/* ---------- Termine für einen Tag ---------- */

function googleEventsOn(day) {
  if (!gcalConnected()) return [];
  return gcal.events.items.filter((ev) => (ev.allDay ? day >= ev.date && day < ev.endDate : day === ev.date));
}

/* ---------- Google-Skript & Anmeldung ---------- */

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Google-Anmeldung konnte nicht geladen werden (offline?).'));
    document.head.append(s);
  });
}

async function requestGoogleToken(interactive) {
  const clientId = gcalClientId();
  if (!clientId) throw new Error('Bitte zuerst die Google Client-ID eintragen.');
  await loadGis();
  return new Promise((resolve, reject) => {
    gcal.tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: GCAL_SCOPE,
      callback: (resp) => {
        if (resp.error) return reject(new Error(resp.error_description || resp.error));
        sessionStorage.setItem(GCAL_TOKEN, JSON.stringify({ token: resp.access_token, expires: Date.now() + resp.expires_in * 1000 }));
        localStorage.setItem(GCAL_FLAG, '1');
        resolve(resp.access_token);
      },
      error_callback: (err) => reject(new Error(err.type === 'popup_closed' ? 'Anmeldefenster wurde geschlossen.' : (err.message || 'Google-Anmeldung fehlgeschlagen.'))),
    });
    gcal.tokenClient.requestAccessToken({ prompt: interactive ? 'consent' : '' });
  });
}

/* ---------- Termine laden ---------- */

async function gapi(path, token) {
  const res = await fetch(`https://www.googleapis.com/calendar/v3${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) { sessionStorage.removeItem(GCAL_TOKEN); throw new Error('Google-Anmeldung abgelaufen – bitte „Aktualisieren“ tippen.'); }
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json()).error.message; } catch (_) { /* ignore */ }
    throw new Error(`Google antwortet mit ${res.status}${msg ? ': ' + msg : ''}`);
  }
  return res.json();
}

function toLocalYmd(dateTime) { return localDayKey(dateTime); }
function toLocalTime(dateTime) {
  const d = new Date(dateTime);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

async function loadGoogleEvents(token) {
  const from = new Date(); from.setMonth(from.getMonth() - 2); from.setDate(1);
  const to = new Date(); to.setMonth(to.getMonth() + 12);
  const list = await gapi('/users/me/calendarList?minAccessRole=reader', token);
  const calendars = (list.items || []).filter((c) => c.selected !== false && !c.hidden);
  const items = [];
  for (const c of calendars) {
    let pageToken = '';
    do {
      const q = new URLSearchParams({
        timeMin: from.toISOString(), timeMax: to.toISOString(),
        singleEvents: 'true', orderBy: 'startTime', maxResults: '2500',
        ...(pageToken ? { pageToken } : {}),
      });
      const r = await gapi(`/calendars/${encodeURIComponent(c.id)}/events?${q}`, token);
      for (const e of r.items || []) {
        if (e.status === 'cancelled' || !e.start) continue;
        const allDay = !!e.start.date;
        items.push({
          id: `g-${c.id}-${e.id}`,
          type: 'google',
          title: e.summary || '(ohne Titel)',
          date: allDay ? e.start.date : toLocalYmd(e.start.dateTime),
          endDate: allDay ? e.end.date : null,
          allDay,
          start: allDay ? '' : toLocalTime(e.start.dateTime),
          end: allDay || !e.end?.dateTime ? '' : toLocalTime(e.end.dateTime),
          location: e.location || '',
          link: e.htmlLink || '',
          calendar: c.summaryOverride || c.summary || '',
          color: c.backgroundColor || '',
        });
      }
      pageToken = r.nextPageToken || '';
    } while (pageToken);
  }
  gcal.events = { items, loadedAt: new Date().toISOString() };
  localStorage.setItem(GCAL_CACHE, JSON.stringify(gcal.events));
}

async function syncGoogle({ interactive = false } = {}) {
  if (gcal.loading) return;
  gcal.loading = true;
  setGcalStatus('Lade Google-Termine …');
  try {
    let token = gcalToken();
    if (!token) token = await requestGoogleToken(interactive);
    await loadGoogleEvents(token);
    setGcalStatus();
    render();
  } catch (err) {
    setGcalStatus(err.message, true);
  } finally {
    gcal.loading = false;
  }
}

/* ---------- Einstellungen ---------- */

function setGcalStatus(msg, isError) {
  const el2 = $('#gcal-status');
  if (!el2) return;
  if (msg) { el2.textContent = msg; el2.classList.toggle('error', !!isError); return; }
  el2.classList.remove('error');
  if (!gcalConnected()) { el2.textContent = 'Nicht verbunden.'; return; }
  const n = gcal.events.items.length;
  const t = gcal.events.loadedAt ? formatDateTime(gcal.events.loadedAt) : '–';
  el2.textContent = `Verbunden · ${n} Termine geladen · zuletzt ${t}`;
}

function renderGcalSettings() {
  $('#cal-gsync').hidden = !gcalConnected();
  $('#legend-google').hidden = !gcalConnected();
  $('#gcal-client').value = gcalClientId();
  $('#gcal-connect').textContent = gcalConnected() ? 'Aktualisieren' : 'Mit Google verbinden';
  $('#gcal-disconnect').hidden = !gcalConnected();
  $('#gcal-origin').textContent = location.origin;
  setGcalStatus();
}

$('#gcal-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = $('#gcal-client').value.trim();
  if (!id) { setGcalStatus('Bitte die Client-ID eintragen.', true); return; }
  data.settings = { ...(data.settings || {}), googleClientId: id, updatedAt: now() };
  persist();
  syncGoogle({ interactive: !gcalConnected() }).then(renderGcalSettings);
});
$('#gcal-disconnect').addEventListener('click', () => {
  if (!confirm('Google Kalender auf diesem Gerät trennen? Deine Google-Termine bleiben bei Google unverändert.')) return;
  const tok = gcalToken();
  if (tok && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(tok, () => {});
  sessionStorage.removeItem(GCAL_TOKEN);
  localStorage.removeItem(GCAL_FLAG);
  localStorage.removeItem(GCAL_CACHE);
  gcal.events = { items: [], loadedAt: null };
  renderGcalSettings();
  render();
});

$('#cal-gsync').addEventListener('click', () => syncGoogle().then(renderGcalSettings));

renderGcalSettings();
render();

// Beim Öffnen: wenn verbunden und noch ein gültiges Token da ist, still aktualisieren
if (gcalConnected() && gcalToken()) syncGoogle();
