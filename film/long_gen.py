# Long film (about 10 minutes) on a free GPU, started by film/kaggle.mjs. Open models only:
#   ready scripts: the pusat (ulyah.com, pusat/) writes most scripts ahead on a CPU; a job that carries its 'plan' goes
#     straight to the pictures, so the GPU only paints and animates. NASKAH_SAJA=1 is that writing run (no GPU, no torch).
#   Google Colab (one T4): a script that is not ready yet is written by Gemma 4 12B through Ollama, which fits one T4
#   Kaggle (T4 x2): the script is written by Qwen2.5-7B-Instruct (Apache-2.0)
#   script: outline first, then each chapter
#   pictures: SDXL base 1.0 (CreativeML Open RAIL++-M) · moving clips: LTX-Video image to video, about 4 seconds, 1024x576
#   series: a story of about an hour is planned once as parts of about 10 minutes; each run writes the next part
#   motion director: a separate pass plans one camera move per beat (direction, focus point, speed) that follows on
#   from the beat before, and says what moves in each clip
# Voice, the camera moves themselves, music and assembly are done on the GitHub runner.
# Output: /kaggle/working/out/<id>/plan.json, b<i>.png (one picture per beat), c<i>.mp4 (a few short moving clips)
import base64, json, os, re, subprocess, sys, time, gc, random, traceback
from pathlib import Path
T0 = time.time()
def log(*a): print(f'[{int(time.time()-T0):5d}s]', *a, flush=True)
JOBS = json.loads(base64.b64decode('__JOBS__').decode('utf-8'))
NASKAH = os.environ.get('NASKAH_SAJA') == '1'
if not NASKAH:
    subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', 'diffusers>=0.32', 'accelerate', 'imageio', 'imageio-ffmpeg', 'sentencepiece'], check=False)
    import torch
OUT = Path(os.environ.get('OUT_DIR') or '/kaggle/working/out'); OUT.mkdir(parents=True, exist_ok=True)
WRITE = [j for j in JOBS if not (j.get('plan') or {}).get('beats')]   # jobs whose script is not ready yet
NEG = 'text, letters, words, watermark, logo, blurry, deformed, extra limbs, extra fingers, low quality, realistic photo, ugly'

def parse(t):
    t = re.sub(r'```(json)?', '', t); a, b = t.find('{'), t.rfind('}')
    if a < 0 or b < 0: return None
    s = t[a:b + 1]
    for fix in (lambda x: x, lambda x: re.sub(r',\s*([}\]])', r'\1', x.replace('\u201c', '"').replace('\u201d', '"'))):
        try: return json.loads(fix(s))
        except Exception: pass
    return None

ONE = NASKAH or torch.cuda.device_count() < 2   # Google Colab: one T4 and about 12 GB of memory
srv = llm = None
if ONE and WRITE:
    import urllib.request
    def sh(c): subprocess.run(c, shell=True, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    MODEL = 'otak' if os.environ.get('OTAK') == '1' else None   # the pusat's writer (pusat/otak.py) already answers on this port
    if not MODEL:
        sh('command -v zstd || (apt-get update -qq && apt-get install -y -qq zstd)')
        sh('command -v ollama || (curl -fsSL https://ollama.com/install.sh | sh)')
        os.environ.update(OLLAMA_MODELS='/content/ollama', OLLAMA_KEEP_ALIVE='30m', OLLAMA_CONTEXT_LENGTH='8192')
        srv = subprocess.Popen(['ollama', 'serve'], stdout=open('/tmp/ollama.log', 'w'), stderr=subprocess.STDOUT)
        for _ in range(90):
            try: urllib.request.urlopen('http://127.0.0.1:11434/api/tags', timeout=5); break
            except Exception: time.sleep(2)
    for m in () if MODEL else ('gemma4:12b', 'gemma3:12b', 'qwen2.5:7b'):
        try: sh(f'ollama pull {m}'); MODEL = m; break
        except Exception: log('model not available:', m)
    if not MODEL: raise SystemExit('no writing model could be downloaded')
    log('writing model ready:', MODEL)
    def ask(system, user, tokens, temp=0.7):
        for attempt in range(3):
            body = {'model': MODEL, 'stream': False, 'think': False, 'format': 'json', 'options': {'num_predict': int(tokens * 1.5), 'temperature': temp if attempt == 0 else 0.55, 'top_p': 0.9},
                    'messages': [{'role': 'system', 'content': system}, {'role': 'user', 'content': user}]}
            try:
                with urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:11434/api/chat', json.dumps(body).encode(), {'content-type': 'application/json'}), timeout=3600 if NASKAH else 900) as r:
                    p = parse(json.load(r)['message']['content'])
                if p: return p
            except Exception as e: log('writing model:', type(e).__name__)
        return None
elif WRITE:
    from transformers import AutoTokenizer, AutoModelForCausalLM
    tok = AutoTokenizer.from_pretrained('Qwen/Qwen2.5-7B-Instruct')
    llm = AutoModelForCausalLM.from_pretrained('Qwen/Qwen2.5-7B-Instruct', dtype=torch.float16, device_map='auto')
    def ask(system, user, tokens, temp=0.7):
        for attempt in range(3):
            prompt = tok.apply_chat_template([{'role': 'system', 'content': system}, {'role': 'user', 'content': user}], add_generation_prompt=True, tokenize=False)
            enc = tok(prompt, return_tensors='pt').to(llm.device)
            with torch.no_grad():
                o = llm.generate(**enc, max_new_tokens=tokens, do_sample=True, temperature=temp if attempt == 0 else 0.55, top_p=0.9, pad_token_id=tok.eos_token_id)
            p = parse(tok.decode(o[0][enc['input_ids'].shape[1]:], skip_special_tokens=True))
            if p: return p
        return None

plans, chain = {}, {}
def ready(job, plan):
    """Keeps a finished script; in a writing run the next job of the same channel tells the next part of its series."""
    plans[job['id']] = plan
    d = OUT / job['id']; d.mkdir(exist_ok=True)
    (d / 'plan.json').write_text(json.dumps(plan))
    ser = plan.get('series')
    if NASKAH and job.get('key'):
        k = (ser or {}).get('part', 0)
        more = ser and k + 1 < len(ser['parts'])
        chain[job['key']] = {'series': {**ser, 'part': k + 1, 'recaps': [*(ser.get('recaps') or []), str(plan.get('recap') or plan.get('description') or '')[:400]]},
                             **{x: job[x] for x in ('brief', 'theme', 'topic', 'ref', 'extra') if x in job}} if more else None
def write(job):
    if NASKAH and chain.get(job.get('key')): job.update(chain[job['key']])
    cast = job['cast']
    castline = '; '.join(c['look'] for c in cast) if cast else 'no characters on screen: only places, nature, architecture and objects'
    nch, nb = job['chapters'], job['beats']
    ser = job.get('series')
    if job.get('series_parts') and not ser:
        # a new series: one story of about an hour, told in parts of about 10 minutes
        told = '; '.join(job.get('avoid') or [])
        ser = ask(job['system'], f"""{job['brief']}
{'Already told on this channel, so write a clearly different story with a different title: ' + told if told else ''}
Theme of the whole story: {job['theme']}.
Cast: {castline}.
Plan ONE continuing story of about {job['series_parts'] * job['minutes']} minutes, told in {job['series_parts']} parts of about {job['minutes']} minutes each.
Every part has its own small problem and a warm ending, and the parts follow one another as one journey. Return JSON only:
{{"title": "series name, max 40 chars", "parts": [{job['series_parts']} items: {{"name": "part name", "summary": "3 sentences: what happens in this part and how it leads to the next"}}]}}""", 1800)
        if ser and isinstance(ser.get('parts'), list) and len(ser['parts']) >= 2:
            ser = {'title': str(ser.get('title', ''))[:40], 'parts': ser['parts'][:job['series_parts']], 'part': 0, 'recaps': []}
        else: ser = None
    if ser:
        k = ser['part']; part = ser['parts'][k]
        before = ' '.join(f"Part {n + 1}: {r}" for n, r in enumerate(ser.get('recaps', [])[-3:])) or '(this is the first part)'
        nxt = ser['parts'][k + 1] if k + 1 < len(ser['parts']) else None
        series_brief = f"""This film is part {k + 1} of {len(ser['parts'])} of the series "{ser['title']}".
What happened before: {before}
This part: {part.get('name', '')}: {part.get('summary', '')}
{'Close this part warmly, then end with one gentle sentence that makes children curious about the next part: ' + str(nxt.get('name', '')) if nxt else 'This is the last part: bring the whole journey to a happy, complete ending.'}
Open with one or two sentences that remind the viewer what happened before, if there was a part before."""
    else: series_brief = ''
    outline = ask(job['system'], f"""{job['brief']}
{series_brief}
Theme of this film: {job['theme']}.
Cast: {castline}.
Plan a narrated film of about {job['minutes']} minutes in {nch} chapters. Return JSON only:
{{"title": "max 60 chars", "description": "3-4 sentences for YouTube", "tags": ["8-12 short tags"], "style": "one consistent picture style for the whole film",
"recap": "2 sentences that sum up what happens in this film, for the next part",
"chapters": [{nch} items: {{"name": "short chapter name", "place": "where it happens", "summary": "2-3 sentences of what happens"}}]}}
The story has a clear beginning, a problem, attempts, a turning point and a warm ending, all about the theme. Each chapter follows on from the one before: same characters, same look, and a place that changes only when the story moves there.""", 1800)
    beats, story = [], ''
    for ci, ch in enumerate(((outline or {}).get('chapters') or [])[:nch]):
        got = []
        for tries in range(3):
          part = ask(job['system'], f"""Film: {outline['title']}. Theme: {job['theme']}. Cast: {castline}.
Story so far: {story[-1500:] or '(this is the start)'}
Last picture: {beats[-1]['visual'] if beats else '(none yet)'}
Now write chapter {ci + 1} of {nch}: {ch.get('name', '')} (place: {ch.get('place', '')}): {ch.get('summary', '')}
Each beat continues straight from the beat before it: the same place unless the story moves, the same time of day, the characters where they were.
Return JSON only: {{"beats": [{nb} items: {{"narration": "what the narrator says, 3 or 4 full sentences, 50 to 65 words, flowing on from the last beat; characters may speak in short quotes", "visual": "the picture: place, time of day, which characters and what they do; no text", "move": "one short sentence of gentle movement for this picture"}}]}}""", 3000)
          got = (part or {}).get('beats') or []
          if len(got) >= nb: break
        for b in got[:nb]:
            if len(str(b.get('narration', '')).split()) >= 20 and b.get('visual'):
                beats.append({'narration': str(b['narration']).strip(), 'visual': str(b['visual']).strip(), 'move': str(b.get('move', '')).strip(), 'chapter': ci})
                story += ' ' + str(b['narration'])
        log(job['id'], f'chapter {ci + 1}: {len(got)} beats')
    if not outline or len(beats) < 8: log(job['id'], 'too few beats'); return
    # Motion director: a separate pass, one chapter at a time, plans how the camera moves on each beat so that one
    # shot flows into the next (no sudden reversals), where the subject is in the picture, and what moves in a clip.
    MOVES = ['push_in', 'pull_out', 'pan_left', 'pan_right', 'tilt_up', 'tilt_down', 'drift', 'hold']
    prev = 'none'
    for ci in sorted({b['chapter'] for b in beats}):
        idx = [i for i, b in enumerate(beats) if b['chapter'] == ci]
        lines = '\n'.join(f"{n + 1}. picture: {beats[i]['visual'][:220]} | story: {beats[i]['narration'][:160]}" for n, i in enumerate(idx))
        plan = ask('You are the camera and motion director of a calm, professional animated film for young children. Camera moves are slow and smooth, they follow the story and the feeling, and each shot flows naturally from the one before.', f"""Previous shot's camera move: {prev}.
Shots of this chapter:
{lines}
For each shot choose: "move" from {MOVES} (push_in to come closer to a feeling or a detail, pull_out to show where we are, pan or tilt to follow movement or reveal, drift for calm, hold for a quiet moment; never reverse the direction of the shot before; use push_in or pull_out at most twice in a row), "focus": [x, y] where the main subject is in the picture (0 to 1, from the left and from the top), "speed": "slow" or "medium", "action": one sentence of what visibly moves in the scene (a character walking, waving, leaves, water, clouds), small and natural.
Return JSON only: {{"shots": [{len(idx)} items: {{"move": "...", "focus": [0.5, 0.5], "speed": "slow", "action": "..."}}]}}""", 1400, temp=0.4)
        shots = (plan or {}).get('shots') or []
        for n, i in enumerate(idx):
            sh = shots[n] if n < len(shots) and isinstance(shots[n], dict) else {}
            mv = sh.get('move') if sh.get('move') in MOVES else MOVES[(i * 3) % 7]
            try: fx, fy = [min(0.85, max(0.15, float(v))) for v in (sh.get('focus') or [0.5, 0.5])[:2]]
            except Exception: fx, fy = 0.5, 0.5
            beats[i]['cam'] = {'move': mv, 'focus': [fx, fy], 'speed': 'medium' if sh.get('speed') == 'medium' else 'slow'}
            if sh.get('action'): beats[i]['move'] = str(sh['action'])[:200]
            prev = mv
    # moving clips: spread through the film, never two in a row, preferring beats with visible action
    want = max(1, job['clips']); every = max(2, len(beats) // want)
    for i, b in enumerate(beats): b['clip'] = (i % every == every // 2)
    outline['beats'] = beats; outline.pop('chapters', None); outline['theme'] = job['theme']
    if ser: outline['series'] = ser
    for x in ('key', 'topic', 'ref', 'extra'):
        if NASKAH and job.get(x) is not None: outline[x] = job[x]
    ready(job, outline)
    log(job['id'], 'script:', outline['title'], len(beats), 'beats', sum(len(b['narration'].split()) for b in beats), 'words')
for job in JOBS:
    if NASKAH and time.time() - T0 > float(os.environ.get('MENIT') or 300) * 60: log('time is up: the rest is written next time'); break
    try: ready(job, job['plan']) if (job.get('plan') or {}).get('beats') else write(job)
    except Exception as e: log(job['id'], 'script failed:', type(e).__name__, str(e)[:200])
if NASKAH: log('scripts written:', len(plans)); sys.exit(0)
if srv: srv.terminate(); srv.wait(60); subprocess.run('rm -rf /content/ollama', shell=True)
if llm is not None: del llm
gc.collect(); torch.cuda.empty_cache()

def prompt_of(job, p, b):
    looks = ' '.join(c['look'] + '.' for c in job['cast'] if c['key'].lower() in b['visual'].lower())
    return f"{b['visual']}. {looks} {p.get('style', '')}. {job['style']}"[:950]
# The picture model reads only the first 77 tokens of a prompt, but it has two text encoders: the scene goes to one, who is in
# it and the style of the film to the other, so neither is cut off.
def two_prompts(job, p, b):
    looks = ' '.join(c['look'] + '.' for c in job['cast'] if c['key'].lower() in b['visual'].lower())
    return b['visual'][:380], f"{job['style'].split('.')[0]}. {looks} {p.get('style', '')}"[:380]

from diffusers import StableDiffusionXLPipeline
import threading
pipes = []
for g in range(min(torch.cuda.device_count(), 2)):
    sd = StableDiffusionXLPipeline.from_pretrained('stabilityai/stable-diffusion-xl-base-1.0', torch_dtype=torch.float16, variant='fp16', use_safetensors=True).to(f'cuda:{g}')
    sd.set_progress_bar_config(disable=True); pipes.append(sd)
tasks = []
for job in JOBS:
    p = plans.get(job['id'])
    if not p: continue
    seed0 = random.Random(job['id']).randrange(1, 2_000_000_000)
    for i, b in enumerate(p['beats']):
        tasks.append((two_prompts(job, p, b), NEG + (', people, faces, human figures' if not job['cast'] else ''), seed0 + i, OUT / job['id'] / f'b{i}.png'))
def work(g):
    for t, (pr, neg, seed, path) in enumerate(tasks):
        if t % len(pipes) != g: continue
        try:
            img = pipes[g](prompt=pr[0], prompt_2=pr[1], negative_prompt=neg, width=1344, height=768, num_inference_steps=30, guidance_scale=6.5, generator=torch.Generator(f'cuda:{g}').manual_seed(seed)).images[0]
            img.save(path)
            if t % 10 == 9: log('pictures:', t + 1, 'of', len(tasks))
        except Exception: traceback.print_exc()
th = [threading.Thread(target=work, args=(g,)) for g in range(len(pipes))]; [x.start() for x in th]; [x.join() for x in th]
log('pictures done:', len(tasks))
del pipes, sd, th; gc.collect(); torch.cuda.empty_cache()   # sd holds the last pipeline too: 7 GB the clips need
log('GPU free after the pictures:', round(torch.cuda.mem_get_info(0)[0] / 2**30, 1), 'GB')

from diffusers import LTXImageToVideoPipeline
from PIL import Image
CW, CH, CF = 960, 544, 81           # about 3.2 s at 25 fps; sharper than the old 768x448 clips and fits a T4
DEADLINE = T0 + float(JOBS[0].get('gpu_minutes', 170)) * 60   # stay well inside the runner's wait
CNEG = 'worst quality, blurry, motion blur, smeared, low resolution, inconsistent motion, jittery, distorted, morphing, flicker, warping faces, extra limbs'
clipjobs = []
for job in JOBS:
    p = plans.get(job['id'])
    if not p: continue
    d = OUT / job['id']
    for i, b in enumerate(p['beats']):
        if b.get('clip') and (d / f'b{i}.png').exists():
            clipjobs.append((str(d), i, f"{b['move']}. {prompt_of(job, p, b)}, smooth natural motion, steady camera, crisp details, consistent characters"))
WK = Path('/kaggle/working/clipwork'); WK.mkdir(exist_ok=True)
if clipjobs:
    # prompt embeddings once with the big text encoder; the clips themselves are made by one separate process per GPU,
    # so a GPU error in one clip cannot stop the others, and a stopped worker is started again for what is left
    # the tokenizer comes from the original T5 repository, which has the same vocabulary (the ids are identical) as a ready
    # tokenizer.json; LTX-Video only has spiece.model, and its conversion fails with the protobuf version on Colab
    from transformers import AutoTokenizer, T5EncoderModel
    tk = AutoTokenizer.from_pretrained('google-t5/t5-small')
    if ONE:   # the text encoder alone, straight to the GPU: Colab has too little memory for the whole pipeline at once
        te = T5EncoderModel.from_pretrained('Lightricks/LTX-Video', subfolder='text_encoder', dtype=torch.float16, device_map={'': 0})
        base = LTXImageToVideoPipeline.from_pretrained('Lightricks/LTX-Video', text_encoder=te, tokenizer=tk, transformer=None, vae=None, torch_dtype=torch.float16)
        del te
    else:
        base = LTXImageToVideoPipeline.from_pretrained('Lightricks/LTX-Video', tokenizer=tk, torch_dtype=torch.float16)
        base.enable_model_cpu_offload(gpu_id=0)
    embs = []
    with torch.no_grad():
        for (_, _, pr) in clipjobs:
            embs.append([t.to('cpu') for t in base.encode_prompt(pr, CNEG, do_classifier_free_guidance=True, device='cuda:0' if ONE else base._execution_device)])
    del base; gc.collect(); torch.cuda.empty_cache()
    torch.save({'jobs': clipjobs, 'embs': embs}, WK / 'clips.pt')
    (WK / 'worker.py').write_text("""
import sys, time, torch, traceback
from pathlib import Path
from PIL import Image
from diffusers import LTXImageToVideoPipeline
from diffusers.utils import export_to_video
g, n, deadline, CW, CH, CF = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), int(sys.argv[6])
data = torch.load(sys.argv[7], weights_only=False)
v = LTXImageToVideoPipeline.from_pretrained('Lightricks/LTX-Video', text_encoder=None, tokenizer=None, torch_dtype=torch.float16).to('cuda')
v.vae.enable_tiling(); v.set_progress_bar_config(disable=True)
for t, (d, i, pr) in enumerate(data['jobs']):
    out = Path(d) / f'c{i}.mp4'
    if t % n != g or out.exists() or (Path(d) / f'c{i}.skip').exists(): continue
    if time.time() > deadline: print('clip time budget reached', flush=True); break
    (Path(d) / f'c{i}.skip').write_text('started')   # a clip that crashes the worker is not tried again
    pe, pm, ne, nm = (x.to('cuda') for x in data['embs'][t])
    img = Image.open(Path(d) / f'b{i}.png').convert('RGB').resize((CW, CH), Image.LANCZOS)
    with torch.no_grad():
        fr = v(image=img, prompt_embeds=pe, prompt_attention_mask=pm, negative_prompt_embeds=ne, negative_prompt_attention_mask=nm,
               width=CW, height=CH, num_frames=CF, frame_rate=25, num_inference_steps=36, guidance_scale=3.0,
               generator=torch.Generator('cuda').manual_seed(11 + i)).frames[0]
    export_to_video(fr, str(out), fps=25); (Path(d) / f'c{i}.skip').unlink()
    print('clip', i, 'done', flush=True)
    torch.cuda.empty_cache()
""")
    ngpu = max(1, min(torch.cuda.device_count(), 2))
    for rnd in range(4):
        left = [1 for (d, i, _) in clipjobs if not (Path(d) / f'c{i}.mp4').exists() and not (Path(d) / f'c{i}.skip').exists()]
        if not left or time.time() > DEADLINE: break
        procs = [subprocess.Popen([sys.executable, str(WK / 'worker.py'), str(g), str(ngpu), str(DEADLINE), str(CW), str(CH), str(CF), str(WK / 'clips.pt')],
                                  env={**os.environ, 'CUDA_VISIBLE_DEVICES': str(g)}) for g in range(ngpu)]
        for pr_ in procs: pr_.wait()
        log(f'clip round {rnd + 1}: exit codes', [pr_.returncode for pr_ in procs])
    for (d, i, _) in clipjobs:
        try: (Path(d) / f'c{i}.skip').unlink()
        except FileNotFoundError: pass
log('clips done:', sum(1 for (d, i, _) in clipjobs if (Path(d) / f'c{i}.mp4').exists()), 'of', len(clipjobs))
import shutil; shutil.rmtree(WK, ignore_errors=True)   # the worker files are not part of the output
