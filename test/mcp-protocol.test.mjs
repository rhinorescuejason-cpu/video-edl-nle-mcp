import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { handleJsonRpcMessage, TOOLS } from '../src/mcp-server.mjs';

const BIN = path.resolve(import.meta.dirname, '..', 'bin', 'video-edl-nle-mcp.mjs');

test('MCP protocol initialize, ping, tools/list, and tools/call work cleanly', () => {
  const initRes = handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26' },
  });
  assert.equal(initRes.result.serverInfo.name, 'video-edl-nle-mcp');
  assert.equal(initRes.result.serverInfo.version, '0.1.0');

  const listRes = handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(listRes.result.tools.length, 5);
  assert.deepEqual(
    listRes.result.tools.map((t) => t.name),
    TOOLS.map((t) => t.name)
  );

  const callRes = handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'edl_to_cmx3600',
      arguments: {
        title: 'MCP DEMO',
        clips: [{ clip_id: 'c1', master_start: '00:00:05.000', master_end: '00:00:15.000', hook_line: 'Opening hook' }],
      },
    },
  });
  assert.equal(callRes.result.isError, false);
  const parsed = JSON.parse(callRes.result.content[0].text);
  assert.equal(parsed.format, 'cmx3600');
  assert.match(parsed.content, /TITLE: MCP DEMO/);
});

test('MCP stdio server responds over stdin/stdout with --mcp', () => {
  const payload =
    JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'initialize', params: {} }) +
    '\n' +
    JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'tools/list' }) +
    '\n';
  const res = spawnSync(process.execPath, [BIN, '--mcp'], { input: payload, encoding: 'utf8' });
  assert.equal(res.status, 0);
  const lines = res.stdout.trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(lines.length, 2);
  assert.equal(lines[1].result.tools.length, 5);
});
