import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const IMAGE_MIME = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function toTitleLabel(filename) {
  const stem = path.basename(filename, path.extname(filename));
  const cleaned = stem.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Custom Emote';
  if (/^[0-9a-f]{8}( [0-9a-f]{4}){3} [0-9a-f]{12}$/i.test(cleaned)) {
    return `Emote ${cleaned.slice(0, 4).toUpperCase()}`;
  }
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function syncEmotManifest(emotDir) {
  const manifestPath = path.join(emotDir, 'manifest.json');
  const existingLabels = new Map();

  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const list = Array.isArray(parsed?.emoticons) ? parsed.emoticons : [];
      for (const entry of list) {
        if (entry && typeof entry.file === 'string' && typeof entry.label === 'string') {
          existingLabels.set(entry.file, entry.label);
        }
      }
    } catch {
      // Rebuild cleanly if malformed
    }
  }

  const files = fs
    .readdirSync(emotDir, { withFileTypes: true })
    .filter((d) => d.isFile() && Object.prototype.hasOwnProperty.call(IMAGE_MIME, path.extname(d.name).toLowerCase()))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, 'en'));

  const manifest = {
    emoticons: files.map((file) => ({
      file,
      label: existingLabels.get(file) || toTitleLabel(file),
    })),
  };

  const nextJson = `${JSON.stringify(manifest, null, 2)}\n`;
  const prevJson = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, 'utf8') : '';
  if (nextJson !== prevJson) {
    fs.writeFileSync(manifestPath, nextJson, 'utf8');
  }

  return manifest.emoticons;
}

function removeTree(targetPath) {
  if (!fs.existsSync(targetPath)) return;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const child = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      removeTree(child);
    } else {
      fs.unlinkSync(child);
    }
  }
  fs.rmdirSync(targetPath);
}

function main() {
  const emotDir = path.join(rootDir, 'Emot');
  const bundleDir = path.join(rootDir, '.vite-bundle');
  const templatePath = path.join(rootDir, 'src', 'template.html');

  const emotEntries = fs.existsSync(emotDir) ? syncEmotManifest(emotDir) : [];
  const embeddedEmoticons = emotEntries.map((entry) => {
    const ext = path.extname(entry.file).toLowerCase();
    const mime = IMAGE_MIME[ext] || 'image/png';
    const bytes = fs.readFileSync(path.join(emotDir, entry.file));
    return {
      file: entry.file,
      label: entry.label,
      dataUrl: `data:${mime};base64,${bytes.toString('base64')}`,
    };
  });

  const bundleFiles = fs.readdirSync(bundleDir);
  const cssFile = bundleFiles.find((f) => f.endsWith('.css'));
  const jsFile = bundleFiles.find((f) => f.endsWith('.js'));
  if (!cssFile || !jsFile) {
    throw new Error(`Missing built bundle files in ${bundleDir}: ${bundleFiles.join(', ')}`);
  }

  const cssRaw = fs.readFileSync(path.join(bundleDir, cssFile), 'utf8').replace(/<\/style/gi, '<\\/style');
  const jsRaw = fs.readFileSync(path.join(bundleDir, jsFile), 'utf8').replace(/<\/script/gi, '<\\/script');
  const emotJsonRaw = JSON.stringify(embeddedEmoticons).replace(/<\/script/gi, '<\\/script');

  const template = fs.readFileSync(templatePath, 'utf8');
  // Use function replacers so '$' patterns inside minified JS/CSS are never interpreted
  const standaloneHtml = template
    .replace('<!--INLINE_STYLE-->', () => `<style>${cssRaw}</style>`)
    .replace('<!--INLINE_EMOTICONS-->', () => `<script>window.__EMBEDDED_EMOTICONS__=${emotJsonRaw};</script>`)
    .replace('<!--INLINE_SCRIPT-->', () => `<script>${jsRaw}</script>`);

  const rootOut = path.join(rootDir, 'index.html');
  const distDir = path.join(rootDir, 'dist');
  const distOut = path.join(distDir, 'index.html');

  fs.writeFileSync(rootOut, standaloneHtml, 'utf8');
  removeTree(distDir);
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(distOut, standaloneHtml, 'utf8');
  removeTree(bundleDir);

  const sizeKb = (Buffer.byteLength(standaloneHtml, 'utf8') / 1024).toFixed(1);
  console.log(`Built standalone index.html (${sizeKb} KB) with ${embeddedEmoticons.length} embedded emoticons.`);
}

main();
