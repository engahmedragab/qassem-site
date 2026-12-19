#!/usr/bin/env bash
# Applies .do/app.yaml with the blog service's secrets filled in, then deploys.
#
#   blog-api/deploy.sh            # keep the existing API token (or make one the first time)
#   blog-api/deploy.sh --rotate   # make a new API token (Ouriiii needs the new one)
#
# Secrets come from ~/.config/qassem/: blog-api-token and spaces.env (both mode 600).
# The API token lives in ~/.config/qassem/blog-api-token (mode 600). It is never
# printed: put it in the Secure Vault from that file.
set -euo pipefail
cd "$(dirname "$0")/.."

APP_ID=0bdd9c58-1840-446e-86d0-e91a2c0cfbb3
CLUSTER=d46a52a0-b3c6-4d3b-a59d-976f2a76f897
DB=qassem_blog
TOKEN_FILE="$HOME/.config/qassem/blog-api-token"

mkdir -p "$(dirname "$TOKEN_FILE")"
if [[ "${1:-}" == "--rotate" || ! -s "$TOKEN_FILE" ]]; then
  (umask 077; openssl rand -base64 48 | tr -d '\n=' | tr '+/' '-_' > "$TOKEN_FILE")
  echo "new API token written to $TOKEN_FILE"
fi

export BLOG_API_TOKEN="$(cat "$TOKEN_FILE")"
PASS=$(doctl databases user get "$CLUSTER" "$DB" --format Password --no-header)
HOSTPORT=$(doctl databases connection "$CLUSTER" --format Host,Port --no-header | awk '{print $1":"$2}')
export DATABASE_URL="postgresql://$DB:$PASS@$HOSTPORT/$DB"
export DATABASE_CA_CERT="$(doctl databases get-ca "$CLUSTER" --format Certificate --no-header)"

# Spaces key scoped to the qassem-blog-media bucket (read/write only there).
set -a; . "$HOME/.config/qassem/spaces.env"; set +a

SPEC=$(mktemp); trap 'rm -f "$SPEC"' EXIT
python3 - .do/app.yaml "$SPEC" <<'PY'
import json, os, sys
src, out = sys.argv[1], sys.argv[2]
s = open(src).read()
for k in ("BLOG_API_TOKEN", "DATABASE_URL", "DATABASE_CA_CERT", "SPACES_KEY", "SPACES_SECRET"):
    s = s.replace(f"__{k}__", json.dumps(os.environ[k]))  # JSON strings are valid YAML
open(out, "w").write(s)
PY

doctl apps update "$APP_ID" --spec "$SPEC" >/dev/null
echo "spec applied; deploying..."
doctl apps create-deployment "$APP_ID" --wait --format ID,Phase
