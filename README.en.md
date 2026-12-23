# Git Panel

English | [中文](README.md)

A native Git panel for the **dsh-go mobile app**. Browse commit graphs, manage branches, stage and commit changes, resolve conflicts, and pull, push or sync remotes without constantly switching between terminal commands and a small mobile screen.

- **Mobile-friendly**: four native pages, with three-tab layouts for Changes and Repo settings.
- **Status at a glance**: a status strip above the composer shows branch, changes, ahead, behind and conflict counts.
- **Automatic repository detection**: prefers a Git repository in the current session workspace; manual paths and cloning are also supported.
- **SSH and HTTPS support**: manage keys and tokens while retaining host-key verification.

> This plugin operates on real Git repositories. Installing it does not automatically commit, push, force-overwrite or clear stashes. Dangerous actions still require interface confirmation.

## Quick start

### Install

Run this in dsh-go's local Ubuntu environment:

```sh
dsh plugin --profile web add /sdcard/projects/dsh-go-git-panel
```

Use your own plugin directory if it differs. Installation links the local directory, so **do not delete it after installation**.

Restart the engine from the app's Engine page, then open the panel from Plugins, All features, or the Git status strip above the composer.

### Select or initialize a repository

1. **Existing repository**: tap a detected directory or enter its local path.
2. **New repository**: open Repo settings → Repository → Initialize Git and enter an existing directory and initial branch.
3. **Clone**: enter the remote URL and destination on Home. A blank destination uses the last URL segment.
4. Before committing, set a name and email under Repo settings → Identity/Links, for this repository or globally.

Initialization only creates `.git`; it does not create missing directories, automatically commit or generate `.gitignore`. Existing repositories, nested repositories and system roots are refused.

## Pages and actions

| Page | Main content |
|---|---|
| **Home** | Current branch and HEAD author, Changes entry, commit graph, repository selection/cloning |
| **Repo settings** | Branches, Repository and Identity/Links tabs |
| **Changes** | Changes, Staged and More tabs |
| **Diff** | File diffs, commit diffs, file history and line coloring |

### Home

- Tap the current branch to open Repo settings. Its subtitle shows the HEAD commit author, “Identity not set” when missing, or an ellipsis for long names.
- The graph starts with the latest **5 commits**. Load more adds **5 each time**, up to 120 displayed commits.
- Tap a commit for its diff; switch between all branches and the current branch.
- This author is recorded in HEAD, not the identity that will be used for the next commit.

### Repo settings

**Branches**: switch, merge, rebase, create and switch, or delete branches. Git refuses deletion of unmerged branches.

**Repository**:

- Local paths and remote URLs are directly visible; tap Edit to change them. Saving a remote triggers a fetch.
- Supports `https://…`, `ssh://…` and `git@host:owner/repo` URLs.
- Initial branch defaults to `init.defaultBranch`, or `main` if unset.

**Identity/Links**:

- View repository and global commit identities separately; tap Edit identity to save.
- Manage SSH keys and connection tests.
- Manage HTTPS token targets, test the current remote and confirm credential deletion.

### Changes

Stats, refresh, push, pull and sync remain above the tabs.

- **Changes**: select unstaged/untracked files, stage them or open diffs; select all is supported.
- **Staged**: select staged files, unstage or open diffs, enter a commit message and commit.
- **More**: collect file conflicts, handle unrelated histories, stash changes, restore/clear stashes and create/delete tags.

Resolve ordinary file conflicts by editing file contents, then staging and committing. Unrelated histories are different from content conflicts: options include merging both histories, backing up local commits before using the remote, or force-pushing local commits over the remote.

### Diff

- File diffs support staging, unstaging, discarding changes and viewing file history.
- Commit diffs support cherry-pick, revert, copying the hash and resetting to that commit.
- Discarding changes, resetting and clearing stashes require confirmation. Use them carefully.

## Status strip and automatic refresh

The strip above the composer follows this format:

```text
branch · ✱changed  ∧ahead  ∨behind  ！conflicts
```

- Tap it to open Home.
- It refreshes after plugin actions, background fetches, AI terminal/mobile shell completion and conversation turn completion.
  Host `session/event` tool-call IDs preserve shell identity even when older bridges emit `unknown`; completions are deduplicated per session and call ID.
- A **180-second polling fallback** remains. Older hosts without completion events still use periodic polling.
- Behind counts use **locally fetched remote-tracking refs**, not live remote state. New remote commits may not be known immediately; pull/sync or saving a remote URL fetches remote state.
- Refreshing the strip does not make extra network requests or automatically push.

## SSH keys

- Scans `~/.ssh`, first-level `/sdcard/*/.ssh` and `/home/*/.ssh`, preferring existing keys.
- Private keys in shared storage are imported into `~/.ssh` with `0600` permissions. A missing `.pub` is reported, not replaced.
- If no usable key exists, generates a passphrase-less Ed25519 key at `~/.ssh/id_ed25519`, without overwriting existing files.
- Missing `ssh` / `ssh-keygen` shows an `openssh-client` installation hint; the plugin never installs it automatically.
- The panel shows only public keys and fingerprints, with copy, platform key-page and connection-test actions.
- Uses `StrictHostKeyChecking=accept-new`: records the first host fingerprint and refuses later changes. Host checking is never disabled.
- Existing `GIT_SSH_COMMAND` is left untouched. HTTPS remotes can be switched to SSH after confirmation.

## HTTPS tokens

1. Set the token host and username under Identity/Links, or use a recognized HTTPS remote target.
2. Copy the token and send `/git-token` in the chat composer.
3. The panel displays only `********`; it has no token input and never sends the token as a chat message.

Credentials are stored through `git credential-store` in `~/.dsh/dsh-go/git-panel-credentials` (`0600`), used only by this plugin's Git commands. They are not written to `~/.gitconfig`, plugin state or repository configuration. Multiple hosts, remote tests and confirmed deletion are supported.

> Clipboard access requires permission. System clipboard previews may reveal the token: let the preview disappear before `/git-token`, then clear the clipboard after use. Errors redact URLs containing credentials.

## Troubleshooting

| Symptom | What to check |
|---|---|
| Plugin is missing | Confirm the local native bridge is available, restart the engine and reopen |
| Branch/remote is empty | Select a repository and check that it is a valid Git worktree |
| Behind count does not change | Behind uses fetched remote-tracking refs; pull/sync to update them |
| SSH authentication fails | Check the public/private key pair and host fingerprint under Identity/Links |
| HTTPS authentication fails | Check the token host, username and saved credentials |
| Commands are unavailable | Check Git/OpenSSH availability in the local Ubuntu environment |

## Compatibility and limits

- The supported **DSH engine range** is declared in `package.json`: DSH `0.2.x` and the declared `0.3.x` range.
- Existing project notes record testing with **App v2.0.0**. Other App versions need their own control/event compatibility checks; opening a panel does not verify every feature. Unsupported newer controls may fall back to plain text.
- **Bitmap compatibility**: the Home commit graph now uses native text symbols directly. The retained legacy bitmap renderer still depends on Android font paths and may fail on remote hosts, emulators or Windows.
- **Narrow side panel**: commit nodes and lanes are drawn directly before each commit subject instead of using separate image/text columns. The graph and subject stay in the same list entry in a narrow side panel or with larger system text.
- Diff rendering has bounded output; large files and commits show truncation notices.

## Development and checks

Restart the engine after changing code under `lib/`. Use temporary repositories when testing to avoid dangerous operations on real projects.

```sh
# Event-driven status refresh regression tests (temporary repositories)
node tests/strip-refresh.mjs
node tests/refresh-events.mjs

# Native plugin validation and isolated loading
node ~/.dsh/skills/dsh-go-plugin/kit/bin/check.mjs . --load --lang en --budget panel
```

| File | Responsibility |
|---|---|
| `lib/index.js` | Panel/strip registration, action and completion-event handlers |
| `lib/refresh-events.js` | Host tool-result correlation, filtering, session isolation and deduplication |
| `lib/views.js` | View trees for the four native pages |
| `lib/data.js` | Panel data, setup state and diff coloring |
| `lib/git.js` | Git wrappers, environment injection and collectors |
| `lib/ssh.js` | Key discovery, generation/import and connection tests |
| `lib/token.js` | HTTPS credential storage, redaction and remote tests |
| `lib/graph.js` | Commit topology parsing and graph layout |
| `lib/png.js` | Zero-dependency PNG encoder |
| `lib/state.js` | Repository binding and session UI state |
| `lib/i18n.js` | Chinese/English text |
| `tests/strip-refresh.mjs` | AI shell/turn and plugin-action refresh regressions |
| `tests/refresh-events.mjs` | Real result format and installed native bridge regression tests |

License: [MIT](LICENSE).
