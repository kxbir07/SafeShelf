/* ============================================================================
 * React 18 Global Shim for ESM Packages (e.g., react-router-dom)
 * Re-exports the single global React 18.3.1 instance loaded by
 * /js/vendor/react.js so no duplicate React runtime is bundled.
 * ============================================================================ */

const ReactGlobal = typeof window !== 'undefined' && window.React ? window.React : globalThis.React;

export const {
  Children,
  Component,
  Fragment,
  Profiler,
  PureComponent,
  StrictMode,
  Suspense,
  cloneElement,
  createContext,
  createElement,
  createFactory,
  createRef,
  forwardRef,
  isValidElement,
  lazy,
  memo,
  startTransition,
  useCallback,
  useContext,
  useDebugValue,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  version,
  __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED
} = ReactGlobal;

export default ReactGlobal;
