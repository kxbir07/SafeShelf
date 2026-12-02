const { defineConfig } = require('vite');
const fs = require('node:fs');
const path = require('node:path');

const CLASSIC_RUNTIME_SCRIPTS = [
  'js/vendor/react.js',
  'js/vendor/react-dom.js',
  'js/config.js',
  'js/auth.js',
  'js/inventory.js',
  'js/dataset-catalog.js',
  'js/features.js',
  'js/dashboard.js'
];

/**
 * Copies classic global scripts required before the Vite module entry executes.
 * Keeps existing non-module scripts intact for Phase 1 and Node vm tests.
 */
function copyClassicRuntimeScripts() {
  return {
    name: 'safeshelf-copy-classic-scripts',
    apply: 'build',
    closeBundle() {
      const outDir = path.resolve(__dirname, 'dist');
      for (const relPath of CLASSIC_RUNTIME_SCRIPTS) {
        const src = path.resolve(__dirname, relPath);
        const dest = path.join(outDir, relPath);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
      }
    }
  };
}

module.exports = defineConfig(async () => {
  const { default: tailwindcss } = await import('@tailwindcss/vite');
  return {
    plugins: [tailwindcss(), copyClassicRuntimeScripts()],
    resolve: {
    alias: [
      { find: /^react$/, replacement: path.resolve(__dirname, 'src/shims/react.js') },
      { find: /^react-dom$/, replacement: path.resolve(__dirname, 'src/shims/react-dom.js') }
    ]
  },
  oxc: {
    jsx: {
      runtime: 'classic',
      pragma: 'React.createElement',
      pragmaFrag: 'React.Fragment'
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true
      },
      '/uploads': {
        target: 'http://localhost:3000',
        changeOrigin: true
      },
      '/dataset_assets': {
        target: 'http://localhost:3000',
        changeOrigin: true
      }
    }
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true
      },
      '/uploads': {
        target: 'http://localhost:3000',
        changeOrigin: true
      },
      '/dataset_assets': {
        target: 'http://localhost:3000',
        changeOrigin: true
      }
    }
  },
    build: {
      outDir: 'dist',
      emptyOutDir: true
    }
  };
});
