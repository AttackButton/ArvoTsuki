import type { Editor } from '@tiptap/core'
import type { formatDefaults } from './format-defaults'
import { applyBlockLevel, toggleTextBlocks } from './headings'
import { setEditorAlignment } from './table-alignment'

type FormatAction = keyof typeof formatDefaults

const commands: Record<FormatAction, (editor: Editor) => boolean> = {
  highlight: editor => editor.commands.toggleHighlight(),
  inlineCode: editor => editor.commands.toggleCode(),
  blockquote: editor => toggleTextBlocks(editor, 'blockquote'),
  codeBlock: editor => toggleTextBlocks(editor, 'codeBlock'),
  paragraph: editor => applyBlockLevel(editor, 0),
  heading1: editor => applyBlockLevel(editor, 1),
  heading2: editor => applyBlockLevel(editor, 2),
  heading3: editor => applyBlockLevel(editor, 3),
  heading4: editor => applyBlockLevel(editor, 4),
  heading5: editor => applyBlockLevel(editor, 5),
  heading6: editor => applyBlockLevel(editor, 6),
  alignLeft: editor => setEditorAlignment(editor, 'left'),
  alignCenter: editor => setEditorAlignment(editor, 'center'),
  alignRight: editor => setEditorAlignment(editor, 'right'),
  alignJustify: editor => setEditorAlignment(editor, 'justify'),
  clearFormatting: editor => editor.chain().unsetAllMarks().clearNodes().run(),
  horizontalRule: editor => editor.commands.setHorizontalRule(),
}

export function runFormatShortcut(editor: Editor, action: string) {
  if (Object.hasOwn(commands, action)) return commands[action as FormatAction](editor)
}
