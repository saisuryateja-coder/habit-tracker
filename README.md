# Six Months

A habit tracker that runs entirely in the browser: tick habits each day, then read them back by week, by month and over the whole plan.

This repository holds only the app. Habits and progress are stored as `data.json` in a separate private repository, read and saved through the GitHub API with a fine-grained access key that stays in your browser.

- `js/core.js`: dates, scoring, streaks and merging
- `js/store.js`: saving to the browser and to GitHub
- `js/app.js`: the interface

There is no build step. The font is Archivo, under the SIL Open Font License (`fonts/OFL.txt`).
