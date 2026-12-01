/** @type {import('tailwindcss').Config} */
export default {
  content: ["./src/**/*.{ts,tsx,html}"],
  theme: {
    extend: {
      colors: {
        qwerty: {
          bg: "#141210",
          surface: "#1E1B18",
          recessed: "#100E0D",
          border: "#2E2924",
          borderStrong: "#453E37",
          text: "#F4EFE6",
          muted: "#A89F91",
          subtle: "#756C60",
          accent: "#D95D39",
          accentHover: "#E46D4A",
          accentDeep: "#B84727",
          gold: "#F3A661",
          goldSurface: "#2B241F",
          goldBorder: "#5C4328",
          sage: "#8FB996",
          sageSurface: "#1E2B20",
          danger: "#F5B8B8",
          dangerSurface: "#2B1414",
          dangerBorder: "#8F3434",
          warnSurface: "#271E12",
          paperBg: "#F6F2EA",
          paperCard: "#FFFDF9",
          paperSoft: "#EFE9DD",
          paperBorder: "#DED6C8",
          paperInk: "#1C1917",
          paperMuted: "#5C5346",
          paperQaBg: "#FBF5EB",
          paperQaBorder: "#E2CFAF",
          paperGoldInk: "#8C5A1E",
          paperSageInk: "#2D6A4F"
        }
      }
    }
  },
  plugins: []
};
