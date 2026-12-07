#!/usr/bin/env bash
# Creates one CircleCI project for one service folder: the project, its pipeline, an "All pushes" trigger,
# and dynamic config. Run it once per service. It needs the CircleCI CLI (logged in) and jq.
#
# Usage:   ./create-service-project.sh <org-slug> <service-name> <github-repo-id> [service-folder]
# Example: ./create-service-project.sh circleci/AbC123dEf billing 123456789 services/billing
# Repo ID: gh api repos/OWNER/REPO --jq .id
set -euo pipefail

ORG_SLUG="$1"
SERVICE="$2"
REPO_ID="$3"
SERVICE_DIR="${4:-services/$SERVICE}"

project=$(circleci project create "$SERVICE" --org "$ORG_SLUG" --json)
project_id=$(jq -r .id <<<"$project")
project_slug=$(jq -r .slug <<<"$project")

definition_id=$(circleci pipeline create \
  --project-id "$project_id" \
  --name "$SERVICE" \
  --description "Runs when $SERVICE_DIR changes" \
  --config-provider github_app \
  --config-repo-id "$REPO_ID" \
  --config-file "$SERVICE_DIR/.circleci/setup.yml" \
  --checkout-provider github_app \
  --checkout-repo-id "$REPO_ID" \
  --json | jq -r .id)

circleci project trigger create \
  --project-id "$project_id" \
  --pipeline-definition-id "$definition_id" \
  --repo-id "$REPO_ID" \
  --event-preset all-pushes >/dev/null

circleci project setting set dynamic-config true --project "$project_slug" >/dev/null

echo "Created $SERVICE: project $project_slug, config $SERVICE_DIR/.circleci/setup.yml"
