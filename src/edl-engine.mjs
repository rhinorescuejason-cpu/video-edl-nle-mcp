import fs from 'node:fs';
import path from 'node:path';

export function parseTimestampToSeconds(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const s = String(value ?? '').trim().replace(',', '.');
  if (!s) throw new Error('Empty timestamp');
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid timestamp "${value}". Expected HH:MM:SS.mmm, MM:SS, or seconds.`);
  }
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  throw new Error(`Invalid timestamp "${value}".`);
}

export function formatSmpte(seconds, fps = 30, startHour = 0) {
  const safeFps = Math.max(1, Math.round(Number(fps) || 30));
  const totalFrames = Math.max(0, Math.round((Number(seconds) || 0) * safeFps)) + startHour * 3600 * safeFps;
  const frames = totalFrames % safeFps;
  const totalSec = Math.floor(totalFrames / safeFps);
  const secs = totalSec % 60;
  const mins = Math.floor(totalSec / 60) % 60;
  const hrs = Math.floor(totalSec / 3600);
  return [hrs, mins, secs, frames].map((v) => String(v).padStart(2, '0')).join(':');
}

export function formatYouTubeTimestamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatIsoTimestamp(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe - hrs * 3600 - mins * 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${secs.toFixed(3).padStart(6, '0')}`;
}

function xmlEscape(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function loadEdlInput(edlInput) {
  if (Array.isArray(edlInput)) return edlInput;
  if (typeof edlInput === 'string') {
    const abs = path.resolve(edlInput);
    if (!fs.existsSync(abs)) throw new Error(`EDL file not found: ${abs}`);
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  }
  if (edlInput && Array.isArray(edlInput.clips)) return edlInput.clips;
  throw new Error('EDL input must be a JSON array of clip objects or a path to an EDL JSON file.');
}

function writeNoClobber(outputPath, content) {
  const absOut = path.resolve(outputPath);
  if (fs.existsSync(absOut)) {
    throw new Error(`Refusing to overwrite existing file: ${absOut} (non-destructive no-clobber policy).`);
  }
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, content, 'utf8');
  return absOut;
}

export function validateEdl(edlInput, options = {}) {
  const raw = loadEdlInput(edlInput);
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('EDL must contain at least one clip.');
  }

  const fps = Number(options.fps || 30);
  const warnings = [];
  const clips = raw.map((item, idx) => {
    const clipId = String(item.clip_id || item.id || item.name || `clip_${String(idx + 1).padStart(2, '0')}`).replace(
      /[^a-zA-Z0-9_-]/g,
      '_'
    );
    const startSec = parseTimestampToSeconds(item.master_start ?? item.start ?? item.in);
    const endSec = parseTimestampToSeconds(item.master_end ?? item.end ?? item.out);
    if (endSec <= startSec) {
      throw new Error(`Clip "${clipId}" has end (${endSec}s) <= start (${startSec}s).`);
    }
    const durationSec = Number((endSec - startSec).toFixed(3));
    return {
      index: idx + 1,
      clipId,
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      durationSec,
      masterStart: formatIsoTimestamp(startSec),
      masterEnd: formatIsoTimestamp(endSec),
      smpteIn: formatSmpte(startSec, fps),
      smpteOut: formatSmpte(endSec, fps),
      hookLine: String(item.hook_line || item.title || item.label || '').trim(),
      notes: String(item.recommended_action || item.notes || item.reason || '').trim(),
      reel: String(item.reel || 'AX').replace(/[^A-Za-z0-9]/g, '').slice(0, 8) || 'AX',
      sourceFile: String(item.source_file || options.sourceFile || 'master.mp4'),
    };
  });

  // Check chronological overlaps on source master (advisory, allowed for creative repeats)
  const sorted = [...clips].sort((a, b) => a.startSec - b.startSec);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].startSec < sorted[i - 1].endSec) {
      warnings.push(
        `Source range overlap between "${sorted[i - 1].clipId}" (${sorted[i - 1].masterStart}-${sorted[i - 1].masterEnd}) and "${sorted[i].clipId}" (${sorted[i].masterStart}-${sorted[i].masterEnd}).`
      );
    }
  }

  let recCursor = 0;
  const timelineClips = clips.map((c) => {
    const recStartSec = Number(recCursor.toFixed(3));
    const recEndSec = Number((recCursor + c.durationSec).toFixed(3));
    recCursor = recEndSec;
    return {
      ...c,
      recStartSec,
      recEndSec,
      recSmpteIn: formatSmpte(recStartSec, fps, 1),
      recSmpteOut: formatSmpte(recEndSec, fps, 1),
    };
  });

  return {
    valid: true,
    fps,
    clipCount: timelineClips.length,
    totalDurationSec: Number(recCursor.toFixed(3)),
    totalDurationFormatted: formatIsoTimestamp(recCursor),
    warnings,
    clips: timelineClips,
  };
}

export function exportCmx3600(edlInput, options = {}) {
  const fps = Number(options.fps || 30);
  const title = String(options.title || 'ASTRA_ROUGH_CUT').toUpperCase().replace(/[^A-Z0-9_ -]/g, '').slice(0, 64);
  const sourceFile = String(options.sourceFile || 'master.mp4');
  const validated = validateEdl(edlInput, { fps, sourceFile });

  const lines = [`TITLE: ${title}`, 'FCM: NON-DROP FRAME', ''];
  for (const clip of validated.clips) {
    const editNum = String(clip.index).padStart(3, '0');
    const reel = clip.reel.padEnd(8, ' ');
    lines.push(
      `${editNum}  ${reel} AA/V  C        ${clip.smpteIn} ${clip.smpteOut} ${clip.recSmpteIn} ${clip.recSmpteOut}`
    );
    lines.push(`* FROM CLIP NAME: ${clip.sourceFile}`);
    if (clip.hookLine) {
      lines.push(`* COMMENT: HOOK | ${clip.clipId} | ${clip.hookLine}`);
    }
    if (clip.notes) {
      lines.push(`* COMMENT: NOTE | ${clip.notes}`);
    }
    lines.push('');
  }

  const content = lines.join('\n');
  let writtenPath = null;
  if (options.outputPath) {
    writtenPath = writeNoClobber(options.outputPath, content);
  }

  return {
    format: 'cmx3600',
    title,
    fps,
    clipCount: validated.clipCount,
    totalDurationSec: validated.totalDurationSec,
    outputPath: writtenPath,
    warnings: validated.warnings,
    content,
  };
}

function secondsToRational(seconds, fps) {
  const safeFps = Math.max(1, Math.round(Number(fps) || 30));
  const frames = Math.max(0, Math.round((Number(seconds) || 0) * safeFps));
  return `${frames}/${safeFps}s`;
}

export function exportFcpxml(edlInput, options = {}) {
  const fps = Number(options.fps || 30);
  const width = Number(options.width || 1080);
  const height = Number(options.height || 1920);
  const projectName = String(options.title || 'Astra Rough Cut');
  const sourceFile = String(options.sourceFile || 'master.mp4');
  const validated = validateEdl(edlInput, { fps, sourceFile });

  const maxSourceEnd = Math.max(...validated.clips.map((c) => c.endSec), validated.totalDurationSec, 1);
  const frameDuration = `1/${Math.round(fps)}s`;
  const srcUrl = sourceFile.startsWith('file://')
    ? sourceFile
    : `file://${encodeURI(path.resolve(sourceFile))}`;

  const spineClips = validated.clips
    .map((clip) => {
      const markerText = [clip.hookLine, clip.notes].filter(Boolean).join(' — ');
      const markerXml = markerText
        ? `\n            <marker start="${secondsToRational(clip.startSec, fps)}" duration="${frameDuration}" value="${xmlEscape(markerText)}"/>`
        : '';
      return `          <asset-clip name="${xmlEscape(clip.clipId)}" ref="r2" offset="${secondsToRational(clip.recStartSec, fps)}" start="${secondsToRational(clip.startSec, fps)}" duration="${secondsToRational(clip.durationSec, fps)}" format="r1">${markerXml}
          </asset-clip>`;
    })
    .join('\n');

  const content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" name="FFVideoFormat${width}x${height}p${Math.round(fps)}" frameDuration="${frameDuration}" width="${width}" height="${height}" colorSpace="1-1-1 (Rec. 709)"/>
    <asset id="r2" name="${xmlEscape(path.basename(sourceFile))}" src="${xmlEscape(srcUrl)}" start="0s" duration="${secondsToRational(maxSourceEnd, fps)}" hasVideo="1" format="r1" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"/>
  </resources>
  <library>
    <event name="${xmlEscape(projectName)}">
      <project name="${xmlEscape(projectName)}">
        <sequence format="r1" duration="${secondsToRational(validated.totalDurationSec, fps)}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
          <spine>
${spineClips}
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;

  let writtenPath = null;
  if (options.outputPath) {
    writtenPath = writeNoClobber(options.outputPath, content);
  }

  return {
    format: 'fcpxml-1.10',
    projectName,
    fps,
    resolution: `${width}x${height}`,
    clipCount: validated.clipCount,
    totalDurationSec: validated.totalDurationSec,
    outputPath: writtenPath,
    warnings: validated.warnings,
    content,
  };
}

export function exportYoutubeChapters(edlInput, options = {}) {
  const validated = validateEdl(edlInput, options);
  const useTimeline = options.useTimelineOffsets !== false;

  const chapters = validated.clips.map((clip, idx) => {
    const tsSec = useTimeline ? clip.recStartSec : clip.startSec;
    const label = clip.hookLine || clip.clipId.replace(/[_-]+/g, ' ');
    return {
      index: idx + 1,
      timestamp: formatYouTubeTimestamp(tsSec),
      seconds: tsSec,
      label,
      durationSec: clip.durationSec,
    };
  });

  const chaptersText = chapters.map((c) => `${c.timestamp} ${c.label}`).join('\n');
  const markdownTable = [
    '| # | Clip ID | Source Range | Timeline Start | Duration | Hook / Action |',
    '| :---: | :--- | :--- | :---: | :---: | :--- |',
    ...validated.clips.map(
      (c) =>
        `| ${c.index} | \`${c.clipId}\` | ${c.masterStart} → ${c.masterEnd} | ${formatYouTubeTimestamp(c.recStartSec)} | ${c.durationSec}s | ${c.hookLine || c.notes || '-'} |`
    ),
  ].join('\n');

  let writtenPath = null;
  if (options.outputPath) {
    writtenPath = writeNoClobber(options.outputPath, `${chaptersText}\n\n${markdownTable}\n`);
  }

  return {
    clipCount: validated.clipCount,
    totalDurationSec: validated.totalDurationSec,
    chapters,
    chaptersText,
    markdownTable,
    outputPath: writtenPath,
  };
}

export function srtToEdlDraft(srtInput, options = {}) {
  const text = fs.existsSync(path.resolve(String(srtInput)))
    ? fs.readFileSync(path.resolve(String(srtInput)), 'utf8')
    : String(srtInput || '');

  const targetClipSec = Number(options.targetClipSec || 45);
  const maxGapSec = Number(options.maxGapSec || 2.5);

  const blocks = text
    .replace(/^\uFEFF/, '')
    .replace(/^WEBVTT[^\n]*\n+/i, '')
    .split(/\r?\n\s*\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  const cues = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const tsLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (tsLineIdx === -1) continue;
    const [rawStart, rawEnd] = lines[tsLineIdx].split('-->').map((p) => p.trim().split(/\s+/)[0]);
    const startSec = parseTimestampToSeconds(rawStart);
    const endSec = parseTimestampToSeconds(rawEnd);
    const caption = lines.slice(tsLineIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (endSec > startSec && caption) {
      cues.push({ startSec, endSec, caption });
    }
  }

  if (!cues.length) {
    throw new Error('No valid subtitle cues found in SRT/VTT input.');
  }

  const clips = [];
  let group = [cues[0]];
  for (let i = 1; i < cues.length; i++) {
    const cur = cues[i];
    const prev = cues[i - 1];
    const groupDuration = cur.endSec - group[0].startSec;
    const gap = cur.startSec - prev.endSec;

    if (groupDuration > targetClipSec || gap >= maxGapSec) {
      clips.push(group);
      group = [cur];
    } else {
      group.push(cur);
    }
  }
  clips.push(group);

  const edl = clips.map((g, idx) => {
    const first = g[0];
    const last = g[g.length - 1];
    const hookText = first.caption.slice(0, 90);
    return {
      clip_id: `draft_${String(idx + 1).padStart(2, '0')}`,
      master_start: formatIsoTimestamp(first.startSec),
      master_end: formatIsoTimestamp(last.endSec),
      hook_line: hookText,
      recommended_action: `Review ${g.length} subtitle cue(s) (${(last.endSec - first.startSec).toFixed(1)}s) with GPT-6.3 Astra or NLE`,
    };
  });

  let writtenPath = null;
  if (options.outputPath) {
    writtenPath = writeNoClobber(options.outputPath, JSON.stringify(edl, null, 2) + '\n');
  }

  return {
    cueCount: cues.length,
    clipCount: edl.length,
    outputPath: writtenPath,
    edl,
  };
}
