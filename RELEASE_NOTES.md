# v1.0.0 — hive-mcp-tesla-energy

**Tesla Fleet API energy endpoints with Hive post-quantum receipt envelope**

## What This Is

`hive-mcp-tesla-energy` is a public MCP server (JSON-RPC 2.0, MCP protocol 2024-11-05, Streamable-HTTP) that wraps Tesla's Fleet API energy endpoints and adds a Hive PQ-receipt envelope to every response.

Every payload carries dual signatures — Ed25519 (classical) and ML-DSA-65 (post-quantum, NIST FIPS 204) — anchored to a `did:hive` DID. Doctrine: `real-rails-only-pq-2031-survivable`.

## Tools (8)

| Tool | Type | Tesla Endpoint |
|------|------|---------------|
| `tesla_energy_live_status` | Read | `/api/1/energy_sites/{site_id}/live_status` |
| `tesla_energy_site_info` | Read | `/api/1/energy_sites/{site_id}/site_info` |
| `tesla_energy_calendar_history` | Read | `/api/1/energy_sites/{site_id}/calendar_history` |
| `tesla_energy_backup_history` | Read | `/api/1/energy_sites/{site_id}/backup_history` |
| `tesla_energy_set_backup_reserve` | Write/Command | `/api/1/energy_sites/{site_id}/backup` |
| `tesla_energy_set_operation_mode` | Write/Command | `/api/1/energy_sites/{site_id}/operation` |
| `tesla_energy_set_storm_mode` | Write/Command | `/api/1/energy_sites/{site_id}/storm_mode` |
| `hive_verify_receipt` | Receipt | Local verification |

## PQ-Receipt Envelope

```json
{
  "tesla_payload": { "...original Tesla response..." },
  "hive_receipt": {
    "did": "did:hive:asset:tesla-site-<site_id>",
    "ts": "2026-05-08T21:50:00Z",
    "payload_hash": "sha256:<hex>",
    "ed25519_sig": "<base64>",
    "ml_dsa_65_sig": "<base64>",
    "key_id": "did:hive:agent:<uuid>",
    "doctrine": "real-rails-only-pq-2031-survivable"
  }
}
```

## Mock Mode

```bash
MOCK_MODE=true node server.js
```

Returns realistic shape responses without Tesla OAuth. All mock responses include `"mode": "mock"`.

## Backend

Tesla Fleet API — `https://fleet-api.prd.na.vn.cloud.tesla.com`

Required OAuth scopes: `energy_device_data`, `energy_cmds`

## Council Provenance

Ad-hoc — Tesla energy integration. Real rails only.

## Brand

The Hivery IQ / `#C08D23` / [thehiveryiq.com](https://thehiveryiq.com)
