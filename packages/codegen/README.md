# emit-io-codegen

CLI code generator for [emit-io-core](https://github.com/movibe/emit-io) — define analytics events in YAML, get a typed TypeScript tracker, drift detection, and JSON Schema / Avro export.

## Install

```bash
npm install --save-dev emit-io-codegen
# or run without installing:
npx emit-io-codegen --help
```

## Quick Start

### 1. Define a schema

```yaml
# events.yml
events:
  purchase:
    description: User completes a purchase
    properties:
      orderId:
        type: string
        required: true
      total:
        type: number
        required: true
      currency:
        type: string
  page_view:
    properties:
      path:
        type: string
        required: true
```

There is also a [short form](#short-form). Both forms can be used in the same file.

### 2. Generate the typed tracker

```bash
npx emit-io-codegen generate --input events.yml --output src/tracker.ts
```

`src/tracker.ts` contains:

- `AnalyticsEvents`, the type of every event
- the `EventRegistry` augmentation of `emit-io-core`, so that `emit.event()` is checked against the schema
- `createTracker(client)`, which returns one method per event

### 3. Use it

```typescript
import { EmitIoStrategy } from 'emit-io-core'
import { createTracker } from './tracker'

const emit = new EmitIoStrategy({ /* ... */ })

emit.event('purchase', { orderId: 'x', total: 99 }) // checked against the schema

const tracker = createTracker(emit)
tracker.purchase({ orderId: 'x', total: 99 })
tracker.pageView({ path: '/home' }) // sends the event 'page_view'
```

Method names are the event names in camel case: `page_view`, `page-view` and `page.view` all become `pageView`. If several events in a schema would get the same method name, all but one get a suffix such as `pageView_2`. A new event can take the name of an existing one that way; `check` reports it.

## Commands

Every command takes the schema either as an argument or as `--input <schema.yaml>`. Options accept both `--name value` and `--name=value`. Exit code 1 means failure, including invalid usage.

### `generate`

```bash
npx emit-io-codegen generate <schema.yaml> [options]

Options:
  --output <file.ts>  Write types and tracker to this one file
  --out <dir>         Write two files to this directory (default: same directory as schema file)
  --detect-pii        Warn on suspected PII fields (writes to stderr)
  --strict-pii        Exit 1 and write nothing if any PII fields are detected
  --strict-names      Exit 1 and write nothing if an event name is not in snake_case
```

With `--out` the two files are:

- `analytics-events.types.ts` — `AnalyticsEvents` and the `EventRegistry` augmentation
- `analytics-tracker.ts` — `createTracker`

If `--output` does not end in a TypeScript extension, it is treated as a directory, like `--out`.

### `check`

Detects schema drift against a stored snapshot, and generated code that is out of date.

```bash
npx emit-io-codegen check <schema.yaml> [options]

Options:
  --output <file.ts>  Also fail if this generated file is out of date
  --out <dir>         Also fail if the two generated files in this directory are out of date
  --update            Accept the detected changes and update the snapshot
  --strict            Fail on any change, including additions
  --detect-pii        Warn on suspected PII fields
  --strict-pii        Exit 1 if any PII fields are detected
  --strict-names      Exit 1 if an event name is not in snake_case
```

The first successful run creates `.analytics-schema.snapshot.json` next to the schema file. Commit it: without it, CI has nothing to compare with. Later runs compare the schema with it:

- **Breaking changes** — event or property removed, property type changed, optional property made required, tracker method of an event renamed because another event took its name. Exits 1 unless `--update` is passed.
- **Compatible changes** — event or property added, required property made optional. Accepted, and the snapshot is updated; `--strict` exits 1 instead.

There is one snapshot per directory, so keep each schema in its own directory if you run `check` on several.

`check` never writes the generated code. The comparison is exact, so exclude generated files from your formatter.

### `export`

```bash
npx emit-io-codegen export <schema.yaml> --format <fmt> [options]

Options:
  --format json-schema | avro    Required
  --out <dir>                    Output directory (default: same as schema file)
```

Generates one file per event:
- `json-schema` → `<event-name>.schema.json`
- `avro` → `<event-name>.avsc`

Characters that are not allowed in file names are replaced with `_`. Avro restricts names to letters, digits and `_`, so `add-to-cart` becomes the record `add_to_cart` and the original name is kept in `doc`.

## Schema Format Reference

### Nested form

```yaml
events:
  <event-name>:
    description: Optional text        # becomes a doc comment
    properties:
      <property_name>:
        type: string                  # see the table below
        required: true                # optional unless true
        pii: true                     # see PII Detection
        description: Optional text
      plan:
        type: string
        enum: [free, pro]             # strings, or numbers with type number or integer
      tags:
        type: array
        items: string                 # element type
```

### Short form

```yaml
events:
  <event-name>:
    description: Optional text
    <property_name>: string           # required
    <property_name>?: number          # optional
```

In the short form `description` is the text that describes the event, unless its value is exactly `string`, `number`, `integer` or `boolean`: then it is a property with that name.

Property names consist of letters, digits and `_`. Event names can be any text. Anything else in the schema that is not described here is an error.

### Types

| Schema | TypeScript | JSON Schema | Avro |
|---|---|---|---|
| `string` | `string` | `string` | `string` |
| `number` | `number` | `number` | `double` |
| `integer` | `number` | `integer` | `long` |
| `boolean` | `boolean` | `boolean` | `boolean` |
| `object` | `Record<string, unknown>` | `object` | `string` (Avro has no open object type) |
| `array` | `string[]` | `array` | array of `string` |
| `integer[]`, or `array` with `items: integer` | `number[]` | `array` with `items` | array of `long` |
| `'a' \| 'b'`, or `enum: [a, b]` | `'a' \| 'b'` | `enum` | enum, or `string` if a value is not a valid Avro name |

The short form also accepts any other TypeScript type expression, such as `string | null`. It is copied to the generated code, but exported as `{}` in JSON Schema and `string` in Avro.

## Event Names

Write event names in English and in `snake_case`, such as `user_logged`. `generate` and `check` warn about the others and suggest the name to use; `--strict-names` makes them fail. To rename an event that already has data, remember that analytics tools show the old and the new name as two events.

## PII Detection

```bash
npx emit-io-codegen generate --input events.yml --output src/tracker.ts --detect-pii
```

A warning is written to stderr for each property that is marked `pii: true`, or whose name matches a common PII pattern (`email`, `phone`, `cpf`, `ssn`, `credit_card`, `password`, `token`, `secret`, `api_key`, `address`, `dob`):

```
[PII WARN] event 'user-signed-up' property 'email' suspected PII (matched: email)
```

Mark a property `pii: false` to suppress a match by name. Use `--strict-pii` to fail the build when PII is detected.

## CI Integration

```yaml
# .github/workflows/analytics.yml
- name: Check analytics schema drift
  run: npx emit-io-codegen check --input events.yml --output src/tracker.ts --strict
```

## License

MIT
