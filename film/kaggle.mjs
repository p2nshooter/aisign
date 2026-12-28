// Free GPU sessions for the films. Google Colab first (one T4, this channel's own Google account: the same refresh token
// as YouTube, colab_run.py), then Kaggle (T4 x2, kaggle_run.py) when Colab has no GPU to give. Both are free, need no
// browser and leave nothing running. The older short-film generators need two GPUs, so they go to Kaggle only.
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const has = (p) => ['CLIENT_ID', 'CLIENT_SECRET', 'REFRESH_TOKEN'].every((k) => process.env[`${p}_${k}`]);
const colabReady = () => process.env.COLAB_OFF !== '1' && (has('COLAB') || has('YOUTUBE'));
const kaggleKey = () => Boolean(/KGAT_[A-Za-z0-9]+/.test(process.env.KAGGLE_API_TOKEN || '') || (process.env.KAGGLE_USERNAME && process.env.KAGGLE_KEY) || /"key"\s*:/.test(process.env.KAGGLE_API_TOKEN || ''));

export const kaggleReady = () => colabReady() || kaggleKey();

export async function kaggleRun(key, jobs, tmp, log, gen = 'kaggle_gen.py') {
  const dir = mkdtempSync(join(tmp, 'kaggle-'));
  const jobsFile = join(dir, 'jobs.json');
  writeFileSync(jobsFile, JSON.stringify(jobs));
  const out = join(dir, 'out');
  const run = (script, hours) => spawnSync('python3', [join(HERE, script), key, jobsFile, out, gen], { stdio: ['ignore', 'inherit', 'inherit'], env: process.env, timeout: hours * 3600 * 1000 });
  if (gen === 'long_gen.py' && colabReady()) {
    const c = run('colab_run.py', 3.6);
    if (c.status === 0) return join(out, 'out');
    log(`colab: no film from this session (exit ${c.status})${kaggleKey() ? ', trying the free Kaggle GPU' : ''}`);
    if (existsSync(join(out, 'out')) && readdirSync(join(out, 'out')).length) return join(out, 'out');
  }
  if (!kaggleKey()) return join(out, 'out');
  const r = run('kaggle_run.py', 2.3);
  if (r.status !== 0) log(`kaggle: the session did not finish cleanly (exit ${r.status}); whatever came back is used`);
  return join(out, 'out');
}
