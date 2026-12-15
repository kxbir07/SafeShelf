/* ============================================================================
 * SafeShelf — Vite Frontend Entry Point (Phase 2 Complete)
 * Loads bundled styles and mounts the fully migrated JSX React 18 application
 * while preserving the existing global React 18 runtime and classic modules.
 * ============================================================================ */

import '../css/styles.css';
import './styles/tailwind.css';
import catalogData from '../data/products.json';

import './components/ui/UiHelpers.jsx';
import './components/views/ViewsCore.jsx';
import './components/views/ViewsSecondary.jsx';
import './components/modals/Modals.jsx';
import { mountSafeShelfApp } from './components/App.jsx';

window.initializeSafeShelfCatalog(catalogData);
mountSafeShelfApp();
