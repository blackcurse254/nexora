import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite-plus';

export default defineConfig({
    publicDir: false,
    plugins: [tailwindcss()],
    build: {
        outDir: 'public/assets',
        emptyOutDir: false,
        rollupOptions: {
            input: {
                app: 'resources/css/app.css',
                store: 'resources/css/store.css',
                main: 'resources/js/app.js',
                firebase: 'resources/js/firebase-client.js',
            },
            output: {
                entryFileNames: '[name].js',
                chunkFileNames: '[name].js',
                assetFileNames: '[name][extname]',
            },
        },
    },
});
