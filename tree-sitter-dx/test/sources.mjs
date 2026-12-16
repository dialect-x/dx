import { execFileSync } from "node:child_process";

const paths = execFileSync("git", ["-C", "..", "ls-files", "-z", "*.dx", "dx.lib", "*/dx.lib"], {
  encoding: "utf8",
}).split("\0").filter(path => path && !path.startsWith("tree-sitter-dx/"));

if (!paths.length) throw new Error("No tracked dX sources found");
execFileSync("tree-sitter", [
  "parse", "--quiet", "--stat", "--grammar-path", ".",
  ...paths.map(path => "../" + path),
], { stdio: "inherit" });
