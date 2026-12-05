'use strict';

/* ============================================================
   Claude-Chat (unten rechts)
   Ruft die Claude-API direkt aus dem Browser auf. Der API-Schlüssel
   liegt nur im localStorage dieses Geräts – nie im Code.
   Claude kann über Werkzeuge Aufgaben, Termine und Notizen anlegen.
   ============================================================ */

const CLAUDE_KEY = 'todo.claude.v1';
const CLAUDE_MODEL = 'claude-opus-5-5';
const CLAUDE_URL = 'https://api.anthropic.com/v1/messages';
const MAX_TOOL_ROUNDS = 6;

const chat = {
  history: JSON.parse(sessionStorage.getItem('todo.chat.history') || '[]'), // API-Nachrichten (inkl. Thinking/Tool-Blöcke)
  log: JSON.parse(sessionStorage.getItem('todo.chat.log') || '[]'),         // Anzeige: [{who, text}]
  busy: false,
};

function claudeKey() { return localStorage.getItem(CLAUDE_KEY) || ''; }
function saveChat() {
  sessionStorage.setItem('todo.chat.history', JSON.stringify(chat.history));
  sessionStorage.setItem('todo.chat.log', JSON.stringify(chat.log));
}

/* ---------- Werkzeuge ---------- */

const TOOLS = [
  {
    name: 'add_task',
    description: 'Legt eine neue Aufgabe an. Nutze dies, wenn der Nutzer etwas erledigen muss oder darum bittet, etwas zu notieren.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'due', 'priority', 'category', 'notes'],
      properties: {
        title: { type: 'string', description: 'Kurzer Titel der Aufgabe' },
        due: { type: 'string', description: 'Fälligkeitsdatum als YYYY-MM-DD, oder leer' },
        priority: { type: 'string', enum: ['hoch', 'mittel', 'niedrig'] },
        category: { type: 'string', description: 'Kategorie wie Privat, Arbeit, Einkauf, oder leer' },
        notes: { type: 'string', description: 'Zusätzliche Notizen, oder leer' },
      },
    },
  },
  {
    name: 'complete_task',
    description: 'Markiert eine bestehende offene Aufgabe als erledigt. Die id steht in der Aufgabenliste im Kontext.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['task_id'],
      properties: { task_id: { type: 'string' } },
    },
  },
  {
    name: 'add_event',
    description: 'Trägt einen Termin oder Geburtstag in den Kalender ein.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['type', 'title', 'date', 'all_day', 'start', 'end', 'location', 'repeat', 'notes'],
      properties: {
        type: { type: 'string', enum: ['termin', 'geburtstag'] },
        title: { type: 'string', description: 'Titel; bei Geburtstagen der Name der Person' },
        date: { type: 'string', description: 'Datum als YYYY-MM-DD; bei Geburtstagen das Geburtsdatum, falls bekannt' },
        all_day: { type: 'boolean' },
        start: { type: 'string', description: 'Beginn als HH:MM, oder leer' },
        end: { type: 'string', description: 'Ende als HH:MM, oder leer' },
        location: { type: 'string', description: 'Ort, oder leer' },
        repeat: { type: 'string', enum: ['none', 'weekly', 'monthly', 'yearly'] },
        notes: { type: 'string', description: 'Notizen, oder leer' },
      },
    },
  },
  {
    name: 'add_note',
    description: 'Legt eine Notiz im Notizbuch an.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['title', 'body'],
      properties: { title: { type: 'string' }, body: { type: 'string' } },
    },
  },
];

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const isTime = (s) => /^\d{2}:\d{2}$/.test(s || '');

function runTool(name, input) {
  switch (name) {
    case 'add_task': {
      if (!input.title) return { error: 'Titel fehlt' };
      const t = {
        id: uid(), title: input.title.trim(), notes: input.notes || '',
        due: isDate(input.due) ? input.due : '',
        priority: ['hoch', 'mittel', 'niedrig'].includes(input.priority) ? input.priority : 'mittel',
        category: (input.category || '').trim(), done: false, doneAt: null, createdAt: now(), updatedAt: now(),
      };
      ensureCategory(t.category);
      data.tasks.push(t);
      return { ok: true, id: t.id, summary: `Aufgabe „${t.title}“ angelegt` };
    }
    case 'complete_task': {
      const t = data.tasks.find((x) => x.id === input.task_id && !x.deleted);
      if (!t) return { error: 'Aufgabe nicht gefunden' };
      t.done = true; t.doneAt = now(); touch(t);
      return { ok: true, summary: `„${t.title}“ erledigt` };
    }
    case 'add_event': {
      if (!input.title || !isDate(input.date)) return { error: 'Titel oder Datum (YYYY-MM-DD) fehlt' };
      const bday = input.type === 'geburtstag';
      const ev = {
        id: uid(), type: bday ? 'geburtstag' : 'termin', title: input.title.trim(), date: input.date,
        repeat: bday ? 'yearly' : (['none', 'weekly', 'monthly', 'yearly'].includes(input.repeat) ? input.repeat : 'none'),
        allDay: bday || !!input.all_day || !isTime(input.start),
        start: isTime(input.start) ? input.start : '', end: isTime(input.end) ? input.end : '',
        location: bday ? '' : (input.location || ''), notes: input.notes || '', withYear: bday,
        createdAt: now(), updatedAt: now(),
      };
      data.events.push(ev);
      return { ok: true, id: ev.id, summary: `Termin „${ev.title}“ am ${formatDate(ev.date)} eingetragen` };
    }
    case 'add_note': {
      const n = { id: uid(), title: (input.title || 'Notiz').trim(), body: input.body || '', createdAt: now(), updatedAt: now() };
      data.notes.push(n);
      return { ok: true, summary: `Notiz „${n.title}“ angelegt` };
    }
    default:
      return { error: `Unbekanntes Werkzeug ${name}` };
  }
}

/* ---------- Kontext für Claude ---------- */

const SYSTEM_PROMPT = `Du bist der persönliche Assistent in der App „Meine To-dos“, einer privaten App zum Organisieren des Alltags (Aufgaben, Kalender, Notizen).
Antworte auf Deutsch, kurz und freundlich. Duze den Nutzer.
Du siehst unten einen aktuellen Auszug seiner Daten. Beantworte Fragen dazu anhand dieser Daten und erfinde nichts dazu.
Wenn der Nutzer etwas eintragen, notieren oder abhaken möchte, nutze die Werkzeuge. Rechne relative Angaben wie „morgen“ oder „nächsten Freitag“ vom heutigen Datum aus in ein konkretes Datum um.
Fehlt für einen Termin eine wichtige Angabe (z. B. das Datum), frag kurz nach, statt zu raten.
Nach dem Eintragen bestätige knapp, was du angelegt hast.`;

function dataSnapshot() {
  const today = todayStr();
  const weekday = new Date().toLocaleDateString('de-DE', { weekday: 'long' });
  const open = live(data.tasks).filter((t) => !t.done).slice(0, 80)
    .map((t) => `- [${t.id}] ${t.title} | Priorität ${t.priority}${t.due ? ' | fällig ' + t.due : ''}${t.category ? ' | ' + t.category : ''}`);
  const events = [];
  for (let i = 0; i < 60 && events.length < 60; i++) {
    const day = addDays(today, i);
    eventsOn(day).forEach((ev) => events.push(`- ${day} ${ev.allDay ? 'ganztägig' : ev.start + (ev.end ? '–' + ev.end : '')}: ${ev.type === 'geburtstag' ? 'Geburtstag ' : ''}${ev.title}${ev.location ? ' (' + ev.location + ')' : ''}`));
  }
  const notes = live(data.notes).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 10)
    .map((n) => `- ${n.title}: ${(n.body || '').slice(0, 200).replace(/\n/g, ' ')}`);
  return `Heute ist ${weekday}, der ${today}.

Offene Aufgaben (${open.length}):
${open.join('\n') || '(keine)'}

Termine der nächsten 60 Tage:
${events.join('\n') || '(keine)'}

Letzte Notizen:
${notes.join('\n') || '(keine)'}`;
}

/* ---------- API-Aufruf ---------- */

async function callClaude() {
  const res = await fetch(CLAUDE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': claudeKey(),
      'anthropic-version': '2026-10-21',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      fallbacks: 'default',
      system: [
        { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: dataSnapshot() },
      ],
      tools: TOOLS,
      messages: chat.history,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new Error('Der Claude-Schlüssel ist ungültig. Bitte in den Einstellungen prüfen.');
    if (res.status === 429) throw new Error('Zu viele Anfragen gerade. Bitte kurz warten und erneut versuchen.');
    if (res.status === 400 && /credit|balance/i.test(body?.error?.message || '')) throw new Error('Dein Claude-Guthaben ist aufgebraucht. Lade es in der Claude Console auf.');
    throw new Error(`Claude antwortet mit Fehler ${res.status}: ${body?.error?.message || 'unbekannt'}`);
  }
  return body;
}

async function sendChat(text) {
  if (chat.busy || !text.trim()) return;
  if (!claudeKey()) {
    addLog('setup', 'Auf diesem Gerät ist noch kein Claude-Schlüssel eingetragen.');
    return;
  }
  chat.busy = true;
  addLog('user', text);
  chat.history.push({ role: 'user', content: text });
  setTyping(true);
  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const resp = await callClaude();
      // Antwort unverändert anhängen (Thinking- und Fallback-Blöcke müssen erhalten bleiben)
      chat.history.push({ role: 'assistant', content: resp.content });
      const said = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (said) addLog('claude', said);

      if (resp.stop_reason === 'refusal') { addLog('system', 'Claude hat diese Anfrage abgelehnt.'); break; }
      if (resp.stop_reason === 'max_tokens') { addLog('system', 'Die Antwort wurde abgeschnitten.'); break; }
      if (resp.stop_reason !== 'tool_use') break;

      const results = resp.content.filter((b) => b.type === 'tool_use').map((b) => {
        let out;
        try { out = runTool(b.name, b.input || {}); } catch (e) { out = { error: e.message }; }
        if (out.summary) addLog('action', out.summary);
        return { type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(out), ...(out.error ? { is_error: true } : {}) };
      });
      chat.history.push({ role: 'user', content: results });
      persist(); render();
    }
  } catch (err) {
    addLog('system', err.message);
    // fehlgeschlagene Nutzernachricht aus dem Verlauf nehmen, damit es beim nächsten Mal sauber weitergeht
    while (chat.history.length && chat.history[chat.history.length - 1].role === 'user' && typeof chat.history[chat.history.length - 1].content === 'string') chat.history.pop();
  } finally {
    chat.busy = false;
    setTyping(false);
    saveChat();
  }
}

/* ---------- Oberfläche ---------- */

function addLog(who, text) {
  chat.log.push({ who, text });
  saveChat();
  renderChat();
}

function renderChat() {
  const box = $('#chat-messages');
  if (!chat.log.length) {
    box.replaceChildren(el('div', { class: 'chat-hello' },
      el('strong', {}, 'Hallo! Ich bin Claude.'),
      el('p', {}, 'Frag mich zu deinen Aufgaben und Terminen oder sag mir, was ich eintragen soll.'),
      el('div', { class: 'chat-suggest' },
        ['Was steht diese Woche an?', 'Trag mir morgen um 10 Uhr Zahnarzt ein', 'Was ist gerade am dringendsten?']
          .map((s) => el('button', { type: 'button', onclick: () => sendChat(s) }, s)))));
  } else {
    box.replaceChildren(...chat.log.map((m) => {
      if (m.who === 'setup') {
        return el('div', { class: 'msg msg-setup' },
          el('strong', {}, m.text),
          el('ol', {},
            el('li', {}, 'Auf platform.claude.com ein Konto anlegen und Guthaben aufladen.'),
            el('li', {}, 'Unter „API Keys“ einen Schlüssel erstellen (beginnt mit sk-ant-).'),
            el('li', {}, 'Hier in den Einstellungen eintragen.')),
          el('div', { class: 'row' },
            el('a', { class: 'button-like', href: 'https://platform.claude.com', target: '_blank', rel: 'noopener' }, 'Claude Console öffnen'),
            el('button', { type: 'button', class: 'primary', onclick: () => { toggleChat(false); showView('settings'); document.querySelector('#claude-key').focus(); } }, 'Zu den Einstellungen')));
      }
      return el('div', { class: `msg msg-${m.who}` }, m.who === 'action' ? `✓ ${m.text}` : m.text);
    }));
  }
  if (chat.busy) box.append(el('div', { class: 'msg msg-claude typing' }, el('span'), el('span'), el('span')));
  box.scrollTop = box.scrollHeight;
}
function setTyping() { renderChat(); $('#chat-send').disabled = chat.busy; }

function toggleChat(open) {
  const panel = $('#chat-panel');
  const show = open ?? panel.hidden;
  panel.hidden = !show;
  $('#chat-fab').setAttribute('aria-expanded', String(show));
  if (show) { renderChat(); $('#chat-input').focus(); }
}

$('#chat-fab').addEventListener('click', () => toggleChat());
$('#chat-close').addEventListener('click', () => toggleChat(false));
$('#chat-clear').addEventListener('click', () => {
  chat.history = []; chat.log = []; saveChat(); renderChat();
});
$('#chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#chat-input').value;
  $('#chat-input').value = '';
  sendChat(v);
});
$('#chat-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#chat-form').requestSubmit(); }
});

/* ---------- Einstellungen ---------- */

function renderClaudeSettings() {
  $('#claude-key').value = claudeKey() ? '••••••••' : '';
  $('#claude-status').textContent = claudeKey() ? 'Schlüssel ist auf diesem Gerät gespeichert.' : 'Noch kein Schlüssel eingetragen.';
}
$('#claude-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#claude-key').value.trim();
  if (v && !/^•+$/.test(v)) localStorage.setItem(CLAUDE_KEY, v);
  renderClaudeSettings();
});
$('#claude-remove').addEventListener('click', () => {
  if (!confirm('Claude-Schlüssel von diesem Gerät entfernen?')) return;
  localStorage.removeItem(CLAUDE_KEY);
  renderClaudeSettings();
});
renderClaudeSettings();
