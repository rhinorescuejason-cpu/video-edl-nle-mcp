FROM node:22-alpine

LABEL io.modelcontextprotocol.server.name="io.github.rhinorescuejason-cpu/video-edl-nle-mcp"
LABEL org.opencontainers.image.source="https://github.com/rhinorescuejason-cpu/video-edl-nle-mcp"
LABEL org.opencontainers.image.description="Zero-dependency local MCP server & CLI converting GPT-6.3 Astra / AI video JSON EDLs into DaVinci Resolve, Premiere Pro & Final Cut Pro timelines (CMX 3600 .edl, FCPXML v1.10, YouTube chapters)"
LABEL org.opencontainers.image.licenses="MIT"

WORKDIR /app
COPY package.json ./
COPY bin ./bin
COPY src ./src

ENTRYPOINT ["node", "/app/bin/video-edl-nle-mcp.mjs", "--mcp"]
