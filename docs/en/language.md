# Language

English is the main language of Quarterdeck: code, commit messages, command line, API error messages and documentation. The documentation is also available in German.

## Web interface

The web app speaks **English** and **German**.

- On the first visit it follows the browser: a German browser gets German, every other browser gets English.
- You can switch on the sign-in page, in the web setup wizard and under **More → Language**.
- Signed in, a choice under **More → Language** is saved with your account and applies on all your devices. Before sign-in it is stored in this browser only (local storage). The page reloads when you switch.

## Messages from the server

E-mails, push messages and the daily digest are written by the server, so they do not follow the browser. The password reset e-mail uses your account language. Everything else uses the instance-wide `NOTIFICATION_LANGUAGE` (`en` by default, or `de`), see [configuration](configuration.md) and [notifications](notifications.md).

API error details are always English; the web app shows them as they are.

## Adding a text (for contributors)

Every text carries both languages where it is used:

```ts
t("Save", "Speichern")
```

`t` is in `apps/web/src/i18n.ts`. English comes first. Do not name a variable `t` in a file that uses it.
