-- Ember Mind Light Cloud — Initial Schema
-- By Code & Chaos
-- D1 + FTS5 keyword search. No vectors. No AI models.

-- Core nodes table
CREATE TABLE IF NOT EXISTS nodes (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    content TEXT NOT NULL,
    domains TEXT NOT NULL,
    salience TEXT DEFAULT 'active',
    source TEXT DEFAULT 'mcp',
    links TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    modified_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nodes_type ON nodes(type);
CREATE INDEX IF NOT EXISTS idx_nodes_salience ON nodes(salience);
CREATE INDEX IF NOT EXISTS idx_nodes_created ON nodes(created_at);

-- Full-text search (FTS5 with porter stemming)
CREATE VIRTUAL TABLE IF NOT EXISTS nodes_fts USING fts5(
    content, type, domains, salience,
    content='nodes', content_rowid='rowid',
    tokenize='porter unicode61'
);

-- FTS sync triggers
CREATE TRIGGER IF NOT EXISTS nodes_ai AFTER INSERT ON nodes BEGIN
    INSERT INTO nodes_fts(rowid, content, type, domains, salience)
    VALUES (new.rowid, new.content, new.type, new.domains, new.salience);
END;

CREATE TRIGGER IF NOT EXISTS nodes_ad AFTER DELETE ON nodes BEGIN
    INSERT INTO nodes_fts(nodes_fts, rowid, content, type, domains, salience)
    VALUES ('delete', old.rowid, old.content, old.type, old.domains, old.salience);
END;

CREATE TRIGGER IF NOT EXISTS nodes_au AFTER UPDATE ON nodes BEGIN
    INSERT INTO nodes_fts(nodes_fts, rowid, content, type, domains, salience)
    VALUES ('delete', old.rowid, old.content, old.type, old.domains, old.salience);
    INSERT INTO nodes_fts(rowid, content, type, domains, salience)
    VALUES (new.rowid, new.content, new.type, new.domains, new.salience);
END;

-- Pulse emotions
CREATE TABLE IF NOT EXISTS pulse_emotions (
    node_id TEXT PRIMARY KEY REFERENCES nodes(id) ON DELETE CASCADE,
    primary_emotion TEXT NOT NULL,
    intensity TEXT DEFAULT 'basic',
    secondary_emotion TEXT,
    dyad TEXT
);

-- Identity documents
CREATE TABLE IF NOT EXISTS identity_documents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    content TEXT NOT NULL,
    version INTEGER DEFAULT 1,
    updated_at TEXT NOT NULL
);
