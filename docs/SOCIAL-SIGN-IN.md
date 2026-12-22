# Google and Apple sign-in (shop owners)

Off until the keys below are in the server's `.env`. Each provider turns on by itself: the buttons
show only for the ones that are set. The API refuses to start with half a set of values.

Keys are secrets: put them on the server only, never in the repository, a chat or an email.

## Google

1. [Google Cloud console](https://console.cloud.google.com/) → a project for Perks → **Google Auth
   Platform**. App name `Perks`, support email, home page `https://perks.systems`, privacy
   `https://perks.systems/privacy`, terms `https://perks.systems/terms`, authorised domain
   `perks.systems`, audience **External**. Scopes: `openid`, `email`, `profile` only.
2. **Clients → Create client → Web application**. Authorised redirect URI, exactly:
   `https://perks.systems/api/v1/auth/social/google/callback`
3. Publish the app (**In production**); while it is in testing only listed test users can sign in.
4. `.env`: `GOOGLE_SIGNIN_CLIENT_ID`, `GOOGLE_SIGNIN_CLIENT_SECRET`.

## Apple

Needs a paid Apple Developer membership (the same team as Apple Wallet).

1. [Identifiers](https://developer.apple.com/account/resources/identifiers/list) → an **App ID** with
   _Sign in with Apple_ enabled (an existing one is fine).
2. Identifiers → **Services ID**, e.g. `systems.perks.web` → enable _Sign in with Apple_ → Configure:
   the App ID above, domain `perks.systems`, return URL, exactly:
   `https://perks.systems/api/v1/auth/social/apple/callback`
3. **Keys** → a key with _Sign in with Apple_ for that App ID. The `.p8` file downloads once only.
   Store it outside the code, readable by the `perks` user only (`chmod 600`).
4. `.env`: `APPLE_SIGNIN_SERVICE_ID`, `APPLE_SIGNIN_KEY_ID`, `APPLE_SIGNIN_KEY_FILE` (full path), and
   `APPLE_TEAM_ID` (shared with Apple Wallet).

Restart `perks` after changing `.env`, then sign in once with each on the live site.

## How accounts are matched

- The provider's permanent id is the key (`user_identities`), so a changed or hidden email still
  opens the same account.
- A confirmed email that already belongs to a Perks account opens it only after its password is typed
  once, because sign-up does not prove emails. A phone number that is taken works the same way.
- Google and Apple with the same confirmed address are one account.
- Apple's hidden addresses are not used for mail.
- Cashiers, the Perks team and customers cannot use this sign-in.
