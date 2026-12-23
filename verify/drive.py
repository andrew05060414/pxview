"""drive.py <android|ios> <old app> <new app> <certs folder>

Installs the version before #72, lets it save an HTTP address with waiting events, installs the
new version over it and drives the real app against synthetic servers on this machine.
Synthetic data only; nothing leaves the machine.
"""
import http.server
import json
import os
import ssl
import subprocess
import sys
import threading
import time

platform, old_app, new_app, certs = sys.argv[1:5]
HOST = '10.0.2.2' if platform == 'android' else 'localhost'
PXREAD = f'https://{HOST}:18443'
OTHER = f'https://{HOST}:18444'
PLAIN = f'http://{HOST}:18081'
STRANGER = f'https://{HOST}:18445'
SLOTS = ['pxview.events.token', 'pxview.events.token.alternate']
PRIVATE = {'type': 'bookmark_novel', 'item_id': 1, 'author_id': 9, 'title': 'synthetic',
           'bookmark_type': 'private', 'source': 'pxview', 'ts': '2026-12-23T00:00:00.000Z'}
FOLLOW = {'type': 'follow_author', 'item_id': 2, 'author_id': 2, 'source': 'pxview',
          'ts': '2026-12-23T00:00:01.000Z'}

lock = threading.Lock()
seen = []       # every request that is not a command
command = None  # the one the app should run next
answers = {}
mode = {'status': 200, 'location': None, 'token': None}
failed = []


def server(name, port, cert):
    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        timeout = 20

        def reply(self, status, text='', headers=()):
            data = text.encode()
            self.send_response(status)
            for key, value in headers:
                self.send_header(key, value)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def handle_any(self):
            global command
            body = self.rfile.read(int(self.headers.get('Content-Length') or 0)).decode()
            path = self.path.split('?')[0]
            if name == 'pxread' and path == '/next':
                with lock:
                    current, command = command, None
                return self.reply(200, json.dumps(current or {'op': 'idle', 'args': []}))
            if name == 'pxread' and path == '/result':
                answer = json.loads(body)
                answers[answer['id']] = answer
                return self.reply(200)
            cookie = self.headers.get('Cookie')
            auth = self.headers.get('Authorization')
            with lock:
                seen.append(dict(server=name, method=self.command, path=path, cookie=cookie,
                                 auth=auth, body=body))
            if path == '/setcookie':
                return self.reply(200, '', [('Set-Cookie', 'app=1; Path=/')])
            if path == '/echo':
                return self.reply(200, cookie or '')
            if name == 'plain':
                return self.reply(503)
            if name == 'pxread':
                status = mode['status']
                if mode['token'] and auth != 'Bearer ' + mode['token']:
                    status = 401
                headers = [('Set-Cookie', 'sid=fromserver; Path=/')]
                if mode['location']:
                    headers.append(('Location', mode['location']))
                return self.reply(status, '', headers)
            return self.reply(200)

        do_GET = do_POST = handle_any

        def log_message(self, *args):
            pass

    httpd = http.server.ThreadingHTTPServer(('0.0.0.0', port), Handler)
    httpd.daemon_threads = True
    if cert:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(f'{certs}/{cert}-server.pem', f'{certs}/{cert}-server.key')
        httpd.socket = context.wrap_socket(httpd.socket, server_side=True,
                                           do_handshake_on_connect=False)
    httpd.handle_error = lambda *args: None  # refused handshakes are expected
    threading.Thread(target=httpd.serve_forever, daemon=True).start()


def run(*args, check=True):
    result = subprocess.run(args, capture_output=True, text=True, timeout=180)
    if check and result.returncode:
        raise SystemExit(f'{args}\n{result.stdout}\n{result.stderr}')
    return result.stdout


if platform == 'android':
    PACKAGE = 'com.utopia.pxviewr.exp'
    ACTIVITY = f'{PACKAGE}/com.utopia.pxviewr.MainActivity'

    def install(app):
        run('adb', 'install', '-r', app)

    def stop():
        run('adb', 'shell', 'am', 'force-stop', PACKAGE)

    def launch(screen=None):
        run('adb', 'shell', 'am', 'start', '-W', '-n', ACTIVITY,
            *(['--es', 'test_screen', screen] if screen else []))

    def screenshot(name):
        with open(name, 'wb') as out:
            out.write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'],
                                     capture_output=True, timeout=60).stdout)
else:
    PACKAGE = 'com.utopia.pxviewr'

    def install(app):
        run('xcrun', 'simctl', 'install', 'booted', app)

    def stop():
        run('xcrun', 'simctl', 'terminate', 'booted', PACKAGE, check=False)

    def launch(screen=None):
        run('xcrun', 'simctl', 'launch', 'booted', PACKAGE)

    def screenshot(name):
        run('xcrun', 'simctl', 'io', 'booted', 'screenshot', name, check=False)

counter = 0


def app(op, *args, timeout=60):
    """Run one command in the app and return its value, or the message of its error."""
    global command, counter
    counter += 1
    with lock:
        command = {'id': counter, 'op': op, 'args': list(args)}
    end = time.time() + timeout
    while counter not in answers:
        if time.time() > end:
            screenshot('stuck.png')
            raise SystemExit(f'the app did not answer {op} within {timeout}s')
        time.sleep(0.05)
    answer = answers[counter]
    return 'error: ' + answer['error'] if 'error' in answer else answer.get('value')


def restart(screen=None):
    global command
    stop()
    with lock:
        command = None
    launch(screen)
    app('snapshot', timeout=120)


def until(test, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        value = test()
        if value:
            return value
        time.sleep(0.3)
    return test()


def loaded():
    return until(lambda: app('snapshot')['endpoint'] and app('snapshot'))


def queue():
    return [row['event'] for row in app('snapshot')['queue']]


def requests(name=None, path='/api/events/pxview'):
    with lock:
        return [r for r in seen if (not name or r['server'] == name) and (not path or r['path'] == path)]


def forget():
    with lock:
        seen.clear()


def answer_with(status=200, location=None, token=None):
    mode.update(status=status, location=location, token=token)


def check(what, ok, detail=''):
    print(('ok    ' if ok else 'FAIL  ') + what + (f'   [{detail}]' if detail != '' else ''), flush=True)
    if not ok:
        failed.append(what)


def note(what):
    print('note  ' + what, flush=True)


server('pxread', 18443, 'ca')
server('other', 18444, 'ca')
server('plain', 18081, None)
server('stranger', 18445, 'stranger')

print('== version before #72', flush=True)
install(old_app)
restart()
check('this is the old version', app('hasTransport') is False)
app('configure', True, PXREAD, 'token-old')
answer_with(307, OTHER + '/stolen')
app('enqueue', PRIVATE)
until(lambda: requests('other', None), 15)
leaked = requests('other', None)
note('old version, 307 to another address: '
     + (f"private event handed over, auth={leaked[0]['auth']}, cookie={leaked[0]['cookie']}, body={leaked[0]['body']}"
        if leaked else 'nothing arrived there'))
answer_with(200)
app('retry')
until(lambda: queue() == [])
forget()
check('old version saves an HTTP address', app('configure', True, PLAIN, 'token-old') == 'saved')
app('enqueue', PRIVATE)
app('enqueue', FOLLOW)
until(lambda: len(queue()) == 2)
time.sleep(3)
note(f"old version sent over plain HTTP: {[(r['auth'], r['body'][:40]) for r in requests('plain')]}")
check('two events wait', queue() == [PRIVATE, FOLLOW] or sorted(map(str, queue())) == sorted(map(str, [PRIVATE, FOLLOW])))
stop()

print('== update installed over it', flush=True)
forget()
install(new_app)
restart('backup')
state = loaded()
check('this is the new version', app('hasTransport') is True)
check('address, events and token survived the update',
      state['endpoint'] == PLAIN and state['enabled'] and state['hasToken']
      and not state.get('tokenUnavailable') and len(state['queue']) == 2,
      json.dumps({k: v for k, v in state.items() if k != 'queue'}))
app('retry')
time.sleep(12)
check('nothing is sent to the HTTP address', requests('plain', None) == [])
screenshot('settings-http.png')
check('the HTTP address cannot be saved again', app('configure', True, PLAIN, None) == 'error: URL')
check('events do not move to another host',
      app('configure', True, 'https://other.invalid:18443', None) == 'error: queue')
check('both events still wait', len(queue()) == 2)
check('the same host is accepted over HTTPS', app('configure', True, PXREAD, None) == 'saved')
until(lambda: queue() == [])
got = requests('pxread')
check('both waiting events arrived unchanged',
      sorted(json.loads(r['body'])['item_id'] for r in got) == [1, 2]
      and all(json.loads(r['body']) in (PRIVATE, FOLLOW) for r in got), len(got))
check('with the token saved by the old version', all(r['auth'] == 'Bearer token-old' for r in got))
check('token moved to the second keychain slot, first one emptied',
      app('slot', SLOTS[1]) == {'username': PXREAD, 'password': 'token-old'} and app('slot', SLOTS[0]) is None)

print('== cookies', flush=True)
include = {'credentials': 'include'}
app('fetch', PXREAD + '/setcookie', include)
check("control: the app's own requests share a cookie",
      app('fetch', PXREAD + '/echo', include) == {'status': 200, 'body': 'app=1'})
forget()
app('enqueue', PRIVATE)
until(lambda: requests('pxread') and queue() == [])
check('an event is sent without it', [r['cookie'] for r in requests('pxread')] == [None])
echo = app('fetch', PXREAD + '/echo', include)
check('the cookie of the event answer reached nobody', echo['body'] == 'app=1', echo['body'])

print('== redirects', flush=True)
for status in (301, 302, 303, 307, 308):
    for target in (OTHER, PLAIN):
        forget()
        answer_with(status, target + '/stolen')
        app('enqueue', PRIVATE)
        until(lambda: app('snapshot').get('redirected'))
        time.sleep(1)
        held = app('snapshot')
        elsewhere = requests('other', None) + requests('plain', None)
        ok = held.get('redirected') and [r['event'] for r in held['queue']] == [PRIVATE] and not elsewhere
        answer_with(200)
        app('retry')
        until(lambda: queue() == [])
        check(f"{status} to {target.split(':')[0]}: not followed, event kept, delivered later",
              ok and queue() == [], f'elsewhere={len(elsewhere)}')
forget()
answer_with(307, OTHER + '/stolen')
app('fetch', PXREAD + '/api/events/pxview', {'method': 'POST', 'credentials': 'omit', 'body': 'synthetic',
                                             'headers': {'Authorization': 'Bearer synthetic'}})
followed = requests('other', None)
check("control: React Native's fetch does follow", len(followed) == 1)
if followed:
    note(f"fetch with credentials 'omit' after the redirect: {followed[0]}")

print('== new token, then a restart', flush=True)
forget()
answer_with(200, None, 'token-new')
app('enqueue', FOLLOW)
until(lambda: [r.get('rejections') for r in app('snapshot')['queue']] == [1])
check('the old token is refused, the event waits', queue() == [FOLLOW])
answer_with(503)
check('a new token is saved', app('configure', True, PXREAD, 'token-new') == 'saved')
restart()
state = loaded()
check('after the restart the token is there and the event waits',
      state['hasToken'] and not state.get('tokenUnavailable') and len(state['queue']) == 1,
      f"slot {state.get('credentialSlot')}")
answer_with(200, None, 'token-new')
app('retry')
until(lambda: queue() == [])
check('it arrives with the new token',
      queue() == [] and requests('pxread')[-1]['auth'] == 'Bearer token-new')
stored = json.dumps(app('stored'))
check('no token in the app storage', 'token-new' not in stored and 'token-old' not in stored)

print('== unknown certificate', flush=True)
forget()
app('configure', True, STRANGER, 'token-new')
app('enqueue', PRIVATE)
until(lambda: any(r['attempts'] for r in app('snapshot')['queue']))
state = app('snapshot')
check('nothing is sent, the event waits and no refusal is counted',
      requests('stranger', None) == [] and [(r['event'], r.get('rejections')) for r in state['queue']] == [(PRIVATE, 0)])
stop()

print(f'\n{len(failed)} FAILED: {failed}' if failed else '\nALL PASSED', flush=True)
os._exit(1 if failed else 0)
