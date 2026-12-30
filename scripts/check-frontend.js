
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const files = [
  'frontend/index.html',
  'frontend/silkline-original.html'
];

let failed = false;

for (const file of files) {
  const fullPath = path.join(process.cwd(), file);

  if (!fs.existsSync(fullPath)) {
    console.error(`MISSING: ${file}`);
    failed = true;
    continue;
  }

  const content = fs.readFileSync(fullPath, 'utf8');

  if (!content.trim() || !content.includes('<html') || !content.includes('</html>')) {
    console.error(`INVALID OR INCOMPLETE HTML: ${file}`);
    failed = true;
    continue;
  }

  console.log(`OK: ${file}`);
}

if (failed) {
  process.exit(1);
}

console.log('Frontend checks passed.');
