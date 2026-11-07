#!/usr/bin/env bash
set -euo pipefail

: "${AZURE_DEPLOY_HOST:?Set the AZURE_DEPLOY_HOST repository variable}"
: "${AZURE_DEPLOY_USER:?Set the AZURE_DEPLOY_USER repository variable}"
: "${AZURE_DEPLOY_KNOWN_HOSTS:?Set the verified AZURE_DEPLOY_KNOWN_HOSTS variable}"
: "${AZURE_DEPLOY_SSH_KEY:?Set the AZURE_DEPLOY_SSH_KEY repository secret}"
: "${GITHUB_SHA:?Missing source commit}"
: "${RUNNER_TEMP:?Missing Actions temporary directory}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]] || exit 1
[[ "$AZURE_DEPLOY_HOST" =~ ^[a-zA-Z0-9.-]+$ ]] || exit 1
[[ "$AZURE_DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || exit 1

umask 077
deploy_tmp=$(mktemp -d "$RUNNER_TEMP/team5-deploy.XXXXXX")
trap 'rm -rf -- "$deploy_tmp"' EXIT
printf '%s\n' "$AZURE_DEPLOY_SSH_KEY" > "$deploy_tmp/key"
printf '%s\n' "$AZURE_DEPLOY_KNOWN_HOSTS" > "$deploy_tmp/known_hosts"
unset AZURE_DEPLOY_SSH_KEY
ssh_args=(-i "$deploy_tmp/key" -o BatchMode=yes -o IdentitiesOnly=yes
  -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$deploy_tmp/known_hosts"
  -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=6)
target="$AZURE_DEPLOY_USER@$AZURE_DEPLOY_HOST"

# Bundle the tested commit, never untracked files, environment files or user data.
git archive --format=tar.gz --output="$deploy_tmp/release.tar.gz" "$GITHUB_SHA" \
  backend analysis configs scripts pyproject.toml
ssh "${ssh_args[@]}" "$target" "deploy $GITHUB_SHA" < "$deploy_tmp/release.tar.gz"
ssh "${ssh_args[@]}" "$target" status
curl --fail --silent --show-error --retry 5 --retry-delay 2 --max-time 15 \
  "https://$AZURE_DEPLOY_HOST/health"
printf '\nDeployed commit `%s` to Azure; API and worker checks passed.\n' "$GITHUB_SHA" >> "$GITHUB_STEP_SUMMARY"
