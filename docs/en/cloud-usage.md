# Cloud usage

Quarterstack shows how much of their quotas your cloud accounts use and warns you at 80 % and 95 %. **No vendor is built into the core.** Every account works through a *provider plugin*, and you add accounts for whatever you use: a hosting company, a database service, an object store, a self-run server.

## In the web app

*More → Cloud usage*. Add an account: choose a provider plugin, give the account a name, an optional **area** (your own groups; accounts are grouped by them), the plugin's fields, and the day the billing period starts. Quarterstack **checks the connection before saving**. Each account shows its numbers as bars (yellow from 80 %, red from 95 %), the time of the last fetch, and, if the last fetch failed, why. A failed fetch keeps the last good numbers.

You can set **your own limit** per number (it wins over the limit a provider reports), pause an account, refresh it now, or remove it (the stored credentials are deleted with it).

## Credentials

Credentials are stored **encrypted** (AES-256-GCM with `ENCRYPTION_KEY`). They never leave the server: the API returns only whether a secret is set. Changing a field re-checks the connection. When the server in an address changes, the secrets have to be entered again, so a stored key can never be sent somewhere else. Error messages mask credential values.

## Built-in provider plugins

| Plugin | For | How it works |
| --- | --- | --- |
| **JSON endpoint** (`http-json`) | any service with a JSON API | Address, optional header (name and secret value, e.g. `Authorization: Bearer …`) and a list of numbers to read: `key \| label \| unit \| path \| limit`. A path looks like `data.usage.bandwidth` or `items[0].used`. |
| **Manual** (`manual`) | services without an API | You enter the numbers: `key \| label \| unit \| value \| limit`. Edit the account to update them. Marked as estimates. |

| **Vercel** (`vercel`) | Vercel teams | Access token and team ID or slug. Cost (with a breakdown by project) and consumption per service from the billing charges. Vercel only provides these on plans with billing data. |
| **Neon** (`neon`) | Neon projects | API key and project IDs. Compute hours, storage and data transfer of Neon's current billing period (Neon's period, not the day set here). Works on the free plan; Neon calls the figures approximate. |
| **Cloudflare Workers** (`cloudflare-workers`) | Workers | API token (Account Analytics: read) and account ID. Requests, errors and subrequests. |

The three vendor plugins are optional, nothing is preselected. They are tested against stand-ins built from the vendors' documentation, **not yet against real accounts**. There is no ready-made plugin for AWS or Azure (their signed requests need a plugin of your own).

The JSON endpoint plugin calls the address with GET, never follows redirects (so a key in a header can never go to another address), reads at most 1 MB, and refuses private and local addresses and unusual ports unless `USAGE_ALLOW_PRIVATE_HOSTS=true`. Header names that change how a request is framed (`Host`, `Content-Length`, …) are refused.

## Warnings

When a number reaches **80 %** or **95 %** of its limit, you get a notification (category *Cloud usage*; in the inbox, by e-mail if you switch it on). Each level is sent **once per billing period**.

## When numbers are fetched

Every `USAGE_SYNC_INTERVAL` minutes (default 60) per account. With `SCHEDULER=internal` the server checks every minute. On platforms without a long-running process, a cron calls `GET` or `POST /api/v1/internal/usage/run` with `Authorization: Bearer <CRON_SECRET>`; it answers `{checked, synced, failed}` and fetches only accounts that are due.

## Writing your own plugin

A plugin implements `UsageProvider` (`packages/core/src/ports/usage.ts`):

| Part | Meaning |
| --- | --- |
| `id`, `displayName` | e.g. `my-hoster`, "My hoster" (id: lowercase letters, digits, hyphens) |
| `fields` | what a person enters (`secret: true` fields are stored encrypted; `multiline: true` shows a text box; `destination: true` marks a plain field that decides where the secrets are sent, such as a host name: changing it asks for them again, http(s) addresses always do) |
| `test(credentials)` | checks access, returns `{ok: true, accountLabel?, plan?}` or `{ok: false, error}` |
| `fetchUsage(credentials, period)` | returns `{approximate, plan?, metrics: [{key, label, unit, value, limit?, breakdown?}]}` for the billing period |

Put the plugin in an npm package or a file that exports `usageProviders` (an array) or a default export, and list it in `QS_PLUGINS` (package names or absolute file paths, comma separated). **A plugin is code that runs on your server with access to the credentials of its accounts: install only plugins you trust.** A plugin that cannot be loaded stops the start, so a typo does not go unnoticed. Provider output is checked: only finite numbers and short texts are kept; calls time out after 20 seconds.

```js
// /opt/qs/my-hoster.mjs
export const usageProviders = [{
  id: "my-hoster",
  displayName: "My hoster",
  fields: [{ key: "token", label: "API token", secret: true, required: true }],
  async test({ token }) { /* call the API */ return { ok: true, accountLabel: "acme" }; },
  async fetchUsage({ token }, period) {
    return { approximate: false, metrics: [{ key: "traffic", label: "Traffic", unit: "GB", value: 120, limit: 1000 }] };
  },
}];
```

`QS_PLUGINS=/opt/qs/my-hoster.mjs`

## Status

Works: accounts, encrypted credentials, the built-in plugins, plugin loading, warnings, areas, the screen. Other vendors: use the JSON endpoint plugin or write one.
