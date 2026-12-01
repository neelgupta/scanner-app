#!/usr/bin/env bash
# Deploys the Card Scanner server (web/, Next.js) to Google Cloud Run with a permanent https address.
#
# One-time, before the first run:
#   1. Attach a billing account to the Google Cloud project (Cloud Run's free tier covers this app's use).
#   2. Sign in:  ~/development/google-cloud-sdk/bin/gcloud auth login
#   3. Create at least one user:  npm run users -- add <username>
#
# Then, from web/:   ./deploy.sh
# Re-run after changing code or .env. For user changes only, `npm run users -- push` is enough.
set -euo pipefail
cd "$(dirname "$0")"

GCLOUD="${GCLOUD:-$(command -v gcloud || echo "$HOME/development/google-cloud-sdk/bin/gcloud")}"
PROJECT="${PROJECT:-saas-workshop-493407}"
REGION="${REGION:-asia-south1}"   # Mumbai
SERVICE="${SERVICE:-card-scanner}"

die() { echo "✗ $*" >&2; exit 1; }

[[ -x "$GCLOUD" ]] || die "gcloud not found. Install the Google Cloud CLI or set GCLOUD=/path/to/gcloud."
"$GCLOUD" auth list --filter=status:ACTIVE --format="value(account)" | grep -q . \
  || die "Not signed in to Google Cloud. Run: $GCLOUD auth login"
[[ -s .env ]] || die ".env is missing. Copy .env.example to .env and fill it in."
[[ -s users.json ]] || die "No users yet. Run: npm run users -- add <username>"

env_value() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
AZ_DI_ENDPOINT="$(env_value AZURE_DOCINTEL_ENDPOINT)"; AZ_DI_KEY="$(env_value AZURE_DOCINTEL_KEY)"
AZ_AI_ENDPOINT="$(env_value AZURE_OPENAI_ENDPOINT)"; AZ_AI_KEY="$(env_value AZURE_OPENAI_KEY)"
AZ_AI_DEPLOYMENT="$(env_value AZURE_OPENAI_DEPLOYMENT)"
GEMINI_API_KEY="$(env_value GEMINI_API_KEY)"; GEMINI_MODEL="$(env_value GEMINI_MODEL)"
USE_AZURE=""
[[ -n "$AZ_DI_ENDPOINT" && -n "$AZ_DI_KEY" && -n "$AZ_AI_ENDPOINT" && -n "$AZ_AI_KEY" && -n "$AZ_AI_DEPLOYMENT" ]] && USE_AZURE=1
[[ -n "$USE_AZURE" || -n "$GEMINI_API_KEY" ]] \
  || die "No card reader configured: fill in the AZURE_* settings (or GEMINI_API_KEY) in .env"
SESSION_SECRET="$(env_value SESSION_SECRET)"; [[ -n "$SESSION_SECRET" ]] || die "SESSION_SECRET is empty in .env"
SCANS_PER_HOUR="$(env_value SCANS_PER_HOUR)"

echo "Project: $PROJECT   Region: $REGION   Service: $SERVICE"
"$GCLOUD" config set project "$PROJECT" --quiet >/dev/null

echo "→ Enabling Cloud Run, Cloud Build, Artifact Registry and Secret Manager (first time takes a minute)…"
"$GCLOUD" services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com --quiet \
  || die "Couldn't enable the APIs. Make sure a billing account is attached to project $PROJECT."

PROJECT_NUMBER="$("$GCLOUD" projects describe "$PROJECT" --format='value(projectNumber)')"
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

# Store a secret (creates it, or adds a new version).
put_secret() { # name, file-or-dash
  local name="$1" src="$2"
  if ! "$GCLOUD" secrets describe "$name" >/dev/null 2>&1; then
    "$GCLOUD" secrets create "$name" --replication-policy=automatic --quiet >/dev/null
  fi
  "$GCLOUD" secrets versions add "$name" --data-file="$src" --quiet >/dev/null
  "$GCLOUD" secrets add-iam-policy-binding "$name" --member="serviceAccount:$RUNTIME_SA" \
    --role=roles/secretmanager.secretAccessor --quiet >/dev/null
}

echo "→ Storing keys and the user list in Secret Manager…"
if [[ -n "$USE_AZURE" ]]; then
  printf '%s' "$AZ_DI_KEY" | put_secret card-scanner-azure-docintel-key -
  printf '%s' "$AZ_AI_KEY" | put_secret card-scanner-azure-openai-key -
fi
[[ -n "$GEMINI_API_KEY" ]] && printf '%s' "$GEMINI_API_KEY" | put_secret card-scanner-gemini-key -
printf '%s' "$SESSION_SECRET" | put_secret card-scanner-session-secret -
put_secret card-scanner-users users.json

# Newer projects build `--source` deploys with the default compute service account.
"$GCLOUD" projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$RUNTIME_SA" \
  --role=roles/run.builder --condition=None --quiet >/dev/null 2>&1 || true

ENV_VARS="USERS_FILE=/secrets/users/users.json"
[[ -n "$SCANS_PER_HOUR" ]] && ENV_VARS+=",SCANS_PER_HOUR=$SCANS_PER_HOUR"
for v in AZURE_DOCINTEL_MODEL AZURE_DOCINTEL_API_VERSION AZURE_OPENAI_API_VERSION EXTRACTOR; do
  val="$(env_value $v)"; [[ -n "$val" ]] && ENV_VARS+=",$v=$val"
done

SECRETS="SESSION_SECRET=card-scanner-session-secret:latest,/secrets/users/users.json=card-scanner-users:latest"
if [[ -n "$USE_AZURE" ]]; then
  ENV_VARS+=",AZURE_DOCINTEL_ENDPOINT=$AZ_DI_ENDPOINT,AZURE_OPENAI_ENDPOINT=$AZ_AI_ENDPOINT,AZURE_OPENAI_DEPLOYMENT=$AZ_AI_DEPLOYMENT"
  SECRETS+=",AZURE_DOCINTEL_KEY=card-scanner-azure-docintel-key:latest,AZURE_OPENAI_KEY=card-scanner-azure-openai-key:latest"
fi
if [[ -n "$GEMINI_API_KEY" ]]; then
  SECRETS+=",GEMINI_API_KEY=card-scanner-gemini-key:latest"
  [[ -n "$GEMINI_MODEL" ]] && ENV_VARS+=",GEMINI_MODEL=${GEMINI_MODEL//,/;}"
fi

echo "→ Building and deploying (3–5 minutes)…"
# One instance keeps the per-user scan limit and login-attempt limit exact; plenty for a small team.
"$GCLOUD" run deploy "$SERVICE" --source . --region "$REGION" --allow-unauthenticated \
  --max-instances 1 --min-instances 0 --memory 512Mi --cpu 1 --timeout 120 \
  --set-env-vars "$ENV_VARS" --set-secrets "$SECRETS" --quiet

URL="$("$GCLOUD" run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"
echo "$URL" > ../release-server-url.txt
echo
echo "✓ Deployed: $URL"
echo "  Saved to release-server-url.txt. Next: cd ../mobile && ./build_release.sh"
