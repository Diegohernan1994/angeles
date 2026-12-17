import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  site: 'https://angelesachilles.com.ar',
  output: 'static',
  adapter: cloudflare(),
  trailingSlash: 'always',
});
