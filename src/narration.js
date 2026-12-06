import { numbersIn } from './story.js';

export const STYLES = {
  trailer: { voice: 'am_michael', speed: 1.2, pause: 200 },
  plain: { voice: 'af_heart', speed: 1.0, pause: 0 },
};

const VOICE = /^[ab][fm]_[a-z]+$/;
const LONG_WORDS = 30;
const NUMBER_WORD =
  /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|million)\b/i;

const ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};
const decode = (text) =>
  text.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e]);

// Slide id → the slide's visible text. Ids that appear twice are kept on
// the map's `duplicates` list, so checkNarration can report them.
export function slideTexts(html) {
  const texts = new Map();
  texts.duplicates = [];
  const sections = html.matchAll(
    /<section[^>]*data-slide="([^"]*)"[^>]*>([\s\S]*?)<\/section>/g,
  );
  for (const [, rawId, body] of sections) {
    const id = decode(rawId);
    if (texts.has(id)) texts.duplicates.push(id);
    const text = decode(body.replace(/<[^>]*>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    texts.set(id, text);
  }
  return texts;
}

// "$5,120" and "5120" are the same number, and so are "64%" and "64".
const normal = (number) => number.toLowerCase().replace(/[$,%]/g, '');

export function checkNarration(narration, texts, overrides = {}) {
  const errors = [];
  const warnings = [];
  const style = overrides.style ?? narration?.style ?? 'trailer';
  const known = STYLES[style];
  if (narration?.confirmed !== true)
    errors.push(
      'narration.json needs "confirmed": true after the person approves the script',
    );
  if (!known) errors.push(`Unknown style "${style}". Use trailer or plain.`);
  const voice = overrides.voice ?? narration?.voice ?? known?.voice;
  if (voice !== undefined && !VOICE.test(voice))
    errors.push(
      `Unknown voice "${voice}". Use a Kokoro voice like am_michael or af_heart.`,
    );
  for (const id of texts.duplicates ?? [])
    errors.push(`Two slides share the id "${id}". Rename one project.`);

  const lines = new Map();
  for (const [id, line] of Object.entries(narration?.lines ?? {})) {
    if (!texts.has(id)) {
      errors.push(`No slide "${id}". Slides: ${[...texts.keys()].join(', ')}`);
      continue;
    }
    const onSlide = new Set(numbersIn(texts.get(id)).map(normal));
    for (const number of numbersIn(line))
      if (!onSlide.has(normal(number)))
        errors.push(`${id}: ${number} is not on that slide`);
    const words = line.split(/\s+/).filter(Boolean).length;
    if (words > LONG_WORDS)
      warnings.push(
        `${id}: a long line (${words} words). The slide will stay up a while.`,
      );
    const spelled = line.match(NUMBER_WORD);
    if (spelled)
      warnings.push(
        `${id}: "${spelled[1]}" is a number in words, so it can't be checked. Write it as digits.`,
      );
    lines.set(id, line);
  }
  return {
    errors,
    warnings,
    style,
    voice,
    speed: known?.speed,
    pause: known?.pause,
    lines,
  };
}
