import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  site: 'https://olhapauta.com.br',
  output: 'server',
  adapter: cloudflare({
    imageService: 'passthrough',
  }),
  vite: {
    plugins: [tailwindcss()],
    // Versão do build: entra na chave do cache de borda, então cada deploy começa com cache limpo.
    define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  },
});
