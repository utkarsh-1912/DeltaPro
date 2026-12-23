import { defineConfig, globalIgnores } from "eslint/config";
import vitals from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

export default defineConfig([
    ...vitals,
    ...ts,
    globalIgnores([".next/**", "node_modules/**", "next-env.d.ts"]),
    {
        rules: {
            // Integration payloads and JSON columns are untyped at the edges.
            "@typescript-eslint/no-explicit-any": "off",
            "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
            "react/no-unescaped-entities": "off",
            // React Compiler hints. The compiler is off, and loading data in an effect is this app's pattern.
            "react-hooks/set-state-in-effect": "off",
            "react-hooks/purity": "off",
            "react-hooks/refs": "off",
            "react-hooks/static-components": "off",
            "react-hooks/immutability": "off",
            "react-hooks/preserve-manual-memoization": "off",
            "react-hooks/incompatible-library": "off",
        },
    },
]);
