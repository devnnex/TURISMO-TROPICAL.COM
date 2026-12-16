@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0ABRIR-N8N-VPS.ps1"
if errorlevel 1 pause
