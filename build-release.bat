@echo off
cd /d "%~dp0"
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
call npx tauri build --no-bundle || goto :fail
node scripts\install.mjs || goto :fail
pause
exit /b 0
:fail
echo.
echo No se pudo compilar o instalar. Mira el error de arriba.
pause
exit /b 1
