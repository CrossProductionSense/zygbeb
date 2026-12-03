@echo off
powershell.exe -NoLogo -NoProfile -NonInteractive -File "%~dp0qbit.ps1" open
if errorlevel 1 pause
