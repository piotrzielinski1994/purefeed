# purefeed

Briefing for Claude Code. Read [README.md](README.md) first - setup, commands, repo layout.

## Shell: this is a Windows checkout

Check where the repo lives before running anything. A path under `/mnt/c/...` (plus `$OS_TYPE=windows`) means the toolchain - Node, npm - is the Windows one. Run every command except `git` through PowerShell, never WSL bash: WSL tools on `/mnt/c` cross the slow WSL-Windows filesystem bridge. Single-quote the `-Command` text (in double quotes bash expands `$env` to nothing); `powershell.exe` starts in the current repo dir:

```bash
powershell.exe -NoProfile -Command '$env:PATH="$env:LOCALAPPDATA\mise\shims;"+$env:PATH; npm run verify'
```

A WSL `npm` run also puts Linux binaries in `node_modules` and breaks the Windows tree.
