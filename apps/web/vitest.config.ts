import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for pure modules, plus component tests that opt into jsdom with a
// `// @vitest-environment jsdom` comment. The Cloudflare Vite plugin isn't loaded.
export default defineConfig({
	resolve: { alias: { "@": fileURLToPath(new URL("./src/react-app", import.meta.url)) } },
	test: {
		include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
	},
});
