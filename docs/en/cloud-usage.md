# Cloud usage

Quarterdeck can show how much of their quotas your cloud accounts use. **No provider is built into the core.** Every provider is a plugin that implements the `UsageProvider` interface (`packages/core/src/ports/usage.ts`):

| Part | Meaning |
| --- | --- |
| `id`, `displayName` | e.g. `vercel`, “Vercel” |
| `fields` | what the user enters when adding an account (marked `secret` are stored encrypted) |
| `test(credentials)` | checks access, detects the plan |
| `fetchUsage(credentials, period)` | returns metrics: key, label, unit, value, optional limit and breakdown, `approximate` |

Plugins register in a `UsageProviderRegistry`. Warnings fire at 80 % and 95 % of a limit, the same for every provider.

Status: the interface works; plugins (e.g. Vercel, Neon, Cloudflare, AWS) and the screen are planned. Writing your own plugin: implement the interface and register it.
