#!/usr/bin/env bash
set -euo pipefail

repo=CodecWang/day-r
api="repos/$repo"
environment=performance-approval
ruleset=main-quality-gate
owner=CodecWang

fail() { echo "$*" >&2; exit 1; }
case "${1:-}" in
  environment) [[ $# == 1 ]] || fail 'Usage: configure.sh environment' ;;
  protect) [[ $# == 2 && $2 =~ ^[0-9a-f]{40}$ ]] || fail 'Usage: configure.sh protect <40-character PR head SHA>' ;;
  *) fail 'Usage: configure.sh environment | protect <40-character PR head SHA>' ;;
esac

[[ $(gh api "$api" --jq '.permissions.admin') == true ]] || fail "Administrator access required for $repo"
owner_id=$(gh api "users/$owner" --jq '.id')
[[ $owner_id =~ ^[0-9]+$ ]] || fail 'Could not resolve the owner ID'

if [[ $1 == environment ]]; then
  existing=$(gh api --paginate "$api/environments" --jq '.environments[].name')
  if ! grep -Fxq "$environment" <<< "$existing"; then
    jq -n --argjson id "$owner_id" '{
      prevent_self_review: false, reviewers: [{type:"User", id:$id}], deployment_branch_policy:null
    }' | gh api --method PUT "$api/environments/$environment" --input - --silent
  fi
fi

gh api "$api/environments/$environment" | jq -e --argjson id "$owner_id" '
  any(.protection_rules[];
    .type == "required_reviewers" and .prevent_self_review == false and
    (.reviewers | length == 1) and .reviewers[0].reviewer.id == $id)
' >/dev/null || fail "Check the existing $environment environment manually; expected only $owner, self-review allowed."
echo "Verified $environment reviewer: $owner"
if [[ $1 == environment ]]; then exit 0; fi

for path in .github/CODEOWNERS .github/workflows/quality-gate.yml .github/workflows/ci.yml tools/quality-gate/budgets.json; do
  gh api "$api/contents/$path?ref=main" --silent
done
gh api "$api/commits/$2/check-runs?per_page=100&filter=latest" |
  jq -e --arg sha "$2" '
    [.check_runs[] | select(.head_sha == $sha and .app.slug == "github-actions" and
      .app.id == 15368 and .conclusion == "success" and
      (.completed_at | fromdateiso8601) >= (now - 604800)) | .name] as $passed |
    (["CI / Required", "Quality Gate / Required"] - $passed) == []
  ' >/dev/null || fail 'Both GitHub Actions checks must have succeeded on this SHA in the last seven days.'

existing=$(gh api --paginate "$api/rulesets" --jq '.[].name')
if grep -Fxq "$ruleset" <<< "$existing"; then
  fail "Ruleset $ruleset exists; refusing to replace it."
fi

gh api --method POST "$api/rulesets" --input - --jq '{id,name,enforcement}' <<'JSON'
{
  "name": "main-quality-gate",
  "target": "branch",
  "enforcement": "active",
  "conditions": {"ref_name":{"include":["refs/heads/main"],"exclude":[]}},
  "bypass_actors": [],
  "rules": [
    {"type":"deletion"},
    {"type":"non_fast_forward"},
    {"type":"pull_request","parameters":{
      "required_approving_review_count":0,
      "dismiss_stale_reviews_on_push":true,
      "require_code_owner_review":true,
      "require_last_push_approval":false,
      "required_review_thread_resolution":true
    }},
    {"type":"required_status_checks","parameters":{
      "strict_required_status_checks_policy":true,
      "required_status_checks":[
        {"context":"CI / Required","integration_id":15368},
        {"context":"Quality Gate / Required","integration_id":15368}
      ]
    }}
  ]
}
JSON
