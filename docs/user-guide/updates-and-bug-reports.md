# Updates & Bug Reports

## In-app update check

DataDeck checks the official GitHub Releases API for a newer stable version when
the app opens and every six hours while it stays open. A check is skipped if one
is already running, and any network/rate-limit/timeout failure is ignored so it
never interrupts your work.

When a newer version exists, an **Update** badge appears in the top bar (and the
dialog opens for a manual check). The dialog shows your current version, the
latest version, and its release notes.

- **Update Now** downloads the release asset that matches your OS and
  architecture, shows download progress, and verifies the SHA-256 checksum from
  the release's `SHA256SUMS` / `checksums.txt`. If the checksum does not match,
  nothing is installed.
- **Remind Me Later** hides the prompt and reminds you again the next day. The
  reminder is stored locally and survives restarts; it stops once a newer version
  is no longer available.

DataDeck does **not** replace its own running executable in place. After a
download is verified, use **Open Release Page** to finish installing the
downloaded file. The app never reports an update as "installed" unless you
installed it yourself.

You can trigger a check any time from the **Help** menu → **Check for updates**.

## Report a bug

Use **Help** menu → **Report a bug**. The confirmation dialog opens the official
DataDeck GitHub **New Issue** page in your browser with a title and description
template already filled in from your version, OS, architecture, and channel.

Only non-sensitive application metadata is included — never database
credentials, passwords, encryption keys, connection strings, tokens, or table
data. Review and edit the text, then press **Create** on GitHub to submit.
