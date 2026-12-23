import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Aquí `<Image>` es de react-pdf o de Satori (piezas de Instagram), no de una página web:
    // ni existe `alt` ni aplica `next/image`.
    files: ["src/lib/**/*Pdf.tsx", "src/lib/pdfChrome.tsx", "src/lib/contracts/**", "src/lib/contenido/**", "src/lib/etiquetas/**"],
    rules: { "jsx-a11y/alt-text": "off", "@next/next/no-img-element": "off" },
  },
  {
    rules: { "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" }] },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
