import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: '/token-based-rental-system-final/', // <--- ADD THIS LINE
})
