#!/usr/bin/env bash
# Sets up Edit Studio's server once: sign-in, credits and the AI key. Made for Google Cloud Shell (shell.cloud.google.com), where nothing has to be installed.
# Safe to run again: every step looks at what is there already.
set -euo pipefail
cd "$(dirname "$0")"
# gcloud must never wait for an answer to a question that is not shown.
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
FB="npx -y firebase-tools@16"; REGION=asia-south1; PACKAGE=com.twishiv.editstudio
SHAS="C977B8F17FC6950B8458CF7A62C8723122F0FFC4 BCC536D9FF69CD694E1FF9E7528E9C68E01EF2300D4842139CBE9BD162DB41A8" # who signs the app; public, not a secret
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
stop() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }
ask() { local v=""; while [ -z "$v" ]; do read -r -p "$1: " v; done; printf '%s' "$v"; }

say "1 of 8  Your project"
ERR="$(mktemp)"; trap 'rm -f "$ERR"' EXIT
has() { case "$1" in *"$2"*) return 0 ;; *) return 1 ;; esac; }
has "$($FB login:list 2>/dev/null || true)" "Logged in" || $FB login --no-localhost
P="${1:-$(ask 'Project ID (Firebase console, Project settings)')}"
gcloud projects describe "$P" >/dev/null 2>&1 || stop "there is no project with the ID $P in this Google account."
[ "$(gcloud billing projects describe "$P" --format='value(billingEnabled)' 2>/dev/null)" = "True" ] || stop "the project is not on the Blaze plan yet. In the Firebase console: Upgrade, choose Blaze, then run this again."
# Never touch a project that something else lives in: its database rules and web page would be replaced.
if [ ! -e ".started-$P" ]; then
  OURS="$(gcloud functions describe api --region "$REGION" --project "$P" --format='value(labels.firebase-functions-codebase)' 2>/dev/null || true)"
  OTHER="$(gcloud firestore databases list --project "$P" --format='value(name)' 2>/dev/null || true)$(gcloud functions list --project "$P" --format='value(name)' 2>/dev/null || true)"
  if [ "$OURS" != "edit-studio" ] && [ -n "$OTHER" ]; then stop "the project $P is already used by something else. Make a new, empty Firebase project for Edit Studio and run this again."; fi
  touch ".started-$P"
fi
has "$($FB projects:list --json 2>/dev/null || true)" "\"$P\"" || $FB projects:addfirebase "$P"
printf '{ "projects": { "default": "%s" } }\n' "$P" > .firebaserc

say "2 of 8  Who you are"
if [ ! -s owner.json ]; then
  echo "People see the name and contact address in the privacy policy."
  N="$(ask 'Your name or business name')"; C="$(ask 'Contact email address for users')"
  N="$N" C="$C" node -e 'require("fs").writeFileSync("owner.json", JSON.stringify({ name: process.env.N, contact: process.env.C }))'
fi
if ! grep -qs OWNER_EMAIL "functions/.env.$P"; then
  O="$(ask 'Your Google (Gmail) address: signing in to the app with Google and this address opens the Owner page')"
  printf 'OWNER_EMAIL=%s\n' "$O" > "functions/.env.$P"
fi

say "3 of 8  Switching on the Google services that are needed"
gcloud services enable --project "$P" firebase.googleapis.com identitytoolkit.googleapis.com firestore.googleapis.com cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com playintegrity.googleapis.com firebasehosting.googleapis.com compute.googleapis.com
# New projects give the account that builds and runs the server no rights at all. It needs these: build, read and write the credits, look up who signs in.
RUNS="$(gcloud projects describe "$P" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
for ROLE in cloudbuild.builds.builder datastore.user firebaseauth.admin; do
  for TRY in 1 2 3 4 5 6; do # the account itself can take a minute to appear
    if gcloud projects add-iam-policy-binding "$P" --member "serviceAccount:$RUNS" --role "roles/$ROLE" --condition=None >/dev/null 2>"$ERR"; then break; fi
    if [ "$TRY" = 6 ]; then cat "$ERR" >&2; stop "the server's account could not be given the role $ROLE."; fi; sleep "${WAIT:-10}"
  done
done

say "4 of 8  Your Google AI key"
if gcloud secrets versions access latest --secret GEMINI_KEY --project "$P" >/dev/null 2>&1; then echo "Already saved."; else
  echo "Paste the key from aistudio.google.com/apikey. It is kept in Google's Secret Manager, never in the app or the code."
  $FB functions:secrets:set GEMINI_KEY --project "$P"
fi
# Try the key once. Asking for the list of models is free. The key goes in through a file handle, so it never shows in a list of running programs.
CODE="$(curl -s -o /dev/null -w '%{http_code}' -H @<(printf 'x-goog-api-key: %s' "$(gcloud secrets versions access latest --secret GEMINI_KEY --project "$P")") https://generativelanguage.googleapis.com/v1beta/models || true)"
[ "$CODE" = "200" ] || stop "Google does not accept the saved AI key (answer $CODE). Save it again with: $FB functions:secrets:set GEMINI_KEY --project $P"
echo "Google accepts the key."

say "5 of 8  The Android app"
app_id() { $FB apps:list ANDROID --project "$P" --json 2>/dev/null | PKG="$PACKAGE" node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const a=(JSON.parse(s).result||[]).find(x=>x.packageName===process.env.PKG||x.namespace===process.env.PKG);console.log(a?a.appId:"")})'; }
A="$(app_id)"; if [ -z "$A" ]; then $FB apps:create ANDROID "Edit Studio" --package-name "$PACKAGE" --project "$P"; A="$(app_id)"; fi
[ -n "$A" ] || stop "the Android app could not be registered."
for S in $SHAS; do $FB apps:android:sha:create "$A" "$S" --project "$P" >/dev/null 2>&1 || true; done
has "$($FB apps:android:sha:list "$A" --project "$P" | tr -d ':' | tr "[:upper:]" "[:lower:]")" c977b8f1 || stop "the app's signature could not be added."

say "6 of 8  Ways to sign in"
MAIL="$(gcloud config get-value account 2>/dev/null)" node -e 'const fs=require("fs"),c=JSON.parse(fs.readFileSync("firebase.json"));c.auth={providers:{emailPassword:true,googleSignIn:{oAuthBrandDisplayName:"Edit Studio",supportEmail:process.env.MAIL}}};fs.writeFileSync("firebase.auth.json",JSON.stringify(c))'
$FB deploy --only auth --config firebase.auth.json --project "$P"; rm -f firebase.auth.json
# Phone sign-in, for Indian numbers only: SMS to far-away countries is how strangers run up a bill.
curl -fsS -X PATCH "https://identitytoolkit.googleapis.com/admin/v2/projects/$P/config?updateMask=signIn.phoneNumber.enabled,smsRegionConfig" -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "x-goog-user-project: $P" -H 'Content-Type: application/json' -d '{"signIn":{"phoneNumber":{"enabled":true}},"smsRegionConfig":{"allowlistOnly":{"allowedRegions":["IN"]}}}' >/dev/null || echo "Phone sign-in could not be switched on. Do it by hand: Firebase console, Authentication, Sign-in method, Phone."

say "7 of 8  The server. This takes a few minutes"
mkdir -p site; node site.mjs; (cd functions && npm ci --no-audit --no-fund)
$FB deploy --only firestore,functions,hosting --project "$P" --force
gcloud run services update api --region "$REGION" --project "$P" --no-invoker-iam-check --quiet

say "8 of 8  Checking"
GOT="$(curl -s -w ' %{http_code}' "https://$REGION-$P.cloudfunctions.net/api/me" || true)"
has "$GOT" '"code":"account"' || stop "the server answers $GOT instead of asking to sign in. Copy everything above into the chat."
rm -f google-services.json; $FB apps:sdkconfig ANDROID "$A" --project "$P" --out google-services.json >/dev/null
grep -q '"client_type": *3' google-services.json || echo "Note: Google sign-in is not in the file yet. Check Firebase console, Authentication, Sign-in method, Google, then run this again."
# The key inside the app is public. It must open sign-in only, never AI on your bill.
K="$(node -p 'JSON.parse(require("fs").readFileSync("google-services.json")).client[0].api_key[0].current_key')"
if curl -fsS -o /dev/null "https://generativelanguage.googleapis.com/v1beta/models?key=$K" 2>/dev/null; then rm -f google-services.json; stop "the app's own Firebase key can also use AI, and anyone could take it from the app. In console.cloud.google.com, APIs and Services, Credentials, open the Android key, restrict it to Identity Toolkit API and Token Service API, then run this again."; fi
say "Done. The server works and asks people to sign in."
echo "Privacy policy: https://$P.web.app/privacy"
echo "Two files are being downloaded: google-services.json and owner.json. Give both to Claude in the chat to finish the app."
command -v cloudshell >/dev/null && cloudshell download google-services.json && cloudshell download owner.json || echo "Find them in $(pwd)"
