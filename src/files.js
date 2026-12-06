// An error whose message is meant for the person running the command.
export class UserError extends Error {}

export async function readJson(fs, path, hint) {
  let text;
  try {
    text = await fs.readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT')
      throw new UserError(`Missing ${path}: ${hint}`);
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new UserError(`${path} is not valid JSON.`);
  }
}
