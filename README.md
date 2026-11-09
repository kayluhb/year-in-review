# year-in-review

Your year on GitHub, Wrapped. `year-in-review` is a Claude Code plugin that turns your PRs, reviews and projects into a full-screen, scroll-through site, one big number per screen, ready to show your team.

## Wait, what is this?

Pulling numbers from GitHub is easy. Telling the story is harder: GitHub will happily credit you with a project you reviewed twice, and a PR series you closed looks a lot like a feature you shipped.

So this splits the work three ways:

- **A script does the counting.** PRs opened and merged, reviews, repos, your busiest day, and how many of your commits had an AI co-author. Same numbers every time.
- **Claude drafts the story.** It groups your PRs into projects and asks you about each one: keep it, rename it, hide it? Did you start it, or join it?
- **You approve every claim.** Nothing reaches the page unless you confirmed it. Outcome numbers ("590 people used it") only show up if you typed them in.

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

## Privacy, stated plainly

- Your fetched data and your site stay on disk in `~/year-in-review/`. The script talks only to GitHub, through your own `gh` login.
- PR titles, and whatever you tell Claude, go through your Claude Code session like any other conversation. So "nothing leaves your machine" would not be true, and we don't claim it.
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
