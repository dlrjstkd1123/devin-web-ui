@echo off
rem Devin UI uninstall: removes desktop and Start menu icons
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -Remove
