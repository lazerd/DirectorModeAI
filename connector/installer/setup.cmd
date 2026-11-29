@echo off
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0setup.ps1" > "%TEMP%\ClubMode-Connector-setup.log" 2>&1
