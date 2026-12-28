#!/usr/bin/env python3
# Runs a film generator on the free Google Colab GPU (T4) of this channel's own Google account, without a browser.
# Usage: python3 colab_run.py <key> <jobs.json> <out dir> <generator.py>   |   python3 colab_run.py close
#        (a generator without a folder lies next to this file)
# Sign-in: this repository's own refresh token (YouTube and Colab in one grant): COLAB_* when set, else YOUTUBE_*.
# The runtime comes from the official Colab API (scope "colaboratory"); Google's Colab CLI runs code and moves files.
# Exit codes: 0 = output downloaded, 2 = no free Colab GPU right now, 1 = failed. Nothing secret is printed (public logs).
# Owner, 28 Dec 2026: every film runs on Google Colab, free and fully automatic.
import base64, datetime as dt, json, os, re, signal, subprocess, sys, tarfile, time, urllib.error, urllib.parse, urllib.request, uuid
from pathlib import Path

API = 'https://colaboratory.googleapis.com/v1beta/'
CFG = Path.home() / '.config/colab-cli'
NAME = 'film'
NOTE = Path(os.environ.get('RUNNER_TEMP') or '/tmp') / 'colab-runtime.txt'
os.environ['COLAB_CLI_PUBLIC_API'] = '1'


def clean(s):
    s = re.sub(r"https?://[^\s\"')]+", '<url>', str(s))
    s = re.sub(r'[\w.+-]+@[\w-]+\.[\w.-]+', '<email>', s)
    s = re.sub(r'hf_[A-Za-z0-9]{10,}', '<hidden>', s)
    return re.sub(r'\d{9,}|[A-Za-z0-9_.-]{60,}', '<hidden>', s)


def private_write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f: f.write(text)


def grant():
    for p in ('COLAB', 'YOUTUBE'):
        v = [os.environ.get(f'{p}_{k}', '').strip() for k in ('CLIENT_ID', 'CLIENT_SECRET', 'REFRESH_TOKEN')]
        if all(v): return v
    print('colab: this repository has no Google refresh token'); sys.exit(2)


def sign_in():
    cid, sec, rt = grant()
    data = urllib.parse.urlencode({'client_id': cid, 'client_secret': sec, 'refresh_token': rt, 'grant_type': 'refresh_token'}).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request('https://oauth2.googleapis.com/token', data), timeout=60) as r: t = json.load(r)
    except urllib.error.HTTPError as e:
        print('colab: Google refused the refresh token:', clean(e.read().decode(errors='replace'))[:200]); sys.exit(2)
    if 'colaboratory' not in t.get('scope', ''): print('colab: the refresh token has no Colab permission'); sys.exit(2)
    print(f"::add-mask::{t['access_token']}")
    end = dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=int(t.get('expires_in', 3600)) - 60)
    private_write(CFG / 'token.json', json.dumps({'type': 'authorized_user', 'client_id': cid, 'client_secret': sec, 'refresh_token': rt,
                                                   'token': t['access_token'], 'expiry': end.strftime('%Y-%m-%dT%H:%M:%SZ')}))
    return t['access_token']


def token():
    p = CFG / 'token.json'
    if p.exists():
        t = json.loads(p.read_text()); end = dt.datetime.strptime(t['expiry'], '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=dt.timezone.utc)
        if end - dt.datetime.now(dt.timezone.utc) > dt.timedelta(minutes=5): return t['token']
    return sign_in()


def api(method, path, body=None):
    req = urllib.request.Request(API + path, None if body is None else json.dumps(body).encode(),
                                 {'authorization': 'Bearer ' + token(), 'content-type': 'application/json'}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=180) as r: return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e: return e.code, {'error': clean(e.read().decode(errors='replace'))[:400]}
    except Exception as e: return 0, {'error': type(e).__name__}


def open_runtime():
    st, specs = api('GET', 'runtimespecs')
    if st != 200: print('colab: cannot read the runtime list:', st, specs.get('error')); sys.exit(2)
    gpus = [s['key'] for s in specs.get('runtimeSpecs', []) if s.get('eligible') and s['key'].get('variant') == 'VARIANT_GPU']
    if not gpus: print('colab: no free GPU for this account right now'); sys.exit(2)
    key = min(gpus, key=lambda k: (k.get('accelerator') != 'T4', k.get('shape') != 'SHAPE_STANDARD'))
    for attempt in range(3):
        st, op = api('POST', f'runtimes?requestId={uuid.uuid4()}', {'runtimeSpec': key})
        for _ in range(60):
            if st != 200 or op.get('done'): break
            time.sleep(5); st, op = api('GET', op['name'])
        if st == 200 and op.get('done') and not op.get('error'): break
        why = clean(json.dumps(op.get('error') or 'timeout'))[:300]
        print(f'colab: no GPU runtime (try {attempt + 1}):', st, why, flush=True)
        if attempt == 2: sys.exit(2)
        time.sleep(90)
    rt = op['response']; NOTE.write_text(rt['name'])
    if not rt.get('connectionInfo'): _, rt = api('GET', rt['name'])
    c = rt['connectionInfo']
    print(f"::add-mask::{c['token']}"); print(f"::add-mask::{c['url']}")
    private_write(CFG / 'sessions.json', json.dumps({NAME: {
        'name': NAME, 'token': c['token'], 'url': c['url'], 'endpoint': rt['name'].split('/', 1)[1],
        'token_expires_at': re.sub(r'\.\d+', '', c['expireTime']), 'variant': 'GPU', 'accelerator': key.get('accelerator', 'NONE'), 'machine_shape': 'STANDARD'}}))
    print('colab: free GPU runtime ready:', key.get('accelerator'), flush=True)


def close_runtime():
    if NOTE.exists():
        st, r = api('DELETE', NOTE.read_text().strip()); print('colab: runtime closed' if st in (200, 404) else f'colab: closing the runtime failed: {st}')
        NOTE.unlink()


def cli(*a, timeout=300):
    try:
        r = subprocess.run(['colab', *a], capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=timeout)
        return r.returncode, (r.stdout or '') + (r.stderr or '')
    except subprocess.TimeoutExpired: return 1, 'timeout'


def run_code(code, timeout=180):
    p = Path('/tmp/colab-once.py'); p.write_text(code)
    try: return cli('exec', '-s', NAME, '-f', str(p), '--timeout', '120', timeout=timeout)
    finally: p.unlink(missing_ok=True)


# Runs on Colab: the generator writes to /kaggle/working/out exactly as it does on Kaggle; the result is packed in parts.
START = r"""import os, subprocess
for d in ('/kaggle/working/out', '/content/parts'): os.makedirs(d, exist_ok=True)
HF
open('/content/run.sh', 'w').write('''cd /kaggle/working
timeout SECONDS python3 -u /content/film_gen.py > /content/log.txt 2>&1; echo $? > /content/code.txt
rm -f /content/parts/*; tar -C /kaggle/working -cf - out | split -b 20m -d -a 3 - /content/parts/p
touch /content/DONE
''')
subprocess.Popen('nohup bash /content/run.sh > /dev/null 2>&1 &', shell=True)
print('@@STARTED')
"""
LOOK = """import os
p = '/content/log.txt'; q = '/content/.pos'
n = int(open(q).read()) if os.path.exists(q) else 0
t = open(p, errors='replace').read() if os.path.exists(p) else ''
print(t[n:][-6000:]); open(q, 'w').write(str(len(t)))
print('@@STATE', 'done' if os.path.exists('/content/DONE') else 'running', open('/content/code.txt').read().strip() if os.path.exists('/content/code.txt') else '-')
print('@@PARTS', ' '.join(sorted(os.listdir('/content/parts'))) if os.path.exists('/content/DONE') else '')
"""
NOISE = re.compile(r'it/s\]|s/it\]|%\||Fetching|Warning|warn\(|^\s*$|Downloading|deprecat')


def main():
    key, jobs_file, out_dir, gen = sys.argv[1:5]
    minutes = int(os.environ.get('COLAB_MINUTES') or '170')
    sign_in(); open_runtime()
    code = (Path(gen) if '/' in gen else Path(__file__).with_name(gen)).read_text().replace('__JOBS__', base64.b64encode(Path(jobs_file).read_bytes()).decode())
    Path('/tmp/film_gen.py').write_text(code)
    st, out = cli('upload', '-s', NAME, '/tmp/film_gen.py', '/content/film_gen.py')
    if st: print('colab: upload failed:', clean(out)[-300:]); return 1
    hf = os.environ.get('HF_TOKEN', '').strip()
    st, out = run_code(START.replace('HF\n', f"os.environ['HF_TOKEN'] = {hf!r}\n" if hf else '\n').replace('SECONDS', str(minutes * 60)))
    if '@@STARTED' not in out: print('colab: the generator did not start:', clean(out)[-400:]); return 1
    print(f'colab: {Path(gen).name} is running', flush=True)
    t0, bad, state, parts = time.time(), 0, 'running', []
    while time.time() - t0 < (minutes + 20) * 60:
        time.sleep(75)
        st, out = run_code(LOOK)
        if st or '@@STATE' not in out:
            bad += 1
            if bad in (3, 6): print(f'colab: no answer from the runtime ({bad}):', clean(out)[-200:], flush=True)
            if bad >= 8: print('colab: the runtime is gone'); return 1
            continue
        bad = 0
        for line in out.split('\n'):
            if line.startswith('@@STATE'): state = line.split()[1]
            elif line.startswith('@@PARTS'): parts = line.split()[1:]
            elif not line.startswith('@@') and not NOISE.search(line): print('  |', clean(line.split('\r')[-1])[:240], flush=True)
        if state == 'done': break
    print(f'colab: {state} after {int((time.time() - t0) / 60)} min, {len(parts)} part(s)', flush=True)
    if not parts: return 1
    Path(out_dir).mkdir(parents=True, exist_ok=True); tar = Path(out_dir) / 'out.tar'
    with open(tar, 'wb') as f:
        for p in parts:
            for attempt in range(4):
                st, o = cli('download', '-s', NAME, f'/content/parts/{p}', '/tmp/colab-part')
                if not st: break
                time.sleep(10)
            else: print('colab: download failed:', clean(o)[-200:]); return 1
            f.write(Path('/tmp/colab-part').read_bytes()); Path('/tmp/colab-part').unlink()
    with tarfile.open(tar) as t: t.extractall(out_dir, filter='data')
    tar.unlink(); print('colab: output downloaded', flush=True)
    return 0


if __name__ == '__main__':
    if sys.argv[1:] == ['close']: close_runtime(); sys.exit(0)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))   # so the runtime is closed when this run is stopped
    code = 1
    try: code = main()
    finally: close_runtime()
    sys.exit(code)
