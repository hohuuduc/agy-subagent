'use strict';

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { tools } = require('./jobs.cjs');

async function handleMcp(req, res, body, jobs) {
  // Stateless transport per request. Jobs outlive a client connection.
  const mcp = new McpServer({ name: 'agy-live', version: '2.0.0' });
  for (const [name, [description, inputSchema]] of Object.entries(tools)) {
    const readOnlyHint = name === 'agy_list' || name === 'agy_status';
    mcp.registerTool(name, { description, inputSchema, annotations: { readOnlyHint } }, async args => {
      try {
        const result = jobs.invoke(name, args);
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: err.status ? err.message : 'AGY unavailable' }] };
      }
    });
  }
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.once('close', () => mcp.close().catch(() => {}));
  await mcp.connect(transport);
  await transport.handleRequest(req, res, body);
}

module.exports = { handleMcp };
