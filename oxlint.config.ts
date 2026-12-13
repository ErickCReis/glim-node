import { defineConfig } from "oxlint";

export default defineConfig({
  ignorePatterns: ["**/node_modules", "**/dist"],
  options: {
    typeCheck: true,
    typeAware: true,
  },
});
