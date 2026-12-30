// Патч electron-builder: извлекать деинсталлятор NSIS чистым JS (UninstallerReader),
// не запуская временный установщик через Wine. Нужно для сборки setup.exe на Linux
// без Wine (Wine-тулсет electron-builder 26.18.0 неполный и не запускается).
// Скрипт идемпотентен и безопасен: если файл не найден или уже пропатчен — ничего не делает.
'use strict';

const fs = require('fs');
const path = require('path');

const marker = 'Аметист: UninstallerReader без Wine';
const target = path.join(__dirname, '..', 'node_modules', 'app-builder-lib', 'out', 'targets', 'nsis', 'NsisTarget.js');

try {
  if (!fs.existsSync(target)) {
    console.log('[patch-electron-builder] NsisTarget.js не найден, пропускаю');
    process.exit(0);
  }
  let source = fs.readFileSync(target, 'utf8');
  if (source.includes(marker)) {
    console.log('[patch-electron-builder] уже пропатчен');
    process.exit(0);
  }
  const original = '        if ((0, macosVersion_1.isMacOsCatalina)()) {\n            try {\n                await nsisUtil_1.UninstallerReader.exec(installerPath, uninstallerPath);';
  const patched = `        if (true) { // ${marker}\n            try {\n                await nsisUtil_1.UninstallerReader.exec(installerPath, uninstallerPath);`;
  if (!source.includes(original)) {
    console.warn('[patch-electron-builder] не найден ожидаемый фрагмент NsisTarget.js — версия electron-builder изменилась, патч не применён');
    process.exit(0);
  }
  source = source.replace(original, patched);
  fs.writeFileSync(target, source, 'utf8');
  console.log('[patch-electron-builder] NsisTarget.js пропатчен: деинсталлятор извлекается без Wine');
} catch (error) {
  console.warn('[patch-electron-builder] не удалось применить патч:', error.message);
}
