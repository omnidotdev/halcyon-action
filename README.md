<div align="center">

  <h1 align="center">Halcyon Action</h1>

[Website](https://halcyon.omni.dev) | [Discord](https://discord.gg/omnidotdev) | [X](https://x.com/omnidotdev) | [Threads](https://www.threads.com/@omnidotdev)

</div>

Audit a site or a preview deployment with [Halcyon](https://halcyon.omni.dev) from a GitHub Actions workflow, and fail the job when the audit finds new serious issues.

The action starts an audit through Halcyon's CI API, waits for the verdict, writes a summary to the job, and sets outputs later steps can read. It runs on any runner (Linux, macOS, Windows) with no dependencies to install.

## Before you start

1. Create a workspace API key in Halcyon: open your workspace, then **API keys**. Owners and admins manage keys. Workspace API keys come with Pro (up to 3 keys) and Team or Enterprise (unlimited); the Free plan has none.
2. Save the key as a repository or organization secret, for example `HALCYON_API_KEY`. The key is shown once.
3. Optionally, save the site in Halcyon first. Naming it with `site` compares each check with the site's latest audit, so only issues the change introduced fail the job.

## Check a preview deployment

Run the check when a deployment reports success, against the URL it deployed to:

```yaml
name: Halcyon

on:
  deployment_status:

jobs:
  halcyon:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      - uses: omnidotdev/halcyon-action@v1
        with:
          api-key: ${{ secrets.HALCYON_API_KEY }}
          url: ${{ github.event.deployment_status.environment_url }}
          site: marketing-site
```

Or run it after a step in the same job that deploys the preview:

```yaml
jobs:
  preview:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - id: deploy
        run: ./scripts/deploy-preview.sh # prints url=<preview URL> to $GITHUB_OUTPUT
      - id: halcyon
        uses: omnidotdev/halcyon-action@v1
        with:
          api-key: ${{ secrets.HALCYON_API_KEY }}
          url: ${{ steps.deploy.outputs.url }}
          site: marketing-site
          max-pages: 20
      - if: always()
        run: echo "Halcyon verdict ${{ steps.halcyon.outputs.verdict }}, report ${{ steps.halcyon.outputs.report-url }}"
```

With `site` set, `url` may be any public host, such as a preview domain. Without `site`, the audit compares with nothing, so every serious finding counts.

## Inputs

| Input | Required | Default | Description |
| --- | --- | --- | --- |
| `api-key` | Yes | | A workspace API key (`hcy_...`). Pass it from a secret; the action masks it in the log |
| `url` | Unless `site` is set | The site's URL | URL to audit |
| `site` | No | | Slug of a saved Halcyon site, to compare with its latest audit |
| `fail-on` | No | `new-serious` | `new-serious` fails on critical or serious findings the baseline did not have; `any-serious` fails on any critical or serious finding; `never` only reports |
| `max-pages` | No | `10` | Most pages to crawl, capped by your plan |
| `timeout-minutes` | No | `20` | Minutes to wait for the verdict |
| `api-url` | No | `https://api.halcyon.omni.dev` | Halcyon API URL |

Ignored findings never fail a check.

## Outputs

| Output | Description |
| --- | --- |
| `audit-id` | ID of the audit |
| `verdict` | `pass`, `fail`, or `error` |
| `score` | Overall score from 0 to 100, empty when the audit was not scored |
| `new-serious` | Critical or serious findings that counted against the verdict |
| `report-url` | The audit's report in Halcyon |

## Verdicts and exit codes

| Verdict | Exit code | When |
| --- | --- | --- |
| `pass` | 0 | No blocking findings, or `fail-on: never` |
| `fail` | 1 | Blocking findings, listed in the job summary |
| `error` | 2 | The audit could not run, the audited URL failed to load, answered an error or redirected to another site (such as a sign-in page), most pages failed, the key was refused, or the verdict did not arrive within `timeout-minutes` |

A failed step fails the job. To report without blocking, set `fail-on: never`, or `continue-on-error: true` on the step.

## How it waits

- If Halcyon is starting up (HTTP 502, 503 or 504, or no connection), the action retries for up to two minutes
- If the workspace already has two CI audits queued or running, the action waits for the time Halcyon asks for, then starts the audit
- It checks the audit every 10 seconds, backing off to every 30

Each check counts toward your workspace's monthly audits.

## Development

```sh
bun install
bun test           # tests, with a mocked API
bun run check      # lint and format check
bun run typecheck
bun run build      # bundles src into dist/index.js
```

The action runs `dist/index.js`, which is committed. Run `bun run build` and commit the result with every source change; CI fails when it is out of date.

Releases go through Changesets: add a changeset with your change, and merging the "version packages" pull request tags the release and moves the major tag (`v1`).

## License

The code in this repository is licensed under Apache 2.0, &copy; [Omni LLC](https://omni.dev). See [LICENSE.md](LICENSE.md) for more information.
