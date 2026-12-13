import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IMAGE_EXTENSIONS = new Set(['.png', '.webp', '.jpg', '.jpeg', '.svg']);

const MIME_TYPES = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

function devServerMiddlewarePlugin() {
  let rootDir = __dirname;
  return {
    name: 'dev-template-and-emot',
    configResolved(config) {
      rootDir = config.root || __dirname;
    },
    configureServer(server) {
      // Serve src/template.html cleanly in Vite dev mode with src/main.js module entry
      server.middlewares.use(async (req, res, next) => {
        const cleanUrl = (req.url || '/').split('?')[0];
        if (cleanUrl === '/' || cleanUrl === '/index.html') {
          try {
            const tplPath = path.resolve(rootDir, 'src/template.html');
            let html = fs.readFileSync(tplPath, 'utf8');
            html = html
              .replace('<!--INLINE_STYLE-->', '')
              .replace('<!--INLINE_EMOTICONS-->', '')
              .replace('<!--INLINE_SCRIPT-->', '<script type="module" src="/src/main.js"></script>');
            const transformed = await server.transformIndexHtml(req.url || '/', html);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.end(transformed);
            return;
          } catch (err) {
            next(err);
            return;
          }
        }

        if (cleanUrl.startsWith('/Emot/')) {
          const relPath = decodeURIComponent(cleanUrl.slice('/Emot/'.length));
          if (relPath && !relPath.includes('..')) {
            const emotRoot = path.resolve(rootDir, 'Emot');
            const targetPath = path.resolve(emotRoot, relPath);
            if (targetPath.startsWith(emotRoot + path.sep) && fs.existsSync(targetPath) && fs.statSync(targetPath).isFile()) {
              const ext = path.extname(targetPath).toLowerCase();
              if (IMAGE_EXTENSIONS.has(ext) || ext === '.json') {
                res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
                fs.createReadStream(targetPath).pipe(res);
                return;
              }
            }
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [devServerMiddlewarePlugin()],
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  build: {
    outDir: '.vite-bundle',
    emptyOutDir: true,
    cssCodeSplit: false,
    sourcemap: false,
    lib: {
      entry: path.resolve(__dirname, 'src/main.js'),
      name: 'StudioDiceApp',
      formats: ['iife'],
      fileName: () => 'bundle.iife.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
