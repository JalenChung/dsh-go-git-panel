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

1. **Home**: current branch (tap → Branches) → Changes entry (`∧n  ∨m`
   to-push / to-pull) → commit graph (latest 5 by default, "Load more" adds
   5 each time, tap a commit for its diff). Commit identity at the bottom
   (this repo / global, tap "Edit identity" to edit). First run shows the
   pick-repo / clone guide.
2. **Branches**: switch / merge / rebase / create / delete branches; the
   "Repository" block at the bottom edits the local path and remote URL
   (http(s) / ssh / git@ forms), then auto-fetches.
3. **Changes**: Staged Changes (multi-select + unstage selected + commit
   message + commit) → stats line + refresh / push / pull / sync →
   Changes (multi-select + stage selected). "More actions" at the bottom:
   stash, tags, history conflict handling (merge / overwrite choices for
   unrelated histories).
4. **Diff**: file diff / commit diff / file history, line-colored; file
   diffs can be staged, unstaged, discarded, or viewed as history.

## Implementation notes

- **Errors**: raw git stderr shown in red at the top of each panel; conflicts
  also pop a hint and show a warning bar on the Changes page.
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
lib/data.js       per-panel data builders (diff coloring, graph blocks)
lib/git.js        git command wrappers and collectors
lib/graph.js      commit topology parsing + lane layout + block rendering
lib/png.js        zero-dependency PNG encoder + raster primitives
lib/state.js      repository binding and UI state
lib/i18n.js       Chinese / English strings
```

## Special things to note

### compatibility. 

- **Compatibility of version:** All functions have only been tested based on version v2.0.0. In older versions, it cannot be guaranteed that everything will work properly. Controls that are not supported in the old version will be displayed in the form of base text.
- **Compatibility of operating environment:** Due to the limited space of the mobile phone interface, git graph has to rasterize some of the text. Therefore, git graph relies on the Android font path, and it is very likely to encounter the problem of graphic rendering failure in remote hosts, emulators, and windows systems