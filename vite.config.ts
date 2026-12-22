import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig(({ command }) => ({
  build: {
    lib:
      command === 'build'
        ? {
            entry: resolve(__dirname, 'src/index.ts'),
            name: 'Limelight',
            formats: ['es'],
            fileName: () => 'limelight.js',
          }
        : undefined,
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith('.css')) {
            return 'limelight.css';
          }
          return 'assets/[name]-[hash][extname]';
        },
      },
    },
  },
  server: {
    port: 5173,
    open: false,
  },
}));
