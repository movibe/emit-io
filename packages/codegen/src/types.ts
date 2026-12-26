/** A property in the nested form: `properties: { orderId: { type: string, required: true } }`. */
export type SchemaProperty = {
  type?: string
  /** Element type when `type` is `array`. */
  items?: string
  enum?: string[] | number[]
  /** Properties are optional unless this is `true`. */
  required?: boolean
  /** `true` always reports the property as PII, `false` suppresses detection by name. */
  pii?: boolean
  description?: string
}

export type SchemaEvent = {
  description?: string
  [field: string]: string | Record<string, SchemaProperty> | undefined
}

export type AnalyticsSchema = {
  events: Record<string, SchemaEvent>
}

export type ParsedField = {
  name: string
  type: string
  optional: boolean
  description?: string
  pii?: boolean
}

export type ParsedEvent = {
  name: string
  description?: string
  fields: ParsedField[]
}

export type CodegenOptions = {
  input: string
  output?: string
  clientVar?: string
}
