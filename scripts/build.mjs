// The browser loads the same schema module the function validates with.
import { copyFile } from "node:fs/promises";

const root = new URL("..", import.meta.url);
await copyFile(new URL("shared/schema.mjs", root), new URL("public/schema.js", root));
console.log("Copied shared/schema.mjs to public/schema.js");
