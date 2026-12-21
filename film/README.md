# Film engine (aisign.my.id)

Original short stories for children (ages 3 to 8), uploaded straight to the aisign YouTube channel as "made for kids".
Workflow: `Film engine`.

- Script and pictures: Workers AI of this repository's own Cloudflare account, free allocation only (stops at 9,000
  neurons a day from real usage). Voice: Piper TTS (MIT) on the runner. Assembly: ffmpeg on the runner.
- No database: R2 bucket `aisign-film` keeps checkpoints and a small job log only.
- Privacy comes from the workflow input: public by default (owner, 21 Dec 2026: "langsung public semua aja"). A run that publishes also switches the earlier private uploads in the job log.
