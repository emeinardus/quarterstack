# Push notifications

Quarterstack can send **push messages** to your browsers and phones, so a notification reaches you even when the app is closed. Push is a third channel next to *In the app* and *By e-mail* (see [Notifications](notifications.md)). It is **off by default**.

## Switch it on (instance owner)

Push needs a **VAPID key pair**: the server signs its messages with the private key, browsers get the public key.

- **With the wizard:** `qs setup` asks "Send push notifications to browsers?"; the browser wizard always switches it on. Nobody gets a message before allowing it on a device. Both create the keys and write `WEB_PUSH=on`, `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` into `quarterstack.env`.
- **By hand:** `qs vapid` prints the three lines. Put them into `quarterstack.env` or into your platform's variables (the private key is a secret; use `VAPID_PRIVATE_KEY_FILE` if you keep secrets in files).

Optional keys (see [Configuration](configuration.md)):

| Key | Meaning |
| --- | --- |
| `VAPID_SUBJECT` | Contact for the push services, `mailto:you@example.org` or an https address. Default: `QS_PUBLIC_URL`. |
| `WEB_PUSH_ENDPOINT_HOSTS` | Push services the server may send to. Default: Google (Chrome, Android), Mozilla (Firefox), Apple (Safari) and Microsoft (Edge). `*` allows any public https service, for example your own UnifiedPush server. |

Do not change the keys later: every device would have to subscribe again.

The browser only allows push on an **https** address (`localhost` counts). On iPhone and iPad, add Quarterstack to the Home Screen first.

## Switch it on (each person, each device)

*More → Notifications → Push on your devices → Switch on on this device.* The browser asks for permission once. Then pick under *Where to?* which categories you want as **push**; none is on by default. *Test message* sends a message to all your devices. Every device is listed and can be removed; a device you remove stops getting messages at once.

Up to 10 devices per person. A device the push service reports as gone, or that fails 10 times in a row, is removed by the server.

## What is sent

Title, a short text (200 characters) and the link of the notification, encrypted end to end between the server and the browser (RFC 8291) and signed with VAPID (RFC 8292). The push service of your browser (Google, Mozilla, Apple, Microsoft) carries the message but cannot read it; it does learn that *a* message went to *that* device and when. If that is too much, keep push off. A message waits at most 24 hours for a device that is offline.

## Safety

- **The server only sends where it is allowed to.** A device registers its own address, so without a check anybody could make the server send requests to arbitrary addresses. Addresses must be https, without credentials, a public host name (no IP address, `localhost`, `.local`, `.internal`) and belong to an allowed push service. Even with `*`, private names are refused.
- The address of a device and its keys are **never shown again**, not even to you; the list shows a label (such as "Firefox on Linux") and a short fingerprint so your browser can find its own entry.
- Messages contain only `http` and `https` links; anything else is dropped.
- `VAPID_PRIVATE_KEY` is a secret: never in the app, in the API or in the log. The public key is handed to browsers, as intended.
- Signing out ends push on this device, and so does somebody else signing in there. When a session merely expires, push goes on until then.
- Switching off push in the app (or `WEB_PUSH=off`) stops all sending; stored devices stay until you remove them.

## Not included

- No sound or badge counter settings; the browser's own settings apply.
- No retry queue: a message that the push service refuses is not sent again (only counted as a failure of that device).
- No push log like the e-mail log.

## API

See [API](api.md), the rows starting with `/notifications/push`.
