// A number in prose, with a unit if it has one: 40%, 2.8×, 1.2M, 3.2s.
const PROSE_NUMBER = /\d[\d,.]*(?:\s?[%×]|(?:x|k|m|s|ms)\b)?/gi;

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

const numbersIn = (text = '') =>
  (text.match(PROSE_NUMBER) ?? []).map((n) => n.replace(/[.,]$/, ''));

export function validateStory(story, prsFile) {
  const errors = [];
  const warnings = [];
  if (!story.name) errors.push('story.json needs a name');
  if (!Array.isArray(story.projects)) {
    errors.push('story.json needs a projects list');
    return { errors, warnings };
  }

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
  return { errors, warnings };
}
