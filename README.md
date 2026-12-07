# Compass Digital CI/CD starters

## Run your first build

1. Copy [`.circleci/config.yml`](.circleci/config.yml) into your Node.js application repository at the same path.
2. Confirm the repository has a root `package-lock.json` and an `npm test` script.
3. Connect the application repository to CircleCI and run the pipeline on your branch.

The starter runs `npm ci`, caches packages by lockfile, and runs your tests. It requires no AWS credentials. If you keep the config separately, select it as **Config Source** and your application as **Checkout Source** in a GitHub App pipeline.

## Choose a delivery example

Open the task you want to add. To use the examples together, follow the [AWS delivery setup](examples/README.md).

| Task | What the example does |
| --- | --- |
| [Build only changed services](examples/.circleci/config.yml#L29) | Maps paths in the application checkout to service workflows. |
| [Select workflows for a large monorepo](tasks/service-discovery/README.md) | Discover changed services by folder. Each team adds its workflow beside its service. |
| [Keep path-filtering without a central list](tasks/path-filtering-discovery/README.md) | Builds the path-filtering mapping from each folder's config when the pipeline runs. |
| [Give each service its own CircleCI project](tasks/project-per-service/README.md) | One project per service on the same repository, so each team sees its own runs. |
| [Test services that depend on a changed library](tasks/nx-service-dependencies/README.md) | Use Nx to select direct and indirect consumers and run their CircleCI workflows. |
| [Build once and push to ECR](examples/services/catalog/.circleci/jobs/build-catalog.yml) | Uses Docker layer caching and an immutable commit tag. |
| [Deploy to Lambda](examples/services/orders-api/.circleci/jobs/deploy-orders-api-dev.yml) | Deploys the web function and two workers from one ZIP. Includes an [optional SAM template](examples/services/orders-api/template.yaml). |
| [Deploy to ECS](examples/services/notifications/.circleci/jobs/deploy-notifications-dev.yml) | Updates the service to the task definition for the selected image digest. |
| [Deploy to EKS](examples/services/catalog/.circleci/jobs/deploy-catalog-dev.yml) | Deploys the selected image with a [Helm chart](examples/services/catalog/chart). |
| [Promote a release](examples/.circleci/deploy.yml#L84) | Deploys the selected commit to the chosen environment without rebuilding it. |
| [Roll back a release](examples/.circleci/rollback.yml) | Restores a previous Lambda version, ECS task definition, or Helm revision. |
| [Validate with Dynatrace](examples/.circleci/deploy.yml#L127) | Checks the failure rate and rolls back when it crosses the threshold. |
| [Notify the committer in Slack](examples/.circleci/continuation/@shared.yml#L79) | Looks up the Slack member in the [identity map](examples/config/github-slack-users.json). |
| [Assume an AWS role with OIDC](examples/.circleci/continuation/@shared.yml#L13) | Uses a [trust policy](examples/infra/aws/oidc-trust-policy.template.json) scoped to the project, repository and branch. |
| [Report builds and deployments to Jira](examples/.circleci/continuation/@shared.yml#L58) | Links events to issues. Use the commit time and first successful production deployment to measure lead time. |
| [Alert PagerDuty](examples/.circleci/deploy.yml#L135) | Opens an incident after a failed production deployment. |
