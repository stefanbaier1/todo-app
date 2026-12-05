"""Lokaler Vorschau-Server mit automatischem Neuladen.

Start:  python dev-server.py      ->  http://localhost:5173
Sobald sich eine Datei im Projekt ändert, lädt der Browser die Seite neu.
"""
import http.server
import os
import socketserver

PORT = 5173
ROOT = os.path.dirname(os.path.abspath(__file__))
WATCH = ('.html', '.css', '.js', '.svg', '.webmanifest')

RELOAD_SNIPPET = b"""
<script>
(() => {
  let last = null;
  setInterval(async () => {
    try {
      const v = await (await fetch('/__version', { cache: 'no-store' })).text();
      if (last && v !== last) location.reload();
      last = v;
    } catch (_) {}
  }, 700);
})();
</script>
"""


def version():
    latest = 0.0
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if not d.startswith('.')]
        for f in filenames:
            if f.endswith(WATCH):
                latest = max(latest, os.path.getmtime(os.path.join(dirpath, f)))
    return str(latest)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if path == '/__version':
            return self._send(version().encode(), 'text/plain')
        if path in ('/', '/index.html'):
            with open(os.path.join(ROOT, 'index.html'), 'rb') as fh:
                html = fh.read().replace(b'</body>', RELOAD_SNIPPET + b'</body>')
            return self._send(html, 'text/html; charset=utf-8')
        return super().do_GET()

    def _send(self, body, ctype):
        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == '__main__':
    print(f'Vorschau läuft: http://localhost:{PORT}  (Strg+C zum Beenden)')
    Server(('', PORT), Handler).serve_forever()
