# Mischief's Gaming Blog

A Jekyll blog hosted on GitHub Pages at https://mikeymischief.github.io.

## About the blog
- Magic: The Gathering focused — primarily cube drafts and Commander
- Author: mikey (mikeymischief)
- Theme: `pages-themes/slate@v0.2.0`

## Post structure
Posts live in `_posts/` and are named `YYYY-MM-DD-slug.md`.

### Frontmatter template
```yaml
---
published: true
layout: post
title: Post Title Here
author: mikey
date: YYYY-MM-DD HH:MM:SS -0800
comments: true
excerpt_separator: <!--more-->
categories: mtg cube
---
```

- Set `published: false` while drafting
- Common category combos: `mtg cube`, `mtg cube primer`, `mtg commander`
- The `<!--more-->` tag splits the preview from the full post

### Images
Card images are stored in `/images/mtg/` and referenced like:
```html
<img src="/images/mtg/set-num-card-name.jpg" alt="Card Name" width="200"/>
```

## Working rules
- Change only what was asked. Edit files in place; never replace a whole file with an older or rewritten copy.
- Before editing, make sure you have the latest version, so earlier fixes aren't undone.
- When mikey settles a new preference, add it to this file.

## Decisions (don't undo these)

### All sections
- Each section's navbar links only to its own pages.
- Refer to player pictures as "avatars", not "photos".

### OPTCG page (`optcg/index.html`)
- Title is "One Piece TCG".
- Subtitle is "Game night brackets, standings and records for the One Piece Card Game".
- Keep the Flame-Flame Fruit background (`/images/bg/optcg-devil-fruit.webp`) with a solid panel behind the content on wide screens.
- Say "No top 8", never "Seeding only" — sometimes the winner is decided by record.
- Say "Ended early" only when a tournament ended with no winner.
- Lobby order: current information first, then "Last tournament", then "Most wins".
- Avatar library lives in `images/optcg/avatars/`: choices in the avatar picker (site and Scriptable app), next to uploading your own. Files are being renamed to character names.
- Avatars are stored in the database (`players.photo`, a small square image); picking from the library saves a copy there, the same as an upload. Keep it that way: the site, the Scriptable app and the widget all read avatars from the database.

## Git workflow
- Desktop (local) sessions: leave changes uncommitted — mikey commits and pushes.
- Cloud sessions: commit to a separate branch, and push that branch only if mikey asks. Never push to `master`.
- Before switching between desktop and cloud: commit and push, then pull on the other side.

## Useful scripts
- `./new-post.sh` — scaffold a new post with correct filename and frontmatter
