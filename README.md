# OMP Notes

Read [Oh My Pi](https://omp.sh) advisor feedback above the relevant assistant reply in [BB](https://getbb.app). Each advisor gets a collapsed group. Open a group to read its notes in chronological order, with Markdown formatting. This does not add messages to your chat or start a reviewer.

![Collapsed review summaries](screenshots/previews.png)

## Setup

Use BB 0.52 or later with the `acp-omp` provider and OMP advisors enabled. This plugin uses experimental BB APIs.

```sh
bb plugin install omp-notes@bb-community
```

Open an OMP thread with recorded reviews. The machine running the thread must be connected and still have the session files. Older threads can also show notes. No companion plugin is required to read them.

![Read one advisor’s notes in order](screenshots/notes.png)

## Summaries

AI previews require [OMP Advisors](https://github.com/Ti-webdev/bb-plugin-omp-advisors#remote-macs) installed separately, Apple silicon Macs for the server and thread, and a model configured in OMP. Follow its remote setup instructions if the machines differ.

In **Settings → OMP Notes → Advisor summaries** choose:

- **Use each advisor’s model** (default): use the provider and model recorded for the latest note. A group spanning multiple providers is not sent automatically.
- **A specific model**: send all groups to that provider and model instead. The machine selector changes the catalog you browse, not where requests run. The model must be available on each thread machine.
- **Off**: make no new summary requests. A nonzero advisor preview setting can still show the original note text.

Opening a chat with visible collapsed groups can trigger billable requests, including for older replies. To avoid them, choose **Off** before opening a thread. The first note serves as a preview while a summary is pending or unavailable. Generated summaries can be inaccurate; expand the group to check the source.

![Select a summary model](screenshots/summaries.png)

## Data and limits

The thread machine reads `advise` calls from `__advisor*.jsonl` under the OMP sessions directory. Extracted notes, advisor and model identifiers and timing data go to BB. Matching uses session IDs, turn times and reply times. If logs are missing or clocks disagree, notes can be missing or appear beside a different reply.

For summaries, a separate tool-free OMP session sends the advisor name and up to 128 recent notes (16,000 characters total) to the chosen model. No full chat transcript is included. Note text can contain private information. Successful summaries are cached in BB per thread, model and input. Deleting a thread clears its saved summaries. Turning summaries off does not delete the cache or OMP logs.

## Development

With npm, Bun and the BB CLI installed, run `npm ci --ignore-scripts`, `bun check`, `npm test` and `bb plugin build` from this directory.

MIT. See [LICENSE](LICENSE).
