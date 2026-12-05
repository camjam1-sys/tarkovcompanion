// Copies the Supabase browser client into the app's page folder after npm install.
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'node_modules', '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js');
const dest = path.join(__dirname, '..', 'renderer', 'vendor', 'supabase.js');
if (!fs.existsSync(src)) { console.error('Supabase client not found at ' + src); process.exit(1); }
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.copyFileSync(src, dest);
console.log('Copied Supabase client to renderer/vendor/supabase.js');
