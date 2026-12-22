# Pushes one script to a private Kaggle GPU notebook, waits, and downloads its output.
# Usage: python3 kaggle_push.py <script.py> <slug prefix> <out dir>. Uses this repository's own KAGGLE_API_TOKEN.
import json, os, re, sys, tempfile, time
from pathlib import Path
code, prefix, out = sys.argv[1], sys.argv[2], sys.argv[3]
m = re.search(r'KGAT_[A-Za-z0-9]+', os.environ.get('KAGGLE_API_TOKEN', ''))
if m: os.environ['KAGGLE_API_TOKEN'] = m.group(0)
from kaggle.api.kaggle_api_extended import KaggleApi
api = KaggleApi(); api.authenticate(); user = api.get_config_value('username')
slug = f'{prefix}-{time.strftime("%Y%m%d-%H%M", time.gmtime())}'
work = Path(tempfile.mkdtemp()); (work / 'run.py').write_text(Path(code).read_text())
(work / 'kernel-metadata.json').write_text(json.dumps({'id': f'{user}/{slug}', 'title': slug, 'code_file': 'run.py', 'language': 'python', 'kernel_type': 'script', 'is_private': True, 'enable_gpu': True, 'enable_internet': True, 'machine_shape': 'NvidiaTeslaT4'}))
until = time.time() + 7200
while True:
    r = api.kernels_push(str(work)); err = getattr(r, 'error', None)
    if not err: break
    if 'session count' in str(err) and time.time() < until: print('kaggle: GPU slots busy, waiting', flush=True); time.sleep(180); continue
    raise SystemExit(f'kaggle: push refused: {err}')
ref = f'{user}/{slug}'; print('kaggle: session started', flush=True); last = None
while True:
    time.sleep(60)
    try: status = str(api.kernels_status(ref).status).split('.')[-1].lower()
    except Exception: status = 'unknown'
    if status != last: print('kaggle:', status, flush=True); last = status
    if status in ('complete', 'error', 'cancelacknowledged'): break
Path(out).mkdir(parents=True, exist_ok=True)
api.kernels_output(ref, out, quiet=True)
for f in Path(out).glob('*.log'):
    try:
        for line in json.loads(f.read_text())[-60:]:
            t = line.get('data', '').rstrip()
            if t: print('  |', t[:300])
    except Exception: pass
print('kaggle: finished with', status)
