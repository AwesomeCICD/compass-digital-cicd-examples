# Compass Digital CI/CD examples

Use CircleCI to test the code in your application repository. This starter assumes Node.js, a root `package-lock.json`, and an `npm test` command.

## Run your first build

1. Add a **GitHub App** pipeline in your CircleCI project's settings.
2. Set **Config Source** to your copy of this repository. Select [`.circleci/config.yml`](.circleci/config.yml).
3. Set **Checkout Source** to your application repository. The GitHub App needs access to both repositories.
4. Run the pipeline with the config from `main` and the application branch you want to test.

The job runs `npm ci` and `npm test` in the application checkout. It only needs repository access. For automatic builds, add a push trigger on the application repository. [CircleCI pipeline setup](https://circleci.com/docs/guides/orchestrate/pipelines/#set-up-pipelines)
