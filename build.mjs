import { build, context } from 'esbuild';

const options = {
  entryPoints: ['src/main.ts'],
  outfile: 'main.js',
  bundle: true,
  format: 'cjs',
  target: 'es2022',
  external: ['obsidian'],
  charset: 'utf8',
  // فشرده نمی‌شود تا هر کس بتواند فایل نصب‌شده را بخواند و بررسی کند
  minify: false,
  banner: { js: '// ساخته‌شده از https://github.com/pcworms/pcworms-publisher-obsidian ؛ این فایل را دستی عوض نکن.' },
  logLevel: 'info',
};

if (process.argv.includes('--watch')) await (await context(options)).watch();
else await build(options);
