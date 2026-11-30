import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";
import js from "@eslint/js";
import globals from "globals";

// eslint-config-next 15 still ships eslintrc-style configs, so bridge them to flat config.
const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
});

const config = [
  {
    ignores: [
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      "docs/**",
      "graphify-out/**",
      ".claude/**",
      ".vercel/**",
      ".cc-history/**",
    ],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  // Plain JS is not type-checked, so ESLint has to catch undeclared variables itself.
  {
    files: ["**/*.{js,mjs,cjs}"],
    ...js.configs.recommended,
    languageOptions: { globals: globals.node },
  },
];

export default config;
