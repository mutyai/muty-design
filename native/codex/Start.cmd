@echo off
cd /d "%~dp0"
muty-codex.exe
if errorlevel 1 pause
