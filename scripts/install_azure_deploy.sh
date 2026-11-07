#!/usr/bin/env bash
# Run once on the existing VM: sudo bash scripts/install_azure_deploy.sh /path/to/deploy-key.pub
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo 'Run this installer with sudo.' >&2; exit 1; }
[[ $# == 1 ]] || { echo 'Supply the dedicated deployment public-key file.' >&2; exit 1; }
ssh-keygen -l -f "$1" >/dev/null
public_key=$(cat "$1")
[[ "$public_key" == ssh-ed25519\ * && "$public_key" != *$'\n'* ]] || exit 1
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
app=/home/azureuser/Team5
deploy_root=/home/azureuser/team5-deploy
[[ -f "$app/.env.server" && -x "$app/.venv/bin/python" ]] || exit 1

install -d -m 700 -o azureuser -g azureuser "$deploy_root" "$deploy_root/releases"
if [[ ! -L "$deploy_root/current" ]]; then
  [[ ! -e "$deploy_root/current" ]] || { echo 'current must be a symlink.' >&2; exit 1; }
  sudo -u azureuser ln -s "$app" "$deploy_root/current"
fi
install -d -m 755 /usr/local/lib/team5
install -m 755 "$source_dir/deploy_azure.py" /usr/local/lib/team5/deploy_azure.py
cat > /usr/local/bin/team5-deploy <<'EOF'
#!/bin/sh
exec /usr/bin/python3.12 -I /usr/local/lib/team5/deploy_azure.py
EOF
chmod 755 /usr/local/bin/team5-deploy
cat > /etc/team5-deploy.json <<'EOF'
{
  "root": "/home/azureuser/team5-deploy",
  "python": "/usr/bin/python3.12",
  "server_config": "/home/azureuser/Team5/.env.server",
  "data_dir": "/srv/team5/data",
  "service": "team5",
  "health_url": "http://127.0.0.1:8000/health"
}
EOF
chmod 644 /etc/team5-deploy.json

install -d -m 700 -o azureuser -g azureuser /home/azureuser/.ssh
touch /home/azureuser/.ssh/authorized_keys
chown azureuser:azureuser /home/azureuser/.ssh/authorized_keys
chmod 600 /home/azureuser/.ssh/authorized_keys
if ! grep -Fq -- "$public_key" /home/azureuser/.ssh/authorized_keys; then
  printf '\nrestrict,command="/usr/local/bin/team5-deploy" %s\n' "$public_key" >> /home/azureuser/.ssh/authorized_keys
fi

install -d -m 755 /etc/systemd/system/team5.service.d
cat > /etc/systemd/system/team5.service.d/50-auto-deploy.conf <<'EOF'
[Service]
WorkingDirectory=/home/azureuser/team5-deploy/current
ExecStart=
ExecStart=/home/azureuser/team5-deploy/current/.venv/bin/python /home/azureuser/team5-deploy/current/scripts/serve_team.py --config /home/azureuser/Team5/.env.server
EOF
systemctl daemon-reload
echo 'Deployment receiver installed. Existing service was not restarted.'
