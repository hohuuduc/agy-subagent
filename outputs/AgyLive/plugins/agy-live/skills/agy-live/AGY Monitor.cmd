@echo off
node "%~dp0panel.cjs" --home
if errorlevel 1 pause
