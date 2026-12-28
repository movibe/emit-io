/**
 * The format of every name emit-io writes, and the one recommended for yours: lowercase words joined
 * by underscores, such as `user_logged`. Accents are removed, and letters of other alphabets stay.
 *
 * ```ts
 * toSnakeCase('Order created') // 'order_created'
 * toSnakeCase('OrdersController') // 'orders_controller'
 * ```
 */
export function toSnakeCase(name: string): string {
  // No \p{...}: a JavaScript engine without it, as in older React Native, rejects the whole bundle
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .replace(/[\s!-/:-@[-`{-~\u2010-\u2027]+/g, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase()
}
