"""Build one CircleCI configuration from the affected services in this checkout."""

import os
from pathlib import Path
import re
import subprocess
import sys

import yaml


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, check=True).stdout


def changed_paths():
    default = os.environ["DEFAULT_BRANCH"]
    branch = os.environ.get("CIRCLE_BRANCH")
    try:
        if not branch:
            return None
        if branch == default:
            base = os.environ.get("PREVIOUS_REVISION", "")
            if not re.fullmatch(r"[0-9a-f]{40}", base):
                return None
            git("merge-base", "--is-ancestor", base, "HEAD")
            if base == git("rev-parse", "HEAD").decode().strip():
                return None
        else:
            git("fetch", "--quiet", "origin", f"refs/heads/{default}")
            base = git("merge-base", "FETCH_HEAD", "HEAD").decode().strip()
        names = git("diff", "--no-renames", "--name-only", "-z", base, "HEAD")
    except subprocess.CalledProcessError:
        return None
    return [Path(os.fsdecode(name)) for name in names.split(b"\0") if name]


def selected_services(services, changes):
    if changes is None:
        print("No verified comparison commit. Selecting all registered services.")
        return sorted(services)
    selected = set()
    for path in changes:
        parts = path.parts
        if parts[0] == "docs" or path == Path("README.md"):
            continue
        if len(parts) >= 3 and parts[0] == "services" and parts[1] in services:
            selected.add(parts[1])
        else:
            print(f"Shared or unmapped path {path}. Selecting all registered services.")
            return sorted(services)
    return sorted(selected)


def generate():
    services = {
        path.parents[1].name: path
        for path in Path("services").glob("*/.circleci/workflow.yml")
    }
    if not services:
        raise ValueError("Expected a workflow at services/NAME/.circleci/workflow.yml")
    jobs = {}
    workflows = {}
    selected = set(selected_services(services, changed_paths()))
    job_owners = {}
    for service, path in sorted(services.items()):
        fragment = yaml.safe_load(path.read_text())
        if set(fragment) != {"jobs", "workflow"}:
            raise ValueError(f"{path} must contain jobs and workflow")
        for name in fragment["jobs"]:
            if name in job_owners:
                raise ValueError(f"Duplicate job {name} in {job_owners[name]} and {path}")
            job_owners[name] = path
        if service in selected:
            jobs.update(fragment["jobs"])
            workflows[service] = fragment["workflow"]
    print(f"Selected {len(workflows)} of {len(services)}: {', '.join(workflows)}")
    if not workflows:
        jobs["no-service-changes"] = {
            "docker": [{"image": "cimg/base:stable"}],
            "steps": [{"run": "echo 'No service changes'"}],
        }
        workflows["no-service-changes"] = {"jobs": ["no-service-changes"]}
    return {"version": 2.1, "jobs": jobs, "workflows": workflows}


if __name__ == "__main__":
    Path(sys.argv[1]).write_text(yaml.safe_dump(generate(), sort_keys=False))
