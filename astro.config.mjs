import {defineConfig} from 'astro/config';
export default defineConfig({
  site:'https://novemberain17.github.io',
  base:process.env.ASTRO_BASE||'/',
  devToolbar:{enabled:false},
  build:{inlineStylesheets:'always'},
  vite:{
    build:{
      rollupOptions:{
        output:{
          codeSplitting:false
        }
      }
    }
  }
})
