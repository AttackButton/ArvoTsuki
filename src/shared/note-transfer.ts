import type { TreeItem } from './api'

export interface TransferWarning {
  path: string
  message: string
}

export interface TransferSummary {
  name: string
  notes: number
  notebooks: number
  assets: number
  bytes: number
  links: number
  examples?: string[]
  warnings: TransferWarning[]
}

export interface ImportedEntry {
  item: TreeItem
  markdown?: string
  createdAt?: string
  tags?: string[]
  properties?: Record<string, string>
}

export type TransferRequest =
  | { type: 'import'; source: 'folder' | 'files'; includeSubfolders: boolean }
  | { type: 'export'; id: string | null }

export interface TransferPreview extends TransferSummary { token: string }
export type TransferResult =
  | { type: 'import'; notebook: TreeItem; firstPageId: string }
  | { type: 'export'; path: string }
