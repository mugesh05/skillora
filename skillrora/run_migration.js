// Manual migration runner (migrations also run automatically on server start).
import { initDatabase, runMigrations } from './server/db.js';

initDatabase();
runMigrations();
console.log('Migrations applied.');
