import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import eslintConfigPrettier from "eslint-config-prettier";

const storagePortMessage =
  "Use the StorageAdapter port from @/lib/storage instead of importing storage backends directly.";

const blobImportRestrictions = {
  paths: [
    {
      name: "@vercel/blob",
      message: storagePortMessage,
    },
  ],
  patterns: [
    {
      group: ["@vercel/blob/*"],
      message: storagePortMessage,
    },
  ],
};

const filesystemImportRestrictions = ["fs", "fs/promises", "node:fs", "node:fs/promises"].map((name) => ({
  name,
  message: "Use the StorageAdapter port from @/lib/storage instead of importing filesystem APIs directly.",
}));

const applicationStorageImportRestrictions = {
  paths: [...blobImportRestrictions.paths, ...filesystemImportRestrictions],
  patterns: blobImportRestrictions.patterns,
};

const libImportRestrictions = {
  paths: applicationStorageImportRestrictions.paths,
  patterns: [
    ...applicationStorageImportRestrictions.patterns,
    {
      group: ["@/app", "@/app/**"],
      message: "src/lib must not import route-folder code from src/app; move the shared module under src/lib.",
    },
  ],
};

// Temporary until phase 6a: the auth boundary is the only place server actions remain.
const useServerAllowlist = [
  "src/app/(auth)/actions.ts",
  "src/app/account-setup/actions.ts",
  "src/app/account-reset/actions.ts",
  "src/app/account-recovery/actions.ts",
];

// Temporary until phase 6a: only auth E2E still waits on server actions.
const serverActionWaitAllowlist = [
  "tests/e2e/server-action.test.ts",
  "tests/e2e/steps/account-setup.steps.ts",
  "tests/e2e/steps/app-bootstrap.steps.ts",
  "tests/e2e/steps/auth.steps.ts",
  "tests/e2e/steps/integrated-onboarding.steps.ts",
  "tests/e2e/steps/password-reset.steps.ts",
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-e2e/**",
    ".next-e2e-bootstrap/**",
    ".next-e2e-policy-*/**",
    ".next-validate/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "coverage/**",
    "site/**",
    "test-results/**",
    ".features-gen/**",
    "_bmad/**",
    "_bmad-output/**",
    ".agents/**",
    ".claude/**",
    ".opencode/**",
    ".playwright-mcp/**",
    ".ui-review-screenshots/**",
    // Git-ignored machine-local scratch (PR checkouts, probes); not part of the project.
    ".local/**",
  ]),
  {
    rules: {
      "no-restricted-imports": ["error", blobImportRestrictions],
      "id-length": [
        "error",
        {
          min: 2,
          exceptions: ["i", "j", "k", "_"],
          properties: "never",
        },
      ],
    },
  },
  {
    // Application source only — build/dev tooling under scripts/** legitimately needs direct fs access.
    files: ["src/**/*.{js,mjs,ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", applicationStorageImportRestrictions],
    },
  },
  {
    files: ["src/lib/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", libImportRestrictions],
    },
  },
  {
    files: ["src/lib/storage/local-filesystem-adapter.ts", "src/lib/storage/local-filesystem-adapter.test.ts"],
    rules: {
      "no-restricted-imports": ["error", blobImportRestrictions],
    },
  },
  {
    files: ["src/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    ignores: useServerAllowlist,
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "ExpressionStatement[directive='use server']",
          message: `Add an /api/v1 route instead of a server action. "use server" is allowed only in ${useServerAllowlist.join(", ")}.`,
        },
      ],
    },
  },
  {
    files: ["tests/e2e/**/*.ts"],
    ignores: serverActionWaitAllowlist,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: blobImportRestrictions.paths,
          patterns: [
            ...blobImportRestrictions.patterns,
            {
              regex: "(^|/)server-action(\\.[jt]s)?$",
              message:
                "Wait on the /api/v1 request with waitForApiResponse; server-action waits are for auth E2E only.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["tests/e2e/**/*.ts"],
    ignores: ["tests/e2e/page-reload.ts", "tests/e2e/page-reload.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.type='MemberExpression'][callee.property.name='reload']",
          message:
            "Use reloadPage(page) from tests/e2e/page-reload.ts: a bare reload aborts when it cancels an in-flight router.refresh().",
        },
      ],
    },
  },
  eslintConfigPrettier,
]);

export default eslintConfig;
