# Anonymous Install Ping API Contract

XOLEN sends an optional, opt-out anonymous ping to `VITE_UPDATE_PING_URL` (for example `https://feedback.jihadhosain.xyz/api/install-ping`) once every 12 hours on update checks and once after an upgrade completes.

No personal data, hostnames, usernames, file paths, or IP addresses are included in the JSON payload. Users can disable this at any time in **Settings → About → Anonymous stats**.

## Endpoint

`POST /api/install-ping`

Headers:
- `Content-Type: application/json`

Request Body:
```json
{
  "install_id": "550e8400-e29b-41d4-a716-446655440000",
  "version": "1.2.3",
  "os": "linux",
  "arch": "x86_64",
  "package_kind": "appimage",
  "event": "check",
  "timestamp_secs": 1766850000
}
```

Fields:
- `install_id`: Random UUID v4 generated locally and persisted in `~/.config/xolen/config.json` (`update_install_id`).
- `version`: App version from `package.json`.
- `os`: `linux` | `windows` | `android` | `ios` | `macos`.
- `arch`: `x86_64` | `aarch64`.
- `package_kind`: `appimage` | `deb` | `rpm` | `windows-portable` | `windows-installer` | `android-apk` | `ios` | `unknown`.
- `event`: `check` | `updated`.
- `timestamp_secs`: Unix timestamp in seconds.

Response: `204 No Content` (or `200 OK` with `{ "ok": true }`). Client ignores errors and timeouts silently.

## Suggested Database Schema (SQLite / Postgres)

```sql
CREATE TABLE installs (
  install_id     TEXT PRIMARY KEY,
  version        TEXT NOT NULL,
  os             TEXT NOT NULL,
  arch           TEXT NOT NULL,
  package_kind   TEXT NOT NULL,
  first_seen_at  INTEGER NOT NULL,
  last_seen_at   INTEGER NOT NULL,
  last_event     TEXT NOT NULL
);

-- Upsert on each ping:
INSERT INTO installs (install_id, version, os, arch, package_kind, first_seen_at, last_seen_at, last_event)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(install_id) DO UPDATE SET
  version = excluded.version,
  os = excluded.os,
  arch = excluded.arch,
  package_kind = excluded.package_kind,
  last_seen_at = excluded.last_seen_at,
  last_event = excluded.last_event;

-- Active installs (last 30 days) by OS & version:
SELECT os, package_kind, version, COUNT(*) AS active_installs
FROM installs
WHERE last_seen_at >= strftime('%s', 'now') - 30 * 86400
GROUP BY os, package_kind, version
ORDER BY os, active_installs DESC;
```
