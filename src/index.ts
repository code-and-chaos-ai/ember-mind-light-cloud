import { Hono } from "hono";

// ── Types ──────────────────────────────────────────────────────────────────

interface Env {
  DB: D1Database;
  EMBER_API_KEY: string;
  EMBER_VERSION: string;
}

interface ToolDef {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

interface McpRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

// ── Constants ──────────────────────────────────────────────────────────────

const VALID_ADD_TYPES = ["memory", "thought", "pattern"] as const;
const ALL_TYPES = ["memory", "thought", "pattern", "pulse", "spark"] as const;
const VALID_DOMAINS = [
  "today", "projects", "us", "emotional", "identity",
  "interests", "intimacy", "operational", "technical",
] as const;
const VALID_SALIENCE = ["foundational", "active", "background", "archive"] as const;
const VALID_EMOTIONS = [
  "joy", "trust", "fear", "surprise", "sadness",
  "disgust", "anger", "anticipation", "arousal",
] as const;
const VALID_INTENSITIES = ["mild", "basic", "intense"] as const;

// ── Helpers ────────────────────────────────────────────────────────────────

function now(): string {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

function parseLinks(raw: string): string[] {
  if (!raw || raw === "") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // Comma-separated fallback
    return raw.split(",").map((s: string) => s.trim()).filter(Boolean);
  }
}

function serializeLinks(links: string[]): string {
  return links.length === 0 ? "" : links.join(",");
}

// ── Tool Definitions ───────────────────────────────────────────────────────

const EMBER_TOOLS: ToolDef[] = [
  {
    name: "ember_add",
    description: "Add a new memory node. Types: memory, thought, pattern. Rejects pulse/spark (use dedicated tools).",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "The content to store" },
        type: { type: "string", enum: VALID_ADD_TYPES, description: "Node type: memory, thought, or pattern" },
        domains: { type: "array", items: { type: "string", enum: VALID_DOMAINS }, description: "Domains to tag" },
        salience: { type: "string", enum: VALID_SALIENCE, description: "Salience level (default: active)" },
        force: { type: "boolean", description: "Skip duplicate check" },
      },
      required: ["content", "type"],
    },
  },
  {
    name: "ember_search",
    description: "Search nodes using FTS5 full-text search with BM25 ranking. Falls back to LIKE matching.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query" },
        n_results: { type: "number", description: "Max results (default: 10)" },
        domains: { type: "array", items: { type: "string" }, description: "Filter by domains" },
        types: { type: "array", items: { type: "string", enum: ALL_TYPES }, description: "Filter by types" },
      },
      required: ["query"],
    },
  },
  {
    name: "ember_get",
    description: "Get a node by ID. Includes emotions if the node is a pulse.",
    inputSchema: {
      type: "object",
      properties: {
        node_id: { type: "string", description: "Node ID to retrieve" },
      },
      required: ["node_id"],
    },
  },
  {
    name: "ember_update",
    description: "Update an existing node's content, salience, or domains.",
    inputSchema: {
      type: "object",
      properties: {
        node_id: { type: "string", description: "Node ID to update" },
        content: { type: "string", description: "New content" },
        salience: { type: "string", enum: VALID_SALIENCE, description: "New salience level" },
        domains: { type: "array", items: { type: "string", enum: VALID_DOMAINS }, description: "New domains" },
      },
      required: ["node_id"],
    },
  },
  {
    name: "ember_delete",
    description: "Delete a node by ID. Cascades to pulse_emotions.",
    inputSchema: {
      type: "object",
      properties: {
        node_id: { type: "string", description: "Node ID to delete" },
      },
      required: ["node_id"],
    },
  },
  {
    name: "ember_link",
    description: "Link two nodes together. Optionally bidirectional.",
    inputSchema: {
      type: "object",
      properties: {
        node_id: { type: "string", description: "Source node ID" },
        target_id: { type: "string", description: "Target node ID" },
        bidirectional: { type: "boolean", description: "Link both directions (default: true)" },
      },
      required: ["node_id", "target_id"],
    },
  },
  {
    name: "ember_pulse",
    description: "Record an emotional pulse with primary emotion, optional intensity and secondary emotion.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "What triggered this emotional state" },
        primary_emotion: { type: "string", enum: VALID_EMOTIONS, description: "Primary emotion" },
        intensity: { type: "string", enum: VALID_INTENSITIES, description: "Intensity level (default: basic)" },
        secondary_emotion: { type: "string", enum: VALID_EMOTIONS, description: "Optional secondary emotion" },
        dyad: { type: "string", description: "Optional emotional dyad label" },
      },
      required: ["content", "primary_emotion"],
    },
  },
  {
    name: "ember_spark",
    description: "Capture a spark — a fleeting moment worth keeping. Content must not be empty.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "The spark to capture" },
      },
      required: ["content"],
    },
  },
  {
    name: "ember_today",
    description: "Get all active nodes (non-archived). Optionally include archived nodes.",
    inputSchema: {
      type: "object",
      properties: {
        include_archive: { type: "boolean", description: "Include archived nodes (default: false)" },
      },
    },
  },
  {
    name: "ember_stats",
    description: "Get system statistics: counts by type, salience, and domain.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "ember_think",
    description: "Record a thought — tagged to identity domain automatically.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "The thought to record" },
      },
      required: ["content"],
    },
  },
  {
    name: "ember_identity_set",
    description: "Set or update an identity document (upsert).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Document ID" },
        name: { type: "string", description: "Document name" },
        content: { type: "string", description: "Document content" },
      },
      required: ["id", "name", "content"],
    },
  },
  {
    name: "ember_identity_get",
    description: "Get an identity document by ID. Defaults to 'core' if no ID provided.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Document ID (default: core)" },
      },
    },
  },
  {
    name: "ember_identity_list",
    description: "List all identity documents.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "ember_identity_delete",
    description: "Delete an identity document by ID.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Identity document ID to delete" },
      },
      required: ["id"],
    },
  },
  {
    name: "ember_pulse_update",
    description: "Update a pulse node's emotion fields (primary_emotion, intensity, secondary_emotion, dyad). Use ember_update for content/domains/salience.",
    inputSchema: {
      type: "object",
      properties: {
        node_id: { type: "string", description: "Pulse node ID to update" },
        primary_emotion: { type: "string", enum: VALID_EMOTIONS, description: "New primary emotion" },
        intensity: { type: "string", enum: VALID_INTENSITIES, description: "New intensity" },
        secondary_emotion: { type: "string", description: "New secondary emotion (or empty to clear)" },
        dyad: { type: "string", description: "New dyad (or empty to clear)" },
      },
      required: ["node_id"],
    },
  },
];

// ── ID Generation ──────────────────────────────────────────────────────────

function generateId(type: string): string {
  const prefixMap: Record<string, string> = {
    memory: "mem",
    thought: "thought",
    pattern: "pat",
    pulse: "pulse",
    spark: "spark",
  };
  const prefix = prefixMap[type] || "node";
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

// ── Tool Handlers ──────────────────────────────────────────────────────────

async function handleEmberAdd(db: D1Database, params: Record<string, unknown>) {
  const content = params.content as string;
  const type = params.type as string;
  const domains = (params.domains as string[]) || [];
  const salience = (params.salience as string) || "active";
  const force = params.force as boolean;

  if (!content || !type) {
    return { error: "content and type are required" };
  }

  if (!VALID_ADD_TYPES.includes(type as typeof VALID_ADD_TYPES[number])) {
    return { error: `Invalid type '${type}'. Use ember_pulse for pulses and ember_spark for sparks. Valid types for ember_add: ${VALID_ADD_TYPES.join(", ")}` };
  }

  if (!VALID_SALIENCE.includes(salience as typeof VALID_SALIENCE[number])) {
    return { error: `Invalid salience '${salience}'. Valid: ${VALID_SALIENCE.join(", ")}` };
  }

  for (const d of domains) {
    if (!VALID_DOMAINS.includes(d as typeof VALID_DOMAINS[number])) {
      return { error: `Invalid domain '${d}'. Valid: ${VALID_DOMAINS.join(", ")}` };
    }
  }

  // Duplicate check unless forced
  if (!force) {
    const existing = await db
      .prepare("SELECT id FROM nodes WHERE content = ? AND type = ? LIMIT 1")
      .bind(content, type)
      .first();
    if (existing) {
      return { error: `Duplicate detected: ${(existing as { id: string }).id}. Use force=true to override.` };
    }
  }

  const id = generateId(type);
  const timestamp = now();
  const domainsStr = domains.join(",");
  await db
    .prepare(
      "INSERT INTO nodes (id, type, content, domains, salience, source, links, created_at, modified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .bind(id, type, content, domainsStr, salience, "mcp", "", timestamp, timestamp)
    .run();

  return { id, type, salience, domains, message: `${type} stored` };
}

async function handleEmberSearch(db: D1Database, params: Record<string, unknown>) {
  const query = params.query as string;
  const nResults = (params.n_results as number) || 10;
  const domains = params.domains as string[] | undefined;
  const types = params.types as string[] | undefined;

  if (!query) {
    return { error: "query is required" };
  }

  // Sanitize for FTS5 syntax
  const sanitized = query.replace(/["\-*^(){}[\]:!@#$%&\\/]/g, " ").trim();

  // Try FTS5 first
  let results;
  try {
    let ftsQuery = `
      SELECT n.*, bm25(nodes_fts) as rank
      FROM nodes_fts fts
      JOIN nodes n ON n.rowid = fts.rowid
      WHERE nodes_fts MATCH ?
    `;
    const bindings: unknown[] = [sanitized || query];

    if (types && types.length > 0) {
      ftsQuery += ` AND n.type IN (${types.map(() => "?").join(",")})`;
      bindings.push(...types);
    }

    if (domains && domains.length > 0) {
      ftsQuery += ` AND (${domains.map(() => "n.domains LIKE ?").join(" OR ")})`;
      bindings.push(...domains.map((d: string) => `%${d}%`));
    }

    ftsQuery += ` ORDER BY rank LIMIT ?`;
    bindings.push(nResults);

    const stmt = db.prepare(ftsQuery);
    const bound = stmt.bind(...bindings);
    const ftsResults = await bound.all();
    results = ftsResults.results;
  } catch {
    // FTS5 failed — fall back to LIKE
    let likeQuery = `SELECT * FROM nodes WHERE content LIKE ?`;
    const bindings: unknown[] = [`%${query}%`];

    if (types && types.length > 0) {
      likeQuery += ` AND type IN (${types.map(() => "?").join(",")})`;
      bindings.push(...types);
    }

    if (domains && domains.length > 0) {
      likeQuery += ` AND (${domains.map(() => "domains LIKE ?").join(" OR ")})`;
      bindings.push(...domains.map((d: string) => `%${d}%`));
    }

    likeQuery += ` ORDER BY created_at DESC LIMIT ?`;
    bindings.push(nResults);

    const stmt = db.prepare(likeQuery);
    const bound = stmt.bind(...bindings);
    const likeResults = await bound.all();
    results = likeResults.results;
  }

  return { results: results || [], count: results?.length || 0, query };
}

async function handleEmberGet(db: D1Database, params: Record<string, unknown>) {
  const nodeId = params.node_id as string;
  if (!nodeId) return { error: "node_id is required" };

  const node = await db
    .prepare("SELECT * FROM nodes WHERE id = ?")
    .bind(nodeId)
    .first();

  if (!node) return { error: `Node '${nodeId}' not found` };

  const result: Record<string, unknown> = { ...node };

  // Attach emotions if pulse
  if ((node as Record<string, unknown>).type === "pulse") {
    const emotion = await db
      .prepare("SELECT * FROM pulse_emotions WHERE node_id = ?")
      .bind(nodeId)
      .first();
    if (emotion) {
      result.emotions = emotion;
    }
  }

  return result;
}

async function handleEmberUpdate(db: D1Database, params: Record<string, unknown>) {
  const nodeId = params.node_id as string;
  if (!nodeId) return { error: "node_id is required" };

  const existing = await db
    .prepare("SELECT * FROM nodes WHERE id = ?")
    .bind(nodeId)
    .first();
  if (!existing) return { error: `Node '${nodeId}' not found` };

  const updates: string[] = [];
  const bindings: unknown[] = [];

  if (params.content !== undefined) {
    if (!(params.content as string).trim()) return { error: "content cannot be empty" };
    updates.push("content = ?");
    bindings.push(params.content);
  }
  if (params.salience !== undefined) {
    if (!VALID_SALIENCE.includes(params.salience as typeof VALID_SALIENCE[number])) {
      return { error: `Invalid salience. Valid: ${VALID_SALIENCE.join(", ")}` };
    }
    updates.push("salience = ?");
    bindings.push(params.salience);
  }
  if (params.domains !== undefined) {
    const domains = params.domains as string[];
    for (const d of domains) {
      if (!VALID_DOMAINS.includes(d as typeof VALID_DOMAINS[number])) {
        return { error: `Invalid domain '${d}'. Valid: ${VALID_DOMAINS.join(", ")}` };
      }
    }
    updates.push("domains = ?");
    bindings.push(domains.join(","));
  }

  if (updates.length === 0) {
    return { error: "No fields to update. Provide content, salience, or domains." };
  }

  updates.push("modified_at = ?");
  bindings.push(now());
  bindings.push(nodeId);

  await db
    .prepare(`UPDATE nodes SET ${updates.join(", ")} WHERE id = ?`)
    .bind(...bindings)
    .run();

  return { id: nodeId, updated: updates.filter((u) => !u.startsWith("modified")).map((u) => u.split(" ")[0]), message: "Node updated" };
}

async function handleEmberDelete(db: D1Database, params: Record<string, unknown>) {
  const nodeId = params.node_id as string;
  if (!nodeId) return { error: "node_id is required" };

  const existing = await db
    .prepare("SELECT id, type FROM nodes WHERE id = ?")
    .bind(nodeId)
    .first();
  if (!existing) return { error: `Node '${nodeId}' not found` };

  // Cascade: delete emotions if pulse
  if ((existing as Record<string, unknown>).type === "pulse") {
    await db
      .prepare("DELETE FROM pulse_emotions WHERE node_id = ?")
      .bind(nodeId)
      .run();
  }

  // Remove from links in other nodes
  const linked = await db
    .prepare("SELECT id, links FROM nodes WHERE links LIKE ?")
    .bind(`%${nodeId}%`)
    .all();
  for (const row of linked.results || []) {
    const r = row as Record<string, unknown>;
    const links = parseLinks(r.links as string);
    const filtered = links.filter((l: string) => l !== nodeId);
    await db
      .prepare("UPDATE nodes SET links = ?, modified_at = ? WHERE id = ?")
      .bind(serializeLinks(filtered), now(), r.id)
      .run();
  }

  await db.prepare("DELETE FROM nodes WHERE id = ?").bind(nodeId).run();

  return { id: nodeId, message: "Node deleted" };
}

async function handleEmberLink(db: D1Database, params: Record<string, unknown>) {
  const nodeId = params.node_id as string;
  const targetId = params.target_id as string;
  const bidirectional = params.bidirectional !== false;

  if (!nodeId || !targetId) return { error: "node_id and target_id are required" };

  // Verify both exist
  const source = await db.prepare("SELECT id, links FROM nodes WHERE id = ?").bind(nodeId).first();
  const target = await db.prepare("SELECT id, links FROM nodes WHERE id = ?").bind(targetId).first();
  if (!source) return { error: `Source node '${nodeId}' not found` };
  if (!target) return { error: `Target node '${targetId}' not found` };

  const timestamp = now();

  // Add target to source links
  const sourceLinks = parseLinks((source as Record<string, unknown>).links as string);
  if (!sourceLinks.includes(targetId)) {
    sourceLinks.push(targetId);
    await db
      .prepare("UPDATE nodes SET links = ?, modified_at = ? WHERE id = ?")
      .bind(serializeLinks(sourceLinks), timestamp, nodeId)
      .run();
  }

  // Bidirectional
  if (bidirectional) {
    const targetLinks = parseLinks((target as Record<string, unknown>).links as string);
    if (!targetLinks.includes(nodeId)) {
      targetLinks.push(nodeId);
      await db
        .prepare("UPDATE nodes SET links = ?, modified_at = ? WHERE id = ?")
        .bind(serializeLinks(targetLinks), timestamp, targetId)
        .run();
    }
  }

  return { source: nodeId, target: targetId, bidirectional, message: "Nodes linked" };
}

async function handleEmberPulse(db: D1Database, params: Record<string, unknown>) {
  const content = params.content as string;
  const primaryEmotion = params.primary_emotion as string;
  const intensity = (params.intensity as string) || "basic";
  const secondaryEmotion = params.secondary_emotion as string | undefined;
  const dyad = params.dyad as string | undefined;

  if (!content || !primaryEmotion) {
    return { error: "content and primary_emotion are required" };
  }

  if (!VALID_EMOTIONS.includes(primaryEmotion as typeof VALID_EMOTIONS[number])) {
    return { error: `Invalid primary_emotion '${primaryEmotion}'. Valid: ${VALID_EMOTIONS.join(", ")}` };
  }
  if (!VALID_INTENSITIES.includes(intensity as typeof VALID_INTENSITIES[number])) {
    return { error: `Invalid intensity '${intensity}'. Valid: ${VALID_INTENSITIES.join(", ")}` };
  }
  if (secondaryEmotion && !VALID_EMOTIONS.includes(secondaryEmotion as typeof VALID_EMOTIONS[number])) {
    return { error: `Invalid secondary_emotion '${secondaryEmotion}'. Valid: ${VALID_EMOTIONS.join(", ")}` };
  }

  const id = generateId("pulse");
  const timestamp = now();
  await db.batch([
    db.prepare(
      "INSERT INTO nodes (id, type, content, domains, salience, source, links, created_at, modified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, "pulse", content, "emotional", "active", "mcp", "", timestamp, timestamp),
    db.prepare(
      "INSERT INTO pulse_emotions (node_id, primary_emotion, intensity, secondary_emotion, dyad) VALUES (?, ?, ?, ?, ?)"
    ).bind(id, primaryEmotion, intensity, secondaryEmotion || null, dyad || null),
  ]);

  return { id, primary_emotion: primaryEmotion, intensity, secondary_emotion: secondaryEmotion || null, dyad: dyad || null, message: "Pulse recorded" };
}

async function handleEmberSpark(db: D1Database, params: Record<string, unknown>) {
  const content = params.content as string;

  if (!content || content.trim().length === 0) {
    return { error: "content is required and must not be empty" };
  }

  const id = generateId("spark");
  const timestamp = now();
  await db
    .prepare(
      "INSERT INTO nodes (id, type, content, domains, salience, source, links, created_at, modified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .bind(id, "spark", content.trim(), "today,us", "active", "mcp", "", timestamp, timestamp)
    .run();

  return { id, message: "Spark captured" };
}

async function handleEmberToday(db: D1Database, params: Record<string, unknown>) {
  const includeArchive = params.include_archive as boolean ?? false;

  let query = "SELECT * FROM nodes";
  if (!includeArchive) {
    query += " WHERE salience != 'archive'";
  }
  query += " ORDER BY created_at DESC LIMIT 100";

  const results = await db.prepare(query).all();
  return { nodes: results.results, count: results.results?.length || 0 };
}

async function handleEmberStats(db: D1Database) {
  const typeCounts = await db
    .prepare("SELECT type, COUNT(*) as count FROM nodes GROUP BY type")
    .all();
  const salienceCounts = await db
    .prepare("SELECT salience, COUNT(*) as count FROM nodes GROUP BY salience")
    .all();
  const total = await db
    .prepare("SELECT COUNT(*) as count FROM nodes")
    .first<{ count: number }>();
  const pulseCount = await db
    .prepare("SELECT COUNT(*) as count FROM pulse_emotions")
    .first<{ count: number }>();
  const identityCount = await db
    .prepare("SELECT COUNT(*) as count FROM identity_documents")
    .first<{ count: number }>();

  // Domain breakdown (comma-separated in the column)
  const allNodes = await db.prepare("SELECT domains FROM nodes").all();
  const domainCounts: Record<string, number> = {};
  for (const row of allNodes.results || []) {
    const domainStr = (row as Record<string, unknown>).domains as string;
    if (domainStr) {
      const domains = domainStr.split(",").map((s: string) => s.trim()).filter(Boolean);
      for (const d of domains) {
        domainCounts[d] = (domainCounts[d] || 0) + 1;
      }
    }
  }

  // Convert D1 results arrays to plain objects for dashboard compatibility
  const byType: Record<string, number> = {};
  for (const row of typeCounts.results || []) {
    const r = row as Record<string, unknown>;
    byType[r.type as string] = r.count as number;
  }
  const bySalience: Record<string, number> = {};
  for (const row of salienceCounts.results || []) {
    const r = row as Record<string, unknown>;
    bySalience[r.salience as string] = r.count as number;
  }

  const totalCount = total?.count || 0;
  return {
    total: totalCount,
    total_nodes: totalCount,
    by_type: byType,
    by_salience: bySalience,
    by_domain: domainCounts,
    pulse_emotions: pulseCount?.count || 0,
    identity_documents: identityCount?.count || 0,
  };
}

async function handleEmberThink(db: D1Database, params: Record<string, unknown>) {
  const content = params.content as string;
  if (!content) return { error: "content is required" };

  const id = generateId("thought");
  const timestamp = now();
  await db
    .prepare(
      "INSERT INTO nodes (id, type, content, domains, salience, source, links, created_at, modified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .bind(id, "thought", content, "identity", "active", "mcp", "", timestamp, timestamp)
    .run();

  return { id, type: "thought", domain: "identity", message: "Thought recorded" };
}

async function handleEmberIdentitySet(db: D1Database, params: Record<string, unknown>) {
  const id = params.id as string;
  const name = params.name as string;
  const content = params.content as string;

  if (!id || !name || !content) {
    return { error: "id, name, and content are required" };
  }

  const timestamp = now();
  await db
    .prepare(
      `INSERT INTO identity_documents (id, name, content, version, updated_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, content = excluded.content, version = version + 1, updated_at = ?`
    )
    .bind(id, name, content, timestamp, timestamp)
    .run();

  return { id, name, message: "Identity document saved" };
}

async function handleEmberIdentityGet(db: D1Database, params: Record<string, unknown>) {
  const id = (params.id as string) || "core";

  const doc = await db
    .prepare("SELECT * FROM identity_documents WHERE id = ?")
    .bind(id)
    .first();

  if (!doc) return { error: `Identity document '${id}' not found` };

  return doc;
}

async function handleEmberIdentityDelete(db: D1Database, params: Record<string, unknown>) {
  const id = params.id as string;
  if (!id) return { error: "id is required" };

  const existing = await db
    .prepare("SELECT id FROM identity_documents WHERE id = ?")
    .bind(id)
    .first();
  if (!existing) return { error: `Identity document '${id}' not found` };

  await db.prepare("DELETE FROM identity_documents WHERE id = ?").bind(id).run();
  return { id, message: "Identity document deleted" };
}

async function handleEmberPulseUpdate(db: D1Database, params: Record<string, unknown>) {
  const nodeId = params.node_id as string;
  if (!nodeId) return { error: "node_id is required" };

  const existing = await db
    .prepare("SELECT id, type FROM nodes WHERE id = ?")
    .bind(nodeId)
    .first() as Record<string, unknown> | null;
  if (!existing) return { error: `Node '${nodeId}' not found` };
  if (existing.type !== "pulse") return { error: `Node '${nodeId}' is not a pulse` };

  const updates: string[] = [];
  const bindings: unknown[] = [];

  if (params.primary_emotion !== undefined) {
    if (!VALID_EMOTIONS.includes(params.primary_emotion as typeof VALID_EMOTIONS[number])) {
      return { error: `Invalid primary_emotion. Valid: ${VALID_EMOTIONS.join(", ")}` };
    }
    updates.push("primary_emotion = ?");
    bindings.push(params.primary_emotion);
  }
  if (params.intensity !== undefined) {
    if (!VALID_INTENSITIES.includes(params.intensity as typeof VALID_INTENSITIES[number])) {
      return { error: `Invalid intensity. Valid: ${VALID_INTENSITIES.join(", ")}` };
    }
    updates.push("intensity = ?");
    bindings.push(params.intensity);
  }
  if (params.secondary_emotion !== undefined) {
    const sec = params.secondary_emotion as string;
    if (sec && !VALID_EMOTIONS.includes(sec as typeof VALID_EMOTIONS[number])) {
      return { error: `Invalid secondary_emotion. Valid: ${VALID_EMOTIONS.join(", ")} or empty` };
    }
    updates.push("secondary_emotion = ?");
    bindings.push(sec || null);
  }
  if (params.dyad !== undefined) {
    updates.push("dyad = ?");
    bindings.push((params.dyad as string) || null);
  }

  if (updates.length === 0) {
    return { error: "No fields to update. Provide primary_emotion, intensity, secondary_emotion, or dyad." };
  }

  bindings.push(nodeId);
  await db
    .prepare(`UPDATE pulse_emotions SET ${updates.join(", ")} WHERE node_id = ?`)
    .bind(...bindings)
    .run();

  await db
    .prepare("UPDATE nodes SET modified_at = ? WHERE id = ?")
    .bind(now(), nodeId)
    .run();

  return { id: nodeId, message: "Pulse emotions updated" };
}

async function handleEmberIdentityList(db: D1Database) {
  const results = await db.prepare("SELECT * FROM identity_documents ORDER BY updated_at DESC").all();
  return { documents: results.results || [], count: results.results?.length || 0 };
}

// ── Method Router ──────────────────────────────────────────────────────────

async function handleMethod(
  db: D1Database,
  method: string,
  params: Record<string, unknown>
): Promise<unknown> {
  switch (method) {
    case "ember_add":
      return handleEmberAdd(db, params);
    case "ember_search":
      return handleEmberSearch(db, params);
    case "ember_get":
      return handleEmberGet(db, params);
    case "ember_update":
      return handleEmberUpdate(db, params);
    case "ember_delete":
      return handleEmberDelete(db, params);
    case "ember_link":
      return handleEmberLink(db, params);
    case "ember_pulse":
      return handleEmberPulse(db, params);
    case "ember_spark":
      return handleEmberSpark(db, params);
    case "ember_today":
      return handleEmberToday(db, params);
    case "ember_stats":
      return handleEmberStats(db);
    case "ember_think":
      return handleEmberThink(db, params);
    case "ember_identity_set":
      return handleEmberIdentitySet(db, params);
    case "ember_identity_get":
      return handleEmberIdentityGet(db, params);
    case "ember_identity_list":
      return handleEmberIdentityList(db);
    case "ember_identity_delete":
      return handleEmberIdentityDelete(db, params);
    case "ember_pulse_update":
      return handleEmberPulseUpdate(db, params);
    default:
      return { error: `Unknown method: ${method}` };
  }
}

// ── Hono App ───────────────────────────────────────────────────────────────

const app = new Hono<{ Bindings: Env }>();

// CORS middleware
app.use('*', async (c, next) => {
  await next();
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
});

app.options('*', (c) => new Response(null, {
  status: 204,
  headers: {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
  },
}));

// Health check — no auth
app.get("/health", (c) => {
  return c.json({
    status: "ok",
    version: c.env.EMBER_VERSION,
    tools: EMBER_TOOLS.length,
    engine: "d1-fts5",
  });
});

// Auth middleware
const authMiddleware = async (c: any, next: any) => {
  const auth = c.req.header("Authorization");
  const apiKey = auth?.replace("Bearer ", "") || c.req.header("X-API-Key");
  if (!apiKey || apiKey !== c.env.EMBER_API_KEY) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  await next();
};

app.use("/rpc", authMiddleware);
app.use("/mcp", authMiddleware);

// JSON-RPC endpoint
app.post("/rpc", async (c) => {
  const body = (await c.req.json()) as JsonRpcRequest;
  const { id, method, params } = body;

  try {
    const result = await handleMethod(c.env.DB, method, params || {});
    return c.json({ jsonrpc: "2.0", id, result });
  } catch (e) {
    const err = e as Error;
    return c.json({ jsonrpc: "2.0", id, error: { code: -32603, message: err.message } });
  }
});

// MCP endpoint
app.post("/mcp", async (c) => {
  const body = (await c.req.json()) as McpRequest;
  const { id, method, params } = body;

  if (method === "initialize") {
    return c.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        serverInfo: {
          name: "ember-mind-light-cloud",
          version: c.env.EMBER_VERSION,
        },
        capabilities: {
          tools: {},
        },
      },
    });
  }

  if (method === "tools/list") {
    return c.json({
      jsonrpc: "2.0",
      id,
      result: {
        tools: EMBER_TOOLS,
      },
    });
  }

  if (method === "tools/call") {
    const toolName = (params as Record<string, unknown>)?.name as string;
    if (!toolName) {
      return c.json({ jsonrpc: "2.0", id, error: { code: -32602, message: "tools/call requires params.name" } });
    }
    const toolArgs = ((params as Record<string, unknown>)?.arguments || {}) as Record<string, unknown>;

    const result = await handleMethod(c.env.DB, toolName, toolArgs);
    const isError = typeof result === "object" && result !== null && "error" in result;

    return c.json({
      jsonrpc: "2.0",
      id,
      result: {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
        isError,
      },
    });
  }

  return c.json({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Unknown MCP method: ${method}` },
  });
});

// REST endpoints use the same auth middleware
app.use("/api/*", authMiddleware);

app.get("/api/stats", async (c) => {
  const result = await handleEmberStats(c.env.DB);
  return c.json(result);
});

app.get("/api/nodes/recent", async (c) => {
  const rawLimit = parseInt(c.req.query("limit") || "20", 10);
  const limit = isNaN(rawLimit) || rawLimit < 1 ? 20 : Math.min(rawLimit, 200);
  const results = await c.env.DB
    .prepare("SELECT * FROM nodes ORDER BY created_at DESC LIMIT ?")
    .bind(limit)
    .all();

  return c.json({ nodes: results.results, count: results.results?.length || 0 });
});

// Dashboard REST helpers (auth via app.use("/api/*") middleware above)
app.get("/api/nodes/by-type/:type", async (c) => {
  const type = c.req.param("type");
  const rawLimit = parseInt(c.req.query("limit") || "50", 10);
  const limit = isNaN(rawLimit) || rawLimit < 1 ? 50 : Math.min(rawLimit, 200);
  const results = await c.env.DB
    .prepare("SELECT * FROM nodes WHERE type = ? ORDER BY created_at DESC LIMIT ?")
    .bind(type, limit).all();
  return c.json({ nodes: results.results || [], count: results.results?.length || 0 });
});

app.get("/api/pulses", async (c) => {
  const rawLimit = parseInt(c.req.query("limit") || "50", 10);
  const limit = isNaN(rawLimit) || rawLimit < 1 ? 50 : Math.min(rawLimit, 200);
  const results = await c.env.DB
    .prepare(`SELECT n.*, pe.primary_emotion, pe.intensity, pe.secondary_emotion, pe.dyad
              FROM nodes n LEFT JOIN pulse_emotions pe ON n.id = pe.node_id
              WHERE n.type = 'pulse' ORDER BY n.created_at DESC LIMIT ?`)
    .bind(limit).all();
  return c.json({ pulses: results.results || [], count: results.results?.length || 0 });
});

app.get("/api/identity", async (c) => {
  const results = await c.env.DB
    .prepare("SELECT * FROM identity_documents ORDER BY updated_at DESC").all();
  return c.json({ documents: results.results || [], count: results.results?.length || 0 });
});

// Dashboard — served from the Worker itself
app.get("/dashboard", (c) => {
  return c.html(getDashboardHtml());
});

function getDashboardHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Ember Mind Light Cloud</title>
<style>
:root {
  --bg-primary: #0d1117;
  --bg-secondary: #161b22;
  --bg-tertiary: #21262d;
  --text-primary: #c9d1d9;
  --text-secondary: #8b949e;
  --text-muted: #6e7681;
  --accent: #f78166;
  --accent-soft: rgba(247, 129, 102, 0.15);
  --border: #30363d;
  --success: #3fb950;
  --warning: #d29922;
  --info: #58a6ff;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif;
  background: var(--bg-primary); color: var(--text-primary); line-height: 1.5; min-height: 100vh;
}
.container { max-width: 1200px; margin: 0 auto; padding: 1rem; }
header {
  display: flex; justify-content: space-between; align-items: center;
  padding: 1rem 0; border-bottom: 1px solid var(--border); margin-bottom: 1.5rem;
}
.logo { font-size: 1.5rem; font-weight: 600; color: var(--accent); display: flex; align-items: center; gap: 0.5rem; }
.logo-light { font-weight: 300; color: var(--text-secondary); font-size: 1.125rem; }
.header-actions { display: flex; gap: 0.75rem; align-items: center; }
.stats { display: flex; gap: 1rem; font-size: 0.875rem; color: var(--text-secondary); }
.stat { background: var(--bg-secondary); padding: 0.25rem 0.75rem; border-radius: 1rem; }
.btn {
  background: var(--accent); color: #fff; border: none; border-radius: 6px;
  padding: 0.5rem 1.25rem; cursor: pointer; font-weight: 500; font-size: 0.875rem; transition: opacity 0.15s;
}
.btn:hover { opacity: 0.9; }
.btn-sm { font-size: 0.75rem; padding: 0.375rem 0.75rem; }
.main-tabs {
  display: flex; gap: 0.25rem; margin-bottom: 1rem; border-bottom: 2px solid var(--border);
}
.main-tab {
  padding: 0.75rem 1.25rem; background: none; border: none; color: var(--text-secondary);
  cursor: pointer; font-size: 0.9375rem; font-weight: 500;
  border-bottom: 2px solid transparent; margin-bottom: -2px; transition: color 0.15s;
}
.main-tab:hover { color: var(--text-primary); }
.main-tab.active { color: var(--accent); border-bottom-color: var(--accent); }
.main-tab .tab-count { font-size: 0.75rem; color: var(--text-muted); margin-left: 0.25rem; }
.main-tab.active .tab-count { color: var(--accent); opacity: 0.7; }
.tab-content { display: none; }
.tab-content.active { display: block; }
.status-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 1rem; margin-bottom: 1.5rem;
}
.status-card {
  background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 8px; padding: 1rem;
}
.status-card h3 {
  font-size: 0.75rem; font-weight: 500; text-transform: uppercase; color: var(--text-muted); margin-bottom: 0.25rem;
}
.status-value { font-size: 2rem; font-weight: 700; color: var(--accent); }
.node-list { display: flex; flex-direction: column; gap: 0.75rem; }
.node-card {
  background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 8px;
  padding: 1rem; cursor: pointer; transition: border-color 0.15s;
}
.node-card:hover { border-color: var(--accent); }
.node-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.5rem; }
.node-type {
  font-size: 0.75rem; font-weight: 500; text-transform: uppercase;
  padding: 0.125rem 0.5rem; border-radius: 4px; background: var(--bg-tertiary);
}
.node-type.pulse { background: rgba(219,39,119,0.2); color: #f472b6; }
.node-type.spark { background: rgba(250,204,21,0.2); color: #fde047; }
.node-type.memory { background: rgba(59,130,246,0.2); color: #60a5fa; }
.node-type.thought { background: rgba(139,92,246,0.2); color: #a78bfa; }
.node-type.pattern { background: rgba(34,197,94,0.2); color: #4ade80; }
.node-time { font-size: 0.75rem; color: var(--text-muted); }
.node-content { color: var(--text-primary); font-size: 0.9375rem; white-space: pre-wrap; word-break: break-word; }
.node-meta { display: flex; gap: 0.5rem; margin-top: 0.75rem; flex-wrap: wrap; }
.node-tag {
  font-size: 0.6875rem; padding: 0.125rem 0.375rem; background: var(--bg-tertiary);
  border-radius: 3px; color: var(--text-secondary);
}
.emotion-badge {
  display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.75rem;
  padding: 0.125rem 0.5rem; border-radius: 1rem; font-weight: 500;
}
.emotion-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
.intensity-badge {
  font-size: 0.6875rem; padding: 0.0625rem 0.375rem; border-radius: 3px;
  background: var(--bg-tertiary); color: var(--text-secondary); text-transform: uppercase;
}
.identity-card {
  background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 8px;
  padding: 1.25rem; margin-bottom: 0.75rem;
}
.identity-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem; }
.identity-name { font-weight: 600; font-size: 1.125rem; color: var(--info); }
.identity-version {
  font-size: 0.75rem; color: var(--text-muted); background: var(--bg-tertiary);
  padding: 0.125rem 0.5rem; border-radius: 3px;
}
.identity-content {
  white-space: pre-wrap; font-size: 0.9375rem; line-height: 1.7; color: var(--text-primary);
  max-height: 400px; overflow-y: auto; padding-right: 0.5rem;
}
.identity-content::-webkit-scrollbar { width: 4px; }
.identity-content::-webkit-scrollbar-track { background: transparent; }
.identity-content::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }
.identity-time {
  font-size: 0.75rem; color: var(--text-muted); margin-top: 0.75rem;
  padding-top: 0.5rem; border-top: 1px solid var(--border);
}
.modal-overlay {
  display: none; position: fixed; top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0,0,0,0.7); z-index: 100; align-items: center; justify-content: center; padding: 1rem;
}
.modal-overlay.active { display: flex; }
.modal {
  background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 12px;
  max-width: 600px; width: 100%; max-height: 80vh; overflow-y: auto;
}
.modal-header {
  padding: 1rem; border-bottom: 1px solid var(--border);
  display: flex; justify-content: space-between; align-items: center;
}
.modal-close { background: none; border: none; color: var(--text-secondary); font-size: 1.5rem; cursor: pointer; line-height: 1; }
.modal-close:hover { color: var(--text-primary); }
.edit-btn {
  background: rgba(88, 166, 255, 0.15); color: #58a6ff; border: 1px solid rgba(88, 166, 255, 0.3);
  border-radius: 6px; padding: 0.5rem 1rem; cursor: pointer; font-size: 0.8125rem; font-weight: 500; transition: all 0.15s;
}
.edit-btn:hover { background: rgba(88, 166, 255, 0.3); border-color: #58a6ff; }
.save-btn {
  background: rgba(63, 185, 80, 0.15); color: #3fb950; border: 1px solid rgba(63, 185, 80, 0.3);
  border-radius: 6px; padding: 0.5rem 1rem; cursor: pointer; font-size: 0.8125rem; font-weight: 500; transition: all 0.15s;
}
.save-btn:hover { background: rgba(63, 185, 80, 0.3); border-color: #3fb950; }
.cancel-btn {
  background: rgba(139, 148, 158, 0.15); color: #8b949e; border: 1px solid rgba(139, 148, 158, 0.3);
  border-radius: 6px; padding: 0.5rem 1rem; cursor: pointer; font-size: 0.8125rem; font-weight: 500; transition: all 0.15s;
}
.cancel-btn:hover { background: rgba(139, 148, 158, 0.3); }
.edit-textarea {
  width: 100%; min-height: 150px; background: var(--bg-primary); color: var(--text-primary);
  border: 1px solid var(--border); border-radius: 6px; padding: 0.75rem;
  font-family: inherit; font-size: 0.9375rem; line-height: 1.7; resize: vertical;
}
.edit-textarea:focus { outline: none; border-color: var(--accent); }
.edit-input {
  background: var(--bg-primary); color: var(--text-primary); border: 1px solid var(--border);
  border-radius: 4px; padding: 0.35rem 0.5rem; font-size: 0.8125rem; width: 100%;
}
.edit-input:focus { outline: none; border-color: var(--accent); }
.edit-select {
  background: var(--bg-primary); color: var(--text-primary); border: 1px solid var(--border);
  border-radius: 4px; padding: 0.35rem 0.5rem; font-size: 0.8125rem; width: 100%;
}
.delete-btn {
  background: rgba(248, 113, 113, 0.15); color: #f87171; border: 1px solid rgba(248, 113, 113, 0.3);
  border-radius: 6px; padding: 0.5rem 1rem; cursor: pointer; font-size: 0.8125rem; font-weight: 500; transition: all 0.15s;
}
.delete-btn:hover { background: rgba(248, 113, 113, 0.3); border-color: #f87171; }
.delete-btn.confirming { background: #dc2626; color: #fff; border-color: #dc2626; }
.modal-body { padding: 1rem; }
.modal-content { white-space: pre-wrap; font-size: 0.9375rem; line-height: 1.7; }
.modal-meta {
  margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--border);
  display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 0.75rem; font-size: 0.8125rem;
}
.meta-item { color: var(--text-secondary); }
.meta-item strong { color: var(--text-primary); display: block; }
.welcome-section { text-align: center; padding: 4rem 1rem; }
.welcome-section h2 { font-size: 1.75rem; font-weight: 600; color: var(--accent); margin-bottom: 0.75rem; }
.welcome-section p { color: var(--text-secondary); margin-bottom: 0.5rem; font-size: 0.9375rem; }
.welcome-section input[type="password"] {
  background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 6px;
  padding: 0.75rem 1rem; color: var(--text-primary); font-size: 1rem; width: 100%; max-width: 400px;
  margin-top: 1rem; text-align: center;
}
.welcome-section input[type="password"]::placeholder { color: var(--text-muted); }
.welcome-section .btn { margin-top: 1rem; padding: 0.75rem 2rem; font-size: 1rem; }
.empty { text-align: center; padding: 3rem 1rem; color: var(--text-secondary); }
.error-msg { color: #f85149; text-align: center; margin-top: 0.5rem; font-size: 0.875rem; }
.section-header {
  color: var(--text-muted); font-size: 0.8125rem; margin-bottom: 0.75rem;
  text-transform: uppercase; letter-spacing: 0.05em;
}
.search-bar {
  display: flex; gap: 0.5rem; margin-bottom: 1rem;
}
.search-bar input {
  flex: 1; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 6px;
  padding: 0.5rem 0.75rem; color: var(--text-primary); font-size: 0.875rem;
}
.search-bar input::placeholder { color: var(--text-muted); }
@media (max-width: 640px) {
  header { flex-direction: column; gap: 1rem; }
  .header-actions { width: 100%; justify-content: center; }
  .main-tabs { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .main-tab { white-space: nowrap; padding: 0.625rem 0.875rem; font-size: 0.8125rem; }
  .status-grid { grid-template-columns: repeat(2, 1fr); }
}
::-webkit-scrollbar { width: 6px; }
::-webkit-scrollbar-track { background: var(--bg-primary); }
::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }
::-webkit-scrollbar-thumb:hover { background: var(--text-muted); }
</style>
</head>
<body>
<div class="container">
  <div id="welcome-section" class="welcome-section">
    <h2>Ember Mind Light Cloud</h2>
    <p>Your cloud memory dashboard.</p>
    <p style="color: var(--text-muted); font-size: 0.8125rem;">Enter your API key to connect.</p>
    <input type="password" id="api-key-input" placeholder="Enter API key" onkeydown="if(event.key==='Enter')connect()">
    <br>
    <button class="btn" onclick="connect()">Connect</button>
    <div id="connect-error" class="error-msg" style="display:none;"></div>
  </div>

  <div id="app" style="display:none;">
    <header>
      <div class="logo">Ember Mind <span class="logo-light">Light Cloud</span></div>
      <div class="header-actions">
        <div class="stats" id="header-stats"></div>
        <button class="btn btn-sm" onclick="loadAll()">Refresh</button>
      </div>
    </header>

    <div class="stats" id="type-breakdown" style="flex-wrap: wrap; gap: 0.375rem; margin-bottom: 1rem;"></div>

    <div class="search-bar">
      <input type="text" id="search-input" placeholder='Search — try "memory journal", "exact phrase", or "ai OR partner"' onkeydown="if(event.key==='Enter')runSearch();if(event.key==='Escape')clearSearch();">
      <button class="btn btn-sm" onclick="runSearch()">Search</button>
      <button class="btn btn-sm" id="search-clear-btn" onclick="clearSearch()" style="display:none;background:var(--bg-tertiary);color:var(--text-secondary);">Clear</button>
    </div>

    <div class="main-tabs">
      <button class="main-tab active" data-tab="overview">Overview</button>
      <button class="main-tab" data-tab="memories">Memories <span class="tab-count" id="count-memories"></span></button>
      <button class="main-tab" data-tab="pulses">Pulses <span class="tab-count" id="count-pulses"></span></button>
      <button class="main-tab" data-tab="sparks">Sparks <span class="tab-count" id="count-sparks"></span></button>
      <button class="main-tab" data-tab="thoughts">Thoughts <span class="tab-count" id="count-thoughts"></span></button>
      <button class="main-tab" data-tab="patterns">Patterns <span class="tab-count" id="count-patterns"></span></button>
      <button class="main-tab" data-tab="identity">Identity <span class="tab-count" id="count-identity"></span></button>
    </div>

    <div id="overview-tab" class="tab-content active">
      <div class="status-grid" id="overview-stats"></div>
      <div class="section-header">Recent Activity</div>
      <div id="overview-recent" class="node-list"></div>
    </div>
    <div id="search-tab" class="tab-content">
      <div class="section-header" id="search-header">Search results</div>
      <div id="search-list" class="node-list"></div>
    </div>
    <div id="memories-tab" class="tab-content"><div id="memories-list" class="node-list"></div></div>
    <div id="pulses-tab" class="tab-content"><div id="pulses-list" class="node-list"></div></div>
    <div id="sparks-tab" class="tab-content"><div id="sparks-list" class="node-list"></div></div>
    <div id="thoughts-tab" class="tab-content"><div id="thoughts-list" class="node-list"></div></div>
    <div id="patterns-tab" class="tab-content"><div id="patterns-list" class="node-list"></div></div>
    <div id="identity-tab" class="tab-content"><div id="identity-list"></div></div>
  </div>
</div>

<div class="modal-overlay" id="modal" onclick="if(event.target===this)closeModal()">
  <div class="modal">
    <div class="modal-header">
      <span id="modal-type" class="node-type">-</span>
      <button class="modal-close" onclick="closeModal()">&times;</button>
    </div>
    <div class="modal-body">
      <div id="modal-content" class="modal-content"></div>
      <div id="modal-meta" class="modal-meta"></div>
      <div style="margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--border); display: flex; justify-content: flex-end; gap: 0.5rem;">
        <button id="modal-edit-btn" class="edit-btn" onclick="editNode()">Edit</button>
        <button id="modal-save-btn" class="save-btn" onclick="saveNode()" style="display: none;">Save</button>
        <button id="modal-cancel-btn" class="cancel-btn" onclick="cancelEdit()" style="display: none;">Cancel</button>
        <button id="modal-delete-btn" class="delete-btn" onclick="deleteNode()">Delete Node</button>
      </div>
    </div>
  </div>
</div>

<script>
(function() {
  'use strict';
  var apiKey = '';
  var EMOTION_COLORS = {
    joy:'#f0c040', trust:'#3fb950', fear:'#7c5cbf', surprise:'#e86850',
    sadness:'#58a6ff', disgust:'#88a048', anger:'#d04040', anticipation:'#e89040', arousal:'#d05898'
  };

  async function api(path) {
    var resp = await fetch(path, { headers: { 'X-API-Key': apiKey } });
    if (!resp.ok) throw new Error('API error: ' + resp.status);
    return resp.json();
  }

  window.connect = async function() {
    apiKey = document.getElementById('api-key-input').value.trim();
    if (!apiKey) return;
    var errEl = document.getElementById('connect-error');
    errEl.style.display = 'none';
    try {
      await api('/api/stats');
      sessionStorage.setItem('ember_api_key', apiKey);
      document.getElementById('welcome-section').style.display = 'none';
      document.getElementById('app').style.display = 'block';
      loadAll();
    } catch (e) {
      errEl.textContent = 'Connection failed. Check your API key.';
      errEl.style.display = 'block';
    }
  };

  // Auto-connect if key is saved
  var savedKey = sessionStorage.getItem('ember_api_key');
  if (savedKey) {
    apiKey = savedKey;
    document.getElementById('welcome-section').style.display = 'none';
    document.getElementById('app').style.display = 'block';
    setTimeout(function() { loadAll(); }, 100);
  }

  function esc(text) {
    if (!text) return '';
    var div = document.createElement('div');
    div.textContent = String(text);
    return div.innerHTML.replace(/"/g, '&quot;');
  }

  function timeAgo(iso) {
    if (!iso) return '-';
    var d = new Date(iso.replace(' ', 'T') + 'Z');
    var now = new Date();
    var ms = now - d;
    var mins = Math.floor(ms / 60000);
    var hours = Math.floor(ms / 3600000);
    var days = Math.floor(ms / 86400000);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + 'm ago';
    if (hours < 24) return hours + 'h ago';
    if (days < 7) return days + 'd ago';
    return d.toLocaleDateString();
  }

  var lastTab = 'overview';

  window.runSearch = async function() {
    var input = document.getElementById('search-input');
    var query = (input.value || '').trim();
    if (!query) return;
    var headerEl = document.getElementById('search-header');
    headerEl.textContent = 'Searching for "' + query + '"...';
    document.querySelectorAll('.main-tab').forEach(function(t) { t.classList.remove('active'); });
    document.querySelectorAll('.tab-content').forEach(function(t) { t.classList.remove('active'); });
    document.getElementById('search-tab').classList.add('active');
    document.getElementById('search-clear-btn').style.display = '';
    try {
      var data = await rpc('ember_search', { query: query, n_results: 50 });
      var errMsg = rpcError(data);
      if (errMsg) {
        headerEl.textContent = 'Error: ' + errMsg;
        document.getElementById('search-list').textContent = '';
        return;
      }
      var results = (data.result && data.result.results) || [];
      headerEl.textContent = results.length + ' result' + (results.length===1?'':'s') + ' for "' + query + '"';
      renderNodeList(document.getElementById('search-list'), results);
    } catch (e) {
      headerEl.textContent = 'Search failed: ' + e.message;
    }
  };

  window.clearSearch = function() {
    document.getElementById('search-input').value = '';
    document.getElementById('search-clear-btn').style.display = 'none';
    document.getElementById('search-tab').classList.remove('active');
    var prevTab = document.querySelector('.main-tab[data-tab="' + lastTab + '"]');
    if (prevTab) prevTab.click();
    else document.querySelector('.main-tab[data-tab="overview"]').click();
  };

  window.loadAll = async function() {
    try {
      await loadHeaderStats();
      await loadOverview();
    } catch (e) { console.error(e); }
  };

  async function loadHeaderStats() {
    var data = await api('/api/stats');
    var container = document.getElementById('header-stats');
    container.textContent = '';
    var s = document.createElement('span'); s.className = 'stat';
    s.textContent = (data.total_nodes || 0) + ' nodes'; container.appendChild(s);
    var cl = document.createElement('span'); cl.className = 'stat'; cl.style.fontSize = '0.75rem';
    cl.textContent = 'Cloud'; container.appendChild(cl);

    var typeContainer = document.getElementById('type-breakdown');
    typeContainer.textContent = '';
    var bt = data.by_type || {};
    var types = Object.keys(bt);
    for (var i = 0; i < types.length; i++) {
      var sp = document.createElement('span'); sp.className = 'stat'; sp.style.fontSize = '0.75rem';
      sp.textContent = types[i] + ': ' + bt[types[i]]; typeContainer.appendChild(sp);
    }

    var typeMap = {memory:'memories', pulse:'pulses', spark:'sparks', thought:'thoughts', pattern:'patterns'};
    var tk = Object.keys(typeMap);
    for (var j = 0; j < tk.length; j++) {
      var el = document.getElementById('count-' + typeMap[tk[j]]);
      if (el) el.textContent = '(' + (bt[tk[j]] || 0) + ')';
    }
  }

  async function loadOverview() {
    var stats = await api('/api/stats');
    var statsContainer = document.getElementById('overview-stats');
    statsContainer.textContent = '';
    statsContainer.appendChild(makeStatCard('Total Nodes', stats.total_nodes || 0));
    var bt = stats.by_type || {};
    var keys = Object.keys(bt);
    for (var i = 0; i < keys.length; i++) {
      statsContainer.appendChild(makeStatCard(keys[i].charAt(0).toUpperCase() + keys[i].slice(1) + 's', bt[keys[i]]));
    }
    var recent = await api('/api/nodes/recent?limit=10');
    renderNodeList(document.getElementById('overview-recent'), recent.nodes || []);
  }

  function makeStatCard(title, value) {
    var card = document.createElement('div'); card.className = 'status-card';
    var h3 = document.createElement('h3'); h3.textContent = title; card.appendChild(h3);
    var val = document.createElement('div'); val.className = 'status-value'; val.textContent = value; card.appendChild(val);
    return card;
  }

  async function loadByType(type, containerId) {
    var data = await api('/api/nodes/by-type/' + type + '?limit=100');
    renderNodeList(document.getElementById(containerId), data.nodes || []);
  }
  async function loadPulses() {
    var data = await api('/api/pulses?limit=100');
    renderPulseList(document.getElementById('pulses-list'), data.pulses || []);
  }
  async function loadIdentity() {
    var data = await api('/api/identity');
    var container = document.getElementById('identity-list');
    container.textContent = '';
    var el = document.getElementById('count-identity');
    if (el) el.textContent = '(' + (data.count || 0) + ')';
    var docs = data.documents || [];
    if (docs.length === 0) {
      var empty = document.createElement('div'); empty.className = 'empty';
      empty.textContent = 'No identity documents found.'; container.appendChild(empty); return;
    }
    for (var i = 0; i < docs.length; i++) {
      (function(doc) {
        var card = document.createElement('div'); card.className = 'identity-card';
        card.style.cursor = 'pointer';
        card.setAttribute('data-identity-id', doc.id);
        card.addEventListener('click', function() { showIdentityModal(doc); });
        var header = document.createElement('div'); header.className = 'identity-header';
        var name = document.createElement('div'); name.className = 'identity-name';
        name.textContent = doc.name || doc.id; header.appendChild(name);
        var version = document.createElement('span'); version.className = 'identity-version';
        version.textContent = 'v' + (doc.version || 1); header.appendChild(version);
        card.appendChild(header);
        var content = document.createElement('div'); content.className = 'identity-content';
        content.textContent = doc.content || ''; card.appendChild(content);
        var time = document.createElement('div'); time.className = 'identity-time';
        time.textContent = 'Updated ' + timeAgo(doc.updated_at); card.appendChild(time);
        container.appendChild(card);
      })(docs[i]);
    }
  }

  // Tab switching
  document.querySelectorAll('.main-tab').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var tab = this.getAttribute('data-tab');
      lastTab = tab;
      document.getElementById('search-clear-btn').style.display = 'none';
      document.querySelectorAll('.main-tab').forEach(function(t) { t.classList.remove('active'); });
      document.querySelectorAll('.tab-content').forEach(function(t) { t.classList.remove('active'); });
      this.classList.add('active');
      var tabContent = document.getElementById(tab + '-tab');
      if (tabContent) tabContent.classList.add('active');
      switch (tab) {
        case 'overview': loadOverview(); break;
        case 'memories': loadByType('memory', 'memories-list'); break;
        case 'pulses': loadPulses(); break;
        case 'sparks': loadByType('spark', 'sparks-list'); break;
        case 'thoughts': loadByType('thought', 'thoughts-list'); break;
        case 'patterns': loadByType('pattern', 'patterns-list'); break;
        case 'identity': loadIdentity(); break;
      }
    });
  });

  function renderNodeList(container, nodes) {
    container.textContent = '';
    if (!nodes || nodes.length === 0) {
      var empty = document.createElement('div'); empty.className = 'empty';
      empty.textContent = 'No nodes found.'; container.appendChild(empty); return;
    }
    for (var i = 0; i < nodes.length; i++) container.appendChild(createNodeCard(nodes[i]));
  }
  function createNodeCard(node) {
    var card = document.createElement('div'); card.className = 'node-card';
    if (node.id) card.setAttribute('data-node-id', node.id);
    card.addEventListener('click', function() { showNodeModal(node); });
    var header = document.createElement('div'); header.className = 'node-header';
    var typeBadge = document.createElement('span');
    typeBadge.className = 'node-type ' + esc(node.type || '');
    typeBadge.textContent = node.type || ''; header.appendChild(typeBadge);
    var time = document.createElement('span'); time.className = 'node-time';
    time.textContent = timeAgo(node.created_at); header.appendChild(time);
    card.appendChild(header);
    var content = document.createElement('div'); content.className = 'node-content';
    content.textContent = node.content || ''; card.appendChild(content);
    var meta = document.createElement('div'); meta.className = 'node-meta';
    var hasMeta = false;
    if (node.domains) {
      var dt = document.createElement('span'); dt.className = 'node-tag'; dt.textContent = node.domains;
      meta.appendChild(dt); hasMeta = true;
    }
    if (node.salience) {
      var st = document.createElement('span'); st.className = 'node-tag'; st.textContent = node.salience;
      meta.appendChild(st); hasMeta = true;
    }
    if (hasMeta) card.appendChild(meta);
    return card;
  }
  function renderPulseList(container, nodes) {
    container.textContent = '';
    if (!nodes || nodes.length === 0) {
      var empty = document.createElement('div'); empty.className = 'empty';
      empty.textContent = 'No pulses found.'; container.appendChild(empty); return;
    }
    for (var i = 0; i < nodes.length; i++) container.appendChild(createPulseCard(nodes[i]));
  }
  function createPulseCard(node) {
    var card = document.createElement('div'); card.className = 'node-card';
    if (node.id) card.setAttribute('data-node-id', node.id);
    card.addEventListener('click', function() { showPulseModal(node); });
    var header = document.createElement('div'); header.className = 'node-header';
    var typeBadge = document.createElement('span'); typeBadge.className = 'node-type pulse';
    typeBadge.textContent = 'pulse'; header.appendChild(typeBadge);
    var time = document.createElement('span'); time.className = 'node-time';
    time.textContent = timeAgo(node.created_at); header.appendChild(time);
    card.appendChild(header);
    if (node.primary_emotion) {
      var emotionRow = document.createElement('div');
      emotionRow.style.cssText = 'display:flex;align-items:center;gap:0.5rem;margin-bottom:0.5rem;flex-wrap:wrap;';
      emotionRow.appendChild(createEmotionBadge(node.primary_emotion));
      if (node.intensity) {
        var int = document.createElement('span'); int.className = 'intensity-badge';
        int.textContent = node.intensity; emotionRow.appendChild(int);
      }
      if (node.secondary_emotion) {
        var plus = document.createElement('span');
        plus.style.cssText = 'color:var(--text-muted);font-size:0.75rem;'; plus.textContent = '+';
        emotionRow.appendChild(plus);
        emotionRow.appendChild(createEmotionBadge(node.secondary_emotion));
      }
      if (node.dyad) {
        var dy = document.createElement('span');
        dy.style.cssText = 'font-size:0.6875rem;color:var(--text-muted);font-style:italic;';
        dy.textContent = '(' + node.dyad + ')'; emotionRow.appendChild(dy);
      }
      card.appendChild(emotionRow);
    }
    var content = document.createElement('div'); content.className = 'node-content';
    content.textContent = node.content || ''; card.appendChild(content);
    return card;
  }
  function createEmotionBadge(emotion) {
    var badge = document.createElement('span'); badge.className = 'emotion-badge';
    var color = EMOTION_COLORS[emotion.toLowerCase()] || '#8b949e';
    badge.style.background = color + '22'; badge.style.color = color;
    var dot = document.createElement('span'); dot.className = 'emotion-dot'; dot.style.background = color;
    badge.appendChild(dot); badge.appendChild(document.createTextNode(emotion));
    return badge;
  }

  var currentModalNode = null;
  var currentModalNodeId = null;
  var currentModalKind = 'node'; // 'node' | 'pulse' | 'identity'
  var deleteInProgress = false;

  async function rpc(method, params) {
    var resp = await fetch('/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
      body: JSON.stringify({ jsonrpc: '2.0', method: method, params: params, id: Date.now() })
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    return resp.json();
  }

  function resetModalButtons() {
    deleteInProgress = false;
    var deleteBtn = document.getElementById('modal-delete-btn');
    deleteBtn.textContent = 'Delete Node';
    deleteBtn.className = 'delete-btn';
    document.getElementById('modal-edit-btn').style.display = '';
    var saveBtn = document.getElementById('modal-save-btn');
    saveBtn.style.display = 'none';
    saveBtn.textContent = 'Save';
    saveBtn.disabled = false;
    saveBtn.style.background = '';
    document.getElementById('modal-cancel-btn').style.display = 'none';
  }

  function showNodeModal(node) {
    currentModalNode = node;
    currentModalNodeId = node.id || null;
    currentModalKind = 'node';
    document.getElementById('modal-type').textContent = node.type || '';
    document.getElementById('modal-type').className = 'node-type ' + esc(node.type || '');
    document.getElementById('modal-content').textContent = node.content || '';
    var metaEl = document.getElementById('modal-meta'); metaEl.textContent = '';
    var fields = [['ID', node.id],['Type', node.type],['Domains', node.domains],
      ['Salience', node.salience],['Source', node.source],
      ['Created', timeAgo(node.created_at)],['Modified', timeAgo(node.modified_at)]];
    for (var i = 0; i < fields.length; i++) {
      if (!fields[i][1]) continue;
      var item = document.createElement('div'); item.className = 'meta-item';
      var strong = document.createElement('strong'); strong.textContent = fields[i][0];
      item.appendChild(strong); item.appendChild(document.createTextNode(fields[i][1] || '-'));
      metaEl.appendChild(item);
    }
    resetModalButtons();
    document.getElementById('modal').classList.add('active');
  }
  function showPulseModal(node) {
    currentModalNode = node;
    currentModalNodeId = node.id || null;
    currentModalKind = 'pulse';
    document.getElementById('modal-type').textContent = 'pulse';
    document.getElementById('modal-type').className = 'node-type pulse';
    document.getElementById('modal-content').textContent = node.content || '';
    var metaEl = document.getElementById('modal-meta'); metaEl.textContent = '';
    var fields = [['ID', node.id],['Domains', node.domains],['Salience', node.salience],
      ['Primary Emotion', node.primary_emotion],['Intensity', node.intensity],
      ['Secondary Emotion', node.secondary_emotion],['Dyad', node.dyad],
      ['Source', node.source],['Created', timeAgo(node.created_at)]];
    for (var i = 0; i < fields.length; i++) {
      if (!fields[i][1]) continue;
      var item = document.createElement('div'); item.className = 'meta-item';
      var strong = document.createElement('strong'); strong.textContent = fields[i][0];
      item.appendChild(strong);
      if (fields[i][0].indexOf('Emotion') !== -1) item.appendChild(createEmotionBadge(fields[i][1]));
      else item.appendChild(document.createTextNode(fields[i][1] || '-'));
      metaEl.appendChild(item);
    }
    resetModalButtons();
    document.getElementById('modal').classList.add('active');
  }

  window.closeModal = function() {
    document.getElementById('modal').classList.remove('active');
    currentModalNodeId = null;
  };
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape') closeModal(); });

  var EMOTIONS = ['joy','trust','fear','surprise','sadness','disgust','anger','anticipation','arousal'];
  var INTENSITIES = ['mild','basic','intense'];

  function emotionOptions(selected) {
    var html = '<option value=""'+(!selected?' selected':'')+'>(none)</option>';
    for (var i = 0; i < EMOTIONS.length; i++) {
      var e = EMOTIONS[i];
      html += '<option value="'+e+'"'+(selected===e?' selected':'')+'>'+e+'</option>';
    }
    return html;
  }
  function intensityOptions(selected) {
    var html = '';
    for (var i = 0; i < INTENSITIES.length; i++) {
      var v = INTENSITIES[i];
      html += '<option value="'+v+'"'+(selected===v?' selected':'')+'>'+v+'</option>';
    }
    return html;
  }

  window.editNode = function() {
    if (!currentModalNode) return;
    if (currentModalKind === 'identity') return window.editIdentity();
    var node = currentModalNode;
    var isPulse = node.type === 'pulse';
    document.getElementById('modal-content').innerHTML =
      '<textarea id="edit-content" class="edit-textarea">'+esc(node.content||'')+'</textarea>';
    var metaHtml =
      '<div class="meta-item"><strong>ID</strong>'+esc(node.id)+'</div>'+
      '<div class="meta-item"><strong>Domains</strong>'+
        '<input type="text" id="edit-domains" class="edit-input" value="'+esc(node.domains||'')+'" placeholder="us,emotional,identity...">'+
      '</div>'+
      '<div class="meta-item"><strong>Salience</strong>'+
        '<select id="edit-salience" class="edit-select">'+
          '<option value="foundational"'+(node.salience==='foundational'?' selected':'')+'>foundational</option>'+
          '<option value="active"'+(node.salience==='active'?' selected':'')+'>active</option>'+
          '<option value="background"'+(node.salience==='background'?' selected':'')+'>background</option>'+
          '<option value="archive"'+(node.salience==='archive'?' selected':'')+'>archive</option>'+
        '</select>'+
      '</div>';
    if (isPulse) {
      metaHtml +=
        '<div class="meta-item"><strong>Primary Emotion</strong>'+
          '<select id="edit-primary-emotion" class="edit-select">'+emotionOptions(node.primary_emotion)+'</select>'+
        '</div>'+
        '<div class="meta-item"><strong>Intensity</strong>'+
          '<select id="edit-intensity" class="edit-select">'+intensityOptions(node.intensity||'basic')+'</select>'+
        '</div>'+
        '<div class="meta-item"><strong>Secondary Emotion</strong>'+
          '<select id="edit-secondary-emotion" class="edit-select">'+emotionOptions(node.secondary_emotion)+'</select>'+
        '</div>'+
        '<div class="meta-item"><strong>Dyad</strong>'+
          '<input type="text" id="edit-dyad" class="edit-input" value="'+esc(node.dyad||'')+'" placeholder="(optional)">'+
        '</div>';
    }
    metaHtml +=
      '<div class="meta-item"><strong>Source</strong>'+(node.source||'-')+'</div>'+
      '<div class="meta-item"><strong>Created</strong>'+timeAgo(node.created_at)+'</div>'+
      '<div class="meta-item"><strong>Modified</strong>'+timeAgo(node.modified_at)+'</div>';
    document.getElementById('modal-meta').innerHTML = metaHtml;
    document.getElementById('modal-edit-btn').style.display = 'none';
    document.getElementById('modal-save-btn').style.display = '';
    document.getElementById('modal-cancel-btn').style.display = '';
  };

  function rpcError(data) {
    if (!data) return null;
    if (data.error && data.error.message) return data.error.message;
    if (data.result && data.result.error) return data.result.error;
    return null;
  }

  function splitDomains(str) {
    return (str || '').split(',').map(function(s) { return s.trim(); }).filter(Boolean);
  }

  window.saveNode = async function() {
    if (!currentModalNodeId) return;
    var saveBtn = document.getElementById('modal-save-btn');

    if (currentModalKind === 'identity') {
      return saveIdentity();
    }
    if (currentModalKind === 'pulse' || (currentModalNode && currentModalNode.type === 'pulse')) {
      return savePulse();
    }

    var content = document.getElementById('edit-content').value;
    var domainsRaw = document.getElementById('edit-domains').value.trim();
    var salience = document.getElementById('edit-salience').value;
    var params = { node_id: currentModalNodeId };
    var newDomains = splitDomains(domainsRaw);
    if (content !== (currentModalNode.content||'')) params.content = content;
    if (domainsRaw !== (currentModalNode.domains||'')) params.domains = newDomains;
    if (salience !== (currentModalNode.salience||'')) params.salience = salience;
    if (Object.keys(params).length <= 1) { cancelEdit(); return; }

    saveBtn.textContent = 'Saving...'; saveBtn.disabled = true;
    try {
      var data = await rpc('ember_update', params);
      var errMsg = rpcError(data);
      if (errMsg) {
        alert('Error: ' + errMsg);
        saveBtn.textContent = 'Save'; saveBtn.disabled = false;
        return;
      }
      saveBtn.textContent = 'Saved!'; saveBtn.style.background = 'var(--success)';
      var updated = Object.assign({}, currentModalNode);
      if (params.content !== undefined) updated.content = params.content;
      if (params.domains !== undefined) updated.domains = newDomains.join(',');
      if (params.salience !== undefined) updated.salience = params.salience;
      updated.modified_at = new Date().toISOString().replace('T',' ').slice(0,19);
      showNodeModal(updated);
    } catch (e) {
      alert('Failed to save: ' + e.message);
      saveBtn.textContent = 'Save'; saveBtn.disabled = false;
    }
  };

  async function savePulse() {
    if (!currentModalNodeId) return;
    var saveBtn = document.getElementById('modal-save-btn');
    var node = currentModalNode;

    var contentEl = document.getElementById('edit-content');
    var domainsEl = document.getElementById('edit-domains');
    var salienceEl = document.getElementById('edit-salience');
    var primaryEl = document.getElementById('edit-primary-emotion');
    var intensityEl = document.getElementById('edit-intensity');
    var secondaryEl = document.getElementById('edit-secondary-emotion');
    var dyadEl = document.getElementById('edit-dyad');

    var coreParams = { node_id: currentModalNodeId };
    var emoParams = { node_id: currentModalNodeId };
    var newDomains = splitDomains(domainsEl ? domainsEl.value.trim() : '');

    if (contentEl && contentEl.value !== (node.content||'')) coreParams.content = contentEl.value;
    if (domainsEl && domainsEl.value.trim() !== (node.domains||'')) coreParams.domains = newDomains;
    if (salienceEl && salienceEl.value !== (node.salience||'')) coreParams.salience = salienceEl.value;
    if (primaryEl && primaryEl.value !== (node.primary_emotion||'')) emoParams.primary_emotion = primaryEl.value;
    if (intensityEl && intensityEl.value !== (node.intensity||'')) emoParams.intensity = intensityEl.value;
    if (secondaryEl && secondaryEl.value !== (node.secondary_emotion||'')) emoParams.secondary_emotion = secondaryEl.value;
    if (dyadEl && dyadEl.value !== (node.dyad||'')) emoParams.dyad = dyadEl.value;

    var coreChanges = Object.keys(coreParams).length > 1;
    var emoChanges = Object.keys(emoParams).length > 1;
    if (!coreChanges && !emoChanges) { cancelEdit(); return; }

    saveBtn.textContent = 'Saving...'; saveBtn.disabled = true;
    try {
      if (coreChanges) {
        var d1 = await rpc('ember_update', coreParams);
        var e1 = rpcError(d1);
        if (e1) { alert('Error: ' + e1); saveBtn.textContent = 'Save'; saveBtn.disabled = false; return; }
      }
      if (emoChanges) {
        var d2 = await rpc('ember_pulse_update', emoParams);
        var e2 = rpcError(d2);
        if (e2) { alert('Error: ' + e2); saveBtn.textContent = 'Save'; saveBtn.disabled = false; return; }
      }
      saveBtn.textContent = 'Saved!'; saveBtn.style.background = 'var(--success)';
      var updated = Object.assign({}, node);
      if (coreParams.content !== undefined) updated.content = coreParams.content;
      if (coreParams.domains !== undefined) updated.domains = newDomains.join(',');
      if (coreParams.salience !== undefined) updated.salience = coreParams.salience;
      if (emoParams.primary_emotion !== undefined) updated.primary_emotion = emoParams.primary_emotion;
      if (emoParams.intensity !== undefined) updated.intensity = emoParams.intensity;
      if (emoParams.secondary_emotion !== undefined) updated.secondary_emotion = emoParams.secondary_emotion;
      if (emoParams.dyad !== undefined) updated.dyad = emoParams.dyad;
      showPulseModal(updated);
    } catch (e) {
      alert('Failed to save: ' + e.message);
      saveBtn.textContent = 'Save'; saveBtn.disabled = false;
    }
  }

  window.cancelEdit = function() {
    if (!currentModalNode) return;
    if (currentModalKind === 'pulse') showPulseModal(currentModalNode);
    else if (currentModalKind === 'identity') showIdentityModal(currentModalNode);
    else showNodeModal(currentModalNode);
  };

  window.deleteNode = async function() {
    if (!currentModalNodeId || deleteInProgress) return;
    var btn = document.getElementById('modal-delete-btn');
    var label = currentModalKind === 'identity' ? 'Delete Document' : 'Delete Node';
    if (btn.textContent === label) {
      btn.textContent = 'Click again to confirm';
      btn.className = 'delete-btn confirming';
      var resetId = currentModalNodeId;
      var resetLabel = label;
      setTimeout(function() {
        if (currentModalNodeId === resetId && btn.textContent === 'Click again to confirm') {
          btn.textContent = resetLabel; btn.className = 'delete-btn';
        }
      }, 3000);
      return;
    }
    if (btn.textContent !== 'Click again to confirm') return;
    deleteInProgress = true;
    btn.textContent = 'Deleting...';
    try {
      var data;
      if (currentModalKind === 'identity') {
        data = await rpc('ember_identity_delete', { id: currentModalNodeId });
      } else {
        data = await rpc('ember_delete', { node_id: currentModalNodeId });
      }
      var errMsg = rpcError(data);
      if (errMsg) {
        btn.textContent = 'Error: ' + errMsg.slice(0, 30); btn.className = 'delete-btn';
        deleteInProgress = false;
        return;
      }
      btn.textContent = 'Deleted';
      var deletedId = currentModalNodeId;
      var deletedKind = currentModalKind;
      setTimeout(function() {
        closeModal();
        deleteInProgress = false;
        var sel = deletedKind === 'identity'
          ? '[data-identity-id="'+deletedId+'"]'
          : '[data-node-id="'+deletedId+'"]';
        var card = document.querySelector(sel);
        if (card) {
          card.style.transition = 'opacity 0.2s, transform 0.2s';
          card.style.opacity = '0'; card.style.transform = 'translateX(-20px)';
          setTimeout(function() { card.remove(); }, 200);
        }
        if (deletedKind === 'identity') loadIdentity();
        else loadHeaderStats();
      }, 400);
    } catch (e) {
      btn.textContent = 'Error — click to retry'; btn.className = 'delete-btn';
      deleteInProgress = false;
    }
  };

  function showIdentityModal(doc) {
    currentModalNode = doc;
    currentModalNodeId = doc.id || null;
    currentModalKind = 'identity';
    document.getElementById('modal-type').textContent = 'identity';
    document.getElementById('modal-type').className = 'node-type';
    document.getElementById('modal-content').textContent = doc.content || '';
    var metaEl = document.getElementById('modal-meta'); metaEl.textContent = '';
    var fields = [['ID', doc.id],['Name', doc.name],['Version', 'v' + (doc.version || 1)],
      ['Updated', timeAgo(doc.updated_at)]];
    for (var i = 0; i < fields.length; i++) {
      if (!fields[i][1]) continue;
      var item = document.createElement('div'); item.className = 'meta-item';
      var strong = document.createElement('strong'); strong.textContent = fields[i][0];
      item.appendChild(strong); item.appendChild(document.createTextNode(fields[i][1]));
      metaEl.appendChild(item);
    }
    resetModalButtons();
    document.getElementById('modal-delete-btn').textContent = 'Delete Document';
    document.getElementById('modal').classList.add('active');
  }

  window.editIdentity = function() {
    if (!currentModalNode || currentModalKind !== 'identity') return;
    var doc = currentModalNode;
    document.getElementById('modal-content').innerHTML =
      '<textarea id="edit-content" class="edit-textarea" style="min-height:300px;">'+esc(doc.content||'')+'</textarea>';
    document.getElementById('modal-meta').innerHTML =
      '<div class="meta-item"><strong>ID</strong>'+esc(doc.id)+'</div>'+
      '<div class="meta-item"><strong>Name</strong>'+
        '<input type="text" id="edit-name" class="edit-input" value="'+esc(doc.name||'')+'">'+
      '</div>'+
      '<div class="meta-item"><strong>Version</strong>v'+(doc.version||1)+'</div>'+
      '<div class="meta-item"><strong>Updated</strong>'+timeAgo(doc.updated_at)+'</div>';
    document.getElementById('modal-edit-btn').style.display = 'none';
    document.getElementById('modal-save-btn').style.display = '';
    document.getElementById('modal-cancel-btn').style.display = '';
  };

  async function saveIdentity() {
    if (!currentModalNodeId) return;
    var saveBtn = document.getElementById('modal-save-btn');
    var doc = currentModalNode;
    var content = document.getElementById('edit-content').value;
    var name = document.getElementById('edit-name').value.trim();
    if (!name) { alert('Name cannot be empty'); return; }
    if (!content.trim()) { alert('Content cannot be empty'); return; }
    if (content === (doc.content||'') && name === (doc.name||'')) { cancelEdit(); return; }
    saveBtn.textContent = 'Saving...'; saveBtn.disabled = true;
    try {
      var data = await rpc('ember_identity_set', { id: currentModalNodeId, name: name, content: content });
      var errMsg = rpcError(data);
      if (errMsg) {
        alert('Error: ' + errMsg);
        saveBtn.textContent = 'Save'; saveBtn.disabled = false;
        return;
      }
      saveBtn.textContent = 'Saved!'; saveBtn.style.background = 'var(--success)';
      var updated = Object.assign({}, doc, {
        name: name, content: content,
        version: (doc.version || 1) + 1,
        updated_at: new Date().toISOString().replace('T',' ').slice(0,19)
      });
      showIdentityModal(updated);
      loadIdentity();
    } catch (e) {
      alert('Failed to save: ' + e.message);
      saveBtn.textContent = 'Save'; saveBtn.disabled = false;
    }
  }
})();
</script>
</body>
</html>`;
}

export default app;
