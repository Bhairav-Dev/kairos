# Stay signed in to your sites

Sign in to a site once and stay signed in, even after Kairos restarts. Kairos's browser (the side panel's **Browser** tab, also the
agent's browser) keeps its sign-ins, and can sign you in again by itself with a login saved in the vault.

## Sign in once and keep it

1. Press **Ctrl+J** and open the **Browser** tab.
2. Type the site's address, for example `example-shop.com/login`, and sign in as usual.
3. Tick **Remember me** (or **Keep me signed in**) if the site has it.

Kairos's browser keeps one profile, so the site's sign-in lasts across restarts of the browser and of Kairos, as long as the
site itself keeps you signed in. The agent uses the same browser, so it is signed in too.

## Let Kairos sign in by itself

For a site that signs you out now and then, save a login:

**In the window:** in the side panel, open the **Vault** tab, then **Add a login**. Fill in:

- **Name**, for example `shop`.
- **User name or e-mail** and **Password**. The password is never shown again.
- **Site (and its sign-in address, if it is another)**, for example `example-shop.com`.
- **Sign in by itself when the sign-in page opens** (on by default) and **Tick "remember me"** (on by default).

**In a terminal:**

```powershell
kairos vault login shop example-shop.com you@example.com
```

It asks for the password without showing it. Add `--manual` to sign in only when asked, or `--no-remember` to leave
"remember me" unticked.

When the browser opens a sign-in page of that site, Kairos fills in the user name and password, ticks "remember me" and sends the
form; a toast says **Signed in to …**. Sites that ask for the user name and the password on two pages are followed.
The agent can also ask for it with its `browser_sign_in` tool.

Kairos fills a form only when:

- the page is on the login's own site, over `https` (or `localhost`, for testing), so a look-alike site gets nothing;
- the form is empty: a form you started filling is left alone;
- it has not already tried twice on that site in the last ten minutes, so a wrong password does not lock your account.

## Sites that refuse Kairos's browser (Google, "verify you are human")

Google sign-in, and checks such as Cloudflare's "verify you are human", refuse browsers that a program controls, on purpose.
Kairos does not try to get past them. Sign in yourself in a normal window instead:

1. In the **Browser** tab, open the site.
2. Press the **globe** button, **Sign in yourself, in a normal browser window**. A normal browser window opens on the same page,
   with the same profile. Kairos's own browser steps aside while it is open.
3. Sign in there, pass the check, and tick **Remember me**.
4. Close that window. Kairos's browser then uses that sign-in and keeps it.

A site can still ask again later; repeat these steps then.

## Two browsers at once

The kept profile is used by one browser at a time. If two chats use the browser at the same time, the second gets a copy of the
profile: it starts with the sign-ins made so far, but new sign-ins in it are not kept.

## Good to know

- The password is sealed in the [vault](Use-the-Secrets-Vault); the agent never sees it, and it is cleaned out of everything that
  comes back.
- The kept profile is `%USERPROFILE%\.kairos\data\browser\profile`, see [Data and model locations](Data-and-Model-Locations).
  Anyone who can use your Windows account can use these sign-ins.
- See the browser bigger: the **Full screen** button in the Browser tab; **Esc** or the same button leaves it.

Tested on a local test sign-in page: Kairos signed in by itself with "remember me" ticked; after the browser was stopped and
started again it was still signed in; the sign-in window opened as a normal window, and after it closed, Kairos's browser used its
sign-in. Not verified: signing in to real shops (Printify, WooCommerce, Tapstitch) with a saved login.
