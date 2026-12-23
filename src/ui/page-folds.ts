import type { EditorState, Transaction } from '@tiptap/pm/state'
import { mapHeadingFoldEnds, mapHeadingFolds, readHeadingFoldEnds, readHeadingFolds } from '../editor/heading-fold'
import type { DesktopAPI, PageFolds } from '../shared/api'

export function readPageFolds(state: EditorState) {
  return { headingFolds: readHeadingFolds(state), headingFoldEnds: readHeadingFoldEnds(state) }
}

// Closed tabs have no editor plugin to follow their headings through a batch edit.
export function mapPageFolds(tr: Transaction, page: PageFolds): PageFolds {
  if (!page.headingFolds?.length) return {}
  return {
    headingFolds: mapHeadingFolds(tr, page.headingFolds),
    headingFoldEnds: mapHeadingFoldEnds(tr, page.headingFoldEnds, page.headingFolds),
  }
}

export function savePageFolds(api: Partial<Pick<DesktopAPI, 'saveHeadingFolds'>>, id: string, revision: string,
  { headingFolds, headingFoldEnds }: PageFolds) {
  if (!headingFolds) return
  return headingFoldEnds ? api.saveHeadingFolds?.(id, revision, headingFolds, headingFoldEnds)
    : api.saveHeadingFolds?.(id, revision, headingFolds)
}
