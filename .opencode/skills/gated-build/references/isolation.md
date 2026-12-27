# Keeping the builder out of the state folder

Being outside the project doesn't make a folder unreadable: a coding agent running under the same account can usually open it. Before the first build, tell the user which level they are using.

## Level 1: instructions only

The brief tells the builder to stay in the project. Nothing enforces it.

## Level 2: Claude Code settings (macOS, Linux, WSL2)

`gate init` writes `builder-settings.json` into the project's state folder, and `gate status` prints the command:

```
claude --settings "PATH/TO/builder-settings.json"
```

It turns off this skill and auto memory, denies reading the state folder and saved session transcripts, and sandboxes shell commands with no unsandboxed fallback. Claude Code's documentation says Bash sandboxing is not a security boundary, so treat this as protection against stumbling on the plan, not against a determined attempt.

- Linux and WSL2 need the `bubblewrap` and `socat` packages, or Claude Code will refuse to start with these settings.
- If package installs fail inside the sandbox, add the cache folder to `sandbox.filesystem.allowWrite` in that file.
- On native Windows the script leaves the sandbox section out, so only the file tools are restricted. Use WSL2 or level 3 for more.

## Level 3: container or VM (any agent)

Mount only the project, for example:

```
docker run -it --rm -v "$PWD":/work -w /work IMAGE bash
```

Install the builder inside, give it only its own API key, and never mount the home folder. This is the only level that is a real wall.

## Other leaks

- Using the planner session, or a subagent of it, as the builder.
- Starting the builder with `--continue` or `--resume`, which can reopen the planner's conversation.
- Installing this skill inside the project (such as `.claude/skills/`). Install it for the user instead.
- Notes about later steps in `CLAUDE.md`, `AGENTS.md`, rules files or memory.
- Commit messages, comments or test names that mention later work.
- Holdout output pasted into the builder.

Planner tip for Claude Code: starting it with `claude --add-dir ~/.gated-build` avoids repeated permission prompts for the state folder.
