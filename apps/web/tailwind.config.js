// Tokens del rediseño naawa (lienzo «BBS · rediseño naawa», lámina Sistema; BITACORA 2026-11-27).
// Esquinas rectas y sin sombras: los radios y sombras de Tailwind se anulan aquí para que la UI
// existente (rounded-3xl, shadow-sm, píldoras) adopte el sistema sin reescribir cada página.
// `rounded-full` se conserva para puntos y marcadores circulares.

const NONE = "none";

module.exports = {
  content: ["./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        // Paleta de marca
        marca: "#455F51", // Verde Marca · nav, primario
        grafito: "#222623", // dato resaltado
        liquen: { DEFAULT: "#A3B56A", claro: "#CFDBA3" }, // foco, pestaña activa
        niebla: "#E6EDE8", // paneles de lectura
        papel: "#FBFBF9", // fondo de página
        humo: "#F6F6F4", // pie, superficies secundarias
        tinta: "#1C2B21", // texto
        terracota: { DEFAULT: "#8F5334", grafica: "#B4693F" }, // negativos · benchmark en gráficas
        filete: "#E2E2DC", // filetes de 1 px
        borde: "#C8C8C2", // bordes de controles, serie de contexto
        gris: "#6E6E68", // texto secundario, etiquetas
        prosa: "#3C3C38", // texto serif de descripciones
        serie: { 1: "#2E7D55", 2: "#9AAE45", 3: "#B4693F", 4: "#C8C8C2", 5: "#222623" },
        calor: { 1: "#E6EDE8", 2: "#BACEBF", 3: "#8FAF98", 4: "#5E7A69", 5: "#455F51" },

        // Nombres heredados, remapeados al sistema nuevo para que las páginas existentes cambien de piel.
        ink: "#1C2B21",
        slate: "#6E6E68",
        mist: "#E2E2DC",
        ember: "#B4693F",
        // El acento anterior (emerald) pasa a la escala de Verde Marca.
        emerald: {
          50: "#F1F5F2",
          100: "#E6EDE8",
          200: "#BACEBF",
          300: "#8FAF98",
          400: "#6F937D",
          500: "#2E7D55",
          600: "#455F51",
          700: "#3A5044",
          800: "#2E4036",
          900: "#1C2B21",
          950: "#121C16",
        },
      },
      fontFamily: {
        sans: ["var(--font-league-spartan)", "Arial", "sans-serif"],
        serif: ["var(--font-source-serif)", "Georgia", "serif"],
      },
      letterSpacing: {
        etiqueta: "0.16em",
      },
      borderRadius: {
        none: "0",
        sm: "0",
        DEFAULT: "0",
        md: "0",
        lg: "0",
        xl: "0",
        "2xl": "0",
        "3xl": "0",
      },
      boxShadow: {
        sm: NONE,
        DEFAULT: NONE,
        md: NONE,
        lg: NONE,
        xl: NONE,
        "2xl": NONE,
        inner: NONE,
      },
    },
  },
  plugins: [],
};
