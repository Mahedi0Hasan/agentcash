import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Local dev: `vercel dev` serves the api/ routes too. Plain `vite`
    // alone serves only the client; API calls then need the proxy target
    // below (run `vercel dev --listen 3000` in another terminal).
    proxy: {
      "/api": "http://localhost:3000",
    },
  },
});
