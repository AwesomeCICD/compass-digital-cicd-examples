# AWS delivery setup

Use the [first-build config](../.circleci/config.yml) until you are ready to deploy to dev. In the delivery example, a merge to `main` builds the changed services and deploys them to dev.

## Match the examples to your application

| Example service | Application inputs | AWS target |
| --- | --- | --- |
| `orders-api` | Lambda code under `services/orders-api/src/` and a root `test:orders-api` npm script | One S3 artifact bucket and three Lambda functions with a `live` alias. The [SAM template](services/orders-api/template.yaml) shows the handler names. |
| `notifications` | A Dockerfile under `services/notifications/` and a root `test:notifications` npm script | An immutable ECR repository and an ECS service. |
| `catalog` | A Dockerfile under `services/catalog/` and a root `test:catalog` npm script | An immutable ECR repository, an EKS cluster and a namespace per environment. |

For Lambda, include runtime dependencies in `services/orders-api/src/`. Adapt the [health event](services/orders-api/health-event.json) to your handler. The candidate must return a 2xx response before it receives traffic.

1. On an application branch, merge this folder's contents, including its hidden `.circleci` directories, into the application root. Preserve the relative paths.
2. Adapt the service names, paths and test commands to your application. The shared test job runs `npm test`.
3. Create the AWS targets and CircleCI contexts below before merging to `main`.
4. Enable dynamic configuration in the CircleCI project. Use [`.circleci/config.yml`](.circleci/config.yml) as the CI definition.
5. Add [deploy](.circleci/deploy.yml) and [rollback](.circleci/rollback.yml) pipeline definitions. Select them in **Project Settings → Deploys**. Use the component names above with environments `dev`, `staging` and `production`.

The delivery jobs load their helper files from the application checkout. A known comparison base selects changed services. When the base is unavailable, the pipeline selects all three.

## Connect AWS

Create project-restricted contexts named `compass-poc-aws-dev`, `compass-poc-aws-staging` and `compass-poc-aws-production`, or update the workflow references to match yours. Fill in the [OIDC trust policy](infra/aws/oidc-trust-policy.template.json) for each role. Use your project ID and protected branch.

| Set in each context | Values |
| --- | --- |
| AWS identity | `AWS_ROLE_ARN`, `AWS_REGION` |
| Lambda | `LAMBDA_ARTIFACT_BUCKET`. Set `LAMBDA_FUNCTION_PREFIX` if your names differ from `orders-api-ENVIRONMENT-FUNCTION`. |
| Registry | `ECR_REGISTRY`, `NOTIFICATIONS_ECR_REPOSITORY`, `CATALOG_ECR_REPOSITORY` |
| ECS | `NOTIFICATIONS_ECS_CLUSTER`, `NOTIFICATIONS_ECS_SERVICE`. Set `NOTIFICATIONS_CONTAINER_NAME` if the container name differs from `notifications`. |
| EKS | `EKS_CLUSTER_NAME`, `KUBERNETES_NAMESPACE`. Grant the deployment role access to the target namespace. |

Use the same artifact bucket and image repositories across environments. Keep previous Lambda versions, ECS task definitions, Helm revisions and artifacts available for rollback.

## Enable an integration

| Integration | Settings |
| --- | --- |
| Dynatrace | In production, set `DYNATRACE_ENABLED=true`, `DYNATRACE_BASE_URL`, `DYNATRACE_API_TOKEN`, `DYNATRACE_METRIC_SELECTOR` and `DYNATRACE_MAX_FAILURE_RATE`. Scope the metric to the service and release. |
| Slack | Enable `slack_enabled`. Set `SLACK_ACCESS_TOKEN` and `SLACK_DEFAULT_CHANNEL` for the job. Replace the entries in the [committer map](config/github-slack-users.json). |
| Jira | Connect CircleCI for Jira, make `JIRA_WEBHOOK_URL` available to both test and deployment jobs, and enable `jira_enabled`. Include the issue key in the branch or commit. |
| PagerDuty | Set `PAGERDUTY_ENABLED=true` and `PAGERDUTY_ROUTING_KEY` in the production context. |

For a production Lambda release, the web alias sends 10% of traffic to the candidate. Both workers stay on the previous version until approval. If you cancel the approval, use the rollback pipeline to restore the previous release.
