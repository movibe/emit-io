/**
 * Type-checks every package with its own tsconfig plus its test files, which the package configs
 * exclude so they do not reach dist. The other packages read the declarations of emit-io-core from
 * its dist, so the package script emits those first.
 */
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { mapLimit, packageDirs, root } from './utils.mjs'

/** Module augmentations are global to a program, so a test that declares one is checked alone. */
function programsOf(fileNames) {
  const isolated = fileNames.filter(
    (file) =>
      /\.test\.tsx?$/.test(file) && /^declare (module|global)\b/m.test(readFileSync(file, 'utf8')),
  )
  return [fileNames.filter((file) => !isolated.includes(file)), ...isolated.map((file) => [file])]
}

function check(dir) {
  const { config, error } = ts.readConfigFile(join(dir, 'tsconfig.json'), ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(
    { ...config, exclude: ['node_modules', 'dist'] },
    ts.sys,
    dir,
    { noEmit: true },
  )
  // Vitest resolves imports like a bundler. The build still checks the sources with the module
  // settings of the package, which are stricter in some of them.
  const options = {
    ...parsed.options,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  }
  const diagnostics = programsOf(parsed.fileNames).flatMap((files) =>
    ts.getPreEmitDiagnostics(ts.createProgram(files, options)),
  )
  if (error) diagnostics.unshift(error)
  const report = ts.formatDiagnostics([...parsed.errors, ...diagnostics], {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: () => root,
    getNewLine: () => '\n',
  })
  process.stdout.write(report)
  if (report) process.exitCode = 1
}

if (process.argv[2]) {
  check(process.argv[2])
} else {
  await mapLimit(packageDirs(), Math.min(4, availableParallelism()), async (dir) => {
    const output = await new Promise((done) => {
      execFile(process.execPath, [fileURLToPath(import.meta.url), dir], (error, stdout, stderr) => {
        if (error) process.exitCode = 1
        done(stdout + stderr)
      })
    })
    console.log(`${output ? 'FAIL' : 'ok  '} ${basename(dir)}${output && `\n${output}`}`)
  })
}
