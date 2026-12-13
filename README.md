# Firebase Auth + Firestore React Demo (`ibrezm1.github.io/firebase-demo`)

A minimal React + Vite app to test **Firebase Google Authentication** and **Cloud Firestore**.

## Environment Variables & Secrets

Firebase config values are loaded from Vite environment variables (`VITE_FIREBASE_*`) instead of being hardcoded in source files:

- Copy `.env.example` to `.env.local` for local development (`.env.local` is gitignored).
- For GitHub Actions deployment, add the variables as **Repository Secrets** under **Settings → Secrets and variables → Actions**.

Required variables:
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_MEASUREMENT_ID` (optional)

## Firebase Console Prerequisites

- [Firebase Project Overview](https://console.firebase.google.com/project/star-demo-bf844/overview)
- [Firestore `user_permissions` Collection](https://console.firebase.google.com/project/star-demo-bf844/firestore/databases/-default-/data/~2Fuser_permissions?view=panel-view&query=1%7CLIM%7C3%2F100&scopeType=collection&scopeName=%2Fdemo_items)

1. **Authentication → Sign-in method**: Enable **Google**.
2. **Authentication → Settings → Authorized domains**: Ensure `localhost` (for local testing) and `ibrezm1.github.io` (for production) are listed.
3. **Firestore Database**: Create a Firestore database and apply rules from `firestore.rules`.

## Local Development

```bash
npm install
npm run dev
```

## Deploy to GitHub Pages

### Option 1: GitHub Actions (Recommended)
1. Add the `VITE_FIREBASE_*` secrets in **Settings → Secrets and variables → Actions**.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push to `main` (or trigger the workflow manually) — `.github/workflows/deploy.yml` builds with the secrets and deploys to `https://ibrezm1.github.io/firebase-demo/`.

### Option 2: `gh-pages` CLI
With `.env.local` present locally:
```bash
npm run deploy
```
Then in **Settings → Pages**, set **Source** to **Deploy from a branch** → `gh-pages` / `/ (root)`.





