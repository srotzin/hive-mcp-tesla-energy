# hive-mcp-tesla-energy

**Tesla Fleet API energy endpoints wrapped with Hive post-quantum receipt envelope.**

Every response carries dual signatures — Ed25519 (classical) and ML-DSA-65 (post-quantum, NIST FIPS 204) — anchored to a `did:hive` DID, making every energy reading auditable and 2031-survivable against quantum adversaries.

Brand: [The Hivery IQ](https://thehiveryiq.com) / `#C08D23`

---

## Tools

| Tool | Method | Tesla Endpoint | Scope |
|------|--------|---------------|-------|
| `tesla_energy_live_status` | GET | `/api/1/energy_sites/{site_id}/live_status` | `energy_device_data` |
| `tesla_energy_site_info` | GET | `/api/1/energy_sites/{site_id}/site_info` | `energy_device_data` |
| `tesla_energy_calendar_history` | GET | `/api/1/energy_sites/{site_id}/calendar_history?kind=energy` | `energy_device_data` |
| `tesla_energy_backup_history` | GET | `/api/1/energy_sites/{site_id}/backup_history` | `energy_device_data` |
| `tesla_energy_set_backup_reserve` | POST | `/api/1/energy_sites/{site_id}/backup` | `energy_cmds` |
| `tesla_energy_set_operation_mode` | POST | `/api/1/energy_sites/{site_id}/operation` | `energy_cmds` |
| `tesla_energy_set_storm_mode` | POST | `/api/1/energy_sites/{site_id}/storm_mode` | `energy_cmds` |
| `hive_verify_receipt` | — | (local verification) | — |

---

## Endpoints

| Path | Description |
|------|-------------|
| `POST /mcp` | JSON-RPC 2.0 MCP endpoint |
| `GET /health` | Health check + server metadata |
| `GET /.well-known/mcp.json` | MCP discovery manifest |

---

## Required OAuth Scopes

| Scope | Tools |
|-------|-------|
| `energy_device_data` | All read tools |
| `energy_cmds` | set_backup_reserve, set_operation_mode, set_storm_mode |

---

## PQ-Receipt Envelope

Every response is wrapped in a Hive PQ-receipt envelope:

```json
{
  "tesla_payload": { "...original Tesla response..." },
  "hive_receipt": {
    "did": "did:hive:asset:tesla-site-SAMPLE-MEGAPACK-001",
    "ts": "2026-05-08T21:50:00Z",
    "payload_hash": "sha256:abc123...",
    "ed25519_sig": "<base64>",
    "ml_dsa_65_sig": "<base64>",
    "key_id": "did:hive:agent:7f3a1c2e-4b5d-6e7f-8a9b-0c1d2e3f4a5b",
    "doctrine": "real-rails-only-pq-2031-survivable"
  }
}
```

- **`payload_hash`** — SHA-256 of the `tesla_payload` JSON, hex-encoded with `sha256:` prefix
- **`ed25519_sig`** — Ed25519 signature over `{site_id, ts, payload_hash}` (classical, immediate)
- **`ml_dsa_65_sig`** — ML-DSA-65 signature over the same input (post-quantum, NIST FIPS 204)
- **`key_id`** — DID of the signing agent (`did:hive:agent:...`)
- **`doctrine`** — `real-rails-only-pq-2031-survivable` — immutable policy tag

Use `hive_verify_receipt` to verify any envelope locally.

---

## Mock Mode

Set `MOCK_MODE=true` to run without a real Tesla token. All mock responses include `"mode": "mock"` so they are never confused with real data.

```bash
MOCK_MODE=true node server.js
```

Mock responses reflect realistic shapes (solar power, battery SOC, history time series, backup events) suitable for registry demos and CI pipelines.

---

## Connect Instructions (Real Mode)

### 1. Register a Tesla Developer Application

Go to [developer.tesla.com](https://developer.tesla.com) and create an application.

- Set your redirect URI
- Request scopes: `energy_device_data`, `energy_cmds`

### 2. Obtain an Access Token (OAuth 2.0 + PKCE)

Follow Tesla's [Fleet API authentication docs](https://developer.tesla.com/docs/fleet-api/authentication/overview).

### 3. Run the server

```bash
TESLA_ACCESS_TOKEN=<your_token> node server.js
```

### 4. Customer Consent

Tesla requires the customer (energy site owner) to explicitly authorize your Hive application before `energy_site` data is accessible. The OAuth PKCE flow handles this — the customer logs in at Tesla's authorization URL and grants consent.

---

## Quick Start

```bash
npm install
MOCK_MODE=true node server.js &

# Health check
curl http://localhost:3000/health

# List all 8 tools
curl -s -X POST http://localhost:3000/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# Live status (mock)
curl -s -X POST http://localhost:3000/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"tesla_energy_live_status","arguments":{"site_id":"SAMPLE-MEGAPACK-001"}}}'
```

---

## Registries

- [Smithery](https://smithery.ai/new?repo=srotzin/hive-mcp-tesla-energy) — click to add
- Glama / MCP.so — auto-crawl (24-72h)

---

## License

MIT — see [LICENSE](LICENSE)

&copy; 2026 The Hivery IQ / Steve Rotzin
