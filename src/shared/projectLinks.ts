import channel from '../main/update-channel.json' with { type: 'json' }

// Keep source downloads tied to the running build, even after Latest moves on.
export function projectLinks(version: string) {
  const github = 'https://github.com/' + channel.repository
  const tag = 'v' + version
  return {
    github,
    feedback: github + '/issues/new',
    release: github + '/releases/tag/' + tag,
    source: github + '/archive/refs/tags/' + tag + '.zip'
  }
}
