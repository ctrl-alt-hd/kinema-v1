#!/usr/bin/env tsx
import { serveStdio } from "./server.js";

serveStdio().then(() => process.exit(0));
