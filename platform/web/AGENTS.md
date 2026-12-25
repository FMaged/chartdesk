# Web

Hosts the shared app and server as Chartdesk, a web app on one address.

- `src/main.ts` is the program. `src/server.ts` owns the runtime, API, WebSocket
  and UI on one port, and releases all of them.
- `src/assets.ts` serves only built files and sets the page's security policy.
- `src/home-lock.ts` allows one server per home folder.
- `src/ui.tsx` opens the shared app; `src/first-visit.ts` prepares a new browser first.
- `src/onboarding/` is the sample content; read its README before changing it.
- `scripts/build.ts` creates `dist/` and fails if it names the original company.
  `tests/smoke.ts` runs it elsewhere. Files read at run time must be copied there.
- `scripts/install.sh` installs a release; `--rollback` goes back.
- `src/config.ts` is the only reader of the `CHARTDESK_*` settings. All are
  optional; a wrong value stops the start.
- The server has no login, so it listens only on this computer. Do not allow
  other addresses before a login exists.
- `src/access.ts` decides about every HTTP request and WebSocket before anything
  else reads it, API reads included. A later login belongs there.
- `src/credential-key.ts` owns the key that encrypts saved provider logins. The
  file is never replaced, and its content is never logged.
