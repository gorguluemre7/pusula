@echo off
rem PUSULA komut satiri: kurulu PUSULA.exe ile Node kipinde calisir
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\..\PUSULA.exe" "%~dp0..\node\cli.js" %*
