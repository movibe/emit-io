/**
 * Event name to payload map. Augment it to type `event()`:
 *
 * ```ts
 * declare module 'emit-io-core' {
 *   interface EventRegistry {
 *     purchase: { orderId: string; total: number }
 *   }
 * }
 * ```
 *
 * It lives in its own file because TypeScript only merges an augmentation into a re-exported
 * interface when the re-export is `export *`; a named re-export fails with TS2300.
 */
// biome-ignore lint/suspicious/noEmptyInterface: must be an interface so consumers can merge into it
export interface EventRegistry {}
