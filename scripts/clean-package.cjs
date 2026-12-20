// The local Electron distribution is also used by development and preview runs.
// Discard its log and example archive only from the staged Windows output.
const path = require('node:path')
const fs = require('node:fs')
module.exports = async ({ appOutDir, electronPlatformName, packager }) => {
  if (electronPlatformName !== 'win32') return
  const expected = path.resolve(packager.projectDir, packager.config.directories.output, 'win-unpacked')
  if (path.resolve(appOutDir) !== expected || !fs.existsSync(path.join(expected, 'resources/app.asar'))) {
    throw new Error('无法确认打包目录，已停止打包')
  }
  for (const file of ['debug.log', 'resources/default_app.asar']) {
    const staged = path.join(expected, file)
    if (fs.existsSync(staged)) fs.unlinkSync(staged)
  }
}
