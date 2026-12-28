# People, consent and personal data

Read this when the project has a login, a cookie banner, or has to follow the GDPR or the LGPD.

## Login and logout

In a browser or an app there is one person at a time, so the emitter remembers who it is:

```typescript
import { emit } from './emit'

type User = { id: string; plan: string }

export function onLogin({ id, plan }: User) {
  emit.setUser({ id, plan }) // sends exactly this, no mask touches it: no email, no name
}

export function onLogout() {
  emit.reset()
}

/** From the consent banner and from the settings page */
export function onConsent(accepted: boolean, user?: User) {
  emit.setConsent({ analytics: accepted })
  if (!accepted) emit.reset()
  else if (user) onLogin(user) // a login before the answer was dropped
}
```

- Call `onLogin` also when the page or the app opens with a valid session.
- Call `onLogout` in every way out: the button, an expired session, a deleted account.

## On a server

One emitter serves everybody, so never call `setUser()` or `setConsent()` for one person. Put the person in the context of the request, where the session is read:

```typescript
import { runWithContext } from 'emit-io-core'

export const asPerson = <T>(userId: string, fn: () => T) => runWithContext({ userId }, fn)
```

To send analytics only for people who agreed, let the browser send an id after the yes, keep it in the context as `visitorId`, and pass `distinctId: () => getContext()?.visitorId as string | undefined` to `PostHogProvider`. Without it the event is anonymous.

## Consent

Start closed in the browser and in the app:

```typescript
import { EmitIoStrategy } from 'emit-io-core'

export const emit = new EmitIoStrategy({ consent: { analytics: false, errors: true } })
```

- Without `analytics`, events, screens, `setUser()` and `logFeature()` are dropped, not kept for later.
- Without `errors`, providers get no error. Transports always get the log.
- This does not stop what the SDK of a vendor records by itself, such as clicks or session replay. Turn that off in the SDK too.

## Personal data

Logs mask passwords, tokens, card numbers and emails. Nothing recognizes the name of a person or a national id, and events are not masked. Declare those fields once:

```typescript
import { EmitIoStrategy, redact } from 'emit-io-core'

const personal = ['customerName', 'fullName', 'email', 'phone', 'shippingAddress', 'cpf']

export const emit = new EmitIoStrategy({
  mask: { keys: personal }, // logs, at any depth
  plugins: [redact({ paths: [...personal, ...personal.map((key) => `*.${key}`)], remove: true })], // also events and errors
})
```

- `mask` looks at any depth, but only in logs. In events and errors, `redact` cleans only the paths of its list: here the first level and one below. Add a path such as `user.profile.email` for deeper ones, or keep events flat.
- Do not list `name` alone: products have names too.
- Fields are cleaned, sentences are not. Never write a person into a name or a message.
- Log the internal id. It is still personal data, so keep a way to delete it from each tool.

Say to the user that this is not legal advice, and which of these choices need their decision.
