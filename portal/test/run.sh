#!/usr/bin/env bash
# All portal suites. Exit non-zero on any failure. CI calls this.
set -euo pipefail
cd "$(dirname "$0")"
node ../bin/join.mjs check
node --check ../src/index.js && (cd ../../directory && node build.mjs >/dev/null) && git -C ../.. diff --quiet -- directory/src/index.js directory/directory.mjs || { echo "!! directory/src/index.js is stale: run directory/build.mjs and commit"; exit 1; }
for t in sec-test sec-thread-test m15-test crawl-test a2a-conformance identity-test directory-test directory-table-test fly-test install-test seed-test ghosts-test thread-test moved-test box-test cli-test kv-budget-test do-store-test overnight-test link-test guest-test flip-test loop-test permission-test outcome-test answers-test calls-test haah-test anywhere-test own-update-test move-test review-test card-test refresh-test tools-test words-test sayings-test brain-test update-card-test connect-test yes-from-both-test ready-words-test host-test settled-test username-test one-username-test mazel-inbox-test private-link-test first-session-test times-test standing-need-test weekly-refresh-test match-test update-test new-version-test data-test stays-test backup-test inbox-card-test source-test security-fixes-test; do
  echo "== $t"
  out=$(node "$t.mjs" 2>&1 | grep -vE 'MODULE_TYPELESS|Reparsing|eliminate this|trace-warnings') || true
  echo "$out" | grep -E 'passed|skipping|^FAIL' || true
  # A test that skips itself has tested nothing. Only the one that needs a live portal may, and in the public copy, which has no history, the update test.
  if echo "$out" | grep -q "skipping" && [ "$t" != live-peer ] && [ -d ../../door ]; then echo "!! $t skipped itself"; exit 1; fi
  if ! echo "$out" | grep -qE "[0-9]+ passed, 0 failed|skipping" || echo "$out" | grep -qE "^FAIL|[1-9][0-9]* failed"; then echo "$out" | grep -E '^FAIL|Error' | head; echo "!! $t failed"; exit 1; fi
done
# Fixture drift: the committed fixtures must equal what the Worker emits now.
echo "== fixtures"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/mazel-fixtures.XXXXXX"); (cd "$tmp" && mkdir fixtures && cp "$OLDPWD"/write-fixtures.mjs . && sed -i.bak "s#'../src/index.js'#'$OLDPWD/../src/index.js'#" write-fixtures.mjs && node write-fixtures.mjs >/dev/null 2>&1)
mask() { sed -E 's/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32}/ID/g; s/"(publicKey|oldKey|newKey|sig|newSig|protected|signature|kid|keyId|oldKid|newKid|timestamp|signedAt|at|castAt|createdAt)": "[^"]*"/"\1": "X"/g' "$1"; }
for f in agent-card item send-message ack actions pulse-config handle-record rotation-record cast; do
  # ids are random per run; compare with ids masked
  if ! diff <(mask "fixtures/$f.json") <(mask "$tmp/fixtures/$f.json") >/dev/null; then echo "!! fixture drift: portal/test/fixtures/$f.json no longer matches the Worker. Re-run: node write-fixtures.mjs"; rm -rf "$tmp"; exit 1; fi
done; rm -rf "$tmp"; echo "fixtures match the Worker"
echo "all suites green"
