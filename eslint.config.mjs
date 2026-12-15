export default [
  {
    files: ["**/*.js", "**/*.cjs"],
    rules: {
      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-duplicate-case": "error",
      "no-constant-condition": "error",
      "no-redeclare": "error",
      "no-unsafe-finally": "error",
      "no-async-promise-executor": "error",
      "no-unused-expressions": "error",
      "no-unexpected-multiline": "error",
      "no-cond-assign": "error",
      "no-sparse-arrays": "error",
      "no-self-assign": "error",
      "valid-typeof": "error",
    },
  },
];
