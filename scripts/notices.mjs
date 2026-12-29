// Include the notices in the single-file distribution. Use the exact Go
// modules selected for this binary and npm's locked production dependencies.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (file) => readFileSync(file, 'utf8').trim()
const go = (...args) => execFileSync('go', args, { encoding: 'utf8' }).trim()
const notices = ['Make Architecture GPT\n\n' + read('LICENSE')]

function add(name, dir) {
  const files = readdirSync(dir)
    .filter((file) => /^(license|notice|copying|patents)(\.(md|txt))?$/i.test(file))
    .sort()
  if (!files.length) throw new Error(`Missing license for ${name}`)
  notices.push([name, ...files.map((file) => read(join(dir, file)))].join('\n\n'))
}

add('Go ' + go('env', 'GOVERSION'), go('env', 'GOROOT'))
const deps = go(
  'list',
  '-deps',
  '-f',
  '{{with .Module}}{{if not .Main}}{{.Path}} {{.Version}}{{"\\t"}}{{.Dir}}{{end}}{{end}}',
  '.',
)
for (const line of [...new Set(deps.split('\n'))].sort()) {
  const [name, dir] = line.split('\t')
  if (name) add(name, dir)
}
const { packages } = JSON.parse(read('web/package-lock.json'))
for (const [path, pkg] of Object.entries(packages)) {
  if (!path || pkg.dev) continue
  const name = path.split('node_modules/').at(-1)
  // The compiler runtime references the root React repository's MIT license.
  const dir = name === 'react-compiler-runtime' ? 'node_modules/react' : path
  add(`${name} ${pkg.version}`, join('web', dir))
}
writeFileSync('public/dist/notices.txt', notices.join('\n\n' + '='.repeat(70) + '\n\n') + '\n')
