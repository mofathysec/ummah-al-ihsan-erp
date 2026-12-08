import tseslint from "typescript-eslint";
export default [
  { ignores: ["**/.next/**", "**/dist/**", "**/next-env.d.ts", "**/node_modules/**"] },
  ...tseslint.configs.recommended,
  { rules: { "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }] } },
];
