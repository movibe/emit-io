# Codegen workflow

`emit-io-codegen` generates TypeScript types from a YAML schema and keeps them in sync with CI checks.

## 1. Define schema

```yaml
# analytics-schema.yaml
events:
  user_login:
    description: User signed in
    properties:
      method:
        type: string
        required: true
        enum: [email, oauth, sso]
      duration_ms:
        type: number
  purchase:
    description: User completed a purchase
    properties:
      order_id:
        type: string
        required: true
      total:
        type: number
        required: true
      currency:
        type: string
        enum: [USD, EUR, GBP]
        pii: false
  user_email_collected:
    properties:
      email:
        type: string
        pii: true   # flagged for PII — codegen can warn or block
```

## 2. Generate TypeScript types

```bash
npx emit-io-codegen generate analytics-schema.yaml --out src/analytics
```

Output:

- `src/analytics/analytics-events.types.ts` — event types and the `EventRegistry` augmentation
- `src/analytics/analytics-tracker.ts` — `createTracker`, with one method per event

To get everything in one file, use `--output src/analytics.ts` instead of `--out`.

```typescript
import { EmitIoStrategy } from 'emit-io-core'
import { createTracker } from './analytics/analytics-tracker'

const emit = new EmitIoStrategy()
emit.event('user_login', { method: 'sso' }) // checked against the schema

const tracker = createTracker(emit)
tracker.purchase({ order_id: 'x', total: 99, currency: 'EUR' })
```

## 3. Check for drift in CI

Fails the build if the schema has breaking changes, or if the generated code is out of date:

```bash
npx emit-io-codegen check analytics-schema.yaml --out src/analytics
```

The first run creates `.analytics-schema.snapshot.json` next to the schema. Commit it, so that CI has something to compare with. To accept a breaking change, run `check` with `--update`.

Add to your CI pipeline:

```yaml
# .github/workflows/ci.yml
- name: Check analytics schema drift
  run: npx emit-io-codegen check analytics-schema.yaml --out src/analytics
```

## 4. Detect PII

```bash
npx emit-io-codegen generate analytics-schema.yaml --out src/analytics --detect-pii
```

`--detect-pii` warns on fields marked `pii: true` and on names that look like PII, unless they are marked `pii: false`. `--strict-pii` turns warnings into errors, so with this schema it exits 1 because of `email`.

## 5. Export to backend formats

Export the schema for validation in backend services or data pipelines:

```bash
# JSON Schema (OpenAPI-compatible)
npx emit-io-codegen export analytics-schema.yaml --format=json-schema --out schemas/

# Apache Avro
npx emit-io-codegen export analytics-schema.yaml --format=avro --out schemas/
```
