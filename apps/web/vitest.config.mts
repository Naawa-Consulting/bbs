import { defineConfig } from "vitest/config";

// Pruebas unitarias de lógica pura (filtros, alcance, privacidad). Sin DOM: lo que se prueba vive en
// módulos sin React. `npm test` las corre una vez.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
