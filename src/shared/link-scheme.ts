import identity from '../../config/identity.json' with { type: 'json' }

// The build validates the protocol as lowercase letters, digits and hyphens.
export const linkPrefix = identity.protocol + '://'
export const projectLinkPrefix = linkPrefix + 'project/'

export function hasProjectPrefix(src: string) {
  return src.startsWith(projectLinkPrefix)
}
