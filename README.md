# SeebawayhGPT desktop (Mac + Windows)

Download: **https://app.seebawayhgpt.io/download**

A desktop window around https://app.seebawayhgpt.io, so every improvement to
Seebawayh reaches the app at once.

- Seebawayh's pages, Google sign-in and Polar checkout open in the window;
  other links open in your default browser.
- Remembers its size and position; one copy at a time; on the Mac it keeps
  running in the Dock when the window is closed.
- Microphone, camera, clipboard and notifications only for seebawayhgpt.io.
- Bilingual offline screen that reloads by itself when the connection returns.
- Menus in Arabic or English, following the system language.

Development: `npm install && npm start`.
Release: bump `version` in `package.json` and push to `main` (or run the
**Build and release** workflow). Files keep fixed names so the website's
`/releases/latest/download/<file>` links always point to the newest build.
