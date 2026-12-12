#!/usr/bin/env bash
set -euo pipefail
nas() { docker compose -p family-finance-nas -f docker-compose.yml "$@"; }
nas build api web
nas up -d --wait postgres
nas run --rm -T --no-deps api npm run db:migrate
nas up -d --no-build --wait api web
