#!/bin/bash
# Prepares the server for Buwana 2.0. Safe to run again: it keeps existing keys, passwords and data,
# and replaces the nginx, service and script files with the ones here.
# It doesn't change SSH, the firewall or DNS. See README.md for the steps before and after.
set -euo pipefail
umask 077
[[ $EUID -eq 0 ]] || { echo "Run this as root" >&2; exit 1; }
here=$(dirname "$(readlink -f "$0")")
for tool in nginx mysql certbot curl git /opt/node26/bin/node; do
  command -v "$tool" > /dev/null || { echo "$tool isn't installed. See README.md" >&2; exit 1; }
done

secret() { openssl rand -hex 32; }
account() { id "$1" &> /dev/null || useradd --system --user-group --no-create-home --home-dir "${2:-/nonexistent}" --shell /usr/sbin/nologin "$1"; }

# Fetches code and installs packages. It can't read any settings.
account buwana-build /var/cache/buwana-build
install -d -m 750 -o buwana-build -g buwana-build /var/cache/buwana-build
install -d -m 755 /etc/buwana /srv/buwana /var/www/acme
install -d -m 750 -o buwana-build -g buwana-build /srv/buwana/repo.git

copy() { # live|test, account, database, port, address
  local name=$1 user=$2 database=$3 port=$4 issuer=$5 settings=/etc/buwana/$1 password
  account "$user"
  install -d -m 750 -o root -g "$user" "$settings"
  # buwana-build passes through this one to reach releases, but can't list it.
  install -d -m 751 -o root -g "$user" "/srv/buwana/$name"
  install -d -m 2750 -o buwana-build -g "$user" "/srv/buwana/$name/releases"

  mysql <<< "CREATE DATABASE IF NOT EXISTS $database CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"

  # Only buwana-database uses this account. It can change this copy's tables, and nothing else.
  if [[ ! -e $settings/schema.cnf ]]; then
    password=$(secret)
    mysql <<< "CREATE USER '$user-schema'@'127.0.0.1' IDENTIFIED BY '$password';
      GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES ON $database.* TO '$user-schema'@'127.0.0.1'"
    printf '[client]\nhost=127.0.0.1\nuser=%s-schema\npassword=%s\n' "$user" "$password" > "$settings/schema.cnf"
  fi

  if [[ ! -e $settings/env ]]; then
    password=$(secret)
    mysql <<< "CREATE USER '$user'@'127.0.0.1' IDENTIFIED BY '$password';
      GRANT SELECT, INSERT, UPDATE, DELETE ON $database.* TO '$user'@'127.0.0.1'"
    cat > "$settings/env" <<- SETTINGS
	# Buwana 2.0, $name copy. Never copy this file into the repository.
	ISSUER=$issuer
	PORT=$port
	COOKIE_KEYS=$(secret)
	EMAIL_CODES_KEY=$(secret)
	KEYS_FILE=$settings/signing-keys.json
	APPS_FILE=$settings/apps.json
	DB2_HOST=127.0.0.1
	DB2_PORT=3306
	DB2_NAME=$database
	DB2_USER=$user
	DB2_PASSWORD=$password
	ACCOUNTS_API_KEY_FILE=$settings/accounts-api-key
	EMAIL_API_KEY_FILE=$settings/email-api-key
	SETTINGS
    if [[ $name == test ]]; then
      # The stand-ins in dev/ answer these addresses, with made-up people.
      cat >> "$settings/env" <<- SETTINGS
	ACCOUNTS_API_URL=http://localhost:3301/api/buwana2_accounts.php
	EMAIL_API_URL=http://localhost:3302/messages
	EMAIL_FROM="Buwana test <no-reply@$(basename "$issuer")>"
	SETTINGS
    else
      # Nothing can be emailed until the last two are replaced with real ones.
      cat >> "$settings/env" <<- SETTINGS
	ACCOUNTS_API_URL=https://buwana.ecobricks.org/api/buwana2_accounts.php
	EMAIL_API_URL=https://email-is-not-set-up.invalid/messages
	EMAIL_FROM="Buwana <no-reply@email-is-not-set-up.invalid>"
	SETTINGS
    fi
  fi

  # Until they are replaced with real ones, these random keys are refused everywhere but the test copy.
  local file
  for file in accounts-api-key email-api-key; do [[ -e $settings/$file ]] || secret > "$settings/$file"; done
  [[ -e $settings/apps.json ]] || echo '[]' > "$settings/apps.json"
  if [[ ! -e $settings/signing-keys.json ]]; then
    /opt/node26/bin/node --input-type=module --eval "
      const { generateKeys } = await import('$here/../src/keys.ts');
      process.stdout.write(JSON.stringify(generateKeys(), null, 2));" > "$settings/signing-keys.json"
  fi
  if [[ $name == test ]]; then
    # Adds the made-up apps at /test-app/, and keeps any others in the file.
    /opt/node26/bin/node --input-type=module --eval "
      const { addTestApps } = await import('$here/../dev/test-apps.ts');
      addTestApps('$settings/apps.json', '$issuer');"
  fi
  # schema.cnf stays readable by root alone: the app must not be able to change its tables.
  for file in env signing-keys.json apps.json accounts-api-key email-api-key; do
    chown "root:$user" "$settings/$file"
    chmod 640 "$settings/$file"
  done
}
copy live buwana buwana 3300 https://buwana.org
copy test buwana-test buwana_test 3310 https://test.buwana.org

install -m 755 "$here"/bin/* /usr/local/sbin/
install -m 644 "$here"/systemd/* /etc/systemd/system/
systemctl daemon-reload

# The deploy account may release a version that is on main and has passed its checks. Nothing else.
if id deploy &> /dev/null; then
  echo 'deploy ALL=(root) NOPASSWD: /usr/local/sbin/buwana-release' > /etc/sudoers.d/buwana.new
  chmod 440 /etc/sudoers.d/buwana.new
  visudo --check --quiet --file /etc/sudoers.d/buwana.new
  mv /etc/sudoers.d/buwana.new /etc/sudoers.d/buwana
fi

install -m 644 "$here/nginx/basics.conf" /etc/nginx/conf.d/00-basics.conf
install -m 644 "$here/nginx/https.conf" /etc/nginx/snippets/buwana-https.conf
install -m 644 "$here/nginx/proxy.conf" /etc/nginx/snippets/buwana-proxy.conf
for site in buwana.org test.buwana.org; do
  install -m 644 "$here/nginx/$site" "/etc/nginx/sites-available/$site"
  if [[ -e /etc/letsencrypt/live/$site/fullchain.pem ]]; then
    ln -sfn "../sites-available/$site" "/etc/nginx/sites-enabled/$site"
  else
    echo "$site has no certificate yet, so its site stays off. See README.md"
  fi
done
nginx -t
systemctl reload nginx
echo "The server is prepared"
