import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5174,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    // Use relative paths for production to work with Electron file:// protocol
    base: './',
    minify: 'esbuild',
    chunkSizeWarningLimit: 1000,
    // Reduce memory usage on low-memory systems (Raspberry Pi)
    target: 'es2015',
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'ui-vendor': ['@radix-ui/react-dialog', '@radix-ui/react-icons'],
        },
      },
      // Limit parallelism to reduce memory usage
      maxParallelFileOps: 2,
    },
  },
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-router-dom'],
    // Reduce memory usage during optimization
    force: false,
  },
  // Reduce memory usage during build
  esbuild: {
    target: 'es2015',
  },
})

