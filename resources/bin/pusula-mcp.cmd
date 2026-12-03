@echo off
rem PUSULA MCP sunucusu (stdio)
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\..\PUSULA.exe" "%~dp0..\node\mcp.js" %*
