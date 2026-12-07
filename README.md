# year-in-review

Your year on GitHub, Wrapped. `year-in-review` is a Claude Code plugin that turns your PRs, reviews and projects into a full-screen, scroll-through site, one big number per screen, ready to show your team.

![Three slides: the cover, PRs merged per month, and a project slide](docs/slides.png)

## What's in it

One slide per screen, in this order:

- **Cover:** your name, the year and your merged PR count.
- **Volume:** PRs merged and opened, reviews, repos, and your busiest day.
- **Per month:** a bar chart with the peak month called out.
- **When I ship:** the hour you open the most PRs, with a night-owl or early-bird label if it fits, weekend PRs, and how much happens outside 9 to 6.
- **Longest streak:** your longest run of weekdays in a row with a PR.
- **Time to merge:** your median, plus your fastest merge and your longest-open PR.
- **The code:** lines added and deleted (and a call-out if you deleted more than you wrote), your biggest and smallest PR, and your top languages.
- **Word of the year:** the word your PR titles start with most.
- **New systems:** the projects you started this year.
- **Projects:** one slide per project you feature, with its numbers, what it is, and highlights.
- **How I work:** the share of your commits co-written with an AI agent, if any.
- **Bookends:** your first and last PR of the year.
- **Sign-off:** your name and an optional closing line.

Slides without enough data to say anything skip themselves, and you can leave out any slide but the cover and sign-off. Big numbers count up as you scroll.

## Wait, what is this?

Pulling numbers from GitHub is easy. Telling the story is harder: GitHub will happily credit you with a project you reviewed twice, and a PR series you closed looks a lot like a feature you shipped.

So this splits the work three ways:

- **A script does the counting.** PRs opened and merged, reviews, repos, your busiest day, and how many of your commits had an AI co-author. Same numbers every time.
- **Claude drafts the story.** It groups your PRs into projects and asks you about each one: keep it, rename it, hide it? Did you start it, or join it?
- **You approve every claim.** Nothing reaches the page unless you confirmed it. Outcome numbers ("590 people used it") only show up if you gave them: typed in, pasted, or shown in a screenshot of your own dashboard.

## Install

In Claude Code:

```
/plugin marketplace add kayluhb/year-in-review
/plugin install year-in-review@year-in-review
```

You need [Node 22.4+](https://nodejs.org) and the [GitHub CLI](https://cli.github.com), logged in with `gh auth login`.

## Use

```
/year-in-review
/year-in-review 2025
/year-in-review 2026, just my work in the acme org
```

Fetching takes a few minutes for a heavy GitHub user. Times of day use your computer's timezone; to use another, fetch with `TZ` set, like `TZ=America/Chicago`. Then Claude walks you through your projects, and builds `~/year-in-review/<year>/index.html`. Open it in a browser. Ask Claude for changes and it rebuilds.

The script also runs on its own:

```
node bin/year-in-review.js fetch --year 2026 --org acme
node bin/year-in-review.js build --year 2026
```

Both take `--out DIR` to keep the files somewhere other than `~/year-in-review/<year>/`.

## Video

Once the site is built, Claude can turn it into short videos with a voiceover: the same slides, animated, one after another.

- `video-vertical.mp4` (1080×1920) for phones and stories
- `video-square.mp4` (1080×1080) for feeds and chat
- `video-wide.mp4` (1920×1080) for meetings and screens

Claude writes the script, one line per slide, in a style you pick: `trailer` (dramatic, with pauses) or `plain` (calm, for a meeting). The script may only use numbers that are on the slide it's spoken over, and you approve it before anything is recorded. It's saved as `narration.json` next to `story.json`.

The voice is [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), an open voice model that runs on your machine. It needs a one-time setup, about 750 MB, which Claude asks before running:

```
node bin/year-in-review.js voice-setup
node bin/year-in-review.js video --year 2026
node bin/year-in-review.js video --year 2026 --formats vertical --style plain --voice af_heart
node bin/year-in-review.js video --year 2026 --silent
```

You need [Google Chrome](https://www.google.com/chrome/) or Chromium and [ffmpeg](https://ffmpeg.org) (`brew install ffmpeg` on macOS). `--silent` makes the videos without a voice, so it skips the setup. Voices are Kokoro's own stock voices; none imitates a real person.

## When something goes wrong

- **"needs the GitHub CLI" or "Run `gh auth login` first":** install the [GitHub CLI](https://cli.github.com) and log in, then try again.
- **"Org … is blocked by SSO":** your organization uses single sign-on, and your `gh` login isn't authorized for it yet. Authorize it for that org, then fetch again. Until then, work in that org is left out of the counts.
- **"needs ffmpeg" or "needs Google Chrome or Chromium":** install it. If Chrome is somewhere unusual, set `CHROME_PATH` to it.
- **"Run `year-in-review voice-setup` first":** the voice isn't installed yet. Run it once, or make a silent video with `--silent`.
- **A `Check:` line about a slide that doesn't fit:** the slide has too much text to read in that format. Shorten its summary or highlights in `story.json`.
- **A number on the page looks wrong:** fetch again for fresh data, or ask Claude to change `story.json` and rebuild. Every project and outcome number on the page comes from there.

## Privacy, stated plainly

- Your fetched data and your site stay on disk in `~/year-in-review/`. The script talks only to GitHub, through your own `gh` login.
- PR titles, whatever you tell Claude, and anything Claude reads with your other tools (an issue tracker, say) go through your Claude Code session like any other conversation. So "nothing leaves your machine" would not be true, and we don't claim it.
- The site makes no network requests when you open it. Even the fonts are built in.
- `voice-setup` downloads the voice once from npm and Hugging Face. After that, the voice runs on your machine: your script isn't sent anywhere to be spoken.
- The site names the projects you confirm, including private repos. Read it before you share it.
- The site also shows six PR titles (first, last, fastest, longest open, biggest and smallest) and when you tend to work. You can hide any of those slides.

## Development

```
npm install
npm test
npm run check
```

## License

MIT. The video voice is [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad, through [kokoro-js](https://www.npmjs.com/package/kokoro-js), both Apache 2.0. They're downloaded by `voice-setup`, not bundled.
