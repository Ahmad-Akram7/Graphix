# Graphix MCP

## Connect AI agents with Graphix

The repository also includes a Cloudflare Workers MCP server. Agents can send JSON rows or CSV and receive PNG/SVG charts, inspect datasets, and export CSV.

- [MCP server setup and client configuration](mcp/README.md)
- Six chart types: bar, line, area, scatter, pie and donut
- Remote MCP over Streamable HTTP, plus a REST rendering endpoint
- Requests are rendered in memory; no dataset database is required

The MCP Worker is deployed separately from the existing browser app. Follow the setup guide to deploy it to your own Cloudflare account.
