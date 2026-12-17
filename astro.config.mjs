import {defineConfig} from 'astro/config';
export default defineConfig({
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
