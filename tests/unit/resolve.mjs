// The app's own imports leave out ".js" (the build tool adds it); do the same for Node.
import { registerHooks } from 'node:module'
registerHooks({
  resolve(spec, context, next) {
    if (spec.startsWith('.') && !/\.(js|mjs|jsx|ts|json)$/.test(spec)) {
      try {
        return next(spec + '.js', context)
      } catch {
        /* not a .js file */
      }
    }
    return next(spec, context)
  },
})
