# Keep path-filtering without a central list

Use this when your setup config already runs `path-filtering/filter`. One extra step builds the mapping from the folders in the repository when the pipeline runs. Teams add a service with its own config, and nobody edits a list.

## Connect one service

1. Copy this task's [setup config](.circleci/config.yml) and [no-changes config](.circleci/no-changes.yml) into your application checkout at the same paths. Set `base-revision` to your default branch, for example `master`. Enable **Dynamic Configuration** in the CircleCI project.
2. Copy the [orders example](services/orders/.circleci/config.yml) to `YOUR-SERVICE-FOLDER/.circleci/config.yml`. Any folder depth works, for example `api/platform2/exp/.circleci/config.yml`. Each file is a full config with `version`, `jobs` and `workflows`.
3. Give every job and workflow a name that is unique across services, such as `billing-test`. The configs of all changed folders merge into one pipeline.
4. Push a service change on a branch. Open **setup → path-filtering/filter → Build the mapping from every folder config**. The log lists one line per folder it found. The pipeline then runs only the folders that changed.

The step writes lines in the format that the path-filtering orb already reads:

```
services/billing/.* services/billing/.circleci/config.yml
services/orders/.* services/orders/.circleci/config.yml
```

## What selects a config?

| Git change | Expected selection |
| --- | --- |
| Files under `services/orders/` | The orders config |
| Files under orders and billing | Both configs, merged into one pipeline |
| A new folder with its own `.circleci/config.yml` | The new folder, without a change to the setup config |
| Only files outside every service folder, such as `docs/` or the root `README.md` | The `no-changes` job |

On a feature branch, the orb compares with the merge base of `base-revision`. On the default branch, it compares with the previous commit. The root `.circleci/` folder is skipped, so the setup config never maps itself.

## Shared code

This task watches each service's own folder. If a service also depends on a shared folder, use [service discovery](../service-discovery/README.md), which runs all services for unmapped changes, or [Nx service dependencies](../nx-service-dependencies/README.md), which follows the dependency graph.

| | This task | [Service discovery](../service-discovery/README.md) |
| --- | --- | --- |
| Change to an existing path-filtering setup | One pre-step on the job you have | A new setup job and script |
| Service file | Full config | Jobs plus one workflow |
| Change outside every service folder | `no-changes` job | All registered services |

[Path-filtering orb](https://circleci.com/developer/orbs/orb/circleci/path-filtering)
