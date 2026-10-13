import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: [
      {
        find: 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js',
        replacement: 'firebase/app'
      },
      {
        find: 'https://www.gstatic.com/firebasejs/11.6.1/firebase-database.js',
        replacement: 'firebase/database'
      }
    ]
  },
  build: {
    sourcemap: false, // Ensures nobody can view your original source files in DevTools
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,   // Removes console.log / console.error
        drop_debugger: true
      },
      mangle: {
        toplevel: true       // Scrambles top-level variable names
      },
      format: {
        comments: false      // Strips all comments
      }
    },
    rollupOptions: {
      output: {
        // Generates clean, hashed filenames in dist/assets
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]'
      }
    }
  }
});
