# Edit Studio's server

Lets people sign in and use AI without a key of their own. The app works without it: then everybody uses their own Google key.

| Part | What it does |
|---|---|
| `functions/index.js` | The one address the app talks to: account, AI requests, owner page |
| `functions/price.js` | Lets only the app's own requests through, and knows what each costs |
| `functions/money.js` | Credits, limits, clips, deleting an account |
| `firestore.rules` | Nobody reads the database directly |
| `site.mjs` | Writes the privacy, terms and delete-account pages from `src/legal.json` |
| `setup.sh` | Sets everything up once |

## Setting it up

You need an **empty** Firebase project on the Blaze plan (it asks for a card) and a Google AI key. Open [Cloud Shell](https://shell.cloud.google.com) and run:

```bash
git clone https://github.com/niravsoni2210-ai/ai-image-editing-app && bash ai-image-editing-app/server/setup.sh
```

If the project belongs to a company account, the script also gives the server the rights that such projects withhold. It asks for the project, your public name and contact address, your own Google address and the key. At the end it downloads `google-services.json` and `owner.json`. Put them in `android/app/` and `server/`, then build the app. Neither file belongs in git.

Set a budget alert too: Google Cloud console, Billing, Budgets and alerts. An alert tells you, it does not stop spending. What stops AI spending is the limit per day on the Owner page.

## Credits

One credit is one US cent of Google's price. New people get 25 once. The most a request can cost is held first; what was not used comes back. Requests that fail are free, 15 a day at most. People with only welcome credits share 60% of the day's limit.

## Tests

`npm run server-test` and `npm run account-test` run on Firebase's emulators (Java 21 or newer) with a stand-in for Google. They cost nothing.
