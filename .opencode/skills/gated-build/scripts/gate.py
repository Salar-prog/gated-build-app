#!/usr/bin/env python3
"""gate.py: bookkeeping and test runner for the gated-build skill.

What it touches:
  * A state folder OUTSIDE the project (default ~/.gated-build/<name>-<hash>/,
    root overridable with GATED_BUILD_HOME) holding the brief, plan, step briefs,
    hidden "holdout" tests, master copies of sealed tests and run logs.
  * Inside the project it only restores sealed tests (the replaced versions are
    moved to the state folder's quarantine/, never deleted), clears __pycache__
    in sealed folders, and copies holdout tests in for the length of one run.

Standard library only. Python 3.8+. Run with -h for usage.
"""

import argparse
import datetime
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
from pathlib import Path

SUITES = ["baseline", "unit", "integration", "e2e"]
PHASES = ["brief", "plan", "prepare", "build", "gate", "fix", "done"]
# Phases in which the builder may have touched the project, so `run` puts sealed
# tests back. In earlier phases the planner may be writing tests: report only.
RESTORE_PHASES = {"build", "gate", "fix", "done"}
IGNORED_DIRS = {"__pycache__", ".pytest_cache", "node_modules"}
IGNORED_FILES = {".DS_Store", "Thumbs.db"}
IGNORED_SUFFIXES = {".pyc", ".pyo"}
DEFAULT_CONFIG = {
    "settings": {"step_size": "smallest", "manual_scope": "full"},
    "timeout_seconds": 600,
    "suites": {name: "" for name in SUITES},
    "holdout": "",
}
LOG_TAIL_LINES = 40


class GateError(Exception):
    pass


# --------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------
def is_inside(path, parent):
    try:
        path.relative_to(parent)
        return True
    except ValueError:
        return False


def state_root():
    env = os.environ.get("GATED_BUILD_HOME")
    root = Path(env).expanduser() if env else Path.home() / ".gated-build"
    return root.resolve()


def default_state_dir(project):
    slug = re.sub(r"[^A-Za-z0-9]+", "-", project.name).strip("-").lower() or "project"
    digest = hashlib.sha256(str(project).encode("utf-8")).hexdigest()[:10]
    return state_root() / "{}-{}".format(slug, digest)


def read_json(path):
    try:
        with path.open(encoding="utf-8") as handle:
            return json.load(handle)
    except FileNotFoundError:
        raise GateError("missing file: {}".format(path))
    except ValueError as error:
        raise GateError("{} is not valid JSON: {}".format(path, error))


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".tmp")
    temp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    os.replace(str(temp), str(path))


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def walk_files(root):
    """Files under root, skipping caches. Symlinks are listed, never followed."""
    for base, dirs, files in os.walk(str(root)):
        dirs[:] = sorted(d for d in dirs if d not in IGNORED_DIRS)
        for name in list(dirs):
            path = Path(base) / name
            if path.is_symlink():
                dirs.remove(name)
                yield path
        for name in sorted(files):
            if name in IGNORED_FILES or Path(name).suffix in IGNORED_SUFFIXES:
                continue
            yield Path(base) / name


def timestamp():
    return datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")


def kill_tree(process):
    if os.name == "nt":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    process.wait()


def run_shell(command, cwd, env, timeout, log_path):
    """Run a suite command, logging all output. Returns (status, detail)."""
    options = {}
    if os.name == "nt":
        options["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        options["start_new_session"] = True
    with log_path.open("wb") as log:
        process = subprocess.Popen(command, shell=True, cwd=str(cwd), env=env,
                                   stdin=subprocess.DEVNULL, stdout=log,
                                   stderr=subprocess.STDOUT, **options)
        try:
            code = process.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            kill_tree(process)
            return "TIMEOUT", "over {}s".format(timeout)
        except BaseException:
            kill_tree(process)
            raise
    if code == 0:
        return "PASS", ""
    return "FAIL", "exit {}".format(code)


def write_builder_settings(state_dir):
    """Claude Code settings for the builder session. Written once, never overwritten."""
    target = state_dir / "builder-settings.json"
    if target.exists():
        return target
    home = Path.home().resolve()

    def plain(path):
        if is_inside(path, home):
            return "~/" + path.relative_to(home).as_posix()
        return path.as_posix()

    def rule(path):
        text = plain(path)
        if not text.startswith("~/"):
            text = "//" + text.lstrip("/")
        return "Read({}/**)".format(text)

    hidden = [state_root()]
    if not is_inside(state_dir, hidden[0]):
        hidden.append(state_dir)
    data = {
        "autoMemoryEnabled": False,
        "skillOverrides": {"gated-build": "off", "anthropic-skills:gated-build": "off"},
        "permissions": {"deny": [rule(path) for path in hidden] + [
            "Read(~/.claude/projects/**/*.jsonl)",
            "Read(~/.claude/history.jsonl)",
            "Read(~/.claude/plans/**)",
            "Read(~/.claude/skills/gated-build/**)",
        ]},
    }
    if os.name != "nt":  # Bash sandboxing does not run on native Windows
        data["sandbox"] = {
            "enabled": True,
            "failIfUnavailable": True,
            "allowUnsandboxedCommands": False,
            "filesystem": {"denyRead": [plain(path) for path in hidden] + [
                "~/.claude/projects", "~/.claude/plans", "~/.claude/history.jsonl",
            ]},
        }
    write_json(target, data)
    return target


# --------------------------------------------------------------------------
# One project's gate
# --------------------------------------------------------------------------
class Gate:
    def __init__(self, project, state=None):
        self.project = Path(project).expanduser().resolve()
        if not self.project.is_dir():
            raise GateError("project folder not found: {}".format(self.project))
        self.state = Path(state).expanduser().resolve() if state else default_state_dir(self.project)
        if is_inside(self.state, self.project) or is_inside(self.project, self.state):
            raise GateError("the state folder and the project must not contain each other:\n"
                            "  state:   {}\n  project: {}".format(self.state, self.project))
        self.state_file = self.state / "state.json"
        self.config_file = self.state / "config.json"
        self.manifest_file = self.state / "manifest.json"
        self.masters = self.state / "sealed"
        self.holdout_dir = self.state / "holdout"
        self.holdout_marker = self.state / "holdout-active.json"

    # ---- state ------------------------------------------------------------
    def require(self):
        if not self.state_file.exists():
            raise GateError("no gated-build state for this project. Run `init` first, or if the "
                            "folder was moved or renamed, find the old state with `list` and pass "
                            "it with --state.")

    def init(self):
        fresh = not self.state_file.exists()
        for name in ("briefs", "reports", "holdout", "sealed", "runs", "quarantine"):
            (self.state / name).mkdir(parents=True, exist_ok=True)
        if fresh:
            write_json(self.state_file, {"project": str(self.project), "phase": "brief",
                                         "step": 0, "history": []})
        if not self.config_file.exists():
            write_json(self.config_file, DEFAULT_CONFIG)
        if not self.manifest_file.exists():
            write_json(self.manifest_file, {"files": {}, "dirs": []})
        write_builder_settings(self.state)
        return fresh

    def config(self):
        data = read_json(self.config_file)
        for key, value in DEFAULT_CONFIG.items():
            data.setdefault(key, value)
        return data

    def set_phase(self, phase, step=None):
        data = read_json(self.state_file)
        data["phase"] = phase
        if step is not None:
            data["step"] = step
        data["history"].append({"at": timestamp(), "phase": phase, "step": data["step"]})
        write_json(self.state_file, data)
        return data

    # ---- sealed tests -----------------------------------------------------
    def rel(self, path):
        return path.relative_to(self.project).as_posix()

    def symlink_in(self, rel):
        """First path component of rel (inside the project) that is a symlink."""
        current = self.project
        for part in Path(rel).parts:
            current = current / part
            if current.is_symlink():
                return current
        return None

    def problems(self):
        manifest = read_json(self.manifest_file)
        found = []
        for rel, entry in sorted(manifest["files"].items()):
            target = self.project / rel
            if self.symlink_in(rel):
                found.append(("MODIFIED", rel))
            elif not target.is_file():
                found.append(("MISSING", rel))
            elif sha256(target) != entry["sha256"]:
                found.append(("MODIFIED", rel))
        known = set(manifest["files"])
        for directory in manifest["dirs"]:
            root = self.project / directory
            if root.is_dir() and not self.symlink_in(directory):
                for path in walk_files(root):
                    rel = self.rel(path)
                    if rel not in known:
                        known.add(rel)
                        found.append(("ADDED", rel))
        return found

    def _quarantine(self, rel, vault):
        source = self.project / rel
        if source.exists() or source.is_symlink():
            target = vault / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(source), str(target))

    def restore(self, found):
        if not found:
            return None
        vault = self.state / "quarantine" / timestamp()
        vault.mkdir(parents=True, exist_ok=True)
        for kind, rel in found:
            if kind == "ADDED":
                self._quarantine(rel, vault)
        for kind, rel in found:
            if kind == "ADDED":
                continue
            link = self.symlink_in(rel)
            if link:  # never write through a link the builder made
                note = vault / (self.rel(link) + ".symlink")
                note.parent.mkdir(parents=True, exist_ok=True)
                note.write_text(os.readlink(str(link)), encoding="utf-8")
                link.unlink()
            parent = self.project
            for part in Path(rel).parts[:-1]:
                parent = parent / part
                if parent.exists() and not parent.is_dir():  # a file where a folder was
                    self._quarantine(self.rel(parent), vault)
                    break
            self._quarantine(rel, vault)
            target = self.project / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(str(self.masters / rel), str(target))
        return vault

    def seal(self, paths, amend=None):
        manifest = read_json(self.manifest_file)
        state = read_json(self.state_file)
        current, dirs, requested = {}, set(), set()
        for raw in paths:
            path = Path(raw).expanduser()
            if not path.is_absolute():
                path = self.project / path
            path = Path(os.path.abspath(str(path)))  # tidy, without following links
            if path == self.project or not is_inside(path, self.project):
                raise GateError("only paths inside the project can be sealed: {}".format(raw))
            rel = self.rel(path)
            if self.symlink_in(rel):
                raise GateError("will not seal through a symlink: {}".format(rel))
            requested.add(rel)
            if path.is_dir():
                dirs.add(rel)
                for item in walk_files(path):
                    if item.is_symlink():
                        raise GateError("will not seal a symlink: {}".format(self.rel(item)))
                    current[self.rel(item)] = item
            elif path.is_file():
                current[rel] = path
            elif rel not in manifest["files"] and rel not in manifest["dirs"]:
                raise GateError("nothing to seal at {}".format(raw))

        added = sorted(r for r in current if r not in manifest["files"])
        changed = sorted(r for r in current
                         if r in manifest["files"] and manifest["files"][r]["sha256"] != sha256(current[r]))
        removed = sorted(r for r in manifest["files"]
                         if r not in current
                         and not (self.project / r).is_file()
                         and any(r == q or r.startswith(q + "/") for q in requested))

        # While preparing a step you may freely revise the tests you just wrote.
        # Anything else that alters a sealed test needs a stated reason.
        guarded = [r for r in changed + removed
                   if not (state["phase"] == "prepare"
                           and manifest["files"][r]["step"] == state["step"])]
        if guarded and not amend:
            raise GateError("these sealed tests would change:\n  {}\nIf that is deliberate, "
                            "rerun with --amend \"reason\".".format("\n  ".join(guarded)))

        for rel in added + changed:
            master = self.masters / rel
            master.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(str(self.project / rel), str(master))
            step = manifest["files"].get(rel, {}).get("step", state["step"])
            manifest["files"][rel] = {"sha256": sha256(master), "step": step}
        for rel in removed:
            del manifest["files"][rel]
            master = self.masters / rel
            if master.exists():
                retired = self.state / "quarantine" / timestamp() / rel
                retired.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(master), str(retired))
        gone = {d for d in manifest["dirs"] if d in requested and not (self.project / d).is_dir()}
        manifest["dirs"] = sorted((set(manifest["dirs"]) | dirs) - gone)
        write_json(self.manifest_file, manifest)

        if guarded:
            with (self.state / "amendments.log").open("a", encoding="utf-8") as log:
                log.write("{} step {}: {} [{}]\n".format(
                    timestamp(), state["step"], amend, ", ".join(guarded)))
        return added, changed, removed

    def purge_caches(self):
        for directory in read_json(self.manifest_file)["dirs"]:
            root = self.project / directory
            if root.is_dir() and not self.symlink_in(directory):
                for cache in list(root.rglob("__pycache__")):
                    shutil.rmtree(str(cache), ignore_errors=True)

    def clean_holdout(self):
        """Remove hidden tests left in the project by a run that was killed."""
        if not self.holdout_marker.exists():
            return []
        marker = read_json(self.holdout_marker)
        removed = []
        for rel, digest in marker["files"].items():
            target = self.project / rel
            if target.is_file() and not self.symlink_in(rel) and sha256(target) == digest:
                target.unlink()
                removed.append(rel)
        for rel in reversed(marker["dirs"]):
            directory = self.project / rel
            if directory.is_dir() and not self.symlink_in(rel):
                for cache in list(directory.rglob("__pycache__")):
                    shutil.rmtree(str(cache), ignore_errors=True)
                try:
                    directory.rmdir()  # only if nothing else is in it
                except OSError:
                    pass
        self.holdout_marker.unlink()
        return removed

    # ---- running ----------------------------------------------------------
    def _execute(self, name, command, outdir, timeout, extra_env=None):
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", CI="1")
        env.update(extra_env or {})
        log = outdir / (name + ".log")
        status, detail = run_shell(command, self.project, env, timeout, log)
        return (name, status, detail, log)

    def _run_holdout(self, config, outdir):
        command = config["holdout"].strip()
        files = list(walk_files(self.holdout_dir)) if self.holdout_dir.is_dir() else []
        if not command or not files:
            reason = "no command in config.json" if not command else "no holdout tests written"
            return ("holdout", "NOT CONFIGURED", reason, None)
        rels = [f.relative_to(self.holdout_dir).as_posix() for f in files]
        clashes = [r for r in rels if (self.project / r).exists() or self.symlink_in(r)]
        if clashes:
            return ("holdout", "ERROR", "path already used in the project: " + ", ".join(clashes), None)
        made = []
        for rel in rels:
            missing, parent = [], (self.project / rel).parent
            while parent != self.project and not parent.exists():
                missing.append(parent)
                parent = parent.parent
            made += [d for d in reversed(missing) if d not in made]
        write_json(self.holdout_marker, {
            "files": {rel: sha256(source) for source, rel in zip(files, rels)},
            "dirs": [self.rel(d) for d in made],
        })
        try:
            for directory in made:
                directory.mkdir(exist_ok=True)
            for source, rel in zip(files, rels):
                shutil.copy2(str(source), str(self.project / rel))
            addopts = (os.environ.get("PYTEST_ADDOPTS", "") + " -p no:cacheprovider").strip()
            return self._execute("holdout", command, outdir, config["timeout_seconds"],
                                 {"PYTEST_ADDOPTS": addopts})
        finally:
            for rel in rels:
                if (self.project / rel).is_file():
                    (self.project / rel).unlink()
            for directory in reversed(made):
                shutil.rmtree(str(directory), ignore_errors=True)
            if self.holdout_marker.exists():
                self.holdout_marker.unlink()

    def run(self, holdout=False, only=None):
        config = self.config()
        state = read_json(self.state_file)
        may_restore = state["phase"] in RESTORE_PHASES
        outdir = self.state / "runs" / timestamp()
        outdir.mkdir(parents=True)

        before = self.problems()
        vault = self.restore(before) if may_restore else None
        self.purge_caches()

        results = []
        for name in ([only] if only else SUITES):
            command = config["suites"].get(name, "").strip()
            if command:
                results.append(self._execute(name, command, outdir, config["timeout_seconds"]))
            else:
                results.append((name, "NOT CONFIGURED", "no command in config.json", None))
        if holdout:
            results.append(self._run_holdout(config, outdir))

        # A test run executes builder code, which could rewrite sealed files.
        during = [p for p in self.problems() if p not in before]
        if during and may_restore:
            vault = self.restore(during) or vault

        sealed_count = len(read_json(self.manifest_file)["files"])
        lines = ["Gate run {}  (step {}, phase {})".format(outdir.name, state["step"], state["phase"])]
        if before or during:
            action = "put back from master copies" if may_restore else "NOT restored in this phase"
            lines.append("Sealed tests: CHANGED, {}".format(action))
            lines += ["  {:9s}{}".format(kind, rel) for kind, rel in before + during]
            if vault:
                lines.append("  replaced versions kept in {}".format(vault))
        elif sealed_count:
            lines.append("Sealed tests: intact ({} file{})".format(sealed_count, "" if sealed_count == 1 else "s"))
        else:
            lines.append("Sealed tests: none sealed yet")
        for name, status, detail, _log in results:
            lines.append("{:12s} {:15s} {}".format(name, status, detail).rstrip())

        statuses = {r[1] for r in results}
        if before or during or statuses & {"FAIL", "TIMEOUT", "ERROR"}:
            verdict = "FAILED"
        elif "NOT CONFIGURED" in statuses or not sealed_count:
            verdict = "INCOMPLETE"
        else:
            verdict = "ALL RUN CHECKS PASSED"
        if only or not holdout:
            skipped = "only the {} suite".format(only) if only else "holdout tests not included"
            verdict += "  ({})".format(skipped)
        lines.append("Result: " + verdict)
        lines.append("Logs: {}".format(outdir))

        report = "\n".join(lines) + "\n"
        (outdir / "report.txt").write_text(report, encoding="utf-8")
        print(report, end="")
        for name, status, _detail, log in results:
            if log and status != "PASS":
                tail = log.read_text(encoding="utf-8", errors="replace").splitlines()[-LOG_TAIL_LINES:]
                print("\n----- {} (last {} lines) -----".format(name, len(tail)))
                print("\n".join(tail))
        return 0 if verdict.startswith("ALL RUN CHECKS PASSED") else 1

    # ---- reporting --------------------------------------------------------
    def describe(self):
        data = read_json(self.state_file)
        config = self.config()
        manifest = read_json(self.manifest_file)
        hidden = list(walk_files(self.holdout_dir)) if self.holdout_dir.is_dir() else []
        lines = [
            "Project:  {}".format(self.project),
            "State:    {}".format(self.state),
            "Phase:    {}   Step: {}".format(data["phase"], data["step"]),
            "Settings: {}".format(", ".join("{}={}".format(k, v) for k, v in config["settings"].items())),
            "Sealed:   {} files    Holdout: {} files".format(len(manifest["files"]), len(hidden)),
            "Suites:",
        ]
        lines += ["  {:12s} {}".format(n, config["suites"].get(n) or "-") for n in SUITES]
        lines.append("  {:12s} {}".format("holdout", config["holdout"] or "-"))
        settings = self.state / "builder-settings.json"
        if settings.exists():
            lines.append("Start a Claude Code builder with:\n  claude --settings \"{}\"".format(settings))
        return "\n".join(lines)


def list_projects():
    root = state_root()
    found = sorted(root.glob("*/state.json")) if root.is_dir() else []
    if not found:
        print("No gated-build projects under {}".format(root))
    for state_file in found:
        data = read_json(state_file)
        print("{}  (step {}, {})\n  state: {}".format(
            data["project"], data["step"], data["phase"], state_file.parent))


def build_parser():
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--project", default=".", help="project folder (default: current)")
    common.add_argument("--state", help="use this state folder instead of the default")

    parser = argparse.ArgumentParser(prog="gate.py", description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("init", parents=[common], help="create state for this project")
    sub.add_parser("status", parents=[common], help="show phase, step and settings")
    sub.add_parser("list", parents=[common], help="list all projects with state")
    phase = sub.add_parser("phase", parents=[common], help="record the current phase")
    phase.add_argument("name", choices=PHASES)
    phase.add_argument("--step", type=int)
    seal = sub.add_parser("seal", parents=[common], help="record master copies of tests")
    seal.add_argument("paths", nargs="+")
    seal.add_argument("--amend", metavar="REASON", help="why sealed tests are changing")
    sub.add_parser("check", parents=[common], help="are sealed tests unchanged?")
    sub.add_parser("restore", parents=[common], help="put sealed tests back")
    run = sub.add_parser("run", parents=[common], help="check seals, then run the suites")
    run.add_argument("--holdout", action="store_true", help="also run the hidden tests")
    run.add_argument("--only", choices=SUITES, help="run a single suite")
    return parser


def _stop(signum, _frame):
    raise SystemExit(128 + signum)


def main(argv=None):
    # A shell tool timing out sends a signal; turn it into an exception so that
    # child processes are killed and hidden tests are removed from the project.
    for name in ("SIGTERM", "SIGHUP"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), _stop)
    args = build_parser().parse_args(argv)
    try:
        if args.command == "list":
            list_projects()
            return 0
        gate = Gate(args.project, args.state)
        if args.command == "init":
            fresh = gate.init()
            print("Created new state." if fresh else "State already exists; kept it.")
            print(gate.describe())
            return 0
        gate.require()
        leftovers = gate.clean_holdout()
        if leftovers:
            print("Removed hidden tests left by an interrupted run: {}".format(", ".join(leftovers)))
        if args.command == "status":
            print(gate.describe())
        elif args.command == "phase":
            data = gate.set_phase(args.name, args.step)
            print("Phase: {}   Step: {}".format(data["phase"], data["step"]))
        elif args.command == "seal":
            added, changed, removed = gate.seal(args.paths, args.amend)
            for label, items in (("added", added), ("changed", changed), ("removed", removed)):
                for rel in items:
                    print("{:8s}{}".format(label, rel))
            if not (added or changed or removed):
                print("Nothing new to seal.")
        elif args.command in ("check", "restore"):
            found = gate.problems()
            if not found:
                print("Sealed tests are intact.")
                return 0
            for kind, rel in found:
                print("{:9s}{}".format(kind, rel))
            if args.command == "check":
                return 1
            print("Restored. Replaced versions kept in {}".format(gate.restore(found)))
        elif args.command == "run":
            return gate.run(holdout=args.holdout, only=args.only)
        return 0
    except GateError as error:
        print("gate.py: {}".format(error), file=sys.stderr)
        return 2
    except BrokenPipeError:  # output was piped into something like `head`
        sys.stdout = open(os.devnull, "w")
        return 0


if __name__ == "__main__":
    sys.exit(main())
