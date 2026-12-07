# Give each service its own CircleCI project

Each team opens its own project page and sees its own service's runs. All the projects use the same repository. Each project reads only its own entry file, so no file lists every service.

## Connect one service

1. Copy the [orders setup](services/orders/.circleci/setup.yml) and [orders config](services/orders/.circleci/config.yml) to `YOUR-SERVICE-FOLDER/.circleci/`. In `setup.yml`, replace `services/orders` with your folder. For example, from this task folder:

   ```
   mkdir -p services/billing/.circleci
   sed 's|services/orders|services/billing|g' services/orders/.circleci/setup.yml > services/billing/.circleci/setup.yml
   ```

   Set `base-revision` to your default branch, for example `master`.
2. Set the install and test steps in `config.yml` to your team's usual commands. Job names only need to be unique inside the service, because each project runs its own pipeline.
3. Commit both files to your default branch.
4. Create the CircleCI project for the service. Use [`create-service-project.sh`](create-service-project.sh) with the [CircleCI CLI](https://cli.circleci.com) logged in and `jq` installed:

   ```
   ./create-service-project.sh <org-slug> billing "$(gh api repos/OWNER/REPO --jq .id)" services/billing
   ```

   The script creates the project, a GitHub App pipeline that reads `services/billing/.circleci/setup.yml`, an **All pushes** trigger and **Dynamic Configuration**. Run it once per service.
5. Push a change to the service on a branch. The service's project runs **setup → path-filtering**, then the service workflow.

## What runs on a push?

| Git change | The changed service's project | Every other service's project |
| --- | --- | --- |
| Files in one service folder | Setup, then the service workflow | Setup only: one short `path-filtering` job, no workflow after it |
| Files in two service folders | Both projects run their workflows | Setup only |
| Only files outside every service folder | Setup only | Setup only |

When the folder did not change, the setup job ends the pipeline with the continuation API's empty config. That is the same call as the continuation orb's `finish` command.

## Shared code

If a service also depends on a shared folder, add a second mapping line in its `setup.yml`:

```yaml
mapping: |
  services/billing/.* services/billing/.circleci/config.yml
  libs/payments/.* services/billing/.circleci/config.yml
```

## Limits

- GitHub App triggers cannot filter on changed paths. Every push starts one short setup job in every service project. With 100 services, one push starts 100 setup jobs, and each project page lists a setup-only entry for other teams' pushes.
- A new service needs its CircleCI project once. The script does that step.
- On the default branch, the orb compares with the previous commit.

[Set up multiple pipelines and projects](https://circleci.com/docs/guides/orchestrate/set-up-multiple-configuration-files-for-a-project/)
