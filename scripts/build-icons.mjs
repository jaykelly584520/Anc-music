import { execFileSync } from 'node:child_process'
import { copyFileSync, writeFileSync } from 'node:fs'
import pngToIco from 'png-to-ico'
import ffmpeg from 'ffmpeg-static'

// 从同一份透明原稿分别导出各级尺寸，避免连续缩放损失细线。
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
const file = size => 'build/icons/icon-' + size + '.png'
for (const size of [...sizes, 512]) {
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', 'build/anc-brass.png',
    '-vf', 'scale=' + size + ':' + size + ':flags=lanczos,format=rgba',
    '-frames:v', '1', size === 512 ? 'build/icon.png' : file(size)], { windowsHide: true })
}
writeFileSync('build/icon.ico', await pngToIco(sizes.map(file)))
copyFileSync(file(128), 'src/renderer/src/assets/logo-mark.png')
