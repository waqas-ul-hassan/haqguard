import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const webSrcDir = path.join(rootDir, 'apps', 'web', 'src');
const webDistDir = path.join(rootDir, 'apps', 'web', 'dist');
const coreSrcDir = path.join(rootDir, 'packages', 'core', 'src');

const FORBIDDEN_PHYSICAL_RTL_RE = /\b(ml-|mr-|pl-|pr-|text-left|text-right|left-[0-9]|right-[0-9])/g;
const FORBIDDEN_CORE_ENV_RE = /\b(window|document)\b|['"](?:node:)?(?:fs|path)['"]/g;
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.css', '.html']);

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

function checkRtlClasses() {
  if (!fs.existsSync(webSrcDir)) {
    console.error(`Missing web source directory: ${webSrcDir}`);
    process.exit(1);
  }

  const violations = [];
  for (const filePath of walkFiles(webSrcDir)) {
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      const matches = line.match(FORBIDDEN_PHYSICAL_RTL_RE);
      if (matches) {
        const rel = path.relative(rootDir, filePath);
        violations.push(`${rel}:${idx + 1}: forbidden physical CSS class [${matches.join(', ')}]`);
      }
    });
  }

  if (violations.length > 0) {
    console.error('RTL logical-property check failed:');
    for (const v of violations) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  }

  console.log('RTL logical-property check passed (0 physical directional classes in apps/web/src).');

  if (fs.existsSync(coreSrcDir)) {
    const coreViolations = [];
    for (const filePath of walkFiles(coreSrcDir)) {
      const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const matches = line.match(FORBIDDEN_CORE_ENV_RE);
        if (matches) {
          const rel = path.relative(rootDir, filePath);
          coreViolations.push(`${rel}:${idx + 1}: forbidden core env reference [${matches.join(', ')}]`);
        }
      });
    }
    if (coreViolations.length > 0) {
      console.error('Pure core boundary check failed:');
      for (const v of coreViolations) {
        console.error(`  - ${v}`);
      }
      process.exit(1);
    }
    console.log('Pure core check passed (0 browser/Node imports in packages/core/src).');
  }
}

function checkPwaArtifacts() {
  const requiredFiles = ['manifest.webmanifest', 'sw.js'];
  for (const file of requiredFiles) {
    const fullPath = path.join(webDistDir, file);
    if (!fs.existsSync(fullPath)) {
      console.error(`Missing PWA build artifact: ${path.relative(rootDir, fullPath)}`);
      process.exit(1);
    }
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size === 0) {
      console.error(`Invalid or empty PWA build artifact: ${path.relative(rootDir, fullPath)}`);
      process.exit(1);
    }
  }

  const manifestPath = path.join(webDistDir, 'manifest.webmanifest');
  JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  console.log('PWA artifact check passed (manifest.webmanifest and sw.js present and valid).');
}

const args = new Set(process.argv.slice(2));
const runRtl = args.has('--rtl') || args.has('--all') || args.size === 0;
const runPwa = args.has('--pwa') || args.has('--all') || args.size === 0;

if (runRtl) {
  checkRtlClasses();
}
if (runPwa) {
  checkPwaArtifacts();
}
