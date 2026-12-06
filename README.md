# year-in-review

Your year on GitHub, Wrapped. `year-in-review` is a Claude Code plugin that turns your PRs, reviews and projects into a full-screen, scroll-through site, one big number per screen, ready to show your team.

![Three slides: the cover, PRs merged per month, and a project slide](docs/slides.png)

## What's in it

One slide per screen, in this order:

- **Cover:** your name, the year and your merged PR count.
- **Volume:** PRs merged and opened, reviews, repos, and your busiest day.
- **Per month:** a bar chart with the peak month called out.
- **New systems:** the projects you started this year.
- **Projects:** one slide per project you feature, with its numbers, what it is, and highlights.
- **How I work:** the share of your commits co-written with an AI agent, if any.
- **Sign-off:** your name and an optional closing line.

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

You need [Node 22+](https://nodejs.org) and the [GitHub CLI](https://cli.github.com), logged in with `gh auth login`.

## Use

```
/year-in-review
/year-in-review 2025
/year-in-review 2026, just my work in the acme org
```

Fetching takes a few minutes for a heavy GitHub user. Then Claude walks you through your projects, and builds `~/year-in-review/<year>/index.html`. Open it in a browser. Ask Claude for changes and it rebuilds.

The script also runs on its own:

```
node bin/year-in-review.js fetch --year 2026 --org acme
node bin/year-in-review.js build --year 2026
```

Both take `--out DIR` to keep the files somewhere other than `~/year-in-review/<year>/`.

## When something goes wrong

- **"needs the GitHub CLI" or "Run `gh auth login` first":** install the [GitHub CLI](https://cli.github.com) and log in, then try again.
- **"Org … is blocked by SSO":** your organization uses single sign-on, and your `gh` login isn't authorized for it yet. Authorize it for that org, then fetch again. Until then, work in that org is left out of the counts.
- **A number on the page looks wrong:** fetch again for fresh data, or ask Claude to change `story.json` and rebuild. Every project and outcome number on the page comes from there.

## Privacy, stated plainly

- Your fetched data and your site stay on disk in `~/year-in-review/`. The script talks only to GitHub, through your own `gh` login.
- PR titles, whatever you tell Claude, and anything Claude reads with your other tools (an issue tracker, say) go through your Claude Code session like any other conversation. So "nothing leaves your machine" would not be true, and we don't claim it.
- The site makes no network requests when you open it. Even the fonts are built in.
- The site names the projects you confirm, including private repos. Read it before you share it.

## Development

```
npm install
npm test
npm run check
```

## License

MIT
