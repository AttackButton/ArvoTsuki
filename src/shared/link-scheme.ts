import identity from '../../config/identity.json' with { type: 'json' }
import compatibility from '../../config/compatibility.json' with { type: 'json' }

// These URLs are saved in Markdown and can also outlive the application in
// copied links. Only new destinations use the current protocol.
const protocols = [identity.protocol, ...compatibility.protocols]
export const linkPrefix = identity.protocol + '://'
export const linkPrefixes = protocols.map(protocol => protocol + '://')
export const linkPrefixPattern = '(?:' + protocols.map(protocol => protocol.replace(/[.+]/g, '\\$&')).join('|') + ')://'

export const projectLinkPrefix = linkPrefix + 'project/'
const projectPrefixes = linkPrefixes.map(prefix => prefix + 'project/')
export function hasProjectPrefix(src: string) {
  return projectPrefixes.some(prefix => src.startsWith(prefix))
}
