# Sample animated episode on a free Kaggle GPU (T4 x2). Open models only:
#   keyframes: SDXL base 1.0 (CreativeML Open RAIL++-M) · motion: LTX-Video (Lightricks, image to video)
#   voices: Piper TTS (MIT) · music: a short melody synthesised here with numpy (no outside recording)
# Original characters only: Pip, a small round blue robot, and Tala, a girl in a yellow raincoat.
import os, subprocess, sys, json, math, wave, time, gc, traceback
T0 = time.time()
def log(*a): print(f'[{int(time.time()-T0):5d}s]', *a, flush=True)
subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', 'piper-tts', 'diffusers>=0.32', 'accelerate', 'imageio', 'imageio-ffmpeg', 'sentencepiece'], check=False)
import numpy as np, torch
from pathlib import Path
W = Path('/kaggle/working'); OUT = W / 'ep'; OUT.mkdir(exist_ok=True)

STYLE = 'bright 2D anime cartoon, clean bold outlines, cel shading, vivid colours, TV cartoon look, original characters'
PIP = 'Pip, a small round sky-blue robot with one big round eye screen, a short antenna with a red ball, stubby arms'
TALA = 'Tala, a cheerful 8-year-old girl with short black hair, big eyes, a bright yellow raincoat and red boots'
SHOTS = [
  dict(scene=f'{TALA} and {PIP} standing on a grassy hill under a blue sky, a red kite stuck high in a tall tree', motion='the girl points up at the kite, the little robot looks up and its antenna wiggles, grass sways in the wind', who='tala', line='Oh no, Pip! My kite is stuck at the top of the big tree!'),
  dict(scene=f'close-up of {PIP} on a grassy hill, determined face on its screen', motion='the little robot nods quickly and its antenna spins, camera slowly pushes in', who='pip', line='Do not worry, Tala. I will think of a plan. Beep boop!'),
  dict(scene=f'{PIP} trying to jump at the bottom of a tall tree, {TALA} watching', motion='the little robot hops up and down trying to reach the branch, the girl laughs and claps', who='tala', line='You are too small to jump that high, Pip! Let us try together.'),
  dict(scene=f'{TALA} lifting {PIP} on her shoulders under a tall tree with a red kite in the branches', motion='the girl stands on tiptoe holding the robot up, the robot stretches its arm toward the kite, leaves move in the wind', who='pip', line='A little higher... a little higher... I got it!'),
  dict(scene=f'{TALA} and {PIP} running on a sunny hill, a red kite flying high in the sky behind them', motion='the girl and the robot run happily across the hill, the kite flies and dips in the wind, camera follows them', who='tala', line='We did it! We are a great team, Pip!'),
  dict(scene=f'{TALA} and {PIP} sitting on the grass at sunset watching the red kite in an orange sky', motion='the two friends sit side by side, the girl waves, the kite sways gently, clouds drift slowly', who='pip', line='Friends who help each other can reach anything. Beep!'),
]
NEG = 'text, letters, watermark, logo, blurry, deformed, extra limbs, low quality, realistic photo'

# 1) keyframes
from diffusers import StableDiffusionXLPipeline
sd = StableDiffusionXLPipeline.from_pretrained('stabilityai/stable-diffusion-xl-base-1.0', torch_dtype=torch.float16, variant='fp16', use_safetensors=True).to('cuda:0')
sd.set_progress_bar_config(disable=True)
for i, s in enumerate(SHOTS):
    g = torch.Generator('cuda:0').manual_seed(1000 + i)
    img = sd(prompt=f"{s['scene']}. {STYLE}, 16:9 wide shot", negative_prompt=NEG, width=1216, height=832, num_inference_steps=30, guidance_scale=6.5, generator=g).images[0]
    img.resize((768, 512)).save(OUT / f'k{i}.png')
    log('keyframe', i)
del sd; gc.collect(); torch.cuda.empty_cache()

# 2) motion: LTX-Video image to video, about 4 seconds a shot
from diffusers import LTXImageToVideoPipeline
from diffusers.utils import export_to_video
from PIL import Image
def load(dtype):
    p = LTXImageToVideoPipeline.from_pretrained('Lightricks/LTX-Video', torch_dtype=dtype)
    p.enable_model_cpu_offload(gpu_id=0)
    try: p.vae.enable_tiling()
    except Exception: pass
    return p
dtype = torch.float16
pipe = load(dtype)
for i, s in enumerate(SHOTS):
    for attempt in range(2):
        frames = pipe(image=Image.open(OUT / f'k{i}.png'), prompt=f"{s['motion']}. {s['scene']}. {STYLE}, smooth animation", negative_prompt='worst quality, inconsistent motion, blurry, jittery, distorted, static',
                      width=768, height=512, num_frames=97, num_inference_steps=30, generator=torch.Generator('cpu').manual_seed(7 + i)).frames[0]
        dark = float(np.mean(np.asarray(frames[len(frames) // 2]))) < 8
        if not dark: break
        log('shot', i, 'came out black with', dtype, '- trying bfloat16'); del pipe; gc.collect(); torch.cuda.empty_cache(); dtype = torch.bfloat16; pipe = load(dtype)
    export_to_video(frames, str(OUT / f'v{i}.mp4'), fps=24)
    log('shot', i, 'animated')
del pipe; gc.collect(); torch.cuda.empty_cache()

# 3) voices (Piper, two voices) and music
import urllib.request
VO = {'tala': 'en/en_US/amy/medium/en_US-amy-medium', 'pip': 'en/en_US/ryan/medium/en_US-ryan-medium'}
for k, v in VO.items():
    for ext in ('.onnx', '.onnx.json'):
        urllib.request.urlretrieve(f'https://huggingface.co/rhasspy/piper-voices/resolve/main/{v}{ext}', W / f'{k}{ext}')
for i, s in enumerate(SHOTS):
    extra = ['--length_scale', '0.95'] if s['who'] == 'pip' else []
    subprocess.run([sys.executable, '-m', 'piper', '--model', str(W / f"{s['who']}.onnx"), '--output_file', str(OUT / f'a{i}.wav'), *extra], input=s['line'].encode(), check=True)
    if s['who'] == 'pip':  # a small robot voice: higher pitch
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(OUT / f'a{i}.wav'), '-af', 'asetrate=22050*1.25,aresample=22050,atempo=0.9', str(OUT / f'a{i}b.wav')], check=True)
        os.replace(OUT / f'a{i}b.wav', OUT / f'a{i}.wav')
sr = 44100; notes = [60, 64, 67, 72, 67, 64, 62, 65, 69, 74, 69, 65]; beat = 0.3
t = np.arange(int(sr * beat)) / sr
mel = np.concatenate([0.25 * np.sin(2 * math.pi * 440 * 2 ** ((n - 69) / 12) * t) * np.exp(-3 * t) for n in notes * 16])
with wave.open(str(W / 'music.wav'), 'wb') as f:
    f.setnchannels(1); f.setsampwidth(2); f.setframerate(sr); f.writeframes((mel * 32767 * 0.6).astype(np.int16).tobytes())

# 4) assembly: each shot holds its last frame until its line is said, then the shots, voices and music are joined
parts = []
for i, s in enumerate(SHOTS):
    d = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(OUT / f'a{i}.wav')], capture_output=True, text=True).stdout.strip())
    length = max(4.2, d + 0.8)
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(OUT / f'v{i}.mp4'), '-i', str(OUT / f'a{i}.wav'), '-filter_complex',
                    f"[0:v]scale=1280:854,crop=1280:720,tpad=stop_mode=clone:stop_duration=10,trim=duration={length},setpts=PTS-STARTPTS,fps=24[v];[1:a]adelay=300|300,apad,atrim=duration={length},aresample=44100[a]",
                    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', str(OUT / f'p{i}.mp4')], check=True)
    parts.append(OUT / f'p{i}.mp4')
(OUT / 'list.txt').write_text(''.join(f"file '{p}'\n" for p in parts))
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', str(OUT / 'list.txt'), '-c', 'copy', str(OUT / 'talk.mp4')], check=True)
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(OUT / 'talk.mp4'), '-stream_loop', '-1', '-i', str(W / 'music.wav'), '-filter_complex', '[1:a]volume=0.18[m];[0:a][m]amix=inputs=2:duration=first:normalize=0[a]',
                '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', str(W / 'sample.mp4')], check=True)
for f in OUT.glob('k*.png'): os.replace(f, W / f.name)
log('sample ready', os.path.getsize(W / 'sample.mp4'), 'bytes')
