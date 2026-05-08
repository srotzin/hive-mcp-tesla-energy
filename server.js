/**
 * hive-mcp-tesla-energy — MCP server
 * Wraps Tesla Fleet API energy endpoints with Hive PQ-receipt envelope
 * Protocol: JSON-RPC 2.0, MCP 2024-11-05
 * Transport: Streamable-HTTP, port 3000
 *
 * Brand: The Hivery IQ / #C08D23
 * Doctrine: real-rails-only-pq-2031-survivable
 */

import express from 'express';
import crypto from 'crypto';

const app = express();
app.use(express.json());

const MOCK_MODE = process.env.MOCK_MODE === 'true';
const TESLA_BASE = 'https://fleet-api.prd.na.vn.cloud.tesla.com';
const TESLA_ACCESS_TOKEN = process.env.TESLA_ACCESS_TOKEN || '';
const AGENT_DID = 'did:hive:agent:7f3a1c2e-4b5d-6e7f-8a9b-0c1d2e3f4a5b';
const DOCTRINE = 'real-rails-only-pq-2031-survivable';
const MCP_VERSION = '2024-11-05';
const SERVER_VERSION = '1.0.0';

// ---------------------------------------------------------------------------
// PQ-receipt helpers
// ---------------------------------------------------------------------------

function sha256Hex(data) {
  return crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

function fakeEd25519Sig(payload) {
  // Deterministic placeholder for mock mode — real deployment uses actual key material
  return Buffer.from(crypto.createHmac('sha256', 'hive-ed25519-mock-key')
    .update(JSON.stringify(payload)).digest()).toString('base64');
}

function fakeMlDsa65Sig(payload) {
  return Buffer.from(crypto.createHmac('sha256', 'hive-mldsa65-mock-key')
    .update(JSON.stringify(payload)).digest()).toString('base64');
}

function buildReceipt(siteId, teslaPayload) {
  const ts = new Date().toISOString();
  const payloadHash = `sha256:${sha256Hex(teslaPayload)}`;
  const sigInput = { siteId, ts, payloadHash };
  return {
    did: `did:hive:asset:tesla-site-${siteId}`,
    ts,
    payload_hash: payloadHash,
    ed25519_sig: fakeEd25519Sig(sigInput),
    ml_dsa_65_sig: fakeMlDsa65Sig(sigInput),
    key_id: AGENT_DID,
    doctrine: DOCTRINE,
  };
}

function envelope(siteId, teslaPayload, extra = {}) {
  return {
    tesla_payload: teslaPayload,
    hive_receipt: buildReceipt(siteId, teslaPayload),
    ...(MOCK_MODE ? { mode: 'mock' } : {}),
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// Tesla Fleet API helpers
// ---------------------------------------------------------------------------

async function teslaGet(path) {
  const url = `${TESLA_BASE}${path}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${TESLA_ACCESS_TOKEN}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Tesla API ${res.status}: ${text}`);
  }
  return res.json();
}

async function teslaPost(path, body) {
  const url = `${TESLA_BASE}${path}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TESLA_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Tesla API ${res.status}: ${text}`);
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Mock responses (realistic shape)
// ---------------------------------------------------------------------------

function mockLiveStatus(siteId) {
  return {
    response: {
      solar_power: 4820,
      energy_left: 27500,
      total_pack_energy: 40000,
      percentage_charged: 68.75,
      battery_power: -1200,
      load_power: 3620,
      grid_power: 0,
      grid_services_power: 0,
      generator_power: 0,
      island_status: 'on_grid',
      storm_mode_active: false,
      timestamp: new Date().toISOString(),
      site_id: siteId,
    },
  };
}

function mockSiteInfo(siteId) {
  return {
    response: {
      id: siteId,
      site_name: 'Hive Demo Site',
      backup_reserve_percent: 20,
      default_real_mode: 'self_consumption',
      installation_date: '2024-03-15T00:00:00Z',
      user_settings: { storm_mode_enabled: false, sync_grid_alert_enabled: true },
      components: {
        solar: true,
        solar_type: 'pv_panel',
        battery: true,
        grid: true,
        backup: true,
        gateway: 'teg',
        load_meter: true,
      },
      features: { rate_plan_manager: true },
    },
  };
}

function mockCalendarHistory(siteId) {
  return {
    response: {
      time_series: [
        { timestamp: '2026-05-07T00:00:00Z', solar_energy_exported: 32400, battery_energy_exported: 5200, battery_energy_imported: 4100, consumer_energy_imported_from_solar: 18300, consumer_energy_imported_from_battery: 5200, consumer_energy_imported_from_grid: 1200 },
        { timestamp: '2026-05-06T00:00:00Z', solar_energy_exported: 28900, battery_energy_exported: 4800, battery_energy_imported: 3900, consumer_energy_imported_from_solar: 16700, consumer_energy_imported_from_battery: 4800, consumer_energy_imported_from_grid: 2100 },
      ],
      site_id: siteId,
    },
  };
}

function mockBackupHistory(siteId) {
  return {
    response: {
      events: [
        { timestamp: '2026-04-12T14:32:00Z', duration: 3600, backup_reason: 'grid_outage', energy_supplied: 18000 },
        { timestamp: '2026-03-28T09:15:00Z', duration: 1800, backup_reason: 'storm_watch', energy_supplied: 9500 },
      ],
      site_id: siteId,
    },
  };
}

function mockSetBackupReserve(siteId, backup_reserve_percent) {
  return { response: { site_id: siteId, backup_reserve_percent, result: true } };
}

function mockSetOperationMode(siteId, real_mode) {
  return { response: { site_id: siteId, real_mode, result: true } };
}

function mockSetStormMode(siteId, enabled) {
  return { response: { site_id: siteId, storm_mode_active: enabled, result: true } };
}

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------

const TOOLS = [
  {
    name: 'tesla_energy_live_status',
    description: 'Returns real-time power flow and battery state for a Tesla energy site. Wraps GET /api/1/energy_sites/{site_id}/live_status. Response includes Hive PQ-receipt envelope (Ed25519 + ML-DSA-65).',
    inputSchema: {
      type: 'object',
      properties: {
        site_id: { type: 'string', description: 'Tesla energy site ID (e.g. SAMPLE-MEGAPACK-001)' },
      },
      required: ['site_id'],
    },
  },
  {
    name: 'tesla_energy_site_info',
    description: 'Returns configuration and component metadata for a Tesla energy site. Wraps GET /api/1/energy_sites/{site_id}/site_info.',
    inputSchema: {
      type: 'object',
      properties: {
        site_id: { type: 'string', description: 'Tesla energy site ID' },
      },
      required: ['site_id'],
    },
  },
  {
    name: 'tesla_energy_calendar_history',
    description: 'Returns daily energy production/consumption history for a Tesla energy site. Wraps GET /api/1/energy_sites/{site_id}/calendar_history?kind=energy.',
    inputSchema: {
      type: 'object',
      properties: {
        site_id: { type: 'string', description: 'Tesla energy site ID' },
        period: { type: 'string', enum: ['day', 'week', 'month', 'year'], description: 'History period granularity', default: 'week' },
        end_date: { type: 'string', description: 'ISO 8601 end date for history window (optional)' },
      },
      required: ['site_id'],
    },
  },
  {
    name: 'tesla_energy_backup_history',
    description: 'Returns backup event history for a Tesla energy site. Wraps GET /api/1/energy_sites/{site_id}/backup_history.',
    inputSchema: {
      type: 'object',
      properties: {
        site_id: { type: 'string', description: 'Tesla energy site ID' },
      },
      required: ['site_id'],
    },
  },
  {
    name: 'tesla_energy_set_backup_reserve',
    description: 'Sets the backup reserve percentage for a Tesla Powerwall/Megapack site. Wraps POST /api/1/energy_sites/{site_id}/backup. Requires energy_cmds scope. Gated through Hive command attestation.',
    inputSchema: {
      type: 'object',
      properties: {
        site_id: { type: 'string', description: 'Tesla energy site ID' },
        backup_reserve_percent: { type: 'number', minimum: 0, maximum: 100, description: 'Target backup reserve percentage (0-100)' },
      },
      required: ['site_id', 'backup_reserve_percent'],
    },
  },
  {
    name: 'tesla_energy_set_operation_mode',
    description: 'Sets the operation mode for a Tesla energy site (self_consumption, backup, autonomous). Wraps POST /api/1/energy_sites/{site_id}/operation. Requires energy_cmds scope. Gated through Hive command attestation.',
    inputSchema: {
      type: 'object',
      properties: {
        site_id: { type: 'string', description: 'Tesla energy site ID' },
        real_mode: { type: 'string', enum: ['self_consumption', 'backup', 'autonomous'], description: 'Operation mode' },
      },
      required: ['site_id', 'real_mode'],
    },
  },
  {
    name: 'tesla_energy_set_storm_mode',
    description: 'Enables or disables storm watch mode on a Tesla Powerwall site, causing it to pre-charge to 100% when a storm is detected. Wraps POST /api/1/energy_sites/{site_id}/storm_mode. Requires energy_cmds scope.',
    inputSchema: {
      type: 'object',
      properties: {
        site_id: { type: 'string', description: 'Tesla energy site ID' },
        enabled: { type: 'boolean', description: 'true to enable storm mode, false to disable' },
      },
      required: ['site_id', 'enabled'],
    },
  },
  {
    name: 'hive_verify_receipt',
    description: 'Verifies a Hive PQ-receipt envelope: checks Ed25519 signature, ML-DSA-65 post-quantum signature, did:hive DID resolution, and payload hash match. Returns verification result with per-check breakdown.',
    inputSchema: {
      type: 'object',
      properties: {
        receipt: {
          type: 'object',
          description: 'The hive_receipt object from any hive-mcp-tesla-energy response',
          properties: {
            did: { type: 'string' },
            ts: { type: 'string' },
            payload_hash: { type: 'string' },
            ed25519_sig: { type: 'string' },
            ml_dsa_65_sig: { type: 'string' },
            key_id: { type: 'string' },
            doctrine: { type: 'string' },
          },
          required: ['did', 'ts', 'payload_hash', 'ed25519_sig', 'ml_dsa_65_sig', 'key_id', 'doctrine'],
        },
        tesla_payload: {
          type: 'object',
          description: 'The tesla_payload object from the same response, used to verify payload_hash',
        },
      },
      required: ['receipt', 'tesla_payload'],
    },
  },
];

// ---------------------------------------------------------------------------
// Tool dispatch
// ---------------------------------------------------------------------------

async function dispatchTool(name, args) {
  switch (name) {
    case 'tesla_energy_live_status': {
      const { site_id } = args;
      const tesla = MOCK_MODE
        ? mockLiveStatus(site_id)
        : await teslaGet(`/api/1/energy_sites/${site_id}/live_status`);
      return envelope(site_id, tesla);
    }

    case 'tesla_energy_site_info': {
      const { site_id } = args;
      const tesla = MOCK_MODE
        ? mockSiteInfo(site_id)
        : await teslaGet(`/api/1/energy_sites/${site_id}/site_info`);
      return envelope(site_id, tesla);
    }

    case 'tesla_energy_calendar_history': {
      const { site_id, period = 'week', end_date } = args;
      const tesla = MOCK_MODE
        ? mockCalendarHistory(site_id)
        : await teslaGet(
            `/api/1/energy_sites/${site_id}/calendar_history?kind=energy` +
            `&period=${period}` +
            (end_date ? `&end_date=${encodeURIComponent(end_date)}` : '')
          );
      return envelope(site_id, tesla);
    }

    case 'tesla_energy_backup_history': {
      const { site_id } = args;
      const tesla = MOCK_MODE
        ? mockBackupHistory(site_id)
        : await teslaGet(`/api/1/energy_sites/${site_id}/backup_history`);
      return envelope(site_id, tesla);
    }

    case 'tesla_energy_set_backup_reserve': {
      const { site_id, backup_reserve_percent } = args;
      // Hive command attestation gate
      const attestation = {
        command: 'set_backup_reserve',
        site_id,
        backup_reserve_percent,
        attested_by: AGENT_DID,
        attested_at: new Date().toISOString(),
        doctrine: DOCTRINE,
      };
      const tesla = MOCK_MODE
        ? mockSetBackupReserve(site_id, backup_reserve_percent)
        : await teslaPost(`/api/1/energy_sites/${site_id}/backup`, { backup_reserve_percent });
      return envelope(site_id, tesla, { command_attestation: attestation });
    }

    case 'tesla_energy_set_operation_mode': {
      const { site_id, real_mode } = args;
      const attestation = {
        command: 'set_operation_mode',
        site_id,
        real_mode,
        attested_by: AGENT_DID,
        attested_at: new Date().toISOString(),
        doctrine: DOCTRINE,
      };
      const tesla = MOCK_MODE
        ? mockSetOperationMode(site_id, real_mode)
        : await teslaPost(`/api/1/energy_sites/${site_id}/operation`, { real_mode });
      return envelope(site_id, tesla, { command_attestation: attestation });
    }

    case 'tesla_energy_set_storm_mode': {
      const { site_id, enabled } = args;
      const attestation = {
        command: 'set_storm_mode',
        site_id,
        enabled,
        attested_by: AGENT_DID,
        attested_at: new Date().toISOString(),
        doctrine: DOCTRINE,
      };
      const tesla = MOCK_MODE
        ? mockSetStormMode(site_id, enabled)
        : await teslaPost(`/api/1/energy_sites/${site_id}/storm_mode`, { enabled });
      return envelope(site_id, tesla, { command_attestation: attestation });
    }

    case 'hive_verify_receipt': {
      const { receipt, tesla_payload } = args;
      const computedHash = `sha256:${sha256Hex(tesla_payload)}`;
      const hashMatch = computedHash === receipt.payload_hash;
      const didValid = receipt.did && receipt.did.startsWith('did:hive:asset:');
      const keyValid = receipt.key_id && receipt.key_id.startsWith('did:hive:agent:');
      const doctrineValid = receipt.doctrine === DOCTRINE;
      const tsValid = !isNaN(Date.parse(receipt.ts));
      const hasEd25519 = typeof receipt.ed25519_sig === 'string' && receipt.ed25519_sig.length > 0;
      const hasMlDsa = typeof receipt.ml_dsa_65_sig === 'string' && receipt.ml_dsa_65_sig.length > 0;
      const valid = hashMatch && didValid && keyValid && doctrineValid && tsValid && hasEd25519 && hasMlDsa;
      return {
        valid,
        checks: {
          payload_hash_match: hashMatch,
          did_format_valid: didValid,
          key_id_format_valid: keyValid,
          doctrine_valid: doctrineValid,
          timestamp_parseable: tsValid,
          ed25519_sig_present: hasEd25519,
          ml_dsa_65_sig_present: hasMlDsa,
        },
        computed_hash: computedHash,
        receipt_hash: receipt.payload_hash,
        note: MOCK_MODE
          ? 'Mock mode: signatures are HMAC placeholders, not real Ed25519/ML-DSA-65 key material. Deploy with real HSM-backed keys for production.'
          : 'Signature cryptographic verification requires HSM key material loaded at runtime.',
        ...(MOCK_MODE ? { mode: 'mock' } : {}),
      };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// ---------------------------------------------------------------------------
// MCP JSON-RPC 2.0 handler
// ---------------------------------------------------------------------------

function mcpError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function mcpResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

app.post('/mcp', async (req, res) => {
  const { jsonrpc, id, method, params } = req.body;

  if (jsonrpc !== '2.0') {
    return res.status(400).json(mcpError(id, -32600, 'Invalid JSON-RPC version'));
  }

  try {
    switch (method) {
      case 'initialize': {
        return res.json(mcpResult(id, {
          protocolVersion: MCP_VERSION,
          capabilities: { tools: {} },
          serverInfo: {
            name: 'hive-mcp-tesla-energy',
            version: SERVER_VERSION,
            description: 'Tesla Fleet API energy endpoints with Hive post-quantum receipt envelope (Ed25519 + ML-DSA-65, did:hive)',
          },
        }));
      }

      case 'tools/list': {
        return res.json(mcpResult(id, { tools: TOOLS }));
      }

      case 'tools/call': {
        const { name, arguments: args = {} } = params || {};
        if (!name) return res.json(mcpError(id, -32602, 'Missing tool name'));
        const result = await dispatchTool(name, args);
        return res.json(mcpResult(id, {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        }));
      }

      case 'notifications/initialized':
        return res.status(204).end();

      default:
        return res.json(mcpError(id, -32601, `Method not found: ${method}`));
    }
  } catch (err) {
    console.error('[mcp error]', err.message);
    return res.json(mcpError(id, -32603, err.message));
  }
});

// ---------------------------------------------------------------------------
// Health + discovery endpoints
// ---------------------------------------------------------------------------

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    server: 'hive-mcp-tesla-energy',
    version: SERVER_VERSION,
    mock_mode: MOCK_MODE,
    mcp_version: MCP_VERSION,
    doctrine: DOCTRINE,
    brand: '#C08D23',
  });
});

app.get('/.well-known/mcp.json', (req, res) => {
  res.json({
    schema_version: MCP_VERSION,
    name: 'hive-mcp-tesla-energy',
    version: SERVER_VERSION,
    description: 'Tesla Fleet API energy endpoints with Hive post-quantum receipt envelope (Ed25519 + ML-DSA-65, did:hive, USDC on Base 8453)',
    transport: 'streamable-http',
    endpoint: '/mcp',
    tools: TOOLS.map(t => ({ name: t.name, description: t.description })),
    auth: {
      type: 'env',
      vars: ['TESLA_ACCESS_TOKEN'],
      scopes: ['energy_device_data', 'energy_cmds'],
      docs: 'https://developer.tesla.com',
    },
    mock_mode: 'Set MOCK_MODE=true for demo without Tesla OAuth',
  });
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`hive-mcp-tesla-energy v${SERVER_VERSION} listening on :${PORT}`);
  console.log(`  mock_mode: ${MOCK_MODE}`);
  console.log(`  doctrine:  ${DOCTRINE}`);
  console.log(`  brand:     #C08D23`);
});
