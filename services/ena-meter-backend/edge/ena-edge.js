#!/usr/bin/env node
// Usage: node ena-edge.js /etc/ena-edge/config.json
import fs from 'node:fs';
import path from 'node:path';
import { startBridge } from './bridge.js';

const file = process.argv[2] || 'config.json';
const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
const bridge = await startBridge(cfg, { baseDir: path.dirname(path.resolve(file)) });

const stop = () => bridge.stop().finally(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
