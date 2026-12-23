import { versionSchema } from './note-versions'

// Shared with backup validation so a restored database cannot supply its own triggers.
export const librarySchema = `
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY, parentId TEXT REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('notebook', 'page')),
  name TEXT NOT NULL, position INTEGER NOT NULL CHECK(position >= 0), createdAt TEXT
);
CREATE INDEX IF NOT EXISTS siblings ON items(parentId,position);
CREATE TABLE IF NOT EXISTS pending_note_links (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS initialization (version INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS preference_backups (
  name TEXT PRIMARY KEY, content TEXT NOT NULL, digest TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pending_trash (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS trash_items (
  id TEXT PRIMARY KEY, parentId TEXT, kind TEXT NOT NULL,
  name TEXT NOT NULL, position INTEGER NOT NULL, createdAt TEXT
);
CREATE TABLE IF NOT EXISTS pending_purge (id TEXT PRIMARY KEY, location TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pending_restore (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS header_revision (
  id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>=0)
);
INSERT OR IGNORE INTO header_revision(id,revision) VALUES(1,0);
CREATE TABLE IF NOT EXISTS page_headers (pageId TEXT PRIMARY KEY, layout TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS header_glyphs (propertyKey TEXT PRIMARY KEY, glyph TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS header_templates (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, nameKey TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL, fields TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS note_template_revision (
  id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>=0)
);
INSERT OR IGNORE INTO note_template_revision(id,revision) VALUES(1,0);
CREATE TABLE IF NOT EXISTS note_templates (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, nameKey TEXT NOT NULL UNIQUE,
  markdown TEXT NOT NULL, header TEXT, tagIds TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS note_template_defaults (
  notebookId TEXT PRIMARY KEY, templateId TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS purge_page_headers AFTER INSERT ON pending_purge BEGIN
  UPDATE header_revision SET revision=revision+1
    WHERE EXISTS(SELECT 1 FROM page_headers WHERE pageId=NEW.id);
  DELETE FROM page_headers WHERE pageId=NEW.id;
END;
CREATE TABLE IF NOT EXISTS tag_revision (
  id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>=0)
);
INSERT OR IGNORE INTO tag_revision(id,revision) VALUES(1,0);
CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL,
  parentId TEXT REFERENCES tags(id) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS tags_by_parent ON tags(parentId);
CREATE TABLE IF NOT EXISTS page_tags (
  pageId TEXT NOT NULL, tagId TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY(pageId,tagId)
);
CREATE INDEX IF NOT EXISTS pages_by_tag ON page_tags(tagId);
CREATE TABLE IF NOT EXISTS inline_page_tags (
  pageId TEXT NOT NULL, tagId TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY(pageId,tagId)
);
CREATE INDEX IF NOT EXISTS inline_pages_by_tag ON inline_page_tags(tagId);
CREATE TABLE IF NOT EXISTS tag_aliases (
  alias TEXT PRIMARY KEY, tagId TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS aliases_by_tag ON tag_aliases(tagId);
CREATE TABLE IF NOT EXISTS indexed_tag_files (pageId TEXT PRIMARY KEY, stamp TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS purge_tag_references AFTER INSERT ON pending_purge BEGIN
  UPDATE tag_revision SET revision=revision+1
    WHERE EXISTS(SELECT 1 FROM page_tags WHERE pageId=NEW.id)
       OR EXISTS(SELECT 1 FROM inline_page_tags WHERE pageId=NEW.id);
  DELETE FROM page_tags WHERE pageId=NEW.id;
  DELETE FROM inline_page_tags WHERE pageId=NEW.id;
  DELETE FROM indexed_tag_files WHERE pageId=NEW.id;
END;
CREATE TABLE IF NOT EXISTS previous_page_names (
  pageId TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(pageId,name)
);
CREATE TRIGGER IF NOT EXISTS remember_page_name AFTER UPDATE OF name ON items
  WHEN OLD.kind='page' AND OLD.name<>NEW.name BEGIN
  DELETE FROM previous_page_names WHERE pageId=NEW.id AND name=NEW.name;
  INSERT OR IGNORE INTO previous_page_names(pageId,name) VALUES(OLD.id,OLD.name);
END;
CREATE TRIGGER IF NOT EXISTS purge_previous_page_names AFTER INSERT ON pending_purge BEGIN
  DELETE FROM previous_page_names WHERE pageId=NEW.id;
END;
CREATE TABLE IF NOT EXISTS project_links (id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS attachment_documents (
  id TEXT PRIMARY KEY, src TEXT NOT NULL, name TEXT NOT NULL,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, sourceId TEXT,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_by_asset ON attachment_documents(src);
CREATE TABLE IF NOT EXISTS youtube_positions (
  pageId TEXT NOT NULL, card TEXT NOT NULL, seconds INTEGER NOT NULL CHECK(seconds > 0),
  PRIMARY KEY(pageId,card)
);
CREATE TRIGGER IF NOT EXISTS purge_youtube_positions AFTER INSERT ON pending_purge BEGIN
  DELETE FROM youtube_positions WHERE pageId=NEW.id;
END;
CREATE TABLE IF NOT EXISTS media_speeds (
  source TEXT PRIMARY KEY, rate REAL NOT NULL CHECK(rate BETWEEN 0.1 AND 4)
) STRICT;
CREATE TABLE IF NOT EXISTS heading_folds (
  pageId TEXT NOT NULL, revision TEXT NOT NULL, position INTEGER NOT NULL CHECK(position >= 0),
  endPosition INTEGER CHECK(endPosition > position),
  PRIMARY KEY(pageId,position)
);
CREATE TRIGGER IF NOT EXISTS purge_heading_folds AFTER INSERT ON pending_purge BEGIN
  DELETE FROM heading_folds WHERE pageId=NEW.id;
END;
${versionSchema}
`
