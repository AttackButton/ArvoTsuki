// Each choice applies to one paste. Tables in a mixed selection are opaque
// objects, so none of these switches can change the content of a cell.
export const defaultPasteOptions = {
  bullets: true,
  numbers: true,
  tasks: true,
  indent: true,
  blankLines: true,
  emphasis: true,
  highlight: true,
  colors: true,
  typography: true,
  links: true,
  text: true,
  images: true,
  videos: true,
  documents: true,
  uncheck: false,
  topOnly: false,
  linksOnly: false,
  destinationStyle: false,
  adapt: false,
  subtopic: false,
  mediaOnly: false,
  textOnly: false,
}

export type PasteOptions = typeof defaultPasteOptions
