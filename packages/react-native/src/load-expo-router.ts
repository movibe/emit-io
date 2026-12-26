declare function require(module: string): any

/**
 * Metro only bundles a literal require() call, and only lets the module be missing when that call is
 * inside try/catch. Keep it as the only dependency of this file: Metro drops a missing module from
 * the dependency list of the file, which shifts the ones after it.
 */
export function loadExpoRouter(): any {
  try {
    return require('expo-router')
  } catch (cause) {
    throw new Error('useExpoRouterTracking() requires expo-router to be installed.', { cause })
  }
}
