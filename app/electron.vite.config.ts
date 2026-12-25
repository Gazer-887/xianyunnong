import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@xianyunnong/schema'] })],
    resolve: {
      alias: {
        '@xianyunnong/schema': resolve(__dirname, '../packages/schema/src/index.ts')
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@xianyunnong/schema'] })]
  },
  renderer: {
    plugins: [react()],
    resolve: {
      alias: {
        '@': resolve('src/renderer/src'),
        '@xianyunnong/schema': resolve(__dirname, '../packages/schema/src/index.ts')
      }
    }
  }
});
