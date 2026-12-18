# Use the secrets vault

Give the agent a key or password it can **use by name, without ever seeing it**: for example an API key for one site, or a login.

## Add a secret

**In the window:** press **Ctrl+J**, open the **Vault** tab, then **Add a secret**. Fill in:

- **Name**, for example `shopapi`. This is what the agent sees.
- **Value**. It is never shown again, anywhere.
- **Sites it may be used on**, for example `api.example.com`. The secret works on these sites only.
- **Note** (optional): what it is for.

**In a terminal:**

```powershell
kairos vault add shopapi api.example.com --note "read-only key"
```

It asks for the value without showing it as you type.

## Add a login

A login is a secret with a user name: Kairos signs in to its site by itself in its browser. In the **Vault** tab press
**Add a login**, or in a terminal:

```powershell
kairos vault login shop example-shop.com you@example.com
```

See [Stay signed in to your sites](Stay-Signed-In) for how and when it signs in.

## Ask the agent to use it

Name the secret in your request, for example: *"Use the shopapi secret to fetch today's orders from api.example.com."*

The agent has four vault tools:

| Tool | What it does |
|---|---|
| `browser_sign_in` | Signs in on the open page with the saved login for its site. |
| `secret_list` | Lists the names and their sites, and which are logins. Never a value. |
| `browser_fill_secret` | Types a secret into a field of a page in the agent's browser. |
| `secret_web_request` | Sends a web request for one named secret, with `{{secret}}` standing for its value in a header, the address or the body. |

None of them returns the value. Everything that comes back is cleaned of the value (in its plain, base64, URL and JSON forms)
before the model or the disk sees it. In **Read only** mode the tools that use a secret refuse; `secret_list` still lists the names.

## Look after your secrets

```powershell
kairos vault                              # names, sites, logins, how often used (never a value)
kairos vault sites shopapi api.example.com shop.example.com   # change the sites
kairos vault rm shopapi                   # remove it; Kairos forgets the value
```

In the window, each secret has **Change** and **Remove** buttons. Leave the value empty when changing to keep the old one.

## What the vault does and does not protect

- The vault is one file in Kairos's data, sealed with AES-256-GCM. Its key is protected by Windows for your user account only.
- It stops a key from leaking into the chat, the logs or the model. It does **not** stop a web page from tricking the agent into
  misusing a key on a site where that key is allowed. Use narrow keys (a key for one purpose, read-only where you can).
- **Not yet:** secrets for programs (only sites), and ready-made tools for particular services.

Tested: a test secret for a local test site was used to call a test API and to fill in a test login; the saved chat and the run
records contained the key 0 times.
