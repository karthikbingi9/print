#!/usr/bin/env bash
# Fresh Ubuntu 26.04 VM. Run with sudo bash setup-printflow-26.04.sh
set -Eeuo pipefail
trap 'echo "Setup failed at line $LINENO. Check the error above." >&2' ERR
[[ $EUID == 0 ]] || { echo "Run with sudo bash $0"; exit 1; }
source /etc/os-release
[[ $ID == ubuntu && $VERSION_ID == 26.04 ]] || { echo "Use Ubuntu 26.04 LTS."; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git openssl docker.io docker-compose-v2 docker-buildx
systemctl enable --now docker
docker compose version
docker buildx version

dir=/opt/printflow
repo=https://github.com/karthikbingi9/print.git
revision=111390261934ce77a568a1ab0fbebad31d14dddf
if [[ ! -d $dir/.git ]]; then
  git clone --no-checkout "$repo" "$dir"
  git -C "$dir" fetch --depth=1 origin "$revision"
  git -C "$dir" checkout --detach "$revision"
fi
cd "$dir"
if [[ $(git remote get-url origin) != "$repo" || $(git rev-parse HEAD) != "$revision" ]]; then
  echo "Different checkout found in $dir. Leaving it unchanged."
  exit 1
fi

umask 077
if [[ ! -e .env ]]; then
  password=$(openssl rand -hex 32)
  cat > .env <<ENV
NODE_ENV=development
PORT=3000
PUBLIC_URL=http://localhost:3000
DB_PASSWORD=$password
DOCKER_DATABASE_URL=postgresql://printflow:$password@db:5432/printflow
RETENTION_MINUTES=60
SCAN_REQUIRED=false
ENV
  unset password
fi
chmod 600 .env

if [[ ! -e compose.override.yaml ]]; then
  cat > compose.override.yaml <<'YAML'
services:
  db:
    restart: unless-stopped
  app:
    restart: unless-stopped
YAML
fi

docker compose config --quiet
docker compose up -d --build --wait --wait-timeout 180 || {
  docker compose logs --tail=50 app db
  exit 1
}
docker compose ps
curl -fsS --max-time 10 http://127.0.0.1:3000/health
echo
echo 'PrintFlow is running. Open http://localhost:3000 through an SSH tunnel.'
