# Git Panel — a native Git GUI panel plugin for dsh-go

English | [中文](README.md) 

A Git GUI panel plugin built specifically for dsh-go.
View diffs, manage branches, pull/push, sync with remotes, and more.
UI text follows the app language setting (Chinese / English).

## Entry points

| Entry | Location | Purpose |
|---|---|---|
| Status strip | Above the input box | `branch · ✱changed  ∧to-push  ∨to-pull  ！conflicts`, tap to open Home |
| Plus tool "Git Panel" | Plus panel | Open Home |
| Plus tool "Changes" | Plus panel | Open the Changes page |
| "Git Panel" | Plugin tab / All features / plugin sheet | Home entry |

## Four pages

1. **Home**: current branch and HEAD author (tap → Repo settings; long names truncate) → Changes entry (`∧n  ∨m`
   to-push / to-pull) → commit graph (latest 5 by default, "Load more" adds
    5 each time, tap a commit for its diff). First run shows the
    pick-repo / clone guide; identity and connections live in Repo settings.
2. **Repo settings**: three tabs. **Branches** switches / merges / rebases /
   creates / deletes branches. **Repository** directly displays and edits the
   local path and remote URL (http(s) / ssh / git@ forms), auto-fetches, and
   initializes Git. **Identity/Links** manages identity, SSH and tokens.
3. **Changes**: three tabs. **Changes** stages selected files and opens diffs;
   **Staged** unstages selected files and commits; **More** collects file and
   history conflicts, stash and tags. Refresh / push / pull / sync remain above
   the tabs.
4. **Diff**: file diff / commit diff / file history, line-colored; file
   diffs can be staged, unstaged, discarded, or viewed as history.

## Repo settings: setup and connections

Initialize Git lives under Repository; SSH and HTTPS tokens live under Identity/Links.

### Initialize Git

- Enter an existing directory and initial branch (defaults to
  `init.defaultBranch`, otherwise `main`), then run `git init -b <branch>`.
- Creates `.git` only: nothing is staged, committed, or added to `.gitignore`,
  and no missing directory is created.
- Existing repositories and directories inside a repository are refused;
  system roots, the home directory, and `/sdcard` roots are refused.
- On success the new repository is selected and Home / status strip refresh.

### SSH key

- Scans `~/.ssh`, first-level `/sdcard/*/.ssh`, and `/home/*/.ssh` first. Existing
  keys are reused; keys in shared storage are imported into `~/.ssh` (0600).
- A private key without its `.pub` is reported, not replaced.
- Otherwise a passphrase-less Ed25519 key is generated at
  `~/.ssh/id_ed25519`; existing files are never overwritten.
- Missing `ssh` / `ssh-keygen` only shows the `openssh-client` install command;
  the plugin never installs it automatically.
- The panel shows the public key and fingerprint only, with copy / platform key
  page / SSH test actions.
- Tests use `StrictHostKeyChecking=accept-new`: the first host fingerprint is
  recorded and shown; a later change is refused. Host checking is never disabled.
- An HTTPS remote can be converted to `git@host:owner/repo` (or `ssh://`) after
  confirmation.
- An existing user `GIT_SSH_COMMAND` is left untouched.

### HTTPS token

- No token input exists in the panel; only `********` is shown. Copy the token, then
  send `/git-token` in the chat composer to save it.
- The token is read from the clipboard and never sent as a message. Clipboard
  permission is requested once; system clipboard previews may still show it.
- Saved through `git credential-store` to
  `~/.dsh/dsh-go/git-panel-credentials` (0600), used only by this plugin's Git
  commands; `~/.gitconfig` and repository config are not changed.
- Multiple hosts are supported; the list shows host and username only, with
  tap-to-select and confirmed deletion.
- "Test current remote" is available for HTTPS remotes; tokens can also be saved
  before cloning and are then used automatically.
- Error text is redacted so `https://user:token@host` never appears.

## Implementation notes

- **Errors**: operation and validation failures use native app toasts (40 characters
  maximum), never a top-of-panel error block. True error confirmation dialogs are
  not supported by the current plugin interface. Conflict warnings remain on Changes;
  file read failures appear in the diff content area with retry guidance.
- **Diff**: data-driven segmented monospace text (+ green − red @@ blue).
- **Commit graph**: lanes parsed from `git log --graph`, rendered to PNG by
  the zero-dependency `lib/png.js` (dots / merge curves / HEAD ring), bitmap
  text for dates; one block per 5 rows (image height cap 320dp), the 8dp
  seam between blocks is an app limitation and is explained under the graph.

Known limits (app rendering rules): two-column layouts need each column
≥ 136dp × font scale, otherwise they stack; very large system fonts can
misalign the graph and text.

## Install / uninstall

```sh
dsh plugin --profile web add /sdcard/projects/dsh-go-git-panel   # install (link; keep the directory)
dsh plugin --profile web remove dsh-go-git-panel                  # uninstall
# After editing lib/, restart the engine from the app's Engine page
```

## Self-check

```sh
node ~/.dsh/skills/dsh-go-plugin/kit/bin/check.mjs . --load --lang zh --budget panel
```

## Roadmap

Commit search / blame / interactive rebase / remote management / worktrees, etc.

## Directory layout

```
package.json      dshGo manifest (entries, panels)
cordis.patch.yml  host patch
lib/index.js      panel / strip registration + all action handlers
lib/views.js      view trees for the four pages
lib/data.js       per-panel data builders (diff coloring, graph blocks, setup state)
lib/git.js        git wrappers, environment injection (SSH / Token), collectors
lib/ssh.js        SSH folder scan, key generation/import, connection test
lib/token.js      HTTPS token store, redaction, remote test
lib/graph.js      commit topology parsing + lane layout + block rendering
lib/png.js        zero-dependency PNG encoder + raster primitives
lib/state.js      repository binding and UI state
lib/i18n.js       Chinese / English strings
```

## Special things to note

### compatibility. 

- **Compatibility of version:** All functions have only been tested based on version v2.0.0. In older versions, it cannot be guaranteed that everything will work properly. Controls that are not supported in the old version will be displayed in the form of base text.
- **Compatibility of operating environment:** Due to the limited space of the mobile phone interface, git graph has to rasterize some of the text. Therefore, git graph relies on the Android font path, and it is very likely to encounter the problem of graphic rendering failure in remote hosts, emulators, and windows systems