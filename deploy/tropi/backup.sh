#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /srv/apps/tropi/deploy/tropi
dest=/srv/apps/tropi-backups
install -d -m 0750 -g deploy "$dest"
work=$(mktemp -d /run/tropi-backup.XXXXXXXX)
out="$dest/tropi-$(date -u +%Y%m%dT%H%M%SZ).tar.gz.age"
cleanup(){ rm -rf -- "$work"; rm -f -- "$out.partial"; }
trap cleanup EXIT
docker compose exec -T db pg_dump -U n8n -Fc n8n > "$work/n8n.dump"
docker compose exec -T gateway node -e "const {DatabaseSync,backup}=require('node:sqlite');const fs=require('node:fs');const file='/tmp/tropi-backup-'+process.pid;const db=new DatabaseSync('/app/.runtime/turismo.sqlite',{readOnly:true});backup(db,file).then(()=>{db.close();process.stdout.write(fs.readFileSync(file));fs.unlinkSync(file)}).catch(()=>process.exit(1))" > "$work/turismo.sqlite"
docker compose exec -T gateway cat /app/.runtime/vapid.json > "$work/vapid.json"
cp .env gateway.env compose.yaml Caddyfile "$work/"
tar -C "$work" -czf - . | age -R /etc/tropi-backup-recipient -o "$out.partial"
chgrp deploy "$out.partial"
chmod 0640 "$out.partial"
mv "$out.partial" "$out"
find "$dest" -maxdepth 1 -name 'tropi-*.tar.gz.age' -mtime +13 -delete
