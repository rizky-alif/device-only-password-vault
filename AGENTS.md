<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Vitest aliases `virtual:pwa-register` to `src/test/pwa-register-stub.ts` — the offline plugin is not loaded in tests, so its virtual module would otherwise fail to resolve.
- The offline worker must be written to the actual client output directory (VitePWA `outDir` + `globDirectory`): `dist/client` inside the Lovable sandbox, `.output/public` in every other build — the Lovable config pins nitro's publicDir to `dist/client` only in the sandbox, so hard-coding it makes non-sandbox builds precache nothing and write `sw.js` where it is never served. It must precache `/` with a per-build revision (the server-rendered app has no `index.html` to precache) and use it as the navigation fallback. Registration failures must be surfaced, never swallowed.
- Quick unlock (PIN / biometrics) lives only in the separate IndexedDB `quick` store, wraps the existing DEK with a PIN- or PRF-derived key sealed by a non-extractable device key, and is cleared on restore/wipe — backups must never contain it and the Master Password stays the recovery key.
- Biometric unlock requires the WebAuthn PRF extension; without PRF it is not offered, because a plain assertion yields no secret that can protect the key offline.
- Failed PIN attempts are recorded before the PIN is checked, so closing the app mid-check cannot grant extra tries.
- Account entry auto-save ("auto-save pintar", `src/lib/vault/autosave.ts`) only runs when name and password are both non-empty, debounces ~1s, creates once then updates the same id, and always saves through the encrypted vault store — a plaintext draft must never be persisted to localStorage/IndexedDB/logs. Clearing name/password never deletes the saved entry. Master Password and PIN changes stay manual-confirmation only, never auto-saved.
- Backup protection: last-backup time + changed-since-backup flag are non-secret metadata in their own IndexedDB `meta` record (`backup-state`, `src/lib/vault/backup.ts`) — never inside the exported backup file, cleared on restore/wipe (restore re-seeds it from the file's exportedAt). Last-backup is marked only after share/download actually completes; a cancelled share sheet never marks it and never downloads. Backup export must never dead-end on a share rejection: the shared file is named `.txt` and typed `text/plain` — the extension must match a shareable MIME type, because Chrome Android's share allowlist rejects `.json` files both as `application/json` (NotAllowedError "Permission denied" despite `canShare()`) and as `.json`-named `text/plain` (share sheet never appears, silent download fallback); the download fallback keeps the `.json` name, the payload is byte-identical either way, and restore/import must accept both `.json` and `.txt` backups (`BACKUP_FILE_ACCEPT`), the encrypted backup is prepared eagerly in memory on content change so the tap reaches `navigator.share` with user activation fresh, and any non-cancel share failure falls back to a download. Persistent storage only guards against automatic eviction, NOT manual clearing of Chrome site data — UI copy must keep saying so, and the backup reminder stays until a backup completes (never / changed / >30 days).
- PWA updates must reach the installed app without reinstalling or clearing site data (clearing data deletes the vault): `src/lib/pwa.ts` registers `/sw.js` directly with `updateViaCache: "none"` (virtual:pwa-register cannot pass it, and HTTP-cached update checks left the installed app on an old version for hours after a publish), calls `registration.update()` on load, on return to foreground, and hourly, and reloads exactly once when a new worker takes control of an already-controlled page — never on first install, never in a loop.
- Browser password managers must never prompt inside the vault (no Chrome "Save password?" / autofill): every credential field goes through `PasswordInput`/`noAutofillProps` in `src/components/vault/shared.tsx` (autoComplete="new-password" — "off" is ignored by Chrome for passwords — plus data-lpignore/data-1p-ignore/data-bwignore and a non-semantic name, forced after caller props with no opt-out), credential screens are never a <form> with a submit button (username/email + password + submit is the login-form shape Chrome latches onto; use a div + type="button" + Enter handler), and account username/email/URL fields use autoComplete="off" + ignore attributes with type="text" + inputMode instead of type="email"/"url". Credential inputs must not use type="password" where CSS masking works: `PasswordInput` renders type="text" masked with `-webkit-text-security: disc` (eye toggle switches it to `none`), because password managers key save/update prompts on type="password" and Chrome still offered "Perbarui sandi?" on 2026-12-12 once a credential for this origin existed in Google Password Manager, despite all the attributes above; only where `-webkit-text-security` is unsupported (feature-detected via `CSS.supports`, e.g. Firefox) may it fall back to type="password" + autoComplete="new-password", since visible plaintext would be worse.
