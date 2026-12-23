/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        pixel: ['"Press Start 2P"', '"Consolas"', '"Courier New"', "monospace"],
        mono: ['"JetBrains Mono"', '"Consolas"', "monospace"],
      },
      colors: {
        rpg: {
          bg: "#12131c",
          panel: "#191c2a",
          card: "#212538",
          border: "#384160",
          gold: "#f5c542",
          hp: "#e04850",
          exp: "#38bdf8",
        },
      },
    },
  },
  plugins: [],
};
