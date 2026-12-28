# People, devices, consent and personal data

Read this when the project has a login, a cookie banner, needs to know the session or the device, checks fraud, or has to follow the GDPR or the LGPD.

## Login and logout

In a browser or an app there is one person at a time, so the emitter remembers who it is:

```typescript
import { emit } from './emit'

type User = { id: string; plan: string }

export function onLogin({ id, plan }: User) {
  emit.setUser({ id, plan }) // sends exactly this, no mask touches it: no email, no name
  emit.setContext({ userId: id }) // in every log, event and error (5.1.0 or later)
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
- `reset()` forgets the fields of `setContext()` too. Set the session and the device again if they still apply.

## Session and device

emit-io does not create these ids. Set them once, after the person accepts, next to the user:

```typescript
emit.setContext({ sessionId, deviceId })
```

| Id | Recommended source |
|---|---|
| `sessionId` | The one of the analytics tool, such as `posthog.get_session_id()` in posthog-js, or `createId()` of `emit-io-core` when the app opens. Never the token or the cookie of the login |
| `deviceId`, analytics only | A random id that the app or the site saves. A person can clear it, which is what Android recommends |
| `deviceId`, to know the device again after a reinstall | `getUniqueId()` of `react-native-device-info` |

In a browser:

```typescript
import { createId } from 'emit-io-core'

export function browserId() {
  const id = localStorage.getItem('device_id') ?? createId()
  localStorage.setItem('device_id', id)
  return id
}
```

In React Native, with `react-native-device-info` (it has native code, so not in Expo Go):

```typescript
import { getModel, getSystemVersion, getUniqueId, getVersion } from 'react-native-device-info'
import { emit } from './emit'

export async function setDevice() {
  emit.setContext({
    deviceId: await getUniqueId(),
    model: getModel(),
    osVersion: getSystemVersion(),
    appVersion: getVersion(),
  })
}
```

- On iOS `getUniqueId()` is the vendor id (IDFV) kept in the Keychain, so it is the same after a reinstall. Apple allows the IDFV for analytics in the apps of one company, not to follow people across other companies.
- On Android it is `ANDROID_ID`. Do not read the IMEI, the serial number or the SIM: Google Play forbids linking persistent ids like those to personal data.
- Declare the id in the privacy forms of both stores.

## On a server

One emitter serves everybody, so never call `setUser()` or `setConsent()` for one person. Put the person in the context of the request, where the session is read:

```typescript
import { runWithContext } from 'emit-io-core'

export const asPerson = <T>(userId: string, fn: () => T) => runWithContext({ userId }, fn)
```

To send analytics only for people who agreed, let the browser send an id after the yes, keep it in the context as `visitorId`, and pass `distinctId: () => getContext()?.visitorId as string | undefined` to `PostHogProvider`. Without it the event is anonymous.

The same context takes the session and the device: `runWithContext({ userId, sessionId, deviceId }, fn)`. There they go into the logs. To connect the events of the server to the PostHog session of the browser, pass `sessionId: () => getContext()?.sessionId as string | undefined` to `PostHogProvider`, with an id that came from `posthog.get_session_id()`.

A header can be changed by anyone, so never use these ids to decide who may do something.

## Fraud checks

FingerprintJS recognizes a browser from its characteristics, also in a private window and after the person clears the data. That helps to see many accounts or many cards in one browser. Use it for that, not for analytics:

```typescript
import FingerprintJS from '@fingerprintjs/fingerprintjs'

/** Call it only in login, sign-up and payment, and send it to your own server */
export async function fraudHeaders(): Promise<Record<string, string>> {
  const agent = await FingerprintJS.load()
  const { visitorId } = await agent.get()
  return { 'x-fingerprint': visitorId }
}
```

On the server, compare it with what your database knows, and log the decision instead of the fingerprint:

```typescript
emit.warn('payment_flagged', { orderId, reason: 'many_accounts', accounts })
```

- Never put the fingerprint in `setContext()`, `setUser()` or an event: it would reach every analytics tool.
- It is one signal. The open source version is less precise than the paid one, and it can be faked. Ask for another check instead of blocking a person only because of it.
- Do not use it in an iOS app, also not in a web view: Apple forbids identifying a device by its characteristics. Use App Attest there, and Play Integrity on Android.
- Fraud prevention and analytics are different purposes. Tell the user that this use has to be in the privacy policy, and that the legal basis and the retention need their decision.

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
