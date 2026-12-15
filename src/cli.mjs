import {
  exportCmx3600,
  exportFcpxml,
  exportYoutubeChapters,
  srtToEdlDraft,
  validateEdl,
} from './edl-engine.mjs';

const HELP = `video-edl-nle-mcp v0.1.0 — Zero-dependency MCP Server & CLI for AI Video EDL -> NLE Timelines

USAGE
  video-edl-nle-mcp --mcp
  video-edl-nle-mcp validate    <edl.json> [--fps 30] [--json]
  video-edl-nle-mcp to-cmx3600  <edl.json> [--out timeline.edl] [--title NAME] [--source master.mp4] [--fps 30] [--json]
  video-edl-nle-mcp to-fcpxml   <edl.json> [--out timeline.fcpxml] [--title NAME] [--source master.mp4] [--fps 30] [--width 1080] [--height 1920] [--json]
  video-edl-nle-mcp to-chapters <edl.json> [--out chapters.md] [--master-offsets] [--json]
  video-edl-nle-mcp from-srt    <captions.srt> [--out draft-edl.json] [--target-sec 45] [--max-gap 2.5] [--json]

DOCS
  https://github.com/rhinorescuejason-cpu/video-edl-nle-mcp
  https://shortscutai.com/skills/astra-edl-to-resolve-premiere
`;

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags };
}

export async function runCli(argv) {
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP);
    return;
  }

  const { positionals, flags } = parseArgs(argv);
  const [cmd, target] = positionals;
  const asJson = Boolean(flags.json);

  if (cmd === 'validate') {
    if (!target) throw new Error('Usage: video-edl-nle-mcp validate <edl.json>');
    const res = validateEdl(target, {
      fps: flags.fps ? Number(flags.fps) : 30,
      sourceFile: flags.source,
    });
    console.log(asJson ? JSON.stringify(res, null, 2) : `Valid EDL: ${res.clipCount} clips · ${res.totalDurationFormatted} @ ${res.fps}fps`);
    return;
  }

  if (cmd === 'to-cmx3600') {
    if (!target) throw new Error('Usage: video-edl-nle-mcp to-cmx3600 <edl.json>');
    const res = exportCmx3600(target, {
      outputPath: flags.out,
      title: flags.title,
      sourceFile: flags.source,
      fps: flags.fps ? Number(flags.fps) : 30,
    });
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else if (res.outputPath) {
      console.log(`Wrote CMX 3600 EDL (${res.clipCount} clips) -> ${res.outputPath}`);
    } else {
      console.log(res.content);
    }
    return;
  }

  if (cmd === 'to-fcpxml') {
    if (!target) throw new Error('Usage: video-edl-nle-mcp to-fcpxml <edl.json>');
    const res = exportFcpxml(target, {
      outputPath: flags.out,
      title: flags.title,
      sourceFile: flags.source,
      fps: flags.fps ? Number(flags.fps) : 30,
      width: flags.width ? Number(flags.width) : 1080,
      height: flags.height ? Number(flags.height) : 1920,
    });
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else if (res.outputPath) {
      console.log(`Wrote FCPXML v1.10 (${res.clipCount} clips, ${res.resolution}) -> ${res.outputPath}`);
    } else {
      console.log(res.content);
    }
    return;
  }

  if (cmd === 'to-chapters') {
    if (!target) throw new Error('Usage: video-edl-nle-mcp to-chapters <edl.json>');
    const res = exportYoutubeChapters(target, {
      outputPath: flags.out,
      useTimelineOffsets: !flags['master-offsets'],
    });
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else if (res.outputPath) {
      console.log(`Wrote YouTube chapters (${res.clipCount} clips) -> ${res.outputPath}`);
    } else {
      console.log(res.chaptersText);
    }
    return;
  }

  if (cmd === 'from-srt') {
    if (!target) throw new Error('Usage: video-edl-nle-mcp from-srt <captions.srt>');
    const res = srtToEdlDraft(target, {
      outputPath: flags.out,
      targetClipSec: flags['target-sec'] ? Number(flags['target-sec']) : 45,
      maxGapSec: flags['max-gap'] ? Number(flags['max-gap']) : 2.5,
    });
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else if (res.outputPath) {
      console.log(`Generated ${res.clipCount} draft EDL clip(s) from ${res.cueCount} cues -> ${res.outputPath}`);
    } else {
      console.log(JSON.stringify(res.edl, null, 2));
    }
    return;
  }

  throw new Error(`Unknown command "${cmd}". Run \`video-edl-nle-mcp --help\` for usage.`);
}
