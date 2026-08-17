import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "var(--canvas)",
        surface: "var(--surface)",
        sunken: "var(--sunken)",
        ink: "var(--ink)",
        muted: "var(--muted)",
        faint: "var(--faint)",
        line: "var(--line)",
        hairline: "var(--hairline)",
        accent: "var(--accent)",
        "accent-ink": "var(--accent-ink)",
        "accent-soft": "var(--accent-soft)",
        mark: "var(--mark)",
        "mark-soft": "var(--mark-soft)",
      },
      fontFamily: {
        // Segoe UI Variable is the current Windows UI face; the older plain "Segoe UI" is what
        // made earlier work read as dated. Text optical size for body, Display for headings.
        sans: [
          "Segoe UI Variable Text",
          "Segoe UI Variable",
          "-apple-system",
          "SF Pro Text",
          "Segoe UI",
          "ui-sans-serif",
          "system-ui",
          "sans-serif",
        ],
        display: [
          "Segoe UI Variable Display",
          "Segoe UI Variable",
          "-apple-system",
          "SF Pro Display",
          "Segoe UI",
          "ui-sans-serif",
          "system-ui",
          "sans-serif",
        ],
        mono: ["ui-monospace", "SFMono-Regular", "Cascadia Mono", "Consolas", "monospace"],
      },
      borderRadius: { xl: "0.75rem", "2xl": "1rem" },
      boxShadow: { card: "var(--shadow)" },
    },
  },
  plugins: [],
} satisfies Config;
