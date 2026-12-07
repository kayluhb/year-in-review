// A number in prose, with a unit if it has one: 40%, 2.8×, 1.2M, 3.2s.
// Digits that are part of a name (D1, v7, H1, OAuth2) are not claims.
const PROSE_NUMBER =
  /(?<![\p{L}\d.,])\d[\d,.]*(?:\s?[%×]|(?:x|k|m|s|ms)\b)?/giu;

export const HIDEABLE_SLIDES = [
  'volume',
  'per-month',
  'rhythm',
  'streak',
  'speed',
  'code',
  'verb',
  'new-systems',
  'how-i-work',
  'bookends',
];

const byId = (prsFile) => new Map(prsFile.prs.map((pr) => [pr.id, pr]));

export function projectStats(project, prsFile) {
  const prs = byId(prsFile);
  const dates = project.prs
    .map((id) => prs.get(id))
    .filter((pr) => pr?.state === 'merged')
    .map((pr) => pr.createdAt)
    .sort();
  return {
    merged: dates.length,
    firstAt: dates[0] ?? null,
    lastAt: dates.at(-1) ?? null,
  };
}

export const numbersIn = (text = '') =>
  (text.match(PROSE_NUMBER) ?? []).map((n) => n.replace(/[.,]$/, ''));

const isObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Shape errors for one project, so the checks below can trust its lists.
function shapeErrors(project, index) {
  if (!isObject(project)) return [`Project ${index + 1} must be an object`];
  return ['prs', 'impact', 'highlights']
    .filter((key) =>
      key === 'prs'
        ? !Array.isArray(project.prs)
        : key in project && !Array.isArray(project[key]),
    )
    .map((key) =>
      key === 'prs'
        ? `Project "${project.name}": needs a prs list`
        : `Project "${project.name}": ${key} must be a list`,
    );
}

export function validateStory(story, prsFile) {
  const errors = [];
  const warnings = [];
  if (!isObject(story)) {
    return { errors: ['story.json must be a JSON object'], warnings };
  }
  if (!story.name) errors.push('story.json needs a name');
  if ('closing' in story && typeof story.closing !== 'string')
    errors.push('closing must be a string');
  if ('hide' in story) {
    if (!Array.isArray(story.hide))
      errors.push('hide must be a list of slide ids');
    else
      for (const id of story.hide)
        if (!HIDEABLE_SLIDES.includes(id))
          errors.push(
            `hide: "${id}" can't be hidden. Slides you can hide: ${HIDEABLE_SLIDES.join(', ')}`,
          );
  }
  if (!Array.isArray(story.projects)) {
    errors.push('story.json needs a projects list');
    return { errors, warnings };
  }
  const shape = story.projects.flatMap(shapeErrors);
  if (shape.length) return { errors: [...errors, ...shape], warnings };

  const prs = byId(prsFile);
  const owner = new Map();
  for (const project of story.projects) {
    const fail = (message) =>
      errors.push(`Project "${project.name}": ${message}`);
    if (project.confirmed !== true)
      fail('not confirmed by the person (confirmed: true)');
    for (const id of project.prs ?? []) {
      if (!prs.has(id)) fail(`PR ${id} is not in prs.json`);
      else if (owner.has(id)) fail(`PR ${id} is also in "${owner.get(id)}"`);
      else owner.set(id, project.name);
    }
    if (
      projectStats(project, prsFile).merged === 0 &&
      (project.prs ?? []).every((id) => prs.has(id))
    )
      fail('has no merged PRs');
    for (const impact of project.impact ?? []) {
      if (impact.source !== 'person')
        fail(`impact ${impact.value} needs source "person"`);
      if (!impact.label) fail(`impact ${impact.value} needs a label`);
    }

    for (const text of numbersIn(project.summary))
      warnings.push({ where: `${project.name} summary`, text });
    for (const highlight of project.highlights ?? [])
      for (const text of numbersIn(highlight.text))
        warnings.push({ where: `${project.name}: ${highlight.title}`, text });
  }
  const closing = typeof story.closing === 'string' ? story.closing : '';
  for (const text of numbersIn(closing))
    warnings.push({ where: 'closing', text });
  return { errors, warnings };
}
