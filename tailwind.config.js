/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "media",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        zone: {
          1: "#9ca3af",
          2: "#3b82f6",
          3: "#10b981",
          4: "#f59e0b",
          5: "#ef4444",
        },
      },
    },
  },
  plugins: [],
};
