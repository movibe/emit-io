/**
 * Type-checks every package with its own tsconfig plus its test files, which the package configs
 * exclude so they do not reach dist. The other packages read the declarations of emit-io-core from
 * its dist, so the package script emits those first.
 */
import { execFile } from 'node:child_process'
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { mapLimit, packageDirs, root } from './utils.mjs'

const temp = mkdtempSync(join(tmpdir(), 'emit-io-typecheck-'))

/** Module augmentations are global to a program, so a test that declares one is checked alone. */
function programsOf(files) {
  const isolated = files.filter(
    (file) =>
      /\.test\.tsx?$/.test(file) && /^declare (module|global)\b/m.test(readFileSync(file, 'utf8')),
  )
  return [files.filter((file) => !isolated.includes(file)), ...isolated.map((file) => [file])]
}

const programs = (process.argv[2] ? [resolve(process.argv[2])] : packageDirs()).flatMap((dir) =>
  programsOf(globSync('src/**/*.{ts,tsx}', { cwd: dir }).map((file) => join(dir, file))).map(
    (files, index) => ({ dir, files, index }),
  ),
)

const failures = new Map(programs.map(({ dir }) => [dir, '']))

async function check({ dir, files, index }) {
  const config = join(temp, `${basename(dir)}-${index}.json`)
  const typeRoots = [dir, root].map((parent) => join(parent, 'node_modules/@types'))
  // Vitest resolves imports like a bundler. The build still checks the sources with the module
  // settings of the package, which are stricter in some of them.
  const compilerOptions = {
    noEmit: true,
    module: 'esnext',
    moduleResolution: 'bundler',
    rootDir: root,
    typeRoots,
  }
  writeFileSync(
    config,
    JSON.stringify({ extends: join(dir, 'tsconfig.json'), compilerOptions, files, include: [] }),
  )
  const tsc = join(root, 'node_modules/typescript/bin/tsc')
  await new Promise((done) => {
    execFile(process.execPath, [tsc, '-p', config], { cwd: root }, (error, stdout, stderr) => {
      if (error) failures.set(dir, `${failures.get(dir)}\n${stdout}${stderr}`)
      done()
    })
  })
}

try {
  await mapLimit(programs, Math.min(4, availableParallelism()), check)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
for (const [dir, report] of failures) {
  if (report) process.exitCode = 1
  console.log(`${report ? 'FAIL' : 'ok  '} ${basename(dir)}${report}`)
}
