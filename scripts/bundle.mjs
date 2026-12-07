// Bundle a Node service to CommonJS, inlining workspace TypeScript and keeping npm packages external.
import { build } from "esbuild";

const [entry, outfile] = process.argv.slice(2);

await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: true,
  logLevel: "info",
  plugins: [
    {
      name: "externalize-npm",
      setup(b) {
        b.onResolve({ filter: /^[^./]|^\.[^./]/ }, (args) =>
          args.path.startsWith("@opencall/") || /^[A-Za-z]:[\\/]/.test(args.path) ? undefined : { path: args.path, external: true },
        );
      },
    },
  ],
});
