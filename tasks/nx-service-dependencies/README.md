# Test services that depend on a changed library

Choose this task when services import code from other projects in the same monorepo. CircleCI compares two Git revisions. Nx identifies the changed projects and their dependents. The continuation orb then runs the selected services’ own CircleCI workflows.

For example, suppose orders and billing both use `libs/pricing`, and the tax service does not. A change to pricing selects orders and billing. A change only to orders selects orders, assuming no other service depends on it. Nx uses the dependencies recorded in your workspace graph.

## Connect the task

1. Use an application checkout with an Nx workspace, a pinned Nx dependency and its lockfile. Run `npx nx graph` locally. Check that each service and shared library appears as a project, with an arrow from each consumer to the library. Declare an Nx implicit dependency when Nx cannot infer one.
2. Save the [Nx setup config](.circleci/config.yml) as `.circleci/config.yml`. Place [discover-nx.cjs](.circleci/discover-nx.cjs) and the [shared workflow generator](../service-discovery/.circleci/discover.cjs) together under `.circleci/` in the application checkout. Enable dynamic configuration and set `DEFAULT_BRANCH` to the branch you merge into.
3. The setup job uses `npm ci` at the workspace root. For a pnpm workspace, install your team’s pinned pnpm version and use `pnpm install --frozen-lockfile` for that step. Match the executor's Node version to your pinned Nx version.
4. Put a [workflow fragment](../service-discovery/services/orders/.circleci/workflow.yml) under `services/NAME/.circleci/workflow.yml` for each service you want to run. Use its real install and test commands. The folder must be the service’s Nx project root. The Nx project name may differ from the folder name. Shared libraries only need a project in Nx.

## Example dependency

If Nx already shows an edge from billing to pricing, use it as is. If billing loads pricing dynamically, declare the dependency in the billing project's Nx configuration. For a library whose Nx name is `@shop/pricing`, add this property to the existing `project.json`:

```json
"implicitDependencies": ["@shop/pricing"]
```

Keep any dependencies already in that list. Run `npx nx graph` again to confirm the edge. Nx also follows indirect dependencies. If billing uses invoice-math and invoice-math uses pricing, a pricing change selects billing.

## See what runs

Change a library on a feature branch. In **discover → select-services**, find **Nx affected projects**, then **Selected**. The first list can include libraries. The second lists services with CircleCI workflows. Check that each expected consumer appears in the pipeline, and that an unrelated service is absent.

The selector runs the workspace’s installed Nx command with the equivalent of:

```text
nx show projects --affected --base=BASE_COMMIT --head=HEAD --json
```

The shared generator supplies the comparison commit. It runs every registered service if Git cannot verify a base. A root lockfile or change outside the known Nx project roots also selects all services. A change only to the root README or top-level docs produces one short reporting job. A failed Nx command fails setup and exposes its error.

[Nx affected projects](https://nx.dev/docs/features/ci-features/affected) · [CircleCI dynamic configuration](https://circleci.com/docs/guides/orchestrate/using-dynamic-configuration/)
