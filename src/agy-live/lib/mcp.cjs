'use strict';

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { tools } = require('./jobs.cjs');

async function handleMcp(req, res, body, jobs) {
  // Stateless transport per request. Jobs outlive a client connection.
  const mcp = new McpServer({ name: 'agy-live', version: '2.0.0' });
  const controller = new AbortController();
  for (const [name, [description, inputSchema]] of Object.entries(tools)) {
    const readOnlyHint = name === 'agy_list' || name === 'agy_status';
    mcp.registerTool(name, { description, inputSchema, annotations: { readOnlyHint } }, async args => {
      try {
        const result = await jobs.invoke(name, args, { signal: controller.signal });
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: err.status ? err.message : 'AGY unavailable' }] };
      }
    });
  }
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.once('close', () => {
    controller.abort();
    mcp.close().catch(() => {});
  });
  await mcp.connect(transport);
  await transport.handleRequest(req, res, body);
}

module.exports = { handleMcp };
