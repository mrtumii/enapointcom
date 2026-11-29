import fs from 'node:fs/promises';
import pg from 'pg';
import { config } from '../src/config.js';

const sql = await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
const client = new pg.Client({ connectionString: config.databaseUrl });
await client.connect();
await client.query(sql);
await client.end();
console.log('Schema applied.');
