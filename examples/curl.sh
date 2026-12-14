#!/usr/bin/env bash
# Lists companies, then adds one. Safe to run twice: the Idempotency-Key makes the second run return the same company.
# Needs CRM_URL (for example https://crm.example.com), CRM_WORKSPACE (the workspace id) and CRM_KEY (an API key that may write).
set -euo pipefail
api="$CRM_URL/api/v1/workspaces/$CRM_WORKSPACE"
auth="Authorization: Bearer $CRM_KEY"

curl -fsS -H "$auth" "$api/companies?limit=5"
echo
curl -fsS -H "$auth" -H "Content-Type: application/json" -H "Idempotency-Key: example-curl-company" \
  -d '{"name":"Example Co","domain":"example.com"}' "$api/companies"
echo
