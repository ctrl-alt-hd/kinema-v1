#!/usr/bin/env tsx
import { main } from "./main.js";

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(err);
    process.exit(2);
  });
