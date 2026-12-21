#!/bin/sh
# Writes the runtime config the web app reads on start. The bundle itself has no build-time environment.
set -eu
api="${QD_API_URL:-/api}"
printf '{ "apiUrl": "%s" }\n' "$api" > /usr/share/nginx/html/config.json
echo "quarterdeck web: apiUrl=$api"
