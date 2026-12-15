import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  exportCmx3600,
  exportFcpxml,
  exportYoutubeChapters,
  formatSmpte,
  srtToEdlDraft,
  validateEdl,
} from '../src/edl-engine.mjs';

const SAMPLE_EDL = [
  {
    clip_id: 'hook_01',
    master_start: '00:01:10.000',
    master_end: '00:01:42.500',
    hook_line: 'Why unchunked 40-min podcasts double your Astra bill',
    recommended_action: 'Tighten pause at +12s in DaVinci Resolve',
  },
  {
    clip_id: 'proof_02',
    master_start: '00:08:05.000',
    master_end: '00:08:50.000',
    hook_line: 'Live FFmpeg proxy benchmark side by side',
    recommended_action: 'Add 9:16 safe-zone caption track',
  },
];

test('formatSmpte & validateEdl compute accurate 30fps timecodes and timeline totals', () => {
  assert.equal(formatSmpte(70, 30), '00:01:10:00');
  assert.equal(formatSmpte(102.5, 30), '00:01:42:15');

  const res = validateEdl(SAMPLE_EDL, { fps: 30, sourceFile: 'podcast_master.mp4' });
  assert.equal(res.valid, true);
  assert.equal(res.clipCount, 2);
  assert.equal(res.totalDurationSec, 77.5);
  assert.equal(res.clips[0].recSmpteIn, '01:00:00:00');
  assert.equal(res.clips[0].recSmpteOut, '01:00:32:15');
  assert.equal(res.clips[1].recSmpteIn, '01:00:32:15');
  assert.equal(res.clips[1].recSmpteOut, '01:01:17:15');
});

test('exportCmx3600 and exportFcpxml write valid NLE files and enforce no-clobber', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-edl-nle-test-'));
  try {
    const edlOut = path.join(tmpDir, 'rough_cut.edl');
    const fcpxmlOut = path.join(tmpDir, 'rough_cut.fcpxml');

    const cmx = exportCmx3600(SAMPLE_EDL, {
      outputPath: edlOut,
      title: 'ASTRA PODCAST',
      sourceFile: 'podcast_master.mp4',
      fps: 30,
    });
    assert.equal(fs.existsSync(edlOut), true);
    assert.match(cmx.content, /TITLE: ASTRA PODCAST/);
    assert.match(cmx.content, /001\s+AX\s+AA\/V\s+C\s+00:01:10:00 00:01:42:15 01:00:00:00 01:00:32:15/);
    assert.throws(() => exportCmx3600(SAMPLE_EDL, { outputPath: edlOut }), /Refusing to overwrite/);

    const fcp = exportFcpxml(SAMPLE_EDL, {
      outputPath: fcpxmlOut,
      title: 'Astra Shorts Rough Cut',
      sourceFile: 'podcast_master.mp4',
      fps: 30,
      width: 1080,
      height: 1920,
    });
    assert.equal(fs.existsSync(fcpxmlOut), true);
    assert.match(fcp.content, /<fcpxml version="1\.10">/);
    assert.match(fcp.content, /width="1080" height="1920"/);
    assert.match(fcp.content, /<asset-clip name="hook_01"/);
    assert.match(fcp.content, /<marker start="2100\/30s"/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('exportYoutubeChapters and srtToEdlDraft produce clean chapters and starter EDLs', () => {
  const chap = exportYoutubeChapters(SAMPLE_EDL);
  assert.match(chap.chaptersText, /^00:00 Why unchunked 40-min podcasts double your Astra bill/m);
  assert.match(chap.chaptersText, /^00:32 Live FFmpeg proxy benchmark side by side/m);

  const sampleSrt = `1
00:00:01,000 --> 00:00:04,500
Stop uploading 4K 40-minute podcasts directly into Astra.

2
00:00:04,800 --> 00:00:09,000
Here is how 720p proxy chunking cuts your API cost in half.

3
00:00:15,000 --> 00:00:21,000
Now let's export the rough cut straight to DaVinci Resolve.
`;
  const draft = srtToEdlDraft(sampleSrt, { targetClipSec: 30, maxGapSec: 3.0 });
  assert.equal(draft.cueCount, 3);
  assert.equal(draft.clipCount, 2);
  assert.equal(draft.edl[0].master_start, '00:00:01.000');
  assert.equal(draft.edl[1].master_start, '00:00:15.000');
});
