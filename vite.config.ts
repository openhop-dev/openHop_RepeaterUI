import { fileURLToPath, URL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { defineConfig, loadEnv, type ResolvedConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import VueI18nPlugin from '@intlify/unplugin-vue-i18n/vite'

// https://vite.dev/config/
export default defineConfig(async ({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const devApiTarget = env.VITE_DEV_API_URL || 'http://localhost:8000'
  let sourceDirectory = ''
  let outputDirectory = ''
  let outputWritten = false

  return {
    plugins: [
      vue(),
      VueI18nPlugin({
        include: fileURLToPath(new URL('./src/locales/**', import.meta.url)),
      }),
      {
        name: 'frontend-build-provenance',
        apply: 'build',
        configResolved(config: ResolvedConfig) {
          sourceDirectory = config.root
          outputDirectory = resolve(config.root, config.build.outDir)
        },
        buildStart() { outputWritten = false },
        writeBundle() { outputWritten = true },
        closeBundle(error?: unknown) {
          if (error || !outputWritten) return
          const git = (...args: string[]) => execFileSync(
            'git', ['-C', sourceDirectory, ...args], { encoding: 'utf8' },
          ).trim()
          const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')
          const files: Record<string, string> = {}
          const inventory = (directory: string, prefix = '') => {
            for (const entry of readdirSync(directory, { withFileTypes: true })) {
              const path = join(directory, entry.name)
              const relative = prefix + entry.name
              if (entry.isSymbolicLink()) throw new Error(`Unexpected frontend symlink: ${relative}`)
              if (entry.isDirectory()) inventory(path, relative + '/')
              else if (entry.isFile() && relative !== 'frontend-build.json') files[relative] = digest(path)
            }
          }
          inventory(outputDirectory)
          const dirty = git('status', '--porcelain') !== ''
          const manifest = {
            files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)),
            schema_version: 1,
            source: {
              commit: git('rev-parse', 'HEAD'),
              ...(dirty ? { dirty: true } : {}),
              package_lock_sha256: digest(join(sourceDirectory, 'package-lock.json')),
              repository: 'https://github.com/openhop-dev/openHop_RepeaterUI',
            },
          }
          writeFileSync(join(outputDirectory, 'frontend-build.json'), JSON.stringify(manifest, null, 2) + '\n')
        },
      },
      // DevTools plugin uses APIs unavailable in mobile Safari — disable via VITE_NO_DEVTOOLS=true
      ...(command === 'serve' && !env.VITE_NO_DEVTOOLS
        ? [(await import('vite-plugin-vue-devtools')).default()]
        : []),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url))
      },
    },
    server: {
      proxy: {
        '/api': {
          target: devApiTarget,
          changeOrigin: true,
        },
        '/auth': {
          target: devApiTarget,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: '../openhop_repeater/repeater/web/html',
      emptyOutDir: true,
      // Keep chunk imports stable so one page edit does not rename unrelated bundles.
      chunkImportMap: true,
      chunkSizeWarningLimit: 5000,
    },
  }
})
