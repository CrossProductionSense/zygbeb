@echo off
"%SystemRoot%\System32\clip.exe" < "%~dp0AI-PROMPT.txt"
if errorlevel 1 (
  echo Could not copy. Open "AI-PROMPT.txt" and copy its contents manually.
  pause
  exit /b 1
)
echo Prompt copied. Paste it into your AI assistant.
