#!/bin/bash
# Runs every app test in headless Chrome against a pretend Supabase (nothing touches the real one).
# Needs: Node.js, Python 3, Google Chrome. First time: run "npm install" in this folder.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm install --no-audit --no-fund
rm -rf app && mkdir app && cp ../index.html ../sw.js ../manifest.json ../*.png app/
sed -e "s#https://[a-z0-9]*\.supabase\.co#https://demo.supabase.co#" -e "s#sb_publishable_[A-Za-z0-9_-]*#demo-key#" ../config.js > app/config.js
python3 make-test-xlsx.py
(cd app && exec python3 -m http.server 8766 >/dev/null 2>&1) & SERVER=$!; sleep 1
FAILS=0
for t in test-fixes.js test-fixes2.js test-batch3.js test-code.js test-swipe.js test-csp-import.js test-today-repeat.js test-stuck.js test-safeguards.js test-batch4.js test-batch5.js test-net.js; do
  echo "=== $t"
  perl -e 'alarm 300; exec @ARGV' node "$t" > .last-test.log 2>&1 < /dev/null; code=$?; cat .last-test.log
  if [ $code -ne 0 ] || grep -qE "^FAIL|PAGE ERROR|^Error|errors/CSP: [^n]" .last-test.log; then FAILS=$((FAILS+1)); echo "  ^ problem (exit $code)"; fi
done
kill $SERVER 2>/dev/null; rm -f .last-test.log
echo; [ $FAILS -eq 0 ] && echo "ALL TESTS PASSED" || { echo "$FAILS TEST FILE(S) HAD PROBLEMS"; exit 1; }
