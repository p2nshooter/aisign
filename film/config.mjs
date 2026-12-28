// aisign.my.id: original short films for children, uploaded straight to the aisign YouTube channel.
const THEMES = [
  'a shy little turtle who learns that sharing makes the pond happier', 'a baby elephant who is afraid of the dark and finds the stars',
  'two sparrows who build a nest together after a storm', 'a small rabbit who tells the truth even when it is hard',
  'a curious kitten who learns to say sorry', 'a lonely cloud who helps a dry garden grow', 'a firefly who lights the way for lost friends',
  'a young owl learning to be patient', 'a little fish who is kind to a new classmate who looks different', 'a hedgehog who learns to ask for help',
  'a family of ducks who take care of their river', 'a tiny ant who keeps a promise', 'a bear cub who learns to thank the people who help him',
  'a little giraffe who learns that everyone is good at something', 'a squirrel who saves food and shares it in winter',
  'a goat and a sheep who stop arguing and become friends', 'a baby whale who learns to listen to her mother', 'a monkey who learns to tidy up',
];
// After the hand-written topics the channel never runs out: hero, place and wish are combined (4,199 different topics).
const HERO = ['a shy hedgehog', 'a little cloud', 'a brave snail', 'a baby elephant', 'a curious kitten', 'a tiny lantern', 'a young owl', 'a clumsy bear cub', 'a small paper boat', 'a cheerful frog', 'a quiet deer', 'a little wind', 'a baby penguin', 'a kind robot dog', 'a lost sparrow', 'a sleepy fox', 'a small star', 'a playful otter', 'a gentle giraffe'];
const PLACE = ['in a misty forest', 'on a floating island', 'beside a singing river', 'in a snowy village', 'at the edge of the sea', 'in a garden above the city', 'on a quiet farm', 'inside a hollow tree', 'on a rainbow bridge', 'in a desert with one well', 'at a mountain school', 'under a big waterfall', 'in a town of kites', 'on an old train', 'in a field of sunflowers', 'near a lighthouse', 'in a library in the woods'];
const WISH = ['who learns to ask for help', 'who shares the last piece of bread', 'who tells the truth after a mistake', 'who helps a friend find the way home', 'who learns to wait for the right moment', 'who takes care of a tiny seed', 'who says sorry and makes things right', 'who welcomes a new neighbour', 'who finds courage in the dark', 'who keeps a promise', 'who learns to listen', 'who thanks everyone who helped', 'who tries again after falling'];
const topic = (n) => (n < THEMES.length ? THEMES[n] : `${HERO[n % HERO.length]} ${PLACE[n % PLACE.length]} ${WISH[n % WISH.length]}`);
export default {
  // Long films, about 10 minutes (owner, 23 Dec 2026): one continuous narration, smooth camera moves, a few short
  // moving clips, one theme per film.
  long: true, minutes: 10, clips: 12, seriesParts: 6,
  themes: ['friendship', 'honesty', 'sharing', 'courage', 'patience', 'saying sorry', 'helping others', 'gratitude', 'kindness to animals', 'trying again after a mistake', 'caring for nature', 'listening to parents'],
  longBrief: (src) => `A gentle narrated cartoon film for children aged 3 to 8 starring Pip and Tala, with a story about ${src.topic}. The narrator tells the story; Pip and Tala sometimes speak in short quotes. End with the kind lesson said in one sentence.`,
  // Animated cartoon episodes (owner approved the Pip and Tala sample on 22 Dec 2026). Original recurring characters.
  animated: true, shots: 18, episodesPerDay: 1,
  cast: [
    { key: 'Pip', look: 'Pip, a small round sky-blue robot with one big round eye screen, a short antenna with a red ball, stubby arms' },
    { key: 'Tala', look: 'Tala, a cheerful 8-year-old girl with short black hair, big eyes, a bright yellow raincoat and red boots' },
  ],
  voices: { Tala: { model: 'en/en_US/amy/medium/en_US-amy-medium' }, Pip: { model: 'en/en_US/ryan/medium/en_US-ryan-medium', pace: 0.95, pitch: 1.25 }, narrator: { model: 'en/en_US/lessac/medium/en_US-lessac-medium', pace: 1.05 } },
  animStyle: 'bright 2D anime cartoon, clean bold outlines, cel shading, vivid colours, TV cartoon look, original characters, 16:9 wide shot',
  animBrief: (src) => `A gentle animated episode for children aged 3 to 8 starring Pip and Tala about ${src.topic}. Pip and Tala talk to each other; a narrator opens and closes the episode. End with the kind lesson said in one sentence.`,
  key: 'aisign', prefix: 'AS', bucket: 'aisign-film', site: 'https://aisign.my.id', label: 'aisign.my.id',
  cartoon: true, scenes: 16, pace: 1.12, voice: 'voices/en_US-lessac-high.onnx',
  category: '1', madeForKids: true, lang: 'en', tags: ['kids story', 'bedtime story', 'cartoon for kids', 'moral story', 'aisign'],
  colors: { bg: '0x1b2a3a', title: '0xFFD98A', sub: '0xB9D4E8' },
  playlist: { title: 'aisign Kids Stories', description: 'Original short stories for children, made with AI.' },
  system: 'You write gentle, ORIGINAL picture-book stories for children aged 3 to 8. Simple words, warm tone, one clear kind lesson. No existing characters, brands, celebrities or real people. Nothing scary, violent, sad without comfort, or unsafe to copy. Output strict JSON only.',
  async source(n) { return { topic: topic(n), ref: null }; },
  brief: (src, scenes) => `Write a narrated children's story in ${scenes} scenes (about ${Math.round(scenes * 20 / 60)} minutes) about ${src.topic}. Give the main animal a friendly invented name and keep the same characters and look in every scene. End with the lesson said kindly in one sentence.`,
  imageRules: 'Bright 2D anime-style cartoon background painting, cel shading, clean bold outlines, vivid cheerful colours, simple shapes, 16:9, no text, no letters, no watermark.',
  characterStyle: 'ORIGINAL character, bright 2D anime-style cartoon, cel shading, clean bold outlines, big friendly eyes, simple shapes, vivid colours; not resembling any existing cartoon character.',
  descriptionExtra: (p) => `Lesson: ${p.logline}`,
  disclosure: 'An original story by aisign.my.id. Script, pictures and voice were made with AI (synthetic media).',
  endLines: ['An original story · aisign.my.id', 'Pictures, voice and story made with AI'],
};
