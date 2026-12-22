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
export default {
  key: 'aisign', prefix: 'AS', bucket: 'aisign-film', site: 'https://aisign.my.id', label: 'aisign.my.id',
  cartoon: true, scenes: 16, pace: 1.12, voice: 'voices/en_US-lessac-high.onnx',
  category: '1', madeForKids: true, lang: 'en', tags: ['kids story', 'bedtime story', 'cartoon for kids', 'moral story', 'aisign'],
  colors: { bg: '0x1b2a3a', title: '0xFFD98A', sub: '0xB9D4E8' },
  playlist: { title: 'aisign Kids Stories', description: 'Original short stories for children, made with AI.' },
  system: 'You write gentle, ORIGINAL picture-book stories for children aged 3 to 8. Simple words, warm tone, one clear kind lesson. No existing characters, brands, celebrities or real people. Nothing scary, violent, sad without comfort, or unsafe to copy. Output strict JSON only.',
  async source(n) { const t = THEMES[n % THEMES.length]; return { topic: t, ref: null }; },
  brief: (src, scenes) => `Write a narrated children's story in ${scenes} scenes (about ${Math.round(scenes * 20 / 60)} minutes) about ${src.topic}. Give the main animal a friendly invented name and keep the same characters and look in every scene. End with the lesson said kindly in one sentence.`,
  imageRules: 'Bright 2D anime-style cartoon background painting, cel shading, clean bold outlines, vivid cheerful colours, simple shapes, 16:9, no text, no letters, no watermark.',
  characterStyle: 'ORIGINAL character, bright 2D anime-style cartoon, cel shading, clean bold outlines, big friendly eyes, simple shapes, vivid colours; not resembling any existing cartoon character.',
  descriptionExtra: (p) => `Lesson: ${p.logline}`,
  disclosure: 'An original story by aisign.my.id. Script, pictures and voice were made with AI (synthetic media).',
  endLines: ['An original story · aisign.my.id', 'Pictures, voice and story made with AI'],
};
