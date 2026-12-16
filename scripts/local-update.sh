#!/usr/bin/env bash
set -euo pipefail
cd /home/alamin/alolabs-projects/alaminn.info
git pull origin main
set -a && source .env && set +a
npx prisma migrate deploy
NODE_ENV=production npm run build
pm2 restart alaminn-info --update-env
pm2 save
curl -fsS http://127.0.0.1:3056/api/health/ready && echo " -> LIVE OK"
