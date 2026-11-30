# Select workflows for a large monorepo

One setup job checks the Git changes for each push. Each team keeps a workflow beside its service. A change to orders and billing selects two workflows, even if 105 other services have workflows in the repository.

## Connect one service

1. Copy this task’s [setup config](.circleci/config.yml) and [discovery script](.circleci/discover.cjs) into your application checkout at the same paths. Select that setup config as the CI pipeline definition. Enable **Dynamic Configuration** in the CircleCI project. Set `DEFAULT_BRANCH` to your default branch.
2. Copy the [orders example](services/orders/.circleci/workflow.yml) to `services/YOUR-SERVICE/.circleci/workflow.yml`. Use the service's actual folder. Give each job a unique name, such as `billing-test`. Reference that name under `workflow.jobs`.
3. Set the install and test steps to your team’s usual commands and folders. The example expects an npm lockfile inside the service. For an npm workspace with a root lockfile, run `npm ci` from the repository root and use the workspace’s test command.
4. Push a service change on a branch. Open **discover → select-services** and check the list of selected names. The same pipeline then runs each selected workflow.

The setup job runs Node.js. It installs the YAML reader under `.circleci/`, then generates a file with the selected workflows. The CircleCI continuation orb runs that file.

## What selects a workflow?

| Git change | Expected selection |
| --- | --- |
| Two files under `services/orders/` | Orders once |
| Files under orders and billing | Both workflows |
| A new service with its own workflow file | The new service, without a change to the setup config |
| Only files under `docs/` or the root `README.md` | One short job that reports no service changes |
| A root lockfile, shared library outside the registered service folders, setup config or other unmapped path | All registered services |
| No usable comparison commit | All registered services |

On a feature branch, the comparison covers all changes since the branch diverged from the default branch. On the default branch, the setup job uses the previous revision supplied by CircleCI when available. Renames count as a removal and an addition.

## Add service 108

Create `services/tax/.circleci/workflow.yml`. Define `tax-test` under `jobs` and put it in `workflow.jobs`. Commit that file with the service. On a branch containing just this change, the setup log should say `Selected 1 of 108: tax`.

Each fragment supports `jobs` and one `workflow`. A team can add more jobs and order them with `requires`. Use unique job names across the repo. Quote environment values that should stay strings, such as `"on"`, `"n"` or `"09"`. The example assumes isolated services. If code inside one service also affects another, add that dependency to the selection rule.

This example runs tests. A full selection can run every registered workflow, so keep AWS deployment approvals and branch conditions in any delivery workflow you add. Available plan concurrency determines how many jobs run at once.

[CircleCI dynamic configuration](https://circleci.com/docs/guides/orchestrate/using-dynamic-configuration/)
