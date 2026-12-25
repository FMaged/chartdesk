# Web

Hosts the shared app and server as Chartdesk, a normal web app on one address.

- `src/main.ts` is the program: network defaults and signals. `src/server.ts`
  owns the runtime, API, WebSocket and UI on one port, and releases all of them.
- `src/assets.ts` serves only built files. A missing file or API call never becomes
  the start page. It also sets the page's security policy.
- `src/home-lock.ts` allows one server per home folder.
- `src/ui.tsx` opens the shared app; `src/first-visit.ts` prepares a new browser first.
- `src/onboarding/` is the sample content; read its README before changing it.
- `src/config.ts` is the only reader of the `CHARTDESK_*` settings. All are
  optional; a wrong value stops the start with a message that names the setting.
- The server has no login, so it listens only on this computer. Do not allow
  other addresses before a login exists.
- `src/access.ts` decides about every HTTP request and WebSocket before anything
  else reads it, API reads included. A later login belongs there.
- `src/credential-key.ts` owns the key that encrypts saved provider logins. The
  file is private to its user, is never replaced, and its content is never logged.
