import readline from 'node:readline';
import {
  exportCmx3600,
  exportFcpxml,
  exportYoutubeChapters,
  srtToEdlDraft,
  validateEdl,
} from './edl-engine.mjs';

export const SERVER_INFO = {
  name: 'video-edl-nle-mcp',
  version: '0.1.0',
};

export const TOOLS = [
  {
    name: 'edl_validate',
    description:
      'Validate and normalize an AI-generated JSON EDL (from GPT-6.3 Astra, Claude Code, or Codex), computing SMPTE timecodes, timeline offsets, total duration, and overlap warnings.',
    inputSchema: {
      type: 'object',
      properties: {
        edlPath: { type: 'string', description: 'Path to local JSON EDL file (optional if clips array is passed).' },
        clips: { type: 'array', description: 'Inline JSON EDL array of clip objects.' },
        fps: { type: 'number', description: 'Project frame rate (default: 30).' },
        sourceFile: { type: 'string', description: 'Master media filename (default: master.mp4).' },
      },
    },
  },
  {
    name: 'edl_to_cmx3600',
    description:
      'Convert an AI video JSON EDL into a standard CMX 3600 .edl timeline for DaVinci Resolve, Adobe Premiere Pro, and Avid Media Composer (non-destructive write).',
    inputSchema: {
      type: 'object',
      properties: {
        edlPath: { type: 'string', description: 'Path to input JSON EDL file.' },
        clips: { type: 'array', description: 'Inline JSON EDL array (alternative to edlPath).' },
        outputPath: { type: 'string', description: 'Optional non-existing .edl output path.' },
        title: { type: 'string', description: 'Timeline title (default: ASTRA_ROUGH_CUT).' },
        sourceFile: { type: 'string', description: 'Master video filename referenced in FROM CLIP NAME.' },
        fps: { type: 'number', description: 'Timeline FPS (default: 30).' },
      },
    },
  },
  {
    name: 'edl_to_fcpxml',
    description:
      'Convert an AI video JSON EDL into an FCPXML v1.10 timeline with hook/review markers for Final Cut Pro, DaVinci Resolve, and Premiere Pro (non-destructive write).',
    inputSchema: {
      type: 'object',
      properties: {
        edlPath: { type: 'string', description: 'Path to input JSON EDL file.' },
        clips: { type: 'array', description: 'Inline JSON EDL array (alternative to edlPath).' },
        outputPath: { type: 'string', description: 'Optional non-existing .fcpxml output path.' },
        title: { type: 'string', description: 'Project & event name (default: Astra Rough Cut).' },
        sourceFile: { type: 'string', description: 'Master video path or filename.' },
        fps: { type: 'number', description: 'Timeline FPS (default: 30).' },
        width: { type: 'number', description: 'Frame width in px (default: 1080).' },
        height: { type: 'number', description: 'Frame height in px (default: 1920).' },
      },
    },
  },
  {
    name: 'edl_to_youtube_chapters',
    description:
      'Generate ready-to-paste YouTube description chapters and a Markdown shot-sheet table from a JSON EDL.',
    inputSchema: {
      type: 'object',
      properties: {
        edlPath: { type: 'string', description: 'Path to input JSON EDL file.' },
        clips: { type: 'array', description: 'Inline JSON EDL array (alternative to edlPath).' },
        outputPath: { type: 'string', description: 'Optional non-existing .md output path.' },
        useTimelineOffsets: {
          type: 'boolean',
          description: 'Use assembled timeline offsets (true, default) or original master timestamps (false).',
        },
      },
    },
  },
  {
    name: 'srt_to_edl_draft',
    description:
      'Group a local .srt or .vtt transcript into a starter JSON EDL by duration and pause gaps, ready for GPT-6.3 Astra or NLE refinement.',
    inputSchema: {
      type: 'object',
      properties: {
        srtPath: { type: 'string', description: 'Path to .srt or .vtt subtitle file.' },
        srtText: { type: 'string', description: 'Inline SRT/VTT text (alternative to srtPath).' },
        outputPath: { type: 'string', description: 'Optional non-existing JSON output path.' },
        targetClipSec: { type: 'number', description: 'Target draft clip duration in seconds (default: 45).' },
        maxGapSec: { type: 'number', description: 'Pause gap in seconds that forces a new clip boundary (default: 2.5).' },
      },
    },
  },
];

export function callTool(name, args = {}) {
  const edlSource = args.clips ?? args.edlPath;
  switch (name) {
    case 'edl_validate':
      return validateEdl(edlSource, { fps: args.fps, sourceFile: args.sourceFile });
    case 'edl_to_cmx3600':
      return exportCmx3600(edlSource, {
        outputPath: args.outputPath,
        title: args.title,
        sourceFile: args.sourceFile,
        fps: args.fps,
      });
    case 'edl_to_fcpxml':
      return exportFcpxml(edlSource, {
        outputPath: args.outputPath,
        title: args.title,
        sourceFile: args.sourceFile,
        fps: args.fps,
        width: args.width,
        height: args.height,
      });
    case 'edl_to_youtube_chapters':
      return exportYoutubeChapters(edlSource, {
        outputPath: args.outputPath,
        useTimelineOffsets: args.useTimelineOffsets,
      });
    case 'srt_to_edl_draft':
      return srtToEdlDraft(args.srtPath ?? args.srtText, {
        outputPath: args.outputPath,
        targetClipSec: args.targetClipSec,
        maxGapSec: args.maxGapSec,
      });
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export function handleJsonRpcMessage(msg) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id: msg?.id ?? null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
    };
  }

  const isNotification = msg.id === undefined || msg.id === null;
  if (msg.method === 'notifications/initialized' || msg.method === 'notifications/cancelled') {
    return null;
  }

  if (msg.method === 'initialize') {
    const clientVersion = msg.params?.protocolVersion || '2024-11-05';
    return {
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: clientVersion,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (msg.method === 'ping') {
    return { jsonrpc: '2.0', id: msg.id, result: {} };
  }

  if (msg.method === 'tools/list') {
    return { jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } };
  }

  if (msg.method === 'tools/call') {
    const toolName = msg.params?.name;
    const toolArgs = msg.params?.arguments || {};
    if (!toolName || !TOOLS.some((t) => t.name === toolName)) {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        error: { code: -32602, message: `Unknown tool "${toolName}"` },
      };
    }
    try {
      const output = callTool(toolName, toolArgs);
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
          isError: false,
        },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          content: [{ type: 'text', text: `Error: ${err.message}` }],
          isError: true,
        },
      };
    }
  }

  if (isNotification) return null;
  return {
    jsonrpc: '2.0',
    id: msg.id,
    error: { code: -32601, message: `Method not found: ${msg.method}` },
  };
}

export function startMcpServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n'
      );
      return;
    }
    const response = handleJsonRpcMessage(parsed);
    if (response) {
      process.stdout.write(JSON.stringify(response) + '\n');
    }
  });
}
