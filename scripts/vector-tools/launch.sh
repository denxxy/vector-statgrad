#!/bin/bash
set -eu
cd /workspace/vector-tools
umask 077
service() {
  local name=$1; shift
  nohup /usr/sbin/runuser -u vector-tools -- /usr/bin/env -i HOME="$PWD/state" \
    PATH="$PWD/env/bin:/opt/conda/bin:/usr/bin:/bin" SEARXNG_SETTINGS_PATH="$PWD/state/settings.yml" \
    LANG=C.UTF-8 PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 TOKENIZERS_PARALLELISM=false \
    /usr/bin/flock -n "state/$name.lock" "$@" </dev/null >>"$name.log" 2>&1 &
}
service search "$PWD/searx-env/bin/python" -m gunicorn --chdir "$PWD/searxng" --bind 127.0.0.1:18888 --workers 1 --threads 3 --timeout 65 searx.webapp:app
service lt java -Xms64m -Xmx520m -XX:ActiveProcessorCount=2 -cp LanguageTool-6.6/languagetool-server.jar org.languagetool.server.HTTPServer --port 18081
service worker "$PWD/env/bin/python" -u worker.py
