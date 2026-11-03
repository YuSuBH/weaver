import type { Adapter } from '../adapter.js';
import { nextAdapter } from './next.js';
import { nuxtAdapter } from './nuxt.js';
import { angularAdapter } from './angular.js';
import { reactAdapter } from './react.js';
import { nestAdapter } from './nest.js';

export {
  nextAdapter,
  nuxtAdapter,
  angularAdapter,
  reactAdapter,
  nestAdapter,
};

/**
 * All builtin framework adapters in detection order.
 * Specialized frameworks come before generic React.
 */
export const BUILTIN_ADAPTERS: Adapter[] = [
  nextAdapter,
  nuxtAdapter,
  angularAdapter,
  reactAdapter,
  nestAdapter,
];
