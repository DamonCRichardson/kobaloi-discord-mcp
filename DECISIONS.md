# Decisions

- Initialized project with TypeScript and Vitest.
- Configured `.env` and `.gitignore` to protect secrets.
- Set up `package.json` with necessary scripts.
- Packaged as an Agent Plugins 1.1.0 plugin (`plugin.json` + `mcp.json`).
  Plugin clients only download the repository and run `mcp.json`'s command —
  no `npm install`, no build — so the server ships as a self-contained
  esbuild bundle committed at `dist/plugin/server.cjs` (everything except
  the `bufferutil`/`utf-8-validate` natives that `ws` treats as optional is
  inlined). CJS output format is used because bundled CommonJS dependencies
  `require()` Node builtins, which ESM output cannot express. The standalone
  npm workflow is untouched; `dist/*` stays ignored except `dist/plugin/`.
