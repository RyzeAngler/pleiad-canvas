import js from "@eslint/js";
import ts from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";

const FEATURES = [
  "a2ui",
  "agent-tasks",
  "assets",
  "auth",
  "conversation",
  "deliveries",
  "landing",
  "launchpad",
  "model-settings",
  "project-setup",
  "projects",
];

export default ts.config(
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": hooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  ...FEATURES.map((feature) => ({
    files: [`src/features/${feature}/**/*.{ts,tsx}`],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: FEATURES.filter((other) => other !== feature).map(
                (other) => `@/features/${other}*`,
              ),
              message:
                "Features must not import from sibling features. Lift shared logic to @/lib or @/components.",
            },
            {
              group: ["../../*", "../../../*"],
              message: "Use @/* path aliases instead of deep relative imports across directories.",
            },
          ],
        },
      ],
    },
  })),
  { ignores: ["src/client/**"] },
);
