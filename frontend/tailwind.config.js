/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        ivory: "#FAF8F3",
        cream: "#F4EFE5",
        navy: "#18324B",
        ember: "#D97745",
        forest: "#557A62",
        sky: "#DCEAF1",
        sand: "#E8DDCA",
      },
      fontFamily: {
        sans: ["Outfit", "system-ui", "sans-serif"],
        serif: ["Fraunces", "Georgia", "serif"],
      },
      boxShadow: {
        card: "0 10px 30px rgba(24, 50, 75, 0.08)",
      },
    },
  },
  plugins: [],
};
