import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';
import type { Config } from './types';

const CONFIG_PATH = path.resolve(process.cwd(), 'config.json');

let _config: Config | null = null;

export function loadConfig(): Config {
  if (_config) return _config;

  // Load .env file into process.env (no-op if .env doesn't exist)
  dotenv.config();

  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error(`config.json not found at ${CONFIG_PATH}. Copy it from the template and fill in your details.`);
  }

  const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
  _config = JSON.parse(raw) as Config;

  if (!_config.personal.email) throw new Error('config.json: personal.email is required');
  if (!_config.personal.name) throw new Error('config.json: personal.name is required');
  if (!_config.personal_india?.email) throw new Error('config.json: personal_india.email is required');

  // Secrets come from .env, not config.json
  if (process.env.NOTION_TOKEN) _config.notion_token = process.env.NOTION_TOKEN;
  if (process.env.NOTION_DATABASE_ID) _config.notion_database_id = process.env.NOTION_DATABASE_ID;

  return _config;
}
