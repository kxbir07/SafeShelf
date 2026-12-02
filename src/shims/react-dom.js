/* ============================================================================
 * ReactDOM 18 Global Shim for ESM Packages (e.g., react-router-dom)
 * Re-exports the single global ReactDOM 18.3.1 instance loaded by
 * /js/vendor/react-dom.js so no duplicate ReactDOM runtime is bundled.
 * ============================================================================ */

const ReactDOMGlobal = typeof window !== 'undefined' && window.ReactDOM ? window.ReactDOM : globalThis.ReactDOM;

export const {
  createPortal,
  createRoot,
  findDOMNode,
  flushSync,
  hydrate,
  hydrateRoot,
  render,
  unmountComponentAtNode,
  unstable_batchedUpdates,
  version,
  __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED
} = ReactDOMGlobal;

export default ReactDOMGlobal;
