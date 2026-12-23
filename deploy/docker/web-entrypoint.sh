#!/bin/sh
# Writes the runtime config the web app reads on start. The bundle itself has no build-time environment.
set -eu
api="${QS_API_URL:-/api}"
printf '{ "apiUrl": "%s" }\n' "$api" > /usr/share/nginx/html/config.json
echo "quarterstack web: apiUrl=$api"
