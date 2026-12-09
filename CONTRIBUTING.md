# Contributing to DistroPicker

Thanks for helping out! This file explains how to build, test, and send changes.

## What this project is

DistroPicker is a quiz that recommends a Linux distro based on your hardware, GPU, and experience level — plus an install guide, a distro wiki, and a community leaderboard. It is a single static `index.html` (HTML, CSS, and vanilla JS); there is no build step and nothing to install. Sign-in, votes and comments load Supabase from a CDN, so they need a network connection; the rest works offline.

## Build and test

There is no build step — the site is plain HTML/CSS/JS. PRs into `dev`/`main` run the node tests in CI (`.github/workflows/tests.yml`). To check your changes locally:

```bash
# Run the tests (Node built-ins only)
node --test tests/*.test.js

# Serve the site locally, then open http://localhost:8000
python3 -m http.server

# Syntax-check: copy each inline JavaScript <script> in index.html into its own
# file and check every file (skip the type="application/ld+json" block: it is JSON, not JS)
node --check script1.js
node --check script2.js
```

The quiz, Explore, and Wiki can also just be checked by opening `index.html` in a browser. A local server (like the one above) is needed for passkey sign-in.

## Branches

- `dev` is the default branch. Branch from `dev` and open your PRs into `dev`.
- `main` is prod: merging into it deploys the site. A release is a PR from `dev` into `main`. Don't open other PRs into `main`.

## Commits

Keep commits and PRs small and focused. In the PR description, say what changed and why.

AI-assisted PRs are welcome. Just say so in the PR description (which tool or model you used).

## Reporting bugs

Open a GitHub issue at https://github.com/SusieeTheLinuxUser/distro-picker/issues with:

- steps to reproduce,
- what you expected,
- what happened instead,
- your distro and version.

Security problems: open an issue without exploit details, or say in the issue that it is a security problem and wait to be contacted.

## License

Contributions are under the repo's license — MIT, see [LICENSE](LICENSE).
